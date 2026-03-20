import { DashboardPanel } from "../../shared/types";

interface MetricPanelProps {
  panel: DashboardPanel;
}

const arrows = {
  up: "↑",
  down: "↓",
  flat: "→",
};

export const MetricPanel = ({ panel }: MetricPanelProps) => (
  <article className={`metric-panel panel-shell tone-${panel.tone}`}>
    <div className="metric-panel__head">
      <span className="panel-kicker">{panel.label}</span>
      <span className="metric-panel__score">{Math.round(panel.score)}%</span>
    </div>
    <div className="metric-panel__value">{panel.value}</div>
    <div className="metric-panel__foot">
      <span className="metric-panel__direction">{arrows[panel.direction]}</span>
      <span>{panel.interpretation}</span>
    </div>
  </article>
);
