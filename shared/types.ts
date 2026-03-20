export type TradingMode = "swing" | "day";

export type Decision = "YES" | "CAUTION" | "NO";

export type Direction = "up" | "down" | "flat";

export type Tone = "positive" | "negative" | "warning" | "neutral";

export type DataStatus = "live" | "partial" | "fallback";

export type ProviderHealthState = "ok" | "degraded" | "error";

export interface ProviderDiagnostic {
  key: "stooq" | "fred" | "polygon" | "twelveData" | "fedCalendar";
  label: string;
  state: ProviderHealthState;
  summary: string;
  detail?: string;
  httpStatus?: number;
  checkedAt: string;
}

export interface ScoringInputs {
  volatility: {
    vixLevel: number;
    vixSlope5d: number;
    vixPercentile1y: number;
    vvixLevel?: number;
    putCallEstimate: number;
  };
  trend: {
    spyPrice: number;
    spyVs20d: number;
    spyVs50d: number;
    spyVs200d: number;
    qqqVs50d: number;
    spyRsi14: number;
    regime: "uptrend" | "downtrend" | "chop";
  };
  breadth: {
    pctAbove20d: number;
    pctAbove50d: number;
    pctAbove200d: number;
    adLineSlope20d: number;
    adDailyRatio: number;
    nasdaqHighLowSpread: number;
  };
  momentum: {
    sectorSpread: number;
    higherHighPct: number;
    leaderParticipation: number;
    topSectorAverage: number;
    bottomSectorAverage: number;
  };
  macro: {
    tnxLevel: number;
    tnxSlope10d: number;
    dxyLevel: number;
    dxySlope10d: number;
    fedStance: "hawkish" | "neutral" | "dovish";
    eventRisk: "none" | "within72h" | "sameDay";
  };
  execution: {
    breakoutHoldRate: number;
    leadersHoldingGains: number;
    pullbacksBoughtQuickly: number;
    followThroughRate: number;
  };
}

export interface ScoreBreakdownItem {
  key: "volatility" | "momentum" | "trend" | "breadth" | "macro";
  label: string;
  weight: number;
  score: number;
  contribution: number;
  interpretation: string;
}

export interface DashboardPanel {
  label: string;
  value: string;
  direction: Direction;
  interpretation: string;
  tone: Tone;
  score: number;
}

export interface SectorPerformance {
  symbol: string;
  name: string;
  changePct: number;
  tone: "leader" | "laggard" | "neutral";
}

export interface TickerItem {
  symbol: string;
  price: number;
  changePct: number;
}

export interface DashboardPayload {
  mode: TradingMode;
  decision: Decision;
  marketQualityScore: number;
  executionWindowScore: number;
  summary: string;
  updatedAt: string;
  dataStatus: DataStatus;
  statusLabel: string;
  upstreamError?: string;
  providerDiagnostics: ProviderDiagnostic[];
  regime: ScoringInputs["trend"]["regime"];
  alerts: string[];
  panels: {
    volatility: DashboardPanel;
    trend: DashboardPanel;
    breadth: DashboardPanel;
    momentum: DashboardPanel;
    macro: DashboardPanel;
  };
  scoreBreakdown: ScoreBreakdownItem[];
  sectorPerformance: SectorPerformance[];
  ticker: TickerItem[];
  formulaNotes: string[];
  executionNotes: string[];
  raw: ScoringInputs;
}
