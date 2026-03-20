import { DashboardPayload } from "../../shared/types";

interface HeroDecisionProps {
  data: DashboardPayload;
}

const decisionClass: Record<DashboardPayload["decision"], string> = {
  YES: "hero-card__decision--yes",
  CAUTION: "hero-card__decision--caution",
  NO: "hero-card__decision--no",
};

export const HeroDecision = ({ data }: HeroDecisionProps) => {
  const circumference = 2 * Math.PI * 54;
  const dashOffset =
    circumference - (data.marketQualityScore / 100) * circumference;

  return (
    <section className="hero-card panel-shell">
      <div>
        <div className="panel-kicker">Primary Signal</div>
        <h1 className={`hero-card__decision ${decisionClass[data.decision]}`}>
          {data.decision}
        </h1>
        <p className="hero-card__subtext">Should I Trade?</p>
        <p className="hero-card__summary">{data.summary}</p>
      </div>
      <div className="hero-card__score-ring">
        <svg viewBox="0 0 140 140" className="score-ring">
          <circle className="score-ring__track" cx="70" cy="70" r="54" />
          <circle
            className="score-ring__progress"
            cx="70"
            cy="70"
            r="54"
            style={{
              strokeDasharray: circumference,
              strokeDashoffset: dashOffset,
            }}
          />
        </svg>
        <div className="score-ring__label">
          <strong>{Math.round(data.marketQualityScore)}%</strong>
          <span>Market Quality Score</span>
        </div>
      </div>
    </section>
  );
};
