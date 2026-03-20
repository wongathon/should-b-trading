import { buildDashboardPayload } from "../../shared/scoring.js";
import {
  DashboardPayload,
  ProviderDiagnostic,
  TradingMode,
} from "../../shared/types.js";

interface FallbackSnapshotOptions {
  alerts?: string[];
  providerDiagnostics?: ProviderDiagnostic[];
  statusLabel?: string;
  upstreamError?: string;
}

const defaultProviderDiagnostics = (): ProviderDiagnostic[] => {
  const checkedAt = new Date().toISOString();
  return [
    {
      key: "stooq",
      label: "Stooq",
      state: "degraded",
      summary: "Primary equity and ETF feed unavailable.",
      detail:
        "Serving the embedded fallback snapshot until the next successful refresh.",
      checkedAt,
    },
    {
      key: "fred",
      label: "FRED",
      state: "degraded",
      summary: "Macro series feed unavailable.",
      detail:
        "Volatility and rates inputs are coming from the fallback snapshot.",
      checkedAt,
    },
    {
      key: "fedCalendar",
      label: "Fed Calendar",
      state: "degraded",
      summary: "Using fallback macro event assumptions.",
      detail: "Upcoming calendar events are derived from the static snapshot.",
      checkedAt,
    },
  ];
};

export const buildFallbackSnapshot = (
  mode: TradingMode,
  options: FallbackSnapshotOptions = {},
): DashboardPayload =>
  buildDashboardPayload(
    {
      volatility: {
        vixLevel: 18.4,
        vixSlope5d: -0.012,
        vixPercentile1y: 46,
        vvixLevel: 96,
        putCallEstimate: 0.84,
      },
      trend: {
        spyPrice: 521.8,
        spyVs20d: 1.9,
        spyVs50d: 3.8,
        spyVs200d: 10.7,
        qqqVs50d: 4.6,
        spyRsi14: 58,
        regime: "uptrend",
      },
      breadth: {
        pctAbove20d: 63,
        pctAbove50d: 61,
        pctAbove200d: 68,
        adLineSlope20d: 0.18,
        adDailyRatio: 1.42,
        nasdaqHighLowSpread: 14,
      },
      momentum: {
        sectorSpread: 3.7,
        higherHighPct: 57,
        leaderParticipation: 66,
        topSectorAverage: 1.7,
        bottomSectorAverage: -0.9,
      },
      macro: {
        tnxLevel: 4.19,
        tnxSlope10d: -0.14,
        dxyLevel: 103.7,
        dxySlope10d: -0.11,
        fedStance: "neutral",
        eventRisk: "within72h",
      },
      execution: {
        breakoutHoldRate: 71,
        leadersHoldingGains: 69,
        pullbacksBoughtQuickly: 63,
        followThroughRate: 66,
      },
    },
    {
      mode,
      updatedAt: new Date().toISOString(),
      dataStatus: "fallback",
      statusLabel: options.statusLabel ?? "Fallback snapshot",
      upstreamError: options.upstreamError,
      providerDiagnostics:
        options.providerDiagnostics ?? defaultProviderDiagnostics(),
      sectorPerformance: [
        { symbol: "XLK", name: "Technology", changePct: 1.8, tone: "leader" },
        { symbol: "XLI", name: "Industrials", changePct: 1.2, tone: "leader" },
        { symbol: "XLF", name: "Financials", changePct: 0.8, tone: "leader" },
        { symbol: "XLV", name: "Health Care", changePct: 0.3, tone: "neutral" },
        {
          symbol: "XLP",
          name: "Consumer Staples",
          changePct: -0.2,
          tone: "neutral",
        },
        { symbol: "XLE", name: "Energy", changePct: -0.5, tone: "laggard" },
        { symbol: "XLU", name: "Utilities", changePct: -0.6, tone: "laggard" },
        { symbol: "XLB", name: "Materials", changePct: 0.1, tone: "neutral" },
        {
          symbol: "XLY",
          name: "Consumer Discretionary",
          changePct: 1,
          tone: "leader",
        },
        {
          symbol: "XLRE",
          name: "Real Estate",
          changePct: -0.4,
          tone: "laggard",
        },
        {
          symbol: "XLC",
          name: "Communication Services",
          changePct: 1.3,
          tone: "leader",
        },
      ],
      ticker: [
        { symbol: "SPY", price: 521.8, changePct: 0.74 },
        { symbol: "QQQ", price: 443.1, changePct: 1.08 },
        { symbol: "^VIX", price: 18.4, changePct: -4.1 },
        { symbol: "DX-Y.NYB", price: 103.7, changePct: -0.2 },
        { symbol: "^TNX", price: 41.9, changePct: -0.4 },
        { symbol: "XLK", price: 230.7, changePct: 1.8 },
        { symbol: "XLI", price: 132.4, changePct: 1.2 },
        { symbol: "XLF", price: 43.8, changePct: 0.8 },
      ],
      alerts: options.alerts ?? [
        "FOMC within 72 hours. Expect tighter intraday liquidity and headline sensitivity.",
      ],
    },
  );
