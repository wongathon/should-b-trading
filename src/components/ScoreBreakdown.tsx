import { DashboardPayload } from "../../shared/types";

interface ScoreBreakdownProps {
  data: DashboardPayload;
}

export const ScoreBreakdown = ({ data }: ScoreBreakdownProps) => (
  <section className="panel-shell">
    <div className="panel-header">
      <div>
        <div className="panel-kicker">Scoring Engine</div>
        <h2>Weighted Breakdown</h2>
      </div>
    </div>
    <div className="breakdown-list">
      {data.scoreBreakdown.map((item) => (
        <div key={item.key} className="breakdown-row">
          <div>
            <strong>{item.label}</strong>
            <div className="muted-text">
              {Math.round(item.weight * 100)}% weight
            </div>
          </div>
          <div className="breakdown-row__bar-wrap">
            <div
              className="breakdown-row__bar"
              style={{ width: `${item.score}%` }}
            />
          </div>
          <div className="breakdown-row__meta">
            <span>{Math.round(item.score)}%</span>
            <small>{item.contribution.toFixed(1)} pts</small>
          </div>
        </div>
      ))}
    </div>
    <div className="formula-notes">
      {data.formulaNotes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  </section>
);
