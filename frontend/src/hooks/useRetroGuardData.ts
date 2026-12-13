import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  DEFAULT_DEMO_DEVICE_ID,
  DEFAULT_HARDWARE_DEVICE_ID,
  getConfiguredDeviceId,
  getConfiguredSourceMode,
  getStoredOperatorSession,
  inferOperatingMode,
  retroApi,
  setApiLogObserver,
  setConfiguredDeviceId,
  setConfiguredSourceMode,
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
  HardwareDryRunUiState,
  HardwareRelayCommand,
  HealthAnalysis,
  HistoryResponse,
  LatestTelemetryResponse,
  LiveSnapshotResponse,
  RelayCommandState,
  SimulatorCommand,
  SimulatorState,
  TimeRange,
} from "../types/retroguard";

const CACHE_STORAGE_KEY = "retroguard_cached_snapshot_v1";

export interface RetroGuardStore {
  deviceId: string;
  setDeviceId: (id: string) => void;
  operatingMode: "simulator" | "hardware";
  switchOperatingMode: (mode: "simulator" | "hardware", targetDeviceId?: string) => void;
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
  applySettingsSnapshot: (next: AppSettings) => void;
  simulatorState: SimulatorState | null;
  supportedScenarios: string[];
  simulatorCommands: SimulatorCommand[];
  hardwareRelayCommands: HardwareRelayCommand[];
  latestHardwareRelayCommand: HardwareRelayCommand | null;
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

  relayCommandState: RelayCommandState;
  setSimulatorRelay: (target: "ON" | "OFF") => Promise<boolean>;
  hardwareDryRunState: HardwareDryRunUiState;
  sendHardwareDryRunRelay: (target: "ON" | "OFF") => Promise<boolean>;
  sendHardwarePhysicalRelay: (target: "ON" | "OFF", emergencyStop?: boolean) => Promise<boolean>;

  refreshNow: () => Promise<void>;
}

export function useRetroGuardData(): RetroGuardStore {
  const [deviceId, setDeviceIdState] = useState<string>(() => getConfiguredDeviceId());
  const [operatingMode, setOperatingMode] = useState<"simulator" | "hardware">(() =>
    getConfiguredSourceMode(getConfiguredDeviceId())
  );
  const [sourceFilter, setSourceFilter] = useState<"all" | "simulator" | "hardware">(() =>
    getConfiguredSourceMode(getConfiguredDeviceId())
  );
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
  const [hardwareRelayCommands, setHardwareRelayCommands] = useState<HardwareRelayCommand[]>([]);
  const [latestHardwareRelayCommand, setLatestHardwareRelayCommand] = useState<HardwareRelayCommand | null>(null);
  const [commLogs, setCommLogs] = useState<ApiCommLogEntry[]>([]);

  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(
    typeof Notification !== "undefined" && Notification.permission === "granted"
  );
  const seenActiveAlertIdsRef = useRef<Set<number>>(new Set());

  const initialSession = getStoredOperatorSession();
  const [operatorAuthenticated, setOperatorAuthenticated] = useState<boolean>(Boolean(initialSession.token));
  const authRef = useRef<boolean>(Boolean(initialSession.token));
  const [operatorUsername, setOperatorUsername] = useState<string | null>(initialSession.username);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pendingActionRef = useRef<(() => Promise<void>) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const liveInFlightRef = useRef(false);
  const relayInFlightRef = useRef(false);
  const hwDryRunInFlightRef = useRef(false);
  const lastSampleIdRef = useRef<string | null>(null);
  const lastAnalyticsFetchMsRef = useRef<number>(0);

  const [relayCommandState, setRelayCommandState] = useState<RelayCommandState>({
    status: "idle",
    targetRelay: null,
    confirmedRelay: "UNKNOWN",
    tone: null,
    message: null,
    lastLatencyMs: null,
  });

  const [hardwareDryRunState, setHardwareDryRunState] = useState<HardwareDryRunUiState>({
    status: "idle",
    targetState: null,
    tone: null,
    message: null,
    lastLatencyMs: null,
  });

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
    const cleaned = nextId.trim();
    if (!cleaned) return;
    const inferred = inferOperatingMode(cleaned);
    setConfiguredDeviceId(cleaned);
    setConfiguredSourceMode(inferred);
    setDeviceIdState(cleaned);
    setOperatingMode(inferred);
    setSourceFilter(inferred);
    setLatest(null);
    setDeviceStatus(null);
    setHistory(null);
    setHealthAnalysis(null);
    setAiInsights(null);
    setEnergy(null);
    setAlerts([]);
    setUnackActiveAlerts(0);
    setSettings(null);
    setSimulatorState(null);
    setSimulatorCommands([]);
    setHardwareRelayCommands([]);
    setLatestHardwareRelayCommand(null);
    lastSampleIdRef.current = null;
    lastAnalyticsFetchMsRef.current = 0;
    setRelayCommandState({
      status: "idle",
      targetRelay: null,
      confirmedRelay: "UNKNOWN",
      tone: null,
      message: null,
      lastLatencyMs: null,
    });
    setHardwareDryRunState({
      status: "idle",
      targetState: null,
      tone: null,
      message: null,
      lastLatencyMs: null,
    });
    seenActiveAlertIdsRef.current.clear();
  }, []);

  const switchOperatingMode = useCallback(
    (mode: "simulator" | "hardware", targetDeviceId?: string) => {
      const nextDeviceId =
        targetDeviceId?.trim() || (mode === "hardware" ? DEFAULT_HARDWARE_DEVICE_ID : DEFAULT_DEMO_DEVICE_ID);
      setConfiguredDeviceId(nextDeviceId);
      setConfiguredSourceMode(mode);
      setDeviceIdState(nextDeviceId);
      setOperatingMode(mode);
      setSourceFilter(mode);
      setLatest(null);
      setDeviceStatus(null);
      setHistory(null);
      setHealthAnalysis(null);
      setAiInsights(null);
      setEnergy(null);
      setAlerts([]);
      setUnackActiveAlerts(0);
      setSettings(null);
      setSimulatorState(null);
      setSimulatorCommands([]);
      setHardwareRelayCommands([]);
      setLatestHardwareRelayCommand(null);
      lastSampleIdRef.current = null;
      lastAnalyticsFetchMsRef.current = 0;
      setRelayCommandState({
        status: "idle",
        targetRelay: null,
        confirmedRelay: "UNKNOWN",
        tone: null,
        message: null,
        lastLatencyMs: null,
      });
      setHardwareDryRunState({
        status: "idle",
        targetState: null,
        tone: null,
        message: null,
        lastLatencyMs: null,
      });
      seenActiveAlertIdsRef.current.clear();
    },
    []
  );

  const requestBrowserNotifications = useCallback(async (): Promise<string> => {
    if (typeof Notification === "undefined") return "unsupported";
    const perm = await Notification.requestPermission();
    setBrowserAlertsEnabled(perm === "granted");
    return perm;
  }, []);

  const applyLiveSnapshot = useCallback((snap: LiveSnapshotResponse) => {
    setBackendConnected(true);
    setIsCachedFallback(false);
    setLastError(null);
    setLastSyncedAt(new Date().toISOString());

    setLatest(snap.latest);
    setDeviceStatus((prev) => ({
      device: snap.device,
      is_online: snap.is_online,
      seconds_since_last_seen: snap.seconds_since_last_seen,
      offline_timeout_seconds: snap.offline_timeout_seconds,
      physical_relay_control_enabled: snap.physical_relay_control_enabled,
      status_history: prev?.status_history ?? [],
    }));
    setBackendHealth((prev) =>
      prev ? { ...prev, physical_relay_control_enabled: snap.physical_relay_control_enabled } : prev
    );
    if (snap.simulator !== undefined) {
      setSimulatorState(snap.simulator);
    }
    if (snap.hardware_relay_command !== undefined) {
      setLatestHardwareRelayCommand(snap.hardware_relay_command);
    }
    setUnackActiveAlerts(snap.unacknowledged_active_count);
    const confirmed = snap.device.last_relay_status ?? "UNKNOWN";
    setRelayCommandState((prev) =>
      prev.status === "idle" ? { ...prev, confirmedRelay: confirmed } : prev
    );
    return snap.latest?.reading?.sample_id ?? null;
  }, []);

  const refreshAnalytics = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    try {
      const effectiveSource = sourceFilter === "all" ? operatingMode : sourceFilter;
      const isSimMode = operatingMode === "simulator";

      const [
        healthRes,
        statusRes,
        historyRes,
        healthAnalysisRes,
        aiRes,
        energyRes,
        alertsRes,
        settingsRes,
        simStateRes,
        simCmdsRes,
        hwCmdsRes,
      ] = await Promise.all([
        retroApi.getHealth(signal),
        retroApi.getDeviceStatus(deviceId, signal),
        retroApi.getHistory(deviceId, { range: historyRange, source: effectiveSource, limit: 160 }, signal),
        retroApi.getDeviceHealth(deviceId, effectiveSource, 20, signal),
        retroApi.getAiInsights(deviceId, effectiveSource, 40, signal),
        retroApi.getDeviceEnergy(deviceId, effectiveSource, undefined, undefined, signal),
        retroApi.getAlerts(deviceId, "all", effectiveSource, signal),
        retroApi.getSettings(deviceId, signal),
        isSimMode
          ? retroApi.getSimulatorState(deviceId, signal)
          : Promise.resolve({ simulator: null as SimulatorState | null, supported_scenarios: [] as string[] }),
        isSimMode
          ? retroApi.getSimulatorCommands(deviceId, signal)
          : Promise.resolve({ commands: [] as SimulatorCommand[], count: 0 }),
        !isSimMode
          ? retroApi.getHardwareRelayCommands(deviceId, 20, signal).catch(() => ({
              latest_command: null as HardwareRelayCommand | null,
              commands: [] as HardwareRelayCommand[],
            }))
          : Promise.resolve({
              latest_command: null as HardwareRelayCommand | null,
              commands: [] as HardwareRelayCommand[],
            }),
      ]);

      if (signal.aborted) return;

      lastAnalyticsFetchMsRef.current = Date.now();
      setBackendHealth(healthRes);
      setDeviceStatus(statusRes);
      setHistory(historyRes);
      setHealthAnalysis(healthAnalysisRes);
      setAiInsights(aiRes);
      setEnergy(energyRes);
      setAlerts(alertsRes.alerts);
      setAlertFrequency(alertsRes.frequency ?? null);
      setUnackActiveAlerts(alertsRes.unacknowledged_active_count);
      setSettings(settingsRes);
      if (isSimMode) {
        setSimulatorState(simStateRes.simulator);
        setSupportedScenarios(simStateRes.supported_scenarios);
        setSimulatorCommands(simCmdsRes.commands);
        setHardwareRelayCommands([]);
        setLatestHardwareRelayCommand(null);
      } else {
        setSimulatorState(null);
        setSupportedScenarios([]);
        setSimulatorCommands([]);
        setHardwareRelayCommands(hwCmdsRes.commands);
        setLatestHardwareRelayCommand(hwCmdsRes.latest_command);
      }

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
          `${CACHE_STORAGE_KEY}_${deviceId}_${effectiveSource}`,
          JSON.stringify({
            cachedAt: new Date().toISOString(),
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
        authRef.current = false;
        setBackendConnected(true);
        setStoredOperatorSession(null, null);
        setOperatorAuthenticated(false);
        setOperatorUsername(null);
        setLastError("Operator sign-in required to view telemetry on this server.");
        setAuthModalOpen(true);
        return;
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [deviceId, operatingMode, sourceFilter, historyRange]);

  const syncLiveSnapshot = useCallback(
    async (forceAnalytics = false) => {
      if (liveInFlightRef.current) return;
      liveInFlightRef.current = true;
      liveAbortRef.current?.abort();
      const controller = new AbortController();
      liveAbortRef.current = controller;
      const { signal } = controller;

      setIsSyncing(true);
      try {
        const effectiveSource = sourceFilter === "all" ? operatingMode : sourceFilter;
        const snap = await retroApi.getLiveSnapshot(deviceId, effectiveSource, signal);
        if (signal.aborted) return;

        const nextSampleId = applyLiveSnapshot(snap);
        const sampleAdvanced = Boolean(nextSampleId && nextSampleId !== lastSampleIdRef.current);
        if (nextSampleId) {
          lastSampleIdRef.current = nextSampleId;
        }

        const analyticsAgeMs = Date.now() - lastAnalyticsFetchMsRef.current;
        if (forceAnalytics || sampleAdvanced || analyticsAgeMs >= 10000) {
          void refreshAnalytics();
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          authRef.current = false;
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
          const effectiveSource = sourceFilter === "all" ? operatingMode : sourceFilter;
          const raw = localStorage.getItem(`${CACHE_STORAGE_KEY}_${deviceId}_${effectiveSource}`);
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
        liveInFlightRef.current = false;
        setIsInitialLoading(false);
        setIsSyncing(false);
      }
    },
    [deviceId, operatingMode, sourceFilter, applyLiveSnapshot, refreshAnalytics]
  );

  const refreshNow = useCallback(async () => {
    await Promise.all([syncLiveSnapshot(false), refreshAnalytics()]);
  }, [syncLiveSnapshot, refreshAnalytics]);

  useEffect(() => {
    void syncLiveSnapshot(true);
    const intervalMs = Math.max(1500, settings?.data_refresh_interval_ms ?? 2500);
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      void syncLiveSnapshot(false);
    }, intervalMs);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncLiveSnapshot(false);
      }
    };
    const onWindowFocus = () => {
      void syncLiveSnapshot(false);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
      liveAbortRef.current?.abort();
      abortRef.current?.abort();
    };
  }, [syncLiveSnapshot, settings?.data_refresh_interval_ms]);

  useEffect(() => {
    retroApi
      .checkSession()
      .then((res) => {
        if (res.authenticated) {
          authRef.current = true;
          setOperatorAuthenticated(true);
          setOperatorUsername(res.operator);
          setSessionExpiredNotice(false);
        } else {
          if (getStoredOperatorSession().token) {
            setSessionExpiredNotice(true);
          }
          authRef.current = false;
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
      authRef.current = true;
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
      } else {
        void refreshNow();
      }
    },
    [refreshNow]
  );

  const logoutOperator = useCallback(() => {
    authRef.current = false;
    setStoredOperatorSession(null, null);
    setOperatorAuthenticated(false);
    setOperatorUsername(null);
    setSessionExpiredNotice(false);
  }, []);

  const runProtectedAction = useCallback(
    async (fn: () => Promise<void>): Promise<boolean> => {
      if (!authRef.current) {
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
          authRef.current = false;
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
    [refreshNow]
  );

  const setSimulatorRelay = useCallback(
    async (target: "ON" | "OFF"): Promise<boolean> => {
      if (operatingMode === "hardware") {
        setRelayCommandState((prev) => ({
          ...prev,
          status: "error",
          targetRelay: null,
          tone: "error",
          message: "Simulator ON/OFF controls are locked in Hardware Mode and cannot switch physical relays.",
        }));
        return false;
      }

      if (relayInFlightRef.current) {
        return false;
      }

      if (!authRef.current) {
        pendingActionRef.current = async () => {
          await setSimulatorRelay(target);
        };
        setAuthModalOpen(true);
        return false;
      }

      const prevConfirmed =
        latest?.reading?.relay_status ?? deviceStatus?.device?.last_relay_status ?? simulatorState?.relay_status ?? "UNKNOWN";
      const startedAt = performance.now();
      relayInFlightRef.current = true;

      // Immediate (<16ms) visual feedback without falsely showing confirmed motor state
      setRelayCommandState({
        status: "sending",
        targetRelay: target,
        confirmedRelay: prevConfirmed,
        tone: "info",
        message: target === "ON" ? "Starting..." : "Stopping...",
        lastLatencyMs: null,
      });

      try {
        const res = await retroApi.controlSimulator(deviceId, { relay_status: target });
        if (res.simulator) {
          setSimulatorState(res.simulator);
        }
        const cmd = res.command;
        if (cmd) {
          setSimulatorCommands((prev) => [cmd, ...prev.filter((c) => c.id !== cmd.id)].slice(0, 40));
        }

        const backendLatencyMs = Math.round(performance.now() - startedAt);
        setRelayCommandState({
          status: "awaiting_simulator",
          targetRelay: target,
          confirmedRelay: prevConfirmed,
          tone: "info",
          message: `Backend accepted (${backendLatencyMs} ms). Awaiting Virtual Arduino confirmation...`,
          lastLatencyMs: backendLatencyMs,
        });

        // Fast targeted live-snapshot acknowledgement loop (avoids 11-endpoint storm)
        const effectiveSource = sourceFilter === "all" ? operatingMode : sourceFilter;
        let lastSnap: LiveSnapshotResponse | null = null;
        for (let attempt = 0; attempt < 12; attempt++) {
          await new Promise((r) => window.setTimeout(r, attempt === 0 ? 250 : 350));
          try {
            const snap = await retroApi.getLiveSnapshot(deviceId, effectiveSource);
            lastSnap = snap;
            const nextSampleId = applyLiveSnapshot(snap);
            if (nextSampleId) {
              lastSampleIdRef.current = nextSampleId;
            }
            const reportedMatch =
              snap.device?.last_relay_status === target &&
              snap.latest?.reading?.relay_status === target &&
              !snap.latest?.is_stale;
            if (reportedMatch) {
              const totalMs = Math.round(performance.now() - startedAt);
              setRelayCommandState({
                status: "idle",
                targetRelay: null,
                confirmedRelay: target,
                tone: "success",
                message: `Simulated motor ${target} confirmed by Virtual Arduino in ${totalMs} ms.`,
                lastLatencyMs: totalMs,
              });
              void refreshAnalytics();
              return true;
            }
          } catch {
            // Continue bounded confirmation attempts on transient snapshot hiccup
          }
        }

        const elapsedMs = Math.round(performance.now() - startedAt);
        const reportedNow = lastSnap?.device?.last_relay_status ?? prevConfirmed;
        setRelayCommandState({
          status: "idle",
          targetRelay: null,
          confirmedRelay: reportedNow,
          tone: "info",
          message: `Backend queued '${target}', but Virtual Arduino has not acknowledged yet (${elapsedMs} ms). Verify the simulator is running.`,
          lastLatencyMs: elapsedMs,
        });
        void refreshAnalytics();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          authRef.current = false;
          setStoredOperatorSession(null, null);
          setOperatorAuthenticated(false);
          setOperatorUsername(null);
          setSessionExpiredNotice(true);
          pendingActionRef.current = async () => {
            await setSimulatorRelay(target);
          };
          setRelayCommandState({
            status: "idle",
            targetRelay: null,
            confirmedRelay: prevConfirmed,
            tone: null,
            message: null,
            lastLatencyMs: null,
          });
          setAuthModalOpen(true);
          return false;
        }
        setRelayCommandState({
          status: "error",
          targetRelay: null,
          confirmedRelay: prevConfirmed,
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to send simulated ON/OFF command. Previous state restored.",
          lastLatencyMs: Math.round(performance.now() - startedAt),
        });
        return false;
      } finally {
        relayInFlightRef.current = false;
      }
    },
    [
      operatingMode,
      operatorAuthenticated,
      deviceId,
      sourceFilter,
      latest,
      deviceStatus,
      simulatorState,
      applyLiveSnapshot,
      refreshAnalytics,
    ]
  );

  const sendHardwareRelayCommand = useCallback(
    async (target: "ON" | "OFF", mode: "dry_run" | "physical", emergencyStop = false): Promise<boolean> => {
      if (operatingMode !== "hardware") {
        setHardwareDryRunState({
          status: "error",
          targetState: null,
          tone: "error",
          message: "Hardware commands are only available in Hardware Mode.",
          lastLatencyMs: null,
        });
        return false;
      }

      const physicalAuthorized =
        !isCachedFallback &&
        Boolean(deviceStatus?.physical_relay_control_enabled ?? backendHealth?.physical_relay_control_enabled);
      if (mode === "physical" && !physicalAuthorized) {
        setHardwareDryRunState({
          status: "error",
          targetState: null,
          tone: "error",
          message: "Physical relay control is locked disabled pending instructor electrical safety verification.",
          lastLatencyMs: null,
        });
        return false;
      }

      if (hwDryRunInFlightRef.current && !emergencyStop) {
        return false;
      }

      if (!authRef.current) {
        pendingActionRef.current = async () => {
          await sendHardwareRelayCommand(target, mode, emergencyStop);
        };
        setAuthModalOpen(true);
        return false;
      }

      const startedAt = performance.now();
      const clientRequestId = `ui-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const effectiveTarget: "ON" | "OFF" = emergencyStop ? "OFF" : target;
      const modeLabel = mode === "physical" ? (emergencyStop ? "EMERGENCY OFF" : `Physical ${effectiveTarget}`) : `Dry-Run ${effectiveTarget}`;
      hwDryRunInFlightRef.current = true;
      setHardwareDryRunState({
        status: "sending",
        targetState: effectiveTarget,
        tone: "info",
        message: `Queuing ${modeLabel} request...`,
        lastLatencyMs: null,
      });

      try {
        const res =
          mode === "physical"
            ? await retroApi.enqueueHardwarePhysicalRelay(deviceId, effectiveTarget, {
                emergencyStop,
                clientRequestId,
                ttlSeconds: 15,
              })
            : await retroApi.enqueueHardwareDryRun(deviceId, effectiveTarget, clientRequestId, 20);
        const queuedCmd = res.command;
        setLatestHardwareRelayCommand(queuedCmd);
        setHardwareRelayCommands((prev) => [queuedCmd, ...prev.filter((c) => c.command_id !== queuedCmd.command_id)].slice(0, 20));

        const backendMs = Math.round(performance.now() - startedAt);
        setHardwareDryRunState({
          status: "awaiting_ack",
          targetState: effectiveTarget,
          tone: "info",
          message: `${modeLabel} queued (${backendMs} ms, ID ${queuedCmd.command_id}). Awaiting UNO R4 WiFi delivery & ACK...`,
          lastLatencyMs: backendMs,
        });

        const effectiveSource = sourceFilter === "all" ? operatingMode : sourceFilter;
        for (let attempt = 0; attempt < 15; attempt++) {
          await new Promise((r) => window.setTimeout(r, attempt === 0 ? 550 : 750));
          try {
            const snap = await retroApi.getLiveSnapshot(deviceId, effectiveSource);
            applyLiveSnapshot(snap);
            const tracked = snap.hardware_relay_command;
            if (tracked && tracked.command_id === queuedCmd.command_id) {
              if (tracked.status === "acknowledged" || tracked.status === "confirmed") {
                const totalMs = Math.round(performance.now() - startedAt);
                setHardwareDryRunState({
                  status: "idle",
                  targetState: null,
                  tone: "success",
                  message:
                    mode === "physical"
                      ? `Arduino ${tracked.status} ${modeLabel} in ${totalMs} ms (Relay contact: ${tracked.physical_confirmed_state}, Load state: ${snap.device.last_operating_status}).`
                      : `Arduino acknowledged Dry-Run ${effectiveTarget} in ${totalMs} ms (Physical actuation: DISABLED, Confirmed state: ${tracked.physical_confirmed_state}).`,
                  lastLatencyMs: totalMs,
                });
                void refreshAnalytics();
                return true;
              }
              if (tracked.status === "expired" || tracked.status === "rejected" || tracked.status === "superseded") {
                const totalMs = Math.round(performance.now() - startedAt);
                setHardwareDryRunState({
                  status: "idle",
                  targetState: null,
                  tone: "error",
                  message: `${modeLabel} ended as '${tracked.status}': ${tracked.ack_note}`,
                  lastLatencyMs: totalMs,
                });
                void refreshAnalytics();
                return false;
              }
            }
          } catch {
            // Continue bounded poll
          }
        }

        const elapsedMs = Math.round(performance.now() - startedAt);
        setHardwareDryRunState({
          status: "idle",
          targetState: null,
          tone: "info",
          message: `${modeLabel} queued (${queuedCmd.command_id}); awaiting UNO R4 WiFi telemetry cycle.`,
          lastLatencyMs: elapsedMs,
        });
        void refreshAnalytics();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          authRef.current = false;
          setStoredOperatorSession(null, null);
          setOperatorAuthenticated(false);
          setOperatorUsername(null);
          setSessionExpiredNotice(true);
          pendingActionRef.current = async () => {
            await sendHardwareRelayCommand(target, mode, emergencyStop);
          };
          setHardwareDryRunState({
            status: "idle",
            targetState: null,
            tone: null,
            message: null,
            lastLatencyMs: null,
          });
          setAuthModalOpen(true);
          return false;
        }
        setHardwareDryRunState({
          status: "error",
          targetState: null,
          tone: "error",
          message: err instanceof Error ? err.message : `Failed to queue ${modeLabel} command.`,
          lastLatencyMs: Math.round(performance.now() - startedAt),
        });
        return false;
      } finally {
        hwDryRunInFlightRef.current = false;
      }
    },
    [
      operatingMode,
      isCachedFallback,
      deviceStatus?.physical_relay_control_enabled,
      backendHealth?.physical_relay_control_enabled,
      deviceId,
      sourceFilter,
      applyLiveSnapshot,
      refreshAnalytics,
    ]
  );

  const sendHardwareDryRunRelay = useCallback(
    (target: "ON" | "OFF") => sendHardwareRelayCommand(target, "dry_run", false),
    [sendHardwareRelayCommand]
  );

  const sendHardwarePhysicalRelay = useCallback(
    (target: "ON" | "OFF", emergencyStop = false) => sendHardwareRelayCommand(target, "physical", emergencyStop),
    [sendHardwareRelayCommand]
  );

  return {
    deviceId,
    setDeviceId,
    operatingMode,
    switchOperatingMode,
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
    applySettingsSnapshot: setSettings,
    simulatorState,
    supportedScenarios,
    simulatorCommands,
    hardwareRelayCommands,
    latestHardwareRelayCommand,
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
    relayCommandState,
    setSimulatorRelay,
    hardwareDryRunState,
    sendHardwareDryRunRelay,
    sendHardwarePhysicalRelay,
    refreshNow,
  };
}
