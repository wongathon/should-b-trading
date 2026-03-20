export type MarketDataProvider = "stooq" | "fred" | "polygon" | "twelveData";
type EquityDataProvider = "stooq" | "polygon" | "twelveData";

export class MarketDataProviderError extends Error {
  provider: MarketDataProvider;
  status: number;
  url: string;
  responseHeaders: Record<string, string>;
  responseBody: string;

  constructor(options: {
    provider: MarketDataProvider;
    status: number;
    url: string;
    responseHeaders: Record<string, string>;
    responseBody: string;
  }) {
    super(
      `${options.provider} request failed with ${options.status} for ${options.url}`,
    );
    this.name = "MarketDataProviderError";
    this.provider = options.provider;
    this.status = options.status;
    this.url = options.url;
    this.responseHeaders = options.responseHeaders;
    this.responseBody = options.responseBody;
  }
}

export interface DailySeries {
  symbol: string;
  timestamps: number[];
  closes: number[];
}

export interface QuoteSnapshot {
  symbol: string;
  price: number;
  changePct: number;
  name?: string;
}

const REQUEST_HEADERS = {
  "User-Agent": "Mozilla/5.0",
  Accept: "text/plain,application/json",
};

const SERIES_CACHE_MS = 15_000;
const PROVIDER_CONCURRENCY_LIMITS = {
  stooq: 4,
  fred: 2,
  polygon: 3,
  twelveData: 3,
} as const;

const RANGE_TO_POINTS: Record<string, number> = {
  "1mo": 22,
  "3mo": 63,
  "6mo": 126,
  "1y": 252,
  "2y": 504,
  "5y": 1260,
};

const RANGE_TO_CALENDAR_DAYS: Record<string, number> = {
  "1mo": 40,
  "3mo": 100,
  "6mo": 220,
  "1y": 400,
  "2y": 800,
  "5y": 1900,
};

const DISPLAY_NAMES: Record<string, string> = {
  SPY: "SPDR S&P 500 ETF",
  QQQ: "Invesco QQQ Trust",
  "^VIX": "CBOE Volatility Index",
  "^TNX": "10-Year Treasury Yield",
  "DX-Y.NYB": "Dollar Index Proxy",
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

const seriesCache = new Map<
  string,
  { expiresAt: number; pending: Promise<DailySeries> }
>();
const activeProviderRequests: Record<MarketDataProvider, number> = {
  stooq: 0,
  fred: 0,
  polygon: 0,
  twelveData: 0,
};
const providerQueues: Record<MarketDataProvider, Array<() => void>> = {
  stooq: [],
  fred: [],
  polygon: [],
  twelveData: [],
};

const warnOnceKeys = new Set<string>();

const warnOnce = (key: string, message: string) => {
  if (warnOnceKeys.has(key)) {
    return;
  }

  warnOnceKeys.add(key);
  console.warn(message);
};

const resolveConfiguredEquityProvider = (): EquityDataProvider => {
  const configured = process.env.EQUITY_DATA_PROVIDER?.trim().toLowerCase();

  if (!configured || configured === "stooq") {
    return "stooq";
  }

  if (configured === "polygon") {
    if (!process.env.POLYGON_API_KEY) {
      warnOnce(
        "polygon-api-key",
        "EQUITY_DATA_PROVIDER=polygon set without POLYGON_API_KEY. Falling back to Stooq.",
      );
      return "stooq";
    }

    return "polygon";
  }

  if (configured === "twelvedata" || configured === "twelve-data") {
    if (!process.env.TWELVE_DATA_API_KEY) {
      warnOnce(
        "twelve-data-api-key",
        "EQUITY_DATA_PROVIDER=twelveData set without TWELVE_DATA_API_KEY. Falling back to Stooq.",
      );
      return "stooq";
    }

    return "twelveData";
  }

  warnOnce(
    "unknown-equity-provider",
    `Unknown EQUITY_DATA_PROVIDER=${configured}. Falling back to Stooq.`,
  );
  return "stooq";
};

const configuredEquityProvider = resolveConfiguredEquityProvider();

export const getActiveEquityProvider = () => configuredEquityProvider;

const stooqSymbolFor = (symbol: string) => {
  if (symbol.startsWith("^")) {
    return null;
  }

  return `${symbol.toLowerCase()}.us`;
};

const fredSeriesFor = (symbol: string) => {
  switch (symbol) {
    case "^VIX":
      return { id: "VIXCLS", scale: 1 };
    case "^TNX":
      return { id: "DGS10", scale: 10 };
    case "DX-Y.NYB":
      return { id: "DTWEXBGS", scale: 1 };
    default:
      return null;
  }
};

const scheduleProviderRequest = <T>(
  provider: MarketDataProvider,
  task: () => Promise<T>,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const runTask = () => {
      activeProviderRequests[provider] += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeProviderRequests[provider] -= 1;
          const nextTask = providerQueues[provider].shift();
          if (nextTask) {
            nextTask();
          }
        });
    };

    if (
      activeProviderRequests[provider] < PROVIDER_CONCURRENCY_LIMITS[provider]
    ) {
      runTask();
      return;
    }

    providerQueues[provider].push(runTask);
  });

const parseCsvRows = (csv: string) =>
  csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));

const sliceSeriesForRange = (series: DailySeries, range: string) => {
  const points = RANGE_TO_POINTS[range];
  if (!points || series.closes.length <= points) {
    return series;
  }

  return {
    symbol: series.symbol,
    timestamps: series.timestamps.slice(-points),
    closes: series.closes.slice(-points),
  };
};

const parseJsonBody = <T>(
  provider: MarketDataProvider,
  url: string,
  body: string,
): T => {
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`Unable to parse ${provider} response for ${url}`);
  }
};

const requestProvider = async <T>(
  provider: MarketDataProvider,
  url: string,
  parser: (body: string) => T,
): Promise<T> =>
  scheduleProviderRequest(provider, async () => {
    const response = await fetch(url, { headers: REQUEST_HEADERS });
    const responseHeaders = Object.fromEntries(response.headers.entries());
    const responseBody = await response.text();

    if (!response.ok) {
      console.error(`[${provider}] upstream request failed`, {
        status: response.status,
        url,
        headers: responseHeaders,
        bodyPreview: responseBody.slice(0, 400),
      });

      throw new MarketDataProviderError({
        provider,
        status: response.status,
        url,
        responseHeaders,
        responseBody: responseBody.slice(0, 400),
      });
    }

    return parser(responseBody);
  });

const fetchText = (provider: MarketDataProvider, url: string) =>
  requestProvider(provider, url, (body) => body);

const fetchJson = <T>(provider: MarketDataProvider, url: string) =>
  requestProvider(provider, url, (body) =>
    parseJsonBody<T>(provider, url, body),
  );

const formatDate = (date: Date) => date.toISOString().slice(0, 10);

const rangeStartDate = (range: string) => {
  const days = RANGE_TO_CALENDAR_DAYS[range] ?? RANGE_TO_CALENDAR_DAYS["1y"];
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return formatDate(date);
};

const normalizeSeriesValues = (
  symbol: string,
  values: Array<{ timestamp: number; close: number }>,
  range: string,
) => {
  if (!values.length) {
    throw new Error(`No daily data for ${symbol}`);
  }

  return sliceSeriesForRange(
    {
      symbol,
      timestamps: values.map((value) => value.timestamp),
      closes: values.map((value) => value.close),
    },
    range,
  );
};

const hasPolygonAggregateValues = (entry: {
  t?: number;
  c?: number;
}): entry is { t: number; c: number } =>
  typeof entry.t === "number" && typeof entry.c === "number";

const fetchStooqSeries = async (
  symbol: string,
  range: string,
): Promise<DailySeries> => {
  const stooqSymbol = stooqSymbolFor(symbol);
  if (!stooqSymbol) {
    throw new Error(`Stooq mapping unavailable for ${symbol}`);
  }

  const url = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSymbol)}&i=d`;
  const csv = await fetchText("stooq", url);
  const values = parseCsvRows(csv)
    .slice(1)
    .filter((row) => row.length >= 5)
    .map((row) => ({
      timestamp: new Date(`${row[0]}T00:00:00Z`).getTime(),
      close: Number.parseFloat(row[4]),
    }))
    .filter(
      (row) => Number.isFinite(row.timestamp) && Number.isFinite(row.close),
    );

  return normalizeSeriesValues(symbol, values, range);
};

const fetchFredSeries = async (
  symbol: string,
  range: string,
): Promise<DailySeries> => {
  const fredSeries = fredSeriesFor(symbol);
  if (!fredSeries) {
    throw new Error(`FRED mapping unavailable for ${symbol}`);
  }

  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredSeries.id}`;
  const csv = await fetchText("fred", url);
  const values = parseCsvRows(csv)
    .slice(1)
    .filter((row) => row.length >= 2 && row[1] !== ".")
    .map((row) => ({
      timestamp: new Date(`${row[0]}T00:00:00Z`).getTime(),
      close: Number.parseFloat(row[1]) * fredSeries.scale,
    }))
    .filter(
      (row) => Number.isFinite(row.timestamp) && Number.isFinite(row.close),
    );

  return normalizeSeriesValues(symbol, values, range);
};

const fetchPolygonSeries = async (
  symbol: string,
  range: string,
): Promise<DailySeries> => {
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey) {
    throw new Error("POLYGON_API_KEY is required for Polygon requests");
  }

  const from = rangeStartDate(range);
  const to = formatDate(new Date());
  const url = `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/${from}/${to}?adjusted=true&sort=asc&limit=5000&apiKey=${encodeURIComponent(apiKey)}`;
  const json = await fetchJson<{
    results?: Array<{ t?: number; c?: number }>;
    status?: string;
    error?: string;
  }>("polygon", url);

  if (json.status === "ERROR" || json.error) {
    throw new Error(json.error ?? `Polygon returned status ${json.status}`);
  }

  const values = (json.results ?? [])
    .filter(hasPolygonAggregateValues)
    .map((entry) => ({ timestamp: entry.t, close: entry.c }));

  return normalizeSeriesValues(symbol, values, range);
};

const fetchTwelveDataSeries = async (
  symbol: string,
  range: string,
): Promise<DailySeries> => {
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    throw new Error("TWELVE_DATA_API_KEY is required for Twelve Data requests");
  }

  const outputsize = Math.min((RANGE_TO_POINTS[range] ?? 252) + 40, 5000);
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=1day&outputsize=${outputsize}&apikey=${encodeURIComponent(apiKey)}&format=JSON`;
  const json = await fetchJson<{
    status?: string;
    code?: number;
    message?: string;
    values?: Array<{ datetime?: string; close?: string }>;
  }>("twelveData", url);

  if (json.status === "error") {
    throw new Error(json.message ?? `Twelve Data returned code ${json.code}`);
  }

  const values = (json.values ?? [])
    .map((entry) => ({
      timestamp: entry.datetime
        ? new Date(`${entry.datetime}T00:00:00Z`).getTime()
        : Number.NaN,
      close: entry.close ? Number.parseFloat(entry.close) : Number.NaN,
    }))
    .filter(
      (entry) =>
        Number.isFinite(entry.timestamp) && Number.isFinite(entry.close),
    )
    .sort((left, right) => left.timestamp - right.timestamp);

  return normalizeSeriesValues(symbol, values, range);
};

const fetchEquitySeries = (symbol: string, range: string) => {
  switch (configuredEquityProvider) {
    case "polygon":
      return fetchPolygonSeries(symbol, range);
    case "twelveData":
      return fetchTwelveDataSeries(symbol, range);
    default:
      return fetchStooqSeries(symbol, range);
  }
};

const getCachedSeries = (
  symbol: string,
  range: string,
  interval: string,
): Promise<DailySeries> => {
  const cacheKey = `${configuredEquityProvider}:${symbol}:${range}:${interval}`;
  const cached = seriesCache.get(cacheKey);
  const now = Date.now();

  if (cached && cached.expiresAt > now) {
    return cached.pending;
  }

  const pending = (async () => {
    const fredSeries = fredSeriesFor(symbol);
    if (fredSeries) {
      return fetchFredSeries(symbol, range);
    }

    return fetchEquitySeries(symbol, range);
  })().catch((error) => {
    seriesCache.delete(cacheKey);
    throw error;
  });

  seriesCache.set(cacheKey, {
    expiresAt: now + SERIES_CACHE_MS,
    pending,
  });

  return pending;
};

export const fetchQuoteSnapshots = async (
  symbols: string[],
): Promise<Record<string, QuoteSnapshot>> => {
  const results = await Promise.allSettled(
    symbols.map(async (symbol) => ({
      symbol,
      series: await fetchDailySeries(symbol),
    })),
  );

  return results.reduce<Record<string, QuoteSnapshot>>(
    (accumulator, result) => {
      if (result.status !== "fulfilled") {
        return accumulator;
      }

      const { symbol, series } = result.value;
      const price = series.closes.at(-1);
      const previousClose = series.closes.at(-2) ?? price;
      if (
        price === undefined ||
        previousClose === undefined ||
        previousClose === 0
      ) {
        return accumulator;
      }

      accumulator[symbol] = {
        symbol,
        price,
        changePct: ((price - previousClose) / previousClose) * 100,
        name: DISPLAY_NAMES[symbol],
      };
      return accumulator;
    },
    {},
  );
};

export const fetchDailySeries = async (
  symbol: string,
  range = "1y",
  interval = "1d",
): Promise<DailySeries> => {
  if (interval !== "1d") {
    throw new Error(`Unsupported interval ${interval} for ${symbol}`);
  }

  return getCachedSeries(symbol, range, interval);
};
