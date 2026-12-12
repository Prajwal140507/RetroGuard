import type {
  AiInsightsResponse,
  AiModelMetadata,
  AlertFrequency,
  AlertItem,
  AppSettings,
  BackendHealth,
  DeviceInfo,
  DeviceStatusResponse,
  EnergySummary,
  HealthAnalysis,
  HistoryResponse,
  LatestTelemetryResponse,
  SimulatorCommand,
  SimulatorState,
  TimeRange,
} from "../types/retroguard";

const STORAGE_BASE_URL_KEY = "retroguard_api_base_url";
const STORAGE_DEVICE_ID_KEY = "retroguard_device_id";
const SESSION_TOKEN_KEY = "retroguard_operator_token";
const SESSION_USER_KEY = "retroguard_operator_user";

export function getDefaultApiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") || "http://127.0.0.1:5000";
}

export function getConfiguredApiBaseUrl(): string {
  return (localStorage.getItem(STORAGE_BASE_URL_KEY) || getDefaultApiBaseUrl()).replace(/\/+$/, "");
}

export function setConfiguredApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, "");
  if (!cleaned) {
    localStorage.removeItem(STORAGE_BASE_URL_KEY);
  } else {
    localStorage.setItem(STORAGE_BASE_URL_KEY, cleaned);
  }
}

export function getConfiguredDeviceId(): string {
  return localStorage.getItem(STORAGE_DEVICE_ID_KEY) || "retroguard-demo-001";
}

export function setConfiguredDeviceId(deviceId: string): void {
  const cleaned = deviceId.trim();
  if (cleaned) {
    localStorage.setItem(STORAGE_DEVICE_ID_KEY, cleaned);
  }
}

export function getStoredOperatorSession(): { token: string | null; username: string | null } {
  return {
    token: sessionStorage.getItem(SESSION_TOKEN_KEY),
    username: sessionStorage.getItem(SESSION_USER_KEY),
  };
}

export function setStoredOperatorSession(token: string | null, username: string | null): void {
  if (token && username) {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    sessionStorage.setItem(SESSION_USER_KEY, username);
  } else {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type LogObserver = (entry: { method: string; endpoint: string; status: number | "ERR"; summary: string }) => void;
let logObserver: LogObserver | null = null;

export function setApiLogObserver(observer: LogObserver | null): void {
  logObserver = observer;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  requiresAuth = false,
  recordLog = false
): Promise<T> {
  const baseUrl = getConfiguredApiBaseUrl();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const { token } = getStoredOperatorSession();
  if (token && (requiresAuth || !headers.has("Authorization"))) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const method = (options.method || "GET").toUpperCase();
  try {
    const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
    const text = await response.text();
    const parsed = text ? JSON.parse(text) : {};

    if (recordLog && logObserver) {
      logObserver({
        method,
        endpoint: path,
        status: response.status,
        summary: response.ok ? "OK" : parsed.message || parsed.error || `HTTP ${response.status}`,
      });
    }

    if (!response.ok) {
      throw new ApiError(
        response.status,
        parsed.error || "API_ERROR",
        parsed.message || `Request failed with HTTP ${response.status}`
      );
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof ApiError) throw err;
    if (recordLog && logObserver) {
      logObserver({
        method,
        endpoint: path,
        status: "ERR",
        summary: err instanceof Error ? err.message : "Network unreachable",
      });
    }
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the RetroGuard backend API.");
  }
}

export const retroApi = {
  getHealth: (signal?: AbortSignal) => requestJson<BackendHealth>("/api/v1/health", { signal }),

  loginOperator: (username: string, password: string) =>
    requestJson<{ access_token: string; user: { username: string; role: string } }>(
      "/api/v1/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ username, password }),
      },
      false,
      true
    ),

  checkSession: () =>
    requestJson<{ authenticated: boolean; operator: string | null }>("/api/v1/auth/session", {}, true),

  getDevices: () => requestJson<{ devices: DeviceInfo[]; count: number }>("/api/v1/devices"),

  getDeviceStatus: (deviceId: string, signal?: AbortSignal) =>
    requestJson<DeviceStatusResponse>(`/api/v1/devices/${encodeURIComponent(deviceId)}/status`, { signal }),

  getLatest: (deviceId: string, source = "all", signal?: AbortSignal) =>
    requestJson<LatestTelemetryResponse>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/latest?source=${encodeURIComponent(source)}`,
      { signal }
    ),

  getHistory: (
    deviceId: string,
    opts: {
      range?: TimeRange | "custom";
      start?: string;
      end?: string;
      source?: string;
      limit?: number;
      offset?: number;
    } = {},
    signal?: AbortSignal
  ) => {
    const params = new URLSearchParams();
    if (opts.range) params.set("range", opts.range);
    if (opts.start) params.set("start", opts.start);
    if (opts.end) params.set("end", opts.end);
    if (opts.source) params.set("source", opts.source);
    params.set("limit", String(opts.limit ?? 180));
    if (opts.offset !== undefined) params.set("offset", String(opts.offset));
    return requestJson<HistoryResponse>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/history?${params.toString()}`,
      { signal }
    );
  },

  getDeviceHealth: (deviceId: string, source = "all", windowSize = 20, signal?: AbortSignal) =>
    requestJson<HealthAnalysis>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/health?source=${encodeURIComponent(source)}&window=${windowSize}`,
      { signal }
    ),

  getAiInsights: (deviceId: string, source = "all", limit = 40, signal?: AbortSignal) =>
    requestJson<AiInsightsResponse>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/ai-insights?source=${encodeURIComponent(source)}&limit=${limit}`,
      { signal }
    ),

  retrainAiModel: () =>
    requestJson<{ status: string; model_metadata: AiModelMetadata }>(
      "/api/v1/ai/retrain",
      { method: "POST" },
      true,
      true
    ),

  getDeviceEnergy: (deviceId: string, source = "all", start?: string, end?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ source });
    if (start) params.set("start", start);
    if (end) params.set("end", end);
    return requestJson<EnergySummary>(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/energy?${params.toString()}`,
      { signal }
    );
  },

  getCsvExportUrl: (deviceId: string, opts: { source?: string; range?: string; start?: string; end?: string } = {}) => {
    const params = new URLSearchParams();
    if (opts.source) params.set("source", opts.source);
    if (opts.range) params.set("range", opts.range);
    if (opts.start) params.set("start", opts.start);
    if (opts.end) params.set("end", opts.end);
    return `${getConfiguredApiBaseUrl()}/api/v1/devices/${encodeURIComponent(deviceId)}/export?${params.toString()}`;
  },

  getPdfReportUrl: (deviceId: string, opts: { source?: string; range?: string; start?: string; end?: string } = {}) => {
    const params = new URLSearchParams();
    if (opts.source) params.set("source", opts.source);
    if (opts.range) params.set("range", opts.range);
    if (opts.start) params.set("start", opts.start);
    if (opts.end) params.set("end", opts.end);
    return `${getConfiguredApiBaseUrl()}/api/v1/devices/${encodeURIComponent(deviceId)}/report.pdf?${params.toString()}`;
  },

  getAlerts: (deviceId: string, status: "active" | "resolved" | "all" = "all", signal?: AbortSignal) =>
    requestJson<{
      alerts: AlertItem[];
      count: number;
      unacknowledged_active_count: number;
      frequency?: AlertFrequency;
    }>(`/api/v1/alerts?device_id=${encodeURIComponent(deviceId)}&status=${status}`, { signal }),

  acknowledgeAlert: (alertId: number) =>
    requestJson<{ status: string; alert: AlertItem }>(
      `/api/v1/alerts/${alertId}/acknowledge`,
      { method: "POST" },
      true,
      true
    ),

  getSettings: (deviceId: string, signal?: AbortSignal) =>
    requestJson<AppSettings>(`/api/v1/settings?device_id=${encodeURIComponent(deviceId)}`, { signal }),

  updateSettings: (payload: Record<string, unknown>) =>
    requestJson<{ status: string; settings: AppSettings }>(
      "/api/v1/settings",
      { method: "PUT", body: JSON.stringify(payload) },
      true,
      true
    ),

  getSimulatorState: (deviceId: string, signal?: AbortSignal) =>
    requestJson<{ simulator: SimulatorState; supported_scenarios: string[] }>(
      `/api/v1/simulator/state?device_id=${encodeURIComponent(deviceId)}`,
      { signal }
    ),

  getSimulatorCommands: (deviceId: string, signal?: AbortSignal) =>
    requestJson<{ commands: SimulatorCommand[]; count: number }>(
      `/api/v1/simulator/commands?device_id=${encodeURIComponent(deviceId)}&limit=40`,
      { signal }
    ),

  startSimulator: (deviceId: string, intervalSeconds?: number) =>
    requestJson<{ status: string; simulator: SimulatorState }>(
      "/api/v1/simulator/start",
      {
        method: "POST",
        body: JSON.stringify({
          device_id: deviceId,
          ...(intervalSeconds ? { interval_seconds: intervalSeconds } : {}),
        }),
      },
      true,
      true
    ),

  stopSimulator: (deviceId: string) =>
    requestJson<{ status: string; simulator: SimulatorState }>(
      "/api/v1/simulator/stop",
      { method: "POST", body: JSON.stringify({ device_id: deviceId }) },
      true,
      true
    ),

  setSimulatorScenario: (deviceId: string, scenario: string, keepOverrides = false) =>
    requestJson<{ status: string; simulator: SimulatorState }>(
      "/api/v1/simulator/scenario",
      {
        method: "POST",
        body: JSON.stringify({ device_id: deviceId, scenario, keep_overrides: keepOverrides }),
      },
      true,
      true
    ),

  controlSimulator: (
    deviceId: string,
    payload: {
      relay_status?: "ON" | "OFF";
      interval_seconds?: number;
      simulate_offline?: boolean;
      overrides?: Record<string, number> | null;
    }
  ) =>
    requestJson<{ status: string; simulator: SimulatorState }>(
      "/api/v1/simulator/control",
      {
        method: "POST",
        body: JSON.stringify({ device_id: deviceId, ...payload }),
      },
      true,
      true
    ),
};
