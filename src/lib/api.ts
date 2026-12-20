import {supabase, supabaseAnonKey, supabaseUrl} from './supabase';
import {isValidSha256Hex} from './crypto';
import type {
  DeviceProfile,
  EnergySummaryRow,
  RegisterDevicePayload,
  RegisterDeviceResponse,
  TelemetryRow,
} from '../types/energy';

function requireClient() {
  if (!supabase) {
    console.error('[api] Supabase client is not configured.');
    throw new Error('Service is not configured.');
  }
  return supabase;
}

export async function fetchDeviceProfiles(): Promise<DeviceProfile[]> {
  const client = requireClient();
  const {data, error} = await client
    .from('device_profiles')
    .select('device_id, user_uid, display_name, created_at')
    .order('created_at', {ascending: false});
  if (error) {
    console.error('[api.fetchDeviceProfiles]', error);
    throw new Error('Could not load your meters.');
  }
  return (data ?? []) as DeviceProfile[];
}

export async function updateDeviceProfile(
  deviceId: string,
  updates: {display_name: string},
): Promise<DeviceProfile> {
  const client = requireClient();
  const trimmed = updates.display_name.trim();
  if (!trimmed || trimmed.length > 80) {
    throw new Error('Display name must be between 1 and 80 characters.');
  }
  const {data, error} = await client
    .from('device_profiles')
    .update({display_name: trimmed})
    .eq('device_id', deviceId)
    .select('device_id, user_uid, display_name, created_at')
    .single();
  if (error) {
    console.error('[api.updateDeviceProfile]', error);
    throw new Error('Could not update meter name.');
  }
  return data as DeviceProfile;
}

export async function deleteDeviceProfile(deviceId: string): Promise<void> {
  const client = requireClient();
  const {error} = await client.from('device_profiles').delete().eq('device_id', deviceId);
  if (error) {
    console.error('[api.deleteDeviceProfile]', error);
    throw new Error('Could not remove meter.');
  }
}

export async function fetchLatestTelemetryByDevice(
  deviceIds: string[],
): Promise<Record<string, TelemetryRow | null>> {
  const client = requireClient();
  const results: Record<string, TelemetryRow | null> = {};
  await Promise.all(
    deviceIds.map(async (deviceId) => {
      const {data, error} = await client
        .from('telemetry')
        .select(
          'id, device_id, user_uid, timestamp, voltage, current, power, energy, frequency, power_factor',
        )
        .eq('device_id', deviceId)
        .order('timestamp', {ascending: false})
        .limit(1);
      if (error) {
        console.error('[api.fetchLatestTelemetryByDevice]', error);
        throw new Error('Could not load latest readings.');
      }
      results[deviceId] = data && data.length > 0 ? (data[0] as TelemetryRow) : null;
    }),
  );
  return results;
}

export async function fetchTelemetryHistory(
  deviceId: string,
  page: number,
  pageSize: number = 20,
): Promise<{rows: TelemetryRow[]; totalCount: number}> {
  const client = requireClient();
  const from = Math.max(0, page * pageSize);
  const to = from + pageSize - 1;
  const {data, error, count} = await client
    .from('telemetry')
    .select(
      'id, device_id, user_uid, timestamp, voltage, current, power, energy, frequency, power_factor',
      {count: 'exact'},
    )
    .eq('device_id', deviceId)
    .order('timestamp', {ascending: false})
    .range(from, to);

  if (error) {
    console.error('[api.fetchTelemetryHistory]', error);
    throw new Error('Could not load history.');
  }
  return {
    rows: (data ?? []) as TelemetryRow[],
    totalCount: count ?? 0,
  };
}

export async function fetchTelemetryRange(
  deviceId: string,
  startIso: string,
  endIso: string,
  maxPoints: number = 600,
): Promise<{rows: TelemetryRow[]; truncated: boolean}> {
  const client = requireClient();
  const {data, error} = await client
    .from('telemetry')
    .select(
      'id, device_id, user_uid, timestamp, voltage, current, power, energy, frequency, power_factor',
    )
    .eq('device_id', deviceId)
    .gte('timestamp', startIso)
    .lte('timestamp', endIso)
    .order('timestamp', {ascending: true})
    .limit(maxPoints + 1);

  if (error) {
    console.error('[api.fetchTelemetryRange]', error);
    throw new Error('Could not load chart data.');
  }
  const all = (data ?? []) as TelemetryRow[];
  return {
    rows: all.slice(0, maxPoints),
    truncated: all.length > maxPoints,
  };
}

export async function fetchEnergySummary(params: {
  startIso: string;
  endIso: string;
  deviceIds?: string[] | null;
}): Promise<EnergySummaryRow[]> {
  const client = requireClient();
  const {data, error} = await client.rpc('get_energy_summary', {
    p_start: params.startIso,
    p_end: params.endIso,
    p_device_ids: params.deviceIds && params.deviceIds.length > 0 ? params.deviceIds : null,
  });

  if (error) {
    console.error('[api.fetchEnergySummary]', error);
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new Error('Summary data is temporarily unavailable.');
    }
    throw new Error('Could not load energy summary.');
  }
  return (data ?? []).map((row: Record<string, unknown>) => ({
    device_id: String(row.device_id),
    display_name: String(row.display_name),
    sample_count: Number(row.sample_count ?? 0),
    first_ts: row.first_ts ? String(row.first_ts) : null,
    last_ts: row.last_ts ? String(row.last_ts) : null,
    energy_kwh: Number(row.energy_kwh ?? 0),
    avg_power_w: row.avg_power_w === null ? null : Number(row.avg_power_w),
    peak_power_w: row.peak_power_w === null ? null : Number(row.peak_power_w),
    avg_voltage_v: row.avg_voltage_v === null ? null : Number(row.avg_voltage_v),
    avg_current_a: row.avg_current_a === null ? null : Number(row.avg_current_a),
    min_energy_kwh: row.min_energy_kwh === null ? null : Number(row.min_energy_kwh),
    max_energy_kwh: row.max_energy_kwh === null ? null : Number(row.max_energy_kwh),
    reset_count: Number(row.reset_count ?? 0),
  }));
}

/**
 * Calls the authenticated `register-device` Edge Function with strictly the
 * device ID, SHA-256 hex digest, and safe metadata. NEVER sends raw secrets.
 */
export async function registerDevice(
  payload: RegisterDevicePayload,
): Promise<RegisterDeviceResponse> {
  const client = requireClient();
  const deviceId = payload.device_id.trim();
  if (!deviceId || deviceId.length > 32) {
    throw new Error('Device ID must be between 1 and 32 characters.');
  }
  if (!isValidSha256Hex(payload.device_secret_hash)) {
    console.error('[api.registerDevice] Invalid SHA-256 hash format.');
    throw new Error('Could not prepare device credentials. Please try again.');
  }

  const {data: sessionData, error: sessionError} = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionError || !accessToken) {
    if (sessionError) console.error('[api.registerDevice] Session error:', sessionError);
    throw new Error('Your session expired. Please sign in again.');
  }

  const base = supabaseUrl.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}/functions/v1/register-device`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        device_id: deviceId,
        device_secret_hash: payload.device_secret_hash,
        display_name: payload.display_name?.trim() || undefined,
      }),
    });
  } catch (networkErr) {
    console.error('[api.registerDevice] Network/CORS failure:', networkErr);
    throw new Error('Connection problem. Check your internet and try again.');
  }

  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    // Fallback below handles non-JSON error responses
  }

  if (!response.ok) {
    console.error('[api.registerDevice] Failed:', {
      status: response.status,
      body: parsed,
    });
    if (response.status === 401) {
      throw new Error('Your session expired. Please sign in again.');
    }
    if (response.status === 409) {
      throw new Error('This meter is already registered to another account.');
    }
    if (response.status === 400) {
      throw new Error('Check your meter details and try again.');
    }
    throw new Error('Could not register this meter. Please try again.');
  }

  return parsed as unknown as RegisterDeviceResponse;
}
