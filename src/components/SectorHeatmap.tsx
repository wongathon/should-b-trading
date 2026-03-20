import { SectorPerformance } from "../../shared/types";

interface SectorHeatmapProps {
  sectors: SectorPerformance[];
}

export const SectorHeatmap = ({ sectors }: SectorHeatmapProps) => {
  const maxMagnitude = Math.max(
    ...sectors.map((sector) => Math.abs(sector.changePct)),
    1,
  );

  return (
    <section className="panel-shell">
      <div className="panel-header">
        <div>
          <div className="panel-kicker">Leadership Tape</div>
          <h2>Sector Heatmap</h2>
        </div>
      </div>
      <div className="sector-list">
        {sectors
          .slice()
          .sort((left, right) => right.changePct - left.changePct)
          .map((sector) => {
            const width = `${(Math.abs(sector.changePct) / maxMagnitude) * 100}%`;
            return (
              <div key={sector.symbol} className="sector-row">
                <div className="sector-row__label">
                  <span>{sector.symbol}</span>
                  <small>{sector.name}</small>
                </div>
                <div className="sector-row__bar-wrap">
                  <div
                    className={`sector-row__bar sector-row__bar--${sector.tone}`}
                    style={{ width }}
                  />
                </div>
                <div className={sector.changePct >= 0 ? "is-up" : "is-down"}>
                  {sector.changePct >= 0 ? "+" : ""}
                  {sector.changePct.toFixed(2)}%
                </div>
              </div>
            );
          })}
      </div>
    </section>
  );
};
