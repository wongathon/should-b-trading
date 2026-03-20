import { buildDashboardPayload } from "../shared/scoring.js";
import {
  DashboardPayload,
  ProviderDiagnostic,
  ScoringInputs,
  SectorPerformance,
  TickerItem,
  TradingMode,
} from "../shared/types.js";
import { buildFallbackSnapshot } from "./providers/fallbackSnapshot.js";
import { fetchUpcomingFomcEvent } from "./providers/fedCalendar.js";
import {
  DailySeries,
  MarketDataProviderError,
  QuoteSnapshot,
  getActiveEquityProvider,
  fetchDailySeries,
  fetchQuoteSnapshots,
} from "./providers/marketDataProvider.js";

const CACHE_MS = 30_000;
const MARKET_PROVIDER_LABELS = {
  stooq: "Stooq",
  fred: "FRED",
  polygon: "Polygon.io",
  twelveData: "Twelve Data",
} as const;

const CORE_SYMBOLS = ["SPY", "QQQ", "^VIX", "^VVIX", "^TNX", "DX-Y.NYB"];
const SECTOR_ETFS = [
  "XLK",
  "XLF",
  "XLE",
  "XLV",
  "XLI",
  "XLY",
  "XLP",
  "XLU",
  "XLB",
  "XLRE",
  "XLC",
];
const BREADTH_UNIVERSE = [
  "AAPL",
  "MSFT",
  "NVDA",
  "AMZN",
  "META",
  "GOOGL",
  "AVGO",
  "TSLA",
  "JPM",
  "BAC",
  "V",
  "MA",
  "WMT",
  "COST",
  "HD",
  "XOM",
  "CVX",
  "LLY",
  "JNJ",
  "UNH",
  "CAT",
  "GE",
  "RTX",
  "AMD",
  "NFLX",
  "CRM",
  "ORCL",
  "ADBE",
  "UBER",
  "PLTR",
];
const NASDAQ_UNIVERSE = [
  "AAPL",
  "MSFT",
  "NVDA",
  "AMZN",
  "META",
  "GOOGL",
  "AVGO",
  "AMD",
  "NFLX",
  "ADBE",
  "PLTR",
  "TSLA",
];
const LEADERSHIP_BASKET = [
  "NVDA",
  "MSFT",
  "META",
  "AMZN",
  "AVGO",
  "AMD",
  "GE",
  "CAT",
  "UBER",
  "PLTR",
];

const cache = new Map<
  TradingMode,
  {
    expiresAt: number;
    data?: DashboardPayload;
    pending?: Promise<DashboardPayload>;
  }
>();

const providerDiagnostic = (
  key: ProviderDiagnostic["key"],
  label: string,
  state: ProviderDiagnostic["state"],
  summary: string,
  detail?: string,
  httpStatus?: number,
): ProviderDiagnostic => ({
  key,
  label,
  state,
  summary,
  detail,
  httpStatus,
  checkedAt: new Date().toISOString(),
});

const formatUpstreamError = (error: unknown) => {
  if (error instanceof MarketDataProviderError) {
    const providerLabel = MARKET_PROVIDER_LABELS[error.provider];
    const reason =
      error.status === 429
        ? `${providerLabel} is rate-limiting requests.`
        : `${providerLabel} returned HTTP ${error.status}.`;
    return `${reason} Falling back to the embedded snapshot until live refresh recovers.`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown upstream failure";
};

const fallbackDiagnosticsFromError = (error: unknown): ProviderDiagnostic[] => {
  if (error instanceof MarketDataProviderError) {
    const providerLabel = MARKET_PROVIDER_LABELS[error.provider];
    const summary =
      error.status === 429
        ? `${providerLabel} rate-limited the app.`
        : `${providerLabel} returned HTTP ${error.status}.`;
    const detail = [
      `Request: ${error.url}`,
      `Headers: ${JSON.stringify(error.responseHeaders)}`,
      error.responseBody ? `Body: ${error.responseBody}` : undefined,
    ]
      .filter(Boolean)
      .join(" ");

    return [
      providerDiagnostic(
        error.provider,
        providerLabel,
        "error",
        summary,
        detail,
        error.status,
      ),
      providerDiagnostic(
        error.provider === "stooq" ? "fred" : "stooq",
        error.provider === "stooq" ? "FRED" : "Stooq",
        "degraded",
        "Using fallback snapshot inputs for the companion market data feed.",
      ),
      providerDiagnostic(
        "fedCalendar",
        "Fed Calendar",
        "degraded",
        "Macro event state is coming from the fallback snapshot.",
      ),
    ];
  }

  return [
    providerDiagnostic(
      "stooq",
      "Stooq",
      "degraded",
      "Primary equity and ETF feed failed during refresh.",
      error instanceof Error ? error.message : undefined,
    ),
    providerDiagnostic(
      "fred",
      "FRED",
      "degraded",
      "Macro series feed failed during refresh.",
    ),
    providerDiagnostic(
      "fedCalendar",
      "Fed Calendar",
      "degraded",
      "Macro event state is coming from the fallback snapshot.",
    ),
  ];
};

const mean = (values: number[]) =>
  values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : 0;

const movingAverage = (values: number[], length: number) => {
  if (values.length < length) {
    return mean(values);
  }

  return mean(values.slice(-length));
};

const percentChange = (current: number, baseline: number) =>
  ((current - baseline) / baseline) * 100;

const latestNumber = (values: number[], label: string) => {
  const value = values.at(-1);
  if (value === undefined) {
    throw new Error(`Missing latest value for ${label}`);
  }

  return value;
};

const laggedNumber = (
  values: number[],
  offsetFromEnd: number,
  fallback: number,
) => values.at(values.length - offsetFromEnd) ?? fallback;

const slope = (values: number[], periods: number) => {
  if (values.length <= periods) {
    return 0;
  }

  const current = latestNumber(values, "slope current");
  const previous = values.at(-1 - periods);
  if (previous === undefined || previous === 0) {
    return 0;
  }

  return (current - previous) / previous;
};

const calculateRsi = (values: number[], length = 14) => {
  if (values.length <= length) {
    return 50;
  }

  let gains = 0;
  let losses = 0;
  for (let index = values.length - length; index < values.length; index += 1) {
    const delta = values[index] - values[index - 1];
    if (delta >= 0) {
      gains += delta;
    } else {
      losses += Math.abs(delta);
    }
  }

  if (losses === 0) {
    return 100;
  }

  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
};

const percentileRank = (values: number[]) => {
  if (!values.length) return 50;
  const current = latestNumber(values, "percentile rank");
  const lowerCount = values.filter((value) => value <= current).length;
  return (lowerCount / values.length) * 100;
};

const latest = (series: DailySeries) =>
  latestNumber(series.closes, `${series.symbol} latest close`);

const sectorToneFromChange = (changePct: number): SectorPerformance["tone"] => {
  if (changePct > 0.75) {
    return "leader";
  }

  if (changePct < -0.75) {
    return "laggard";
  }

  return "neutral";
};

const quoteTicker = (
  quotes: Record<string, QuoteSnapshot>,
  symbols: string[],
): TickerItem[] =>
  symbols
    .map((symbol) => quotes[symbol])
    .filter((snapshot): snapshot is QuoteSnapshot => Boolean(snapshot))
    .map((snapshot) => ({
      symbol: snapshot.symbol,
      price: snapshot.price,
      changePct: snapshot.changePct,
    }));

const computeRegime = (
  spyPrice: number,
  spyVs20d: number,
  spyVs50d: number,
  spyVs200d: number,
  spyRsi14: number,
): ScoringInputs["trend"]["regime"] => {
  if (
    spyPrice > 0 &&
    spyVs20d > 0 &&
    spyVs50d > 0 &&
    spyVs200d > 0 &&
    spyRsi14 >= 52
  ) {
    return "uptrend";
  }

  if (spyVs50d < 0 && spyVs200d < 0 && spyRsi14 < 45) {
    return "downtrend";
  }

  return "chop";
};

const classifyFedStance = (
  tnxSlope10d: number,
  dxySlope10d: number,
): ScoringInputs["macro"]["fedStance"] => {
  if (tnxSlope10d > 0.005 && dxySlope10d > 0.002) return "hawkish";
  if (tnxSlope10d < -0.003 && dxySlope10d < -0.001) return "dovish";
  return "neutral";
};

const classifyEventRisk = (
  nextFomcDate: Date | null,
  now = new Date(),
): ScoringInputs["macro"]["eventRisk"] => {
  if (!nextFomcDate) return "none";
  const deltaMs = nextFomcDate.getTime() - now.getTime();
  if (deltaMs <= 24 * 60 * 60 * 1000) return "sameDay";
  if (deltaMs <= 72 * 60 * 60 * 1000) return "within72h";
  return "none";
};

const topBottomSpread = (performances: SectorPerformance[]) => {
  const sorted = [...performances].sort(
    (left, right) => right.changePct - left.changePct,
  );
  const top = mean(sorted.slice(0, 3).map((item) => item.changePct));
  const bottom = mean(sorted.slice(-3).map((item) => item.changePct));
  return { spread: top - bottom, topAverage: top, bottomAverage: bottom };
};

const computeSectorPerformance = (
  quotes: Record<string, QuoteSnapshot>,
): SectorPerformance[] => {
  const names: Record<string, string> = {
    XLK: "Technology",
    XLF: "Financials",
    XLE: "Energy",
    XLV: "Health Care",
    XLI: "Industrials",
    XLY: "Consumer Discretionary",
    XLP: "Consumer Staples",
    XLU: "Utilities",
    XLB: "Materials",
    XLRE: "Real Estate",
    XLC: "Communication Services",
  };

  return SECTOR_ETFS.map((symbol) => {
    const quote = quotes[symbol];
    const changePct = quote?.changePct ?? 0;
    return {
      symbol,
      name: names[symbol] ?? symbol,
      changePct,
      tone: sectorToneFromChange(changePct),
    };
  });
};

const computeBreadthStats = (seriesMap: Record<string, DailySeries>) => {
  const symbols = Object.keys(seriesMap);
  const metrics = symbols.map((symbol) => {
    const series = seriesMap[symbol];
    const close = latest(series);
    return {
      close,
      above20d: close > movingAverage(series.closes, 20),
      above50d: close > movingAverage(series.closes, 50),
      above200d: close > movingAverage(series.closes, 200),
      dailyReturn: percentChange(close, laggedNumber(series.closes, 2, close)),
      high60d: close >= Math.max(...series.closes.slice(-60)),
      prevHigh20d: Math.max(...series.closes.slice(-40, -20)),
      currentHigh20d: Math.max(...series.closes.slice(-20)),
    };
  });

  const pctAbove20d =
    (metrics.filter((item) => item.above20d).length / metrics.length) * 100;
  const pctAbove50d =
    (metrics.filter((item) => item.above50d).length / metrics.length) * 100;
  const pctAbove200d =
    (metrics.filter((item) => item.above200d).length / metrics.length) * 100;
  const advances = metrics.filter((item) => item.dailyReturn > 0).length;
  const declines = metrics.filter((item) => item.dailyReturn <= 0).length;
  const adDailyRatio = advances / Math.max(declines, 1);

  const adSeries: number[] = [];
  const sampleLength = Math.min(
    ...Object.values(seriesMap).map((series) => series.closes.length),
    60,
  );
  let cumulative = 0;
  for (let index = sampleLength * -1; index < 0; index += 1) {
    let dailyAdvances = 0;
    let dailyDeclines = 0;
    for (const series of Object.values(seriesMap)) {
      const current = series.closes[series.closes.length + index];
      const previous = series.closes[series.closes.length + index - 1];
      if (current === undefined || previous === undefined) {
        continue;
      }

      if (current > previous) dailyAdvances += 1;
      else dailyDeclines += 1;
    }
    cumulative += dailyAdvances - dailyDeclines;
    adSeries.push(cumulative);
  }

  const adLineSlope20d = slope(adSeries, 20);
  const higherHighPct =
    (metrics.filter(
      (item) => item.high60d || item.currentHigh20d > item.prevHigh20d,
    ).length /
      metrics.length) *
    100;

  return {
    pctAbove20d,
    pctAbove50d,
    pctAbove200d,
    adDailyRatio,
    adLineSlope20d,
    higherHighPct,
  };
};

const computeNasdaqHighLowSpread = (seriesMap: Record<string, DailySeries>) => {
  let highs = 0;
  let lows = 0;

  for (const series of Object.values(seriesMap)) {
    const close = latest(series);
    const trailing = series.closes.slice(-252);
    const max = Math.max(...trailing);
    const min = Math.min(...trailing);
    if (close >= max) highs += 1;
    if (close <= min) lows += 1;
  }

  return highs - lows;
};

const computeExecutionMetrics = (seriesMap: Record<string, DailySeries>) => {
  const entries = Object.values(seriesMap).map((series) => {
    const close = latest(series);
    const prior20dHigh = Math.max(...series.closes.slice(-30, -10));
    const recent10dHigh = Math.max(...series.closes.slice(-10));
    const ma10 = movingAverage(series.closes, 10);
    const ma20 = movingAverage(series.closes, 20);
    const return5d = percentChange(
      close,
      laggedNumber(series.closes, 6, close),
    );
    const return10d = percentChange(
      close,
      laggedNumber(series.closes, 11, close),
    );
    const recentDip = Math.min(...series.closes.slice(-5));
    return {
      breakoutHolding: recent10dHigh > prior20dHigh && close >= prior20dHigh,
      holdingGains: close > ma10 && return5d > 0,
      pullbackBought: close > ma20 && close > recentDip * 1.01,
      followThrough: return5d > 1.2 && return10d > 2.5,
    };
  });

  const ratio = (predicate: (entry: (typeof entries)[number]) => boolean) =>
    (entries.filter(predicate).length / entries.length) * 100;

  return {
    breakoutHoldRate: ratio((entry) => entry.breakoutHolding),
    leadersHoldingGains: ratio((entry) => entry.holdingGains),
    pullbacksBoughtQuickly: ratio((entry) => entry.pullbackBought),
    followThroughRate: ratio((entry) => entry.followThrough),
    leaderParticipation: ratio(
      (entry) => entry.holdingGains || entry.followThrough,
    ),
  };
};

const settledMap = async (symbols: string[]) => {
  const results = await Promise.allSettled(
    symbols.map((symbol) => fetchDailySeries(symbol)),
  );
  return results.reduce<Record<string, DailySeries>>(
    (accumulator, result, index) => {
      if (result.status === "fulfilled") {
        accumulator[symbols[index]] = result.value;
      }
      return accumulator;
    },
    {},
  );
};

const ensureCoreData = (
  seriesMap: Record<string, DailySeries>,
  quotes: Record<string, QuoteSnapshot>,
) => {
  for (const symbol of ["SPY", "QQQ", "^VIX", "^TNX", "DX-Y.NYB"]) {
    if (!seriesMap[symbol] || !quotes[symbol]) {
      throw new Error(`Missing critical symbol ${symbol}`);
    }
  }
};

const fetchFomcCalendarState = async () => {
  try {
    const nextFomcDate = await fetchUpcomingFomcEvent();
    return {
      nextFomcDate,
      diagnostic: providerDiagnostic(
        "fedCalendar",
        "Fed Calendar",
        "ok",
        nextFomcDate
          ? `Upcoming FOMC event parsed for ${nextFomcDate.toISOString().slice(0, 10)}.`
          : "FOMC calendar reachable with no near-term event.",
      ),
    };
  } catch (error) {
    return {
      nextFomcDate: null,
      diagnostic: providerDiagnostic(
        "fedCalendar",
        "Fed Calendar",
        "degraded",
        "FOMC calendar fetch failed.",
        error instanceof Error ? error.message : undefined,
      ),
    };
  }
};

const activeEquityProvider = getActiveEquityProvider();
const activeEquityProviderLabel =
  MARKET_PROVIDER_LABELS[
    activeEquityProvider as keyof typeof MARKET_PROVIDER_LABELS
  ];

const buildLiveDashboard = async (
  mode: TradingMode,
): Promise<DashboardPayload> => {
  const [
    quotes,
    coreSeries,
    breadthSeries,
    nasdaqSeries,
    leadershipSeries,
    fomcState,
  ] = await Promise.all([
    fetchQuoteSnapshots([...CORE_SYMBOLS, ...SECTOR_ETFS]),
    settledMap(CORE_SYMBOLS),
    settledMap(BREADTH_UNIVERSE),
    settledMap(NASDAQ_UNIVERSE),
    settledMap(LEADERSHIP_BASKET),
    fetchFomcCalendarState(),
  ]);

  ensureCoreData(coreSeries, quotes);

  const sectorPerformance = computeSectorPerformance(quotes);
  const spreadStats = topBottomSpread(sectorPerformance);
  const breadthStats = computeBreadthStats(breadthSeries);
  const executionStats = computeExecutionMetrics(leadershipSeries);

  const spySeries = coreSeries.SPY;
  const qqqSeries = coreSeries.QQQ;
  const vixSeries = coreSeries["^VIX"];
  const vvixSeries = coreSeries["^VVIX"];
  const tnxSeries = coreSeries["^TNX"];
  const dxySeries = coreSeries["DX-Y.NYB"];

  const spyPrice = latest(spySeries);
  const spyVs20d = percentChange(spyPrice, movingAverage(spySeries.closes, 20));
  const spyVs50d = percentChange(spyPrice, movingAverage(spySeries.closes, 50));
  const spyVs200d = percentChange(
    spyPrice,
    movingAverage(spySeries.closes, 200),
  );
  const qqqVs50d = percentChange(
    latest(qqqSeries),
    movingAverage(qqqSeries.closes, 50),
  );
  const spyRsi14 = calculateRsi(spySeries.closes);
  const regime = computeRegime(
    spyPrice,
    spyVs20d,
    spyVs50d,
    spyVs200d,
    spyRsi14,
  );
  const vixLevel = latest(vixSeries);
  const vixSlope5d = slope(vixSeries.closes, 5);
  const vixPercentile1y = percentileRank(vixSeries.closes);
  const vvixLevel = vvixSeries ? latest(vvixSeries) : undefined;
  const putCallEstimate = 0.72 + vixPercentile1y / 200;
  const tnxLevel = latest(tnxSeries) / 10;
  const tnxSlope10d = slope(tnxSeries.closes, 10);
  const dxyLevel = latest(dxySeries);
  const dxySlope10d = slope(dxySeries.closes, 10);
  const fedStance = classifyFedStance(tnxSlope10d, dxySlope10d);
  const eventRisk = classifyEventRisk(fomcState.nextFomcDate);
  const nasdaqHighLowSpread = computeNasdaqHighLowSpread(nasdaqSeries);

  const inputs: ScoringInputs = {
    volatility: {
      vixLevel,
      vixSlope5d,
      vixPercentile1y,
      vvixLevel,
      putCallEstimate,
    },
    trend: {
      spyPrice,
      spyVs20d,
      spyVs50d,
      spyVs200d,
      qqqVs50d,
      spyRsi14,
      regime,
    },
    breadth: {
      pctAbove20d: breadthStats.pctAbove20d,
      pctAbove50d: breadthStats.pctAbove50d,
      pctAbove200d: breadthStats.pctAbove200d,
      adLineSlope20d: breadthStats.adLineSlope20d,
      adDailyRatio: breadthStats.adDailyRatio,
      nasdaqHighLowSpread,
    },
    momentum: {
      sectorSpread: spreadStats.spread,
      higherHighPct: breadthStats.higherHighPct,
      leaderParticipation: executionStats.leaderParticipation,
      topSectorAverage: spreadStats.topAverage,
      bottomSectorAverage: spreadStats.bottomAverage,
    },
    macro: {
      tnxLevel,
      tnxSlope10d,
      dxyLevel,
      dxySlope10d,
      fedStance,
      eventRisk,
    },
    execution: {
      breakoutHoldRate: executionStats.breakoutHoldRate,
      leadersHoldingGains: executionStats.leadersHoldingGains,
      pullbacksBoughtQuickly: executionStats.pullbacksBoughtQuickly,
      followThroughRate: executionStats.followThroughRate,
    },
  };

  const alertMessages: string[] = [];
  if (eventRisk === "sameDay") {
    alertMessages.push(
      "FOMC event risk is same-day. Reduce size and expect headline-driven reversals.",
    );
  } else if (eventRisk === "within72h") {
    alertMessages.push(
      "FOMC within 72 hours. Liquidity can tighten and breakouts may require faster profit-taking.",
    );
  }
  if (vixLevel >= 25) {
    alertMessages.push(
      "VIX is above 25. That usually compresses swing trade reliability.",
    );
  }

  const ticker = quoteTicker(quotes, [
    "SPY",
    "QQQ",
    "^VIX",
    "DX-Y.NYB",
    "^TNX",
    ...SECTOR_ETFS,
  ]);
  const liveCoverage = [
    Object.keys(coreSeries).length,
    Object.keys(breadthSeries).length,
    Object.keys(leadershipSeries).length,
  ]
    .map(String)
    .join("/");
  const dataStatus: DashboardPayload["dataStatus"] =
    Object.keys(breadthSeries).length >= BREADTH_UNIVERSE.length * 0.8
      ? "live"
      : "partial";
  const equityDiagnostic = providerDiagnostic(
    activeEquityProvider,
    activeEquityProviderLabel,
    dataStatus === "live" ? "ok" : "degraded",
    dataStatus === "live"
      ? "Equity and ETF history is responding."
      : "Equity and ETF history is responding, but live market coverage is partial.",
    `Coverage core/breadth/leaders: ${liveCoverage}`,
  );
  const fredDiagnostic = providerDiagnostic(
    "fred",
    "FRED",
    "ok",
    "Volatility and Treasury series are responding.",
    `VIX ${vixLevel.toFixed(1)} | TNX ${tnxLevel.toFixed(2)}`,
  );

  return buildDashboardPayload(inputs, {
    mode,
    updatedAt: new Date().toISOString(),
    dataStatus,
    statusLabel:
      dataStatus === "live"
        ? `Live aggregation (${liveCoverage})`
        : `Partial live aggregation (${liveCoverage})`,
    sectorPerformance,
    ticker,
    alerts: alertMessages,
    providerDiagnostics: [
      equityDiagnostic,
      fredDiagnostic,
      fomcState.diagnostic,
    ],
  });
};

export const getDashboardData = async (
  mode: TradingMode,
): Promise<DashboardPayload> => {
  const now = Date.now();
  const entry = cache.get(mode);

  if (entry?.data && entry.expiresAt > now) {
    return entry.data;
  }

  if (entry?.pending !== undefined) {
    return entry.pending;
  }

  const pending = buildLiveDashboard(mode)
    .catch((error) => {
      const upstreamError = formatUpstreamError(error);
      console.error("[dashboard] live aggregation failed", {
        mode,
        upstreamError,
      });

      return buildFallbackSnapshot(mode, {
        statusLabel:
          error instanceof MarketDataProviderError && error.status === 429
            ? `Fallback snapshot | ${MARKET_PROVIDER_LABELS[error.provider]} 429`
            : "Fallback snapshot | Live feed degraded",
        upstreamError,
        providerDiagnostics: fallbackDiagnosticsFromError(error),
      });
    })
    .then((data) => {
      cache.set(mode, { data, expiresAt: Date.now() + CACHE_MS });
      return data;
    })
    .finally(() => {
      const current = cache.get(mode);
      if (current?.pending !== undefined) {
        cache.set(mode, { data: current.data, expiresAt: current.expiresAt });
      }
    });

  cache.set(mode, { expiresAt: now + CACHE_MS, pending });
  return pending;
};
