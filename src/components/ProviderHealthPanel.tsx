import { DashboardPayload } from "../../shared/types";

interface ProviderHealthPanelProps {
  data: DashboardPayload;
}

export const ProviderHealthPanel = ({ data }: ProviderHealthPanelProps) => (
  <section className="provider-health panel-shell">
    <div className="panel-kicker">Provider Health</div>
    <h2>Upstream Feed Status</h2>
    {data.upstreamError ? (
      <p className="provider-health__banner">{data.upstreamError}</p>
    ) : null}
    <div className="provider-health__list">
      {data.providerDiagnostics.map((diagnostic) => (
        <article key={diagnostic.key} className="provider-health__item">
          <div className="provider-health__head">
            <strong>{diagnostic.label}</strong>
            <span
              className={`provider-health__state provider-health__state--${diagnostic.state}`}
            >
              {diagnostic.httpStatus
                ? `${diagnostic.state.toUpperCase()} ${diagnostic.httpStatus}`
                : diagnostic.state.toUpperCase()}
            </span>
          </div>
          <div className="provider-health__summary">{diagnostic.summary}</div>
          {diagnostic.detail ? (
            <div className="provider-health__detail">{diagnostic.detail}</div>
          ) : null}
        </article>
      ))}
      {data.providerDiagnostics.length === 0 ? (
        <article className="provider-health__item">
          <div className="provider-health__head">
            <strong>Provider Diagnostics</strong>
            <span className="provider-health__state provider-health__state--degraded">
              DEGRADED
            </span>
          </div>
          <div className="provider-health__summary">
            This response did not include provider diagnostics.
          </div>
          <div className="provider-health__detail">
            Refresh against the latest server build to see explicit upstream
            feed status.
          </div>
        </article>
      ) : null}
    </div>
  </section>
);
