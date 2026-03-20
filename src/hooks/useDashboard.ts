import { useEffect, useMemo, useRef, useState } from "react";
import { DashboardPayload, TradingMode } from "../../shared/types";

const REFRESH_MS = 45_000;

const normalizeDashboardPayload = (
  payload: DashboardPayload,
): DashboardPayload => ({
  ...payload,
  alerts: Array.isArray(payload.alerts) ? payload.alerts : [],
  scoreBreakdown: Array.isArray(payload.scoreBreakdown)
    ? payload.scoreBreakdown
    : [],
  sectorPerformance: Array.isArray(payload.sectorPerformance)
    ? payload.sectorPerformance
    : [],
  ticker: Array.isArray(payload.ticker) ? payload.ticker : [],
  formulaNotes: Array.isArray(payload.formulaNotes) ? payload.formulaNotes : [],
  executionNotes: Array.isArray(payload.executionNotes)
    ? payload.executionNotes
    : [],
  providerDiagnostics: Array.isArray(payload.providerDiagnostics)
    ? payload.providerDiagnostics
    : [],
});

export const useDashboard = (mode: TradingMode) => {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestCounter = useRef(0);

  const load = async (reason: "initial" | "refresh" = "refresh") => {
    const requestId = ++requestCounter.current;
    if (reason === "initial") {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }

    try {
      const response = await fetch(`/api/dashboard?mode=${mode}`);
      if (!response.ok) {
        throw new Error(`Dashboard request failed with ${response.status}`);
      }

      const payload = normalizeDashboardPayload(
        (await response.json()) as DashboardPayload,
      );
      if (requestId === requestCounter.current) {
        setData(payload);
        setError(null);
      }
    } catch (loadError) {
      if (requestId === requestCounter.current) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load dashboard",
        );
      }
    } finally {
      if (requestId === requestCounter.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    load("initial");
    const intervalId = globalThis.setInterval(() => {
      void load("refresh");
    }, REFRESH_MS);

    return () => globalThis.clearInterval(intervalId);
  }, [mode]);

  const lastUpdatedLabel = useMemo(() => {
    if (!data) return "waiting for first snapshot";
    const updatedAt = new Date(data.updatedAt).getTime();
    const seconds = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
    return `updated ${seconds}s ago`;
  }, [data, isRefreshing]);

  return {
    data,
    isLoading,
    isRefreshing,
    error,
    lastUpdatedLabel,
    refresh: () => load("refresh"),
  };
};
