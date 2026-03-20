import { DashboardPayload, TradingMode } from "../../shared/types";

interface TopBarProps {
  data: DashboardPayload | null;
  mode: TradingMode;
  onModeChange: (mode: TradingMode) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  lastUpdatedLabel: string;
}

const formatSigned = (value: number) =>
  `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;

export const TopBar = ({
  data,
  mode,
  onModeChange,
  onRefresh,
  isRefreshing,
  lastUpdatedLabel,
}: TopBarProps) => (
  <header className="topbar panel-shell">
    <div className="topbar__left">
      <div
        className={`status-pill ${isRefreshing ? "status-pill--refreshing" : "status-pill--live"}`}
      >
        {isRefreshing ? "UPDATING" : "LIVE"}
      </div>
      <div className="timestamp">{lastUpdatedLabel}</div>
      {data ? <div className="timestamp">{data.statusLabel}</div> : null}
    </div>
    <div className="ticker-wrap" aria-label="market ticker">
      <div className="ticker-track">
        {(data?.ticker ?? []).concat(data?.ticker ?? []).map((item, index) => (
          <div className="ticker-item" key={`${item.symbol}-${index}`}>
            <span className="ticker-item__symbol">{item.symbol}</span>
            <span>{item.price.toFixed(item.price >= 100 ? 1 : 2)}</span>
            <span className={item.changePct >= 0 ? "is-up" : "is-down"}>
              {formatSigned(item.changePct)}
            </span>
          </div>
        ))}
      </div>
    </div>
    <div className="topbar__right">
      <div className="mode-toggle">
        <button
          className={mode === "swing" ? "is-active" : ""}
          onClick={() => onModeChange("swing")}
        >
          Swing Trading
        </button>
        <button
          className={mode === "day" ? "is-active" : ""}
          onClick={() => onModeChange("day")}
        >
          Day Trading
        </button>
      </div>
      <button
        className="refresh-button"
        onClick={onRefresh}
        disabled={isRefreshing}
      >
        Refresh
      </button>
    </div>
  </header>
);
