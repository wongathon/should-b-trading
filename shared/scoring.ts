import {
  DashboardPayload,
  DashboardPanel,
  Decision,
  ProviderDiagnostic,
  ScoreBreakdownItem,
  ScoringInputs,
  Tone,
  TradingMode,
} from "./types.js";

interface DashboardPayloadOptions {
  mode: TradingMode;
  updatedAt: string;
  dataStatus: DashboardPayload["dataStatus"];
  statusLabel: string;
  sectorPerformance: DashboardPayload["sectorPerformance"];
  ticker: DashboardPayload["ticker"];
  alerts: string[];
  providerDiagnostics: ProviderDiagnostic[];
  upstreamError?: string;
}

const CATEGORY_WEIGHTS = {
  volatility: 0.25,
  momentum: 0.25,
  trend: 0.2,
  breadth: 0.2,
  macro: 0.1,
} as const;

const DECISION_THRESHOLDS: Record<
  TradingMode,
  { yes: number; caution: number }
> = {
  swing: { yes: 80, caution: 60 },
  day: { yes: 84, caution: 64 },
};

const clamp = (value: number, min = 0, max = 100) =>
  Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10) / 10;

const bandScore = (value: number, bands: Array<[number, number]>) => {
  for (const [threshold, score] of bands) {
    if (value <= threshold) {
      return score;
    }
  }

  return bands[bands.length - 1][1];
};

const scoreVolatility = (inputs: ScoringInputs["volatility"]) => {
  const levelScore = (() => {
    if (inputs.vixLevel < 13) return 72;
    if (inputs.vixLevel < 17) return 92;
    if (inputs.vixLevel < 21) return 78;
    if (inputs.vixLevel < 25) return 58;
    if (inputs.vixLevel < 30) return 35;
    return 12;
  })();
  const slopeScore = clamp(70 - inputs.vixSlope5d * 180, 0, 100);
  const percentileScore = clamp(100 - inputs.vixPercentile1y, 0, 100);
  const vvixScore =
    inputs.vvixLevel === undefined ? 55 : clamp(115 - inputs.vvixLevel, 0, 100);
  const putCallScore = clamp(
    100 - Math.abs(inputs.putCallEstimate - 0.85) * 110,
    0,
    100,
  );
  return round(
    levelScore * 0.35 +
      slopeScore * 0.2 +
      percentileScore * 0.2 +
      vvixScore * 0.15 +
      putCallScore * 0.1,
  );
};

const scoreTrend = (inputs: ScoringInputs["trend"], mode: TradingMode) => {
  const alignment =
    [inputs.spyVs20d > 0, inputs.spyVs50d > 0, inputs.spyVs200d > 0].filter(
      Boolean,
    ).length * 25;
  const qqqScore =
    inputs.qqqVs50d > 2
      ? 92
      : inputs.qqqVs50d > 0
        ? 75
        : inputs.qqqVs50d > -2
          ? 45
          : 18;
  const rsiScore = bandScore(Math.abs(inputs.spyRsi14 - 60), [
    [5, 95],
    [10, 80],
    [15, 62],
    [25, 40],
    [100, 18],
  ]);
  const regimeScore =
    inputs.regime === "uptrend" ? 92 : inputs.regime === "chop" ? 52 : 18;
  const modeAdjustment = mode === "day" ? (inputs.spyVs20d > 0 ? 4 : -4) : 0;
  return clamp(
    round(
      alignment * 0.35 +
        qqqScore * 0.2 +
        rsiScore * 0.2 +
        regimeScore * 0.25 +
        modeAdjustment,
    ),
  );
};

const scoreBreadth = (inputs: ScoringInputs["breadth"]) => {
  const shortTerm = clamp(inputs.pctAbove20d);
  const intermediate = clamp(inputs.pctAbove50d);
  const longTerm = clamp(inputs.pctAbove200d);
  const adRatioScore = clamp((inputs.adDailyRatio - 0.6) * 62.5, 0, 100);
  const adLineScore = clamp(50 + inputs.adLineSlope20d * 140, 0, 100);
  const highsLowsScore = clamp(50 + inputs.nasdaqHighLowSpread * 2.5, 0, 100);
  return round(
    shortTerm * 0.2 +
      intermediate * 0.3 +
      longTerm * 0.15 +
      adRatioScore * 0.15 +
      adLineScore * 0.1 +
      highsLowsScore * 0.1,
  );
};

const scoreMomentum = (inputs: ScoringInputs["momentum"]) => {
  const spreadScore = clamp(50 + inputs.sectorSpread * 10, 0, 100);
  const higherHighsScore = clamp(inputs.higherHighPct, 0, 100);
  const participationScore = clamp(inputs.leaderParticipation, 0, 100);
  const topSectorScore = clamp(50 + inputs.topSectorAverage * 12, 0, 100);
  const bottomSectorPenalty = clamp(
    100 - Math.max(0, Math.abs(inputs.bottomSectorAverage) * 10),
    0,
    100,
  );
  return round(
    spreadScore * 0.35 +
      higherHighsScore * 0.25 +
      participationScore * 0.2 +
      topSectorScore * 0.1 +
      bottomSectorPenalty * 0.1,
  );
};

const scoreMacro = (inputs: ScoringInputs["macro"]) => {
  const tnxScore =
    inputs.tnxSlope10d < -0.25
      ? 88
      : inputs.tnxSlope10d < 0.2
        ? 72
        : inputs.tnxSlope10d < 0.75
          ? 50
          : 24;
  const dxyScore =
    inputs.dxySlope10d < -0.25
      ? 85
      : inputs.dxySlope10d < 0.15
        ? 68
        : inputs.dxySlope10d < 0.6
          ? 48
          : 18;
  const fedScore =
    inputs.fedStance === "dovish"
      ? 86
      : inputs.fedStance === "neutral"
        ? 60
        : 28;
  const eventScore =
    inputs.eventRisk === "sameDay"
      ? 8
      : inputs.eventRisk === "within72h"
        ? 42
        : 80;
  return round(
    tnxScore * 0.3 + dxyScore * 0.25 + fedScore * 0.2 + eventScore * 0.25,
  );
};

const scoreExecutionWindow = (inputs: ScoringInputs["execution"]) =>
  round(
    clamp(
      inputs.breakoutHoldRate * 0.35 +
        inputs.leadersHoldingGains * 0.25 +
        inputs.pullbacksBoughtQuickly * 0.2 +
        inputs.followThroughRate * 0.2,
    ),
  );

const classifyDecision = (
  marketQualityScore: number,
  mode: TradingMode,
): Decision => {
  const thresholds = DECISION_THRESHOLDS[mode];
  if (marketQualityScore >= thresholds.yes) return "YES";
  if (marketQualityScore >= thresholds.caution) return "CAUTION";
  return "NO";
};

const toneFromScore = (score: number): Tone => {
  if (score >= 80) return "positive";
  if (score >= 60) return "warning";
  if (score >= 40) return "neutral";
  return "negative";
};

const directionFromNumber = (value: number, tolerance = 0.15) => {
  if (value > tolerance) return "up";
  if (value < -tolerance) return "down";
  return "flat";
};

const interpretScore = (score: number) => {
  if (score >= 80) return "healthy";
  if (score >= 60) return "constructive";
  if (score >= 40) return "mixed";
  return "risk-off";
};

const panel = (
  label: string,
  value: string,
  directionValue: number,
  score: number,
): DashboardPanel => ({
  label,
  value,
  direction: directionFromNumber(directionValue),
  interpretation: interpretScore(score),
  tone: toneFromScore(score),
  score,
});

const buildSummary = (
  decision: Decision,
  marketQualityScore: number,
  executionWindowScore: number,
  inputs: ScoringInputs,
) => {
  const regimePhrase =
    inputs.trend.regime === "uptrend"
      ? "strong trend environment"
      : inputs.trend.regime === "chop"
        ? "mixed, rotational market"
        : "fragile downtrend tape";
  const breadthPhrase =
    inputs.breadth.pctAbove50d >= 60
      ? "breadth is expanding"
      : inputs.breadth.pctAbove50d >= 45
        ? "breadth is selective"
        : "breadth remains narrow";
  const volPhrase =
    inputs.volatility.vixLevel < 20
      ? "volatility is manageable"
      : "volatility is elevated";
  const executionPhrase =
    executionWindowScore >= 75
      ? "Breakouts are holding and follow-through is present."
      : executionWindowScore >= 55
        ? "Setups are working inconsistently, so keep selectivity high."
        : "Setups are failing quickly, so capital preservation matters more than participation.";

  if (decision === "YES") {
    return `This is a ${regimePhrase} with ${breadthPhrase} and ${volPhrase}. Market quality is ${marketQualityScore} and the execution window is ${executionWindowScore}. ${executionPhrase}`;
  }

  if (decision === "CAUTION") {
    return `This is a ${regimePhrase}, but the evidence is uneven: ${breadthPhrase} and ${volPhrase}. Market quality is ${marketQualityScore} and the execution window is ${executionWindowScore}. ${executionPhrase}`;
  }

  return `This is a ${regimePhrase} with insufficient confirmation for swing risk. ${breadthPhrase} while ${volPhrase}. Market quality is ${marketQualityScore} and the execution window is ${executionWindowScore}. ${executionPhrase}`;
};

export const buildDashboardPayload = (
  inputs: ScoringInputs,
  options: DashboardPayloadOptions,
): DashboardPayload => {
  const {
    mode,
    updatedAt,
    dataStatus,
    statusLabel,
    sectorPerformance,
    ticker,
    alerts,
    providerDiagnostics,
    upstreamError,
  } = options;
  const volatilityScore = scoreVolatility(inputs.volatility);
  const trendScore = scoreTrend(inputs.trend, mode);
  const breadthScore = scoreBreadth(inputs.breadth);
  const momentumScore = scoreMomentum(inputs.momentum);
  const macroScore = scoreMacro(inputs.macro);
  const executionWindowScore = scoreExecutionWindow(inputs.execution);

  const scoreBreakdown: ScoreBreakdownItem[] = [
    {
      key: "volatility",
      label: "Volatility",
      weight: CATEGORY_WEIGHTS.volatility,
      score: volatilityScore,
      contribution: round(volatilityScore * CATEGORY_WEIGHTS.volatility),
      interpretation: interpretScore(volatilityScore),
    },
    {
      key: "momentum",
      label: "Momentum",
      weight: CATEGORY_WEIGHTS.momentum,
      score: momentumScore,
      contribution: round(momentumScore * CATEGORY_WEIGHTS.momentum),
      interpretation: interpretScore(momentumScore),
    },
    {
      key: "trend",
      label: "Trend",
      weight: CATEGORY_WEIGHTS.trend,
      score: trendScore,
      contribution: round(trendScore * CATEGORY_WEIGHTS.trend),
      interpretation: interpretScore(trendScore),
    },
    {
      key: "breadth",
      label: "Breadth",
      weight: CATEGORY_WEIGHTS.breadth,
      score: breadthScore,
      contribution: round(breadthScore * CATEGORY_WEIGHTS.breadth),
      interpretation: interpretScore(breadthScore),
    },
    {
      key: "macro",
      label: "Macro",
      weight: CATEGORY_WEIGHTS.macro,
      score: macroScore,
      contribution: round(macroScore * CATEGORY_WEIGHTS.macro),
      interpretation: interpretScore(macroScore),
    },
  ];

  const marketQualityScore = round(
    scoreBreakdown.reduce((total, item) => total + item.contribution, 0),
  );
  const decision = classifyDecision(marketQualityScore, mode);

  return {
    mode,
    decision,
    marketQualityScore,
    executionWindowScore,
    summary: buildSummary(
      decision,
      marketQualityScore,
      executionWindowScore,
      inputs,
    ),
    updatedAt,
    dataStatus,
    statusLabel,
    upstreamError,
    providerDiagnostics,
    regime: inputs.trend.regime,
    alerts,
    panels: {
      volatility: panel(
        "Volatility",
        `VIX ${inputs.volatility.vixLevel.toFixed(1)} | Pctl ${Math.round(inputs.volatility.vixPercentile1y)}%`,
        inputs.volatility.vixSlope5d * -1,
        volatilityScore,
      ),
      trend: panel(
        "Trend",
        `SPY vs 50d ${inputs.trend.spyVs50d.toFixed(1)}% | RSI ${inputs.trend.spyRsi14.toFixed(0)}`,
        inputs.trend.spyVs20d,
        trendScore,
      ),
      breadth: panel(
        "Breadth",
        `${Math.round(inputs.breadth.pctAbove50d)}% > 50d | A/D ${inputs.breadth.adDailyRatio.toFixed(2)}`,
        inputs.breadth.adLineSlope20d,
        breadthScore,
      ),
      momentum: panel(
        "Momentum",
        `Spread ${inputs.momentum.sectorSpread.toFixed(1)}% | HH ${Math.round(inputs.momentum.higherHighPct)}%`,
        inputs.momentum.sectorSpread,
        momentumScore,
      ),
      macro: panel(
        "Macro",
        `TNX ${inputs.macro.tnxLevel.toFixed(2)} | DXY ${inputs.macro.dxyLevel.toFixed(1)}`,
        -(inputs.macro.dxySlope10d + inputs.macro.tnxSlope10d),
        macroScore,
      ),
    },
    scoreBreakdown,
    sectorPerformance,
    ticker,
    formulaNotes: [
      "Market Quality Score = Volatility 25% + Momentum 25% + Trend 20% + Breadth 20% + Macro 10%.",
      "Execution Window Score is shown separately and evaluates breakout retention, post-breakout behavior, pullback demand, and multi-day follow-through.",
      "Day Trading mode uses slightly tighter decision thresholds and leans more heavily on short-term trend alignment.",
    ],
    executionNotes: [
      `Breakout hold rate: ${Math.round(inputs.execution.breakoutHoldRate)}%`,
      `Leaders holding gains: ${Math.round(inputs.execution.leadersHoldingGains)}%`,
      `Pullbacks bought quickly: ${Math.round(inputs.execution.pullbacksBoughtQuickly)}%`,
      `Multi-day follow-through: ${Math.round(inputs.execution.followThroughRate)}%`,
    ],
    raw: inputs,
  };
};
