export type AppTab = 'dashboard' | 'history' | 'summary' | 'trends' | 'settings';

export interface DeviceProfile {
  device_id: string;
  user_uid: string;
  display_name: string;
  created_at: string;
}

export interface TelemetryRow {
  id: string;
  device_id: string;
  user_uid: string;
  timestamp: string;
  voltage: number;
  current: number;
  power: number;
  energy: number;
  frequency: number;
  power_factor: number;
}

export interface DeviceWithLatest extends DeviceProfile {
  latest: TelemetryRow | null;
}

export interface EnergySummaryRow {
  device_id: string;
  display_name: string;
  sample_count: number;
  first_ts: string | null;
  last_ts: string | null;
  energy_kwh: number;
  avg_power_w: number | null;
  peak_power_w: number | null;
  avg_voltage_v: number | null;
  avg_current_a: number | null;
  min_energy_kwh: number | null;
  max_energy_kwh: number | null;
  reset_count: number;
}

export interface BleDeviceInfo {
  deviceId: string;
  protocolVersion: number;
  chip: string;
}

export interface BleProvisionStatus {
  state: string;
  wifiConfigured: boolean;
  wifiConnected: boolean;
  internetConnected: boolean;
  timeSynchronized: boolean;
}

export interface RegisterDevicePayload {
  device_id: string;
  device_secret_hash: string;
  display_name?: string;
}

export interface RegisterDeviceResponse {
  device: DeviceProfile;
}
