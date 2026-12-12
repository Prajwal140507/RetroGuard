import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getConfiguredDeviceId,
  getStoredOperatorSession,
  retroApi,
  setApiLogObserver,
  setConfiguredDeviceId,
  setStoredOperatorSession,
} from "../services/api";
import type {
  AiInsightsResponse,
  AlertFrequency,
  AlertItem,
  ApiCommLogEntry,
  AppSettings,
  BackendHealth,
  DeviceStatusResponse,
  EnergySummary,
  HealthAnalysis,
  HistoryResponse,
  LatestTelemetryResponse,
  SimulatorCommand,
  SimulatorState,
  TimeRange,
} from "../types/retroguard";

const CACHE_STORAGE_KEY = "retroguard_cached_snapshot_v1";

export interface RetroGuardStore {
  deviceId: string;
  setDeviceId: (id: string) => void;
  sourceFilter: "all" | "simulator" | "hardware";
  setSourceFilter: (src: "all" | "simulator" | "hardware") => void;
  historyRange: TimeRange;
  setHistoryRange: (range: TimeRange) => void;

  browserOnline: boolean;
  backendConnected: boolean;
  isInitialLoading: boolean;
  isSyncing: boolean;
  isCachedFallback: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;

  backendHealth: BackendHealth | null;
  latest: LatestTelemetryResponse | null;
  deviceStatus: DeviceStatusResponse | null;
  history: HistoryResponse | null;
  healthAnalysis: HealthAnalysis | null;
  aiInsights: AiInsightsResponse | null;
  energy: EnergySummary | null;
  alerts: AlertItem[];
  alertFrequency: AlertFrequency | null;
  unackActiveAlerts: number;
  settings: AppSettings | null;
  simulatorState: SimulatorState | null;
  supportedScenarios: string[];
  simulatorCommands: SimulatorCommand[];
  commLogs: ApiCommLogEntry[];

  browserAlertsEnabled: boolean;
  requestBrowserNotifications: () => Promise<string>;

  operatorAuthenticated: boolean;
  operatorUsername: string | null;
  sessionExpiredNotice: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  loginOperator: (username: string, password: string) => Promise<void>;
  logoutOperator: () => void;
  runProtectedAction: (fn: () => Promise<void>) => Promise<boolean>;

  refreshNow: () => Promise<void>;
}

export function useRetroGuardData(): RetroGuardStore {
  const [deviceId, setDeviceIdState] = useState<string>(() => getConfiguredDeviceId());
  const [sourceFilter, setSourceFilter] = useState<"all" | "simulator" | "hardware">("all");
  const [historyRange, setHistoryRange] = useState<TimeRange>("recent");

  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [backendConnected, setBackendConnected] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isCachedFallback, setIsCachedFallback] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [backendHealth, setBackendHealth] = useState<BackendHealth | null>(null);
  const [latest, setLatest] = useState<LatestTelemetryResponse | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusResponse | null>(null);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [healthAnalysis, setHealthAnalysis] = useState<HealthAnalysis | null>(null);
  const [aiInsights, setAiInsights] = useState<AiInsightsResponse | null>(null);
  const [energy, setEnergy] = useState<EnergySummary | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [alertFrequency, setAlertFrequency] = useState<AlertFrequency | null>(null);
  const [unackActiveAlerts, setUnackActiveAlerts] = useState(0);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [simulatorState, setSimulatorState] = useState<SimulatorState | null>(null);
  const [supportedScenarios, setSupportedScenarios] = useState<string[]>([]);
  const [simulatorCommands, setSimulatorCommands] = useState<SimulatorCommand[]>([]);
  const [commLogs, setCommLogs] = useState<ApiCommLogEntry[]>([]);

  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(
    typeof Notification !== "undefined" && Notification.permission === "granted"
  );
  const seenActiveAlertIdsRef = useRef<Set<number>>(new Set());

  const initialSession = getStoredOperatorSession();
  const [operatorAuthenticated, setOperatorAuthenticated] = useState<boolean>(Boolean(initialSession.token));
  const [operatorUsername, setOperatorUsername] = useState<string | null>(initialSession.username);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pendingActionRef = useRef<(() => Promise<void>) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setApiLogObserver((entry) => {
      setCommLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          ...entry,
        },
        ...prev.slice(0, 39),
      ]);
    });
    return () => setApiLogObserver(null);
  }, []);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const setDeviceId = useCallback((nextId: string) => {
    setConfiguredDeviceId(nextId);
    setDeviceIdState(nextId);
  }, []);

  const requestBrowserNotifications = useCallback(async (): Promise<string> => {
    if (typeof Notification === "undefined") return "unsupported";
    const perm = await Notification.requestPermission();
    setBrowserAlertsEnabled(perm === "granted");
    return perm;
  }, []);

  const refreshNow = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    setIsSyncing(true);
    try {
      const [
        healthRes,
        latestRes,
        statusRes,
        historyRes,
        healthAnalysisRes,
        aiRes,
        energyRes,
        alertsRes,
        settingsRes,
        simStateRes,
        simCmdsRes,
      ] = await Promise.all([
        retroApi.getHealth(signal),
        retroApi.getLatest(deviceId, sourceFilter, signal),
        retroApi.getDeviceStatus(deviceId, signal),
        retroApi.getHistory(deviceId, { range: historyRange, source: sourceFilter, limit: 160 }, signal),
        retroApi.getDeviceHealth(deviceId, sourceFilter, 20, signal),
        retroApi.getAiInsights(deviceId, sourceFilter, 40, signal),
        retroApi.getDeviceEnergy(deviceId, sourceFilter, undefined, undefined, signal),
        retroApi.getAlerts(deviceId, "all", signal),
        retroApi.getSettings(deviceId, signal),
        retroApi.getSimulatorState(deviceId, signal),
        retroApi.getSimulatorCommands(deviceId, signal),
      ]);

      if (signal.aborted) return;

      setBackendConnected(true);
      setIsCachedFallback(false);
      setLastError(null);
      setLastSyncedAt(new Date().toISOString());

      setBackendHealth(healthRes);
      setLatest(latestRes);
      setDeviceStatus(statusRes);
      setHistory(historyRes);
      setHealthAnalysis(healthAnalysisRes);
      setAiInsights(aiRes);
      setEnergy(energyRes);
      setAlerts(alertsRes.alerts);
      setAlertFrequency(alertsRes.frequency ?? null);
      setUnackActiveAlerts(alertsRes.unacknowledged_active_count);
      setSettings(settingsRes);
      setSimulatorState(simStateRes.simulator);
      setSupportedScenarios(simStateRes.supported_scenarios);
      setSimulatorCommands(simCmdsRes.commands);

      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted" &&
        settingsRes.notifications_enabled
      ) {
        for (const a of alertsRes.alerts) {
          if (a.status === "active" && !a.acknowledged && !seenActiveAlertIdsRef.current.has(a.id)) {
            seenActiveAlertIdsRef.current.add(a.id);
            try {
              new Notification(`RetroGuard: ${a.title}`, { body: a.description });
            } catch {
              // Ignore browser Notification constructor restrictions
            }
          }
        }
      }

      try {
        localStorage.setItem(
          CACHE_STORAGE_KEY,
          JSON.stringify({
            cachedAt: new Date().toISOString(),
            latest: latestRes,
            deviceStatus: statusRes,
            history: historyRes,
            healthAnalysis: healthAnalysisRes,
            aiInsights: aiRes,
            energy: energyRes,
            alerts: alertsRes.alerts,
            settings: settingsRes,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        setBackendConnected(true);
        setStoredOperatorSession(null, null);
        setOperatorAuthenticated(false);
        setOperatorUsername(null);
        setLastError("Operator sign-in required to view telemetry on this server.");
        setAuthModalOpen(true);
        return;
      }
      setBackendConnected(false);
      setLastError(err instanceof Error ? err.message : "Backend API unreachable");
      try {
        const raw = localStorage.getItem(CACHE_STORAGE_KEY);
        if (raw) {
          const cached = JSON.parse(raw);
          setIsCachedFallback(true);
          if (!latest && cached.latest) setLatest(cached.latest);
          if (!deviceStatus && cached.deviceStatus) setDeviceStatus(cached.deviceStatus);
          if (!history && cached.history) setHistory(cached.history);
          if (!healthAnalysis && cached.healthAnalysis) setHealthAnalysis(cached.healthAnalysis);
          if (!aiInsights && cached.aiInsights) setAiInsights(cached.aiInsights);
          if (!energy && cached.energy) setEnergy(cached.energy);
          if (alerts.length === 0 && cached.alerts) setAlerts(cached.alerts);
          if (!settings && cached.settings) setSettings(cached.settings);
        }
      } catch {
        // Ignore corrupt cache
      }
    } finally {
      inFlightRef.current = false;
      setIsInitialLoading(false);
      setIsSyncing(false);
    }
  }, [deviceId, sourceFilter, historyRange]);

  useEffect(() => {
    refreshNow();
    const intervalMs = settings?.data_refresh_interval_ms ?? 2000;
    const timer = window.setInterval(refreshNow, Math.max(1000, intervalMs));
    return () => {
      window.clearInterval(timer);
      abortRef.current?.abort();
    };
  }, [refreshNow, settings?.data_refresh_interval_ms]);

  useEffect(() => {
    retroApi
      .checkSession()
      .then((res) => {
        if (res.authenticated) {
          setOperatorAuthenticated(true);
          setOperatorUsername(res.operator);
          setSessionExpiredNotice(false);
        } else {
          if (getStoredOperatorSession().token) {
            setSessionExpiredNotice(true);
          }
          setStoredOperatorSession(null, null);
          setOperatorAuthenticated(false);
          setOperatorUsername(null);
        }
      })
      .catch(() => undefined);
  }, []);

  const loginOperator = useCallback(
    async (username: string, password: string) => {
      const res = await retroApi.loginOperator(username, password);
      setStoredOperatorSession(res.access_token, res.user.username);
      setOperatorAuthenticated(true);
      setOperatorUsername(res.user.username);
      setSessionExpiredNotice(false);
      setAuthModalOpen(false);
      if (pendingActionRef.current) {
        const fn = pendingActionRef.current;
        pendingActionRef.current = null;
        await fn();
        await refreshNow();
      }
    },
    [refreshNow]
  );

  const logoutOperator = useCallback(() => {
    setStoredOperatorSession(null, null);
    setOperatorAuthenticated(false);
    setOperatorUsername(null);
    setSessionExpiredNotice(false);
  }, []);

  const runProtectedAction = useCallback(
    async (fn: () => Promise<void>): Promise<boolean> => {
      if (!operatorAuthenticated) {
        pendingActionRef.current = fn;
        setAuthModalOpen(true);
        return false;
      }
      try {
        await fn();
        await refreshNow();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setStoredOperatorSession(null, null);
          setOperatorAuthenticated(false);
          setOperatorUsername(null);
          setSessionExpiredNotice(true);
          pendingActionRef.current = fn;
          setAuthModalOpen(true);
          return false;
        }
        throw err;
      }
    },
    [operatorAuthenticated, refreshNow]
  );

  return {
    deviceId,
    setDeviceId,
    sourceFilter,
    setSourceFilter,
    historyRange,
    setHistoryRange,
    browserOnline,
    backendConnected,
    isInitialLoading,
    isSyncing,
    isCachedFallback,
    lastError,
    lastSyncedAt,
    backendHealth,
    latest,
    deviceStatus,
    history,
    healthAnalysis,
    aiInsights,
    energy,
    alerts,
    alertFrequency,
    unackActiveAlerts,
    settings,
    simulatorState,
    supportedScenarios,
    simulatorCommands,
    commLogs,
    browserAlertsEnabled,
    requestBrowserNotifications,
    operatorAuthenticated,
    operatorUsername,
    sessionExpiredNotice,
    authModalOpen,
    setAuthModalOpen,
    loginOperator,
    logoutOperator,
    runProtectedAction,
    refreshNow,
  };
}
