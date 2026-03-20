import { useState } from "react";
import { HeroDecision } from "./components/HeroDecision";
import { MetricPanel } from "./components/MetricPanel";
import { ProviderHealthPanel } from "./components/ProviderHealthPanel";
import { ScoreBreakdown } from "./components/ScoreBreakdown";
import { SectorHeatmap } from "./components/SectorHeatmap";
import { TopBar } from "./components/TopBar";
import { useDashboard } from "./hooks/useDashboard";
import { TradingMode } from "../shared/types";

const App = () => {
  const [mode, setMode] = useState<TradingMode>("swing");
  const { data, isLoading, isRefreshing, error, lastUpdatedLabel, refresh } =
    useDashboard(mode);

  const panels = data ? Object.values(data.panels) : [];
  const alertMessage = data?.alerts[0];

  return (
    <div className="app-shell">
      <div className="background-grid" />
      <TopBar
        data={data}
        mode={mode}
        onModeChange={setMode}
        onRefresh={refresh}
        isRefreshing={isRefreshing}
        lastUpdatedLabel={lastUpdatedLabel}
      />

      {alertMessage ? (
        <section className="alert-banner panel-shell">
          <span className="panel-kicker">Macro Alert</span>
          <strong>{alertMessage}</strong>
        </section>
      ) : null}

      {error ? (
        <section className="panel-shell error-panel">
          <span className="panel-kicker">Feed Status</span>
          <strong>{error}</strong>
          <p>
            Retrying on the next cycle. Manual refresh is available immediately.
          </p>
        </section>
      ) : null}

      {isLoading || !data ? (
        <main className="loading-grid">
          <div className="skeleton hero-skeleton" />
          <div className="skeleton metric-skeleton" />
          <div className="skeleton metric-skeleton" />
          <div className="skeleton metric-skeleton" />
          <div className="skeleton metric-skeleton" />
          <div className="skeleton metric-skeleton" />
          <div className="skeleton wide-skeleton" />
          <div className="skeleton wide-skeleton" />
        </main>
      ) : (
        <main className="dashboard-grid">
          <HeroDecision data={data} />

          <section className="execution-card panel-shell">
            <div className="panel-kicker">Critical Layer</div>
            <h2>Execution Window Score</h2>
            <div className="execution-card__score">
              {Math.round(data.executionWindowScore)}%
            </div>
            <div className="execution-list">
              {data.executionNotes.map((note) => (
                <div key={note} className="execution-list__item">
                  {note}
                </div>
              ))}
            </div>
          </section>

          <section className="panel-grid">
            {panels.map((panel) => (
              <MetricPanel key={panel.label} panel={panel} />
            ))}
          </section>

          <SectorHeatmap sectors={data.sectorPerformance} />
          <ScoreBreakdown data={data} />
          <ProviderHealthPanel data={data} />

          <section className="analysis-card panel-shell">
            <div className="panel-kicker">Terminal Analysis</div>
            <h2>Risk Manager Summary</h2>
            <p>{data.summary}</p>
            <div className="analysis-card__meta">
              <div>
                <span className="muted-text">Regime</span>
                <strong>{data.regime}</strong>
              </div>
              <div>
                <span className="muted-text">Decision</span>
                <strong>{data.decision}</strong>
              </div>
              <div>
                <span className="muted-text">Data Mode</span>
                <strong>{data.dataStatus}</strong>
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  );
};

export default App;
