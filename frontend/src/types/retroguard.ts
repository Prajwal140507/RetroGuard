export type ScreenId =
  | "dashboard"
  | "monitoring"
  | "health"
  | "energy"
  | "alerts"
  | "control"
  | "history"
  | "simulator"
  | "settings"
  | "about";

export type HealthStatus =
  | "normal"
  | "attention_required"
  | "critical"
  | "insufficient_data"
  | "device_offline";

export type TimeRange = "recent" | "hourly" | "daily";

export interface BackendHealth {
  status: string;
  service: string;
  version: string;
  database: string;
  physical_relay_control_enabled: boolean;
  timestamp_utc: string;
}

export interface DeviceInfo {
  id: string;
  name: string;
  appliance_type: string;
  source_type: "simulator" | "hardware" | string;
  is_demo: boolean;
  tariff_inr_per_kwh: number;
  offline_timeout_seconds: number;
  is_online: boolean;
  connectivity_status: "online" | "offline";
  last_seen_at: string | null;
  last_sample_id: string | null;
  last_relay_status: "ON" | "OFF" | "UNKNOWN";
  last_operating_status: "RUNNING" | "IDLE" | "STANDBY" | "FAULT" | "OFFLINE";
  last_health_score: number | null;
  last_health_status: HealthStatus;
}

export interface SensorReading {
  id: number;
  device_id: string;
  sample_id: string;
  source: "simulator" | "hardware";
  is_demo: boolean;
  timestamp: string;
  received_at: string;
  voltage: number | null;
  current: number | null;
  temperature: number | null;
  vibration: number | null;
  power_w: number | null;
  relay_status: "ON" | "OFF" | "UNKNOWN";
  operating_status: "RUNNING" | "IDLE" | "STANDBY" | "FAULT";
  is_valid: boolean;
  data_quality: "valid" | "partial" | "invalid";
  quality_notes: string | null;
  scenario: string | null;
  relay_demo_status?: "ON" | "OFF" | null;
  relay_demo_remaining_seconds?: number | null;
}

export interface LatestTelemetryResponse {
  device: DeviceInfo;
  has_data: boolean;
  is_live: boolean;
  is_stale: boolean;
  age_seconds?: number;
  reading: SensorReading | null;
}

export interface LiveSnapshotResponse {
  device: DeviceInfo;
  is_online: boolean;
  seconds_since_last_seen: number | null;
  offline_timeout_seconds: number;
  physical_relay_control_enabled: boolean;
  latest: LatestTelemetryResponse;
  simulator: SimulatorState | null;
  hardware_relay_command?: HardwareRelayCommand | null;
  unacknowledged_active_count: number;
  server_time_utc: string;
}

export interface HardwareRelayCommand {
  id: number;
  command_id: string;
  client_request_id: string | null;
  device_id: string;
  requested_state: "ON" | "OFF";
  command_mode: "dry_run" | "physical";
  status: "requested" | "delivered" | "acknowledged" | "confirmed" | "expired" | "rejected" | "superseded";
  physical_actuation: boolean;
  physical_confirmed_state: "ON" | "OFF" | "UNKNOWN";
  requested_by: string;
  ack_note: string;
  issued_at: string;
  expires_at: string;
  delivered_at: string | null;
  acknowledged_at: string | null;
  confirmed_at: string | null;
}

export interface HardwareDryRunUiState {
  status: "idle" | "sending" | "awaiting_ack" | "error";
  targetState: "ON" | "OFF" | null;
  tone: "info" | "success" | "error" | null;
  message: string | null;
  lastLatencyMs: number | null;
}

export interface RelayCommandState {
  status: "idle" | "sending" | "awaiting_simulator" | "error";
  targetRelay: "ON" | "OFF" | null;
  confirmedRelay: "ON" | "OFF" | "UNKNOWN";
  tone: "info" | "success" | "error" | null;
  message: string | null;
  lastLatencyMs: number | null;
}

export interface DeviceStatusHistoryItem {
  id: number;
  device_id: string;
  source: string;
  is_demo: boolean;
  connectivity_status: string;
  operating_status: string;
  relay_status: string;
  reason: string;
  recorded_at: string;
}

export interface DeviceStatusResponse {
  device: DeviceInfo;
  is_online: boolean;
  seconds_since_last_seen: number | null;
  offline_timeout_seconds: number;
  physical_relay_control_enabled: boolean;
  status_history: DeviceStatusHistoryItem[];
}

export interface ChannelStats {
  min: number | null;
  max: number | null;
  avg: number | null;
  count: number;
}

export interface HistoryResponse {
  device_id: string;
  range: string;
  source_filter: string;
  count: number;
  total_count: number;
  offset: number;
  limit: number;
  has_more: boolean;
  stats: {
    voltage: ChannelStats;
    current: ChannelStats;
    temperature: ChannelStats;
    vibration: ChannelStats;
    power_w: ChannelStats;
  };
  readings: SensorReading[];
}

export interface TrendMetric {
  status: string;
  slope_per_min: number | null;
  unit: string;
}

export interface ScoreFactor {
  factor: string;
  deduction: number;
  status: string;
  detail: string;
}

export interface MaintenanceAdvisory {
  title: string;
  category: string;
  severity: "info" | "warning" | "critical";
  reason: string;
  recommendation: string;
  observation_period: string;
  supporting_readings: string;
}

export interface HealthHistoryPoint {
  id: number;
  evaluated_at: string;
  health_score: number | null;
  health_status: HealthStatus;
}

export interface HealthAnalysis {
  device_id: string;
  source: string;
  is_demo: boolean;
  evaluated_at: string;
  observation_window?: number;
  health_score: number | null;
  health_status: HealthStatus;
  health_label?: string;
  score_disclaimer?: string;
  reasons: string[];
  recommendations: string[];
  score_factors?: ScoreFactor[];
  advisories?: MaintenanceAdvisory[];
  health_history?: HealthHistoryPoint[];
  metrics: {
    sample_count: number;
    valid_sample_count?: number;
    valid_ratio: number;
    data_quality_status: string;
    persistent_abnormalities: string[];
    voltage_stability?: { std_dev_v: number | null; status: string };
    operating_pattern?: { running_ratio: number; standby_ratio: number; fault_ratio: number };
    trends: {
      temperature?: TrendMetric;
      current?: TrendMetric;
      vibration?: TrendMetric;
    };
  };
}

export interface AiDeviation {
  feature: string;
  label: string;
  unit: string;
  value: number;
  baseline_mean: number;
  z_score: number;
  direction: string;
}

export interface AiInferenceRecord {
  id?: number;
  evaluated_at?: string;
  available: boolean;
  is_anomaly: boolean;
  behavior_label: string;
  anomaly_score: number | null;
  raw_decision_score: number | null;
  model_version: string;
  contributing_deviations: AiDeviation[];
  explanation: string;
}

export interface AiModelMetadata {
  available: boolean;
  model_version: string;
  algorithm: string;
  trained_at: string | null;
  training_summary: {
    dataset_type?: string;
    train_normal_samples?: number;
    eval_normal_samples?: number;
    eval_abnormal_samples?: number;
    disclaimer: string;
  };
  evaluation_metrics: {
    simulated_evaluation_only: boolean;
    precision: number;
    recall: number;
    f1_score: number;
    false_positive_rate: number;
    confusion_matrix: { tn: number; fp: number; fn: number; tp: number };
  } | null;
}

export interface AiInsightsResponse {
  device_id: string;
  source_filter: string;
  model_metadata: AiModelMetadata;
  latest_inference: AiInferenceRecord | null;
  recent_history: AiInferenceRecord[];
  recent_anomaly_count: number;
}

export interface EnergyBucket {
  energy_wh: number;
  energy_kwh: number;
  cost_inr: number;
  monitored_seconds: number;
}

export interface EnergyHourlyPoint {
  bucket: string;
  label: string;
  energy_wh: number;
  energy_kwh: number;
  cost_inr: number;
  avg_power_w: number;
}

export interface EnergySummary {
  device_id: string;
  source_filter: string;
  tariff_inr_per_kwh: number;
  instantaneous_power_w: number | null;
  power_stats?: {
    min_power_w: number | null;
    max_power_w: number | null;
    avg_power_w: number | null;
    valid_power_samples: number;
    operating_duration_seconds: number;
  };
  total: EnergyBucket;
  today: EnergyBucket;
  yesterday?: EnergyBucket;
  weekly: EnergyBucket;
  monthly: EnergyBucket;
  custom_range?: EnergyBucket | null;
  hourly_series: EnergyHourlyPoint[];
  projection: {
    estimated: boolean;
    available: boolean;
    basis: string;
    estimated_daily_kwh: number | null;
    estimated_daily_cost_inr: number | null;
    estimated_monthly_kwh: number | null;
    estimated_monthly_cost_inr: number | null;
  };
  skipped_gap_intervals: number;
}

export interface AlertItem {
  id: number;
  device_id: string;
  source: string;
  is_demo: boolean;
  alert_type: string;
  title: string;
  description: string;
  severity: "info" | "warning" | "critical";
  recorded_value: number | null;
  unit: string | null;
  threshold_value: number | null;
  status: "active" | "resolved";
  occurrence_count: number;
  acknowledged: boolean;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  first_triggered_at: string;
  last_triggered_at: string;
  resolved_at: string | null;
}

export interface AlertFrequency {
  by_type: Array<{ alert_type: string; unique_alerts: number; total_occurrences: number }>;
  by_severity: Record<string, number>;
}

export interface ThresholdSettings {
  overvoltage_v: number;
  undervoltage_v: number;
  overcurrent_a: number;
  overtemperature_c: number;
  vibration_warning_g: number;
  vibration_critical_g: number;
  idle_current_threshold_a: number;
}

export interface AppSettings {
  device_id: string;
  appliance_name: string;
  tariff_inr_per_kwh: number;
  thresholds: ThresholdSettings;
  offline_timeout_seconds: number;
  data_refresh_interval_ms: number;
  notifications_enabled: boolean;
  reduced_motion: boolean;
  demo_mode: boolean;
  timezone: string;
  updated_at: string;
  application_version?: string;
  physical_relay_control_enabled?: boolean;
  institution?: string;
}

export interface SimulatorState {
  device_id: string;
  is_running: boolean;
  scenario: string;
  relay_status: "ON" | "OFF";
  interval_seconds: number;
  simulate_offline: boolean;
  overrides: Partial<Record<"voltage" | "current" | "temperature" | "vibration", number>>;
  target_mode: "simulator";
  updated_at: string;
}

export interface SimulatorCommand {
  id: number;
  device_id: string;
  command_type: string;
  payload: Record<string, unknown>;
  status: string;
  target_mode: string;
  note: string;
  issued_at: string;
}

export interface ApiCommLogEntry {
  id: string;
  timestamp: string;
  method: string;
  endpoint: string;
  status: number | "ERR";
  summary: string;
}
