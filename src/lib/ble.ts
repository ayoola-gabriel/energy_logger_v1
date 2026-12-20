import {utf8ByteLength} from './crypto';
import type {BleDeviceInfo, BleProvisionStatus} from '../types/energy';

// Exact UUIDs verified against multi_enery_monitor_harware/src/ble_provisioning.cpp
export const BLE_UUIDS = {
  SERVICE: '4c721000-9c47-4fd2-a272-85eb00000000',
  DEVICE_INFO: '4c721001-9c47-4fd2-a272-85eb00000000',
  WIFI_CONFIG: '4c721002-9c47-4fd2-a272-85eb00000000',
  SUPABASE_CONFIG: '4c721003-9c47-4fd2-a272-85eb00000000',
  PROVISION_STATUS: '4c721004-9c47-4fd2-a272-85eb00000000',
  TIME_SYNC: '4c721005-9c47-4fd2-a272-85eb00000000',
  WIFI_STATUS: '4c721006-9c47-4fd2-a272-85eb00000000',
  INTERNET_STATUS: '4c721007-9c47-4fd2-a272-85eb00000000',
  COMMAND: '4c721008-9c47-4fd2-a272-85eb00000000',
  DEVICE_AUTH: '4c721009-9c47-4fd2-a272-85eb00000000',
} as const;

// Verified limits from include/preferences_store.h and src/ble_provisioning.cpp
export const BLE_LIMITS = {
  MAX_JSON_BYTES: 768,
  DEVICE_ID_MAX: 32,
  DEVICE_SECRET_MIN: 12,
  DEVICE_SECRET_MAX: 512,
  WIFI_SSID_MAX: 32,
  WIFI_PASSWORD_MAX: 64,
  SUPABASE_URL_MAX: 128,
  SUPABASE_API_KEY_MAX: 256,
} as const;

export interface BleCapability {
  supported: boolean;
  browserLabel: string;
  reason: string | null;
  blockedByPolicy?: boolean;
}

export function detectBleCapability(): BleCapability {
  if (typeof navigator === 'undefined') {
    return {
      supported: false,
      browserLabel: 'Non-browser environment',
      reason: 'Web Bluetooth is unavailable outside a supported browser.',
    };
  }

  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isFirefox = /Firefox/i.test(ua) && !/Seamonkey/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);
  const isEdge = /Edg/i.test(ua);
  const isChrome = /Chrome|Chromium/i.test(ua) && !isEdge;

  let browserLabel = 'This browser';
  if (isIOS) browserLabel = 'iOS / iPadOS Safari';
  else if (isFirefox) browserLabel = 'Firefox';
  else if (isSafari) browserLabel = 'Safari';
  else if (isEdge) browserLabel = 'Microsoft Edge';
  else if (isChrome) browserLabel = 'Chrome / Chromium';

  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      supported: false,
      browserLabel,
      reason: 'Bluetooth requires a secure HTTPS connection.',
    };
  }

  if (isIOS) {
    return {
      supported: false,
      browserLabel,
      reason: 'Bluetooth setup isn’t available on iPhone or iPad. Use manual entry instead.',
    };
  }

  if (!('bluetooth' in navigator) || !navigator.bluetooth?.requestDevice) {
    return {
      supported: false,
      browserLabel,
      reason: `${browserLabel} doesn’t support Bluetooth setup. Try Chrome or Edge, or use manual entry.`,
    };
  }

  // Detect iframe / HTTP Permissions-Policy blocking Web Bluetooth (common in embedded previews).
  if (typeof document !== 'undefined') {
    const docWithPolicy = document as Document & {
      permissionsPolicy?: {allowsFeature?: (feature: string) => boolean};
      featurePolicy?: {allowsFeature?: (feature: string) => boolean};
    };
    const policy = docWithPolicy.permissionsPolicy ?? docWithPolicy.featurePolicy;
    const allowsBt = policy?.allowsFeature ? policy.allowsFeature('bluetooth') : undefined;
    if (allowsBt === false) {
      return {
        supported: false,
        browserLabel,
        blockedByPolicy: true,
        reason: 'Bluetooth is blocked in this preview view. Open the app in a new tab or use manual entry.',
      };
    }
  }

  return {
    supported: true,
    browserLabel,
    reason: null,
  };
}

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

function decodeJson<T>(view: DataView): T {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const text = decoder.decode(bytes);
  return JSON.parse(text) as T;
}

function encodeCheckedJson(payload: Record<string, unknown>): Uint8Array<ArrayBuffer> {
  const json = JSON.stringify(payload);
  const byteLen = utf8ByteLength(json);
  if (byteLen === 0 || byteLen >= BLE_LIMITS.MAX_JSON_BYTES) {
    throw new Error(
      `BLE payload size (${byteLen} bytes) exceeds firmware limit of ${BLE_LIMITS.MAX_JSON_BYTES - 1} bytes.`,
    );
  }
  const encoded = encoder.encode(json);
  const buf = new ArrayBuffer(encoded.byteLength);
  const out = new Uint8Array(buf);
  out.set(encoded);
  encoded.fill(0);
  return out;
}

export interface BleSessionCallbacks {
  onStatus?: (status: BleProvisionStatus) => void;
  onWifiStatus?: (connected: boolean) => void;
  onInternetStatus?: (reachable: boolean) => void;
  onDisconnect?: () => void;
}

export class BleMeterSession {
  private device: BluetoothDevice | null = null;
  private server: BluetoothRemoteGATTServer | null = null;
  private service: BluetoothRemoteGATTService | null = null;
  private activeChars: BluetoothRemoteGATTCharacteristic[] = [];
  private disconnectListener: (() => void) | null = null;

  async connect(
    callbacks: BleSessionCallbacks = {},
    options: {showAllDevices?: boolean} = {},
  ): Promise<BleDeviceInfo> {
    const cap = detectBleCapability();
    if (!cap.supported) {
      throw new Error(cap.reason ?? 'Web Bluetooth is not supported in this browser.');
    }

    let device: BluetoothDevice;
    try {
      if (options.showAllDevices) {
        device = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: [BLE_UUIDS.SERVICE],
        });
      } else {
        // ESP32 legacy BLE advertising packets are limited to 31 bytes, so NimBLE may place
        // either the 128-bit service UUID or the local name ("EnergyMeter") in the scan response.
        // Filtering by either ensures the meter appears in Chrome's picker while we still verify
        // the exact service UUID after connecting.
        device = await navigator.bluetooth.requestDevice({
          filters: [
            {services: [BLE_UUIDS.SERVICE]},
            {name: 'EnergyMeter'},
            {namePrefix: 'EnergyMeter'},
          ],
          optionalServices: [BLE_UUIDS.SERVICE],
        });
      }
    } catch (err) {
      console.error('[ble.connect] requestDevice error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      if (
        (err instanceof DOMException && err.name === 'SecurityError') ||
        /permissions policy|disallowed by permissions|bluetooth is not allowed/i.test(msg)
      ) {
        throw new Error('Bluetooth is blocked here. Open the app in a new tab or use manual entry.');
      }
      throw err;
    }

    this.device = device;
    this.disconnectListener = () => {
      callbacks.onDisconnect?.();
    };
    device.addEventListener('gattserverdisconnected', this.disconnectListener);

    if (!device.gatt) {
      throw new Error('Could not connect to this device.');
    }

    this.server = await device.gatt.connect();
    try {
      this.service = await this.server.getPrimaryService(BLE_UUIDS.SERVICE);
    } catch (err) {
      console.error('[ble.connect] Service lookup failed:', err);
      this.disconnect();
      throw new Error('Selected device is not an EnergyMeter.');
    }

    // Read device info first (only unauthenticated READ characteristic on firmware)
    const infoChar = await this.service.getCharacteristic(BLE_UUIDS.DEVICE_INFO);
    const rawInfo = await infoChar.readValue();
    const info = decodeJson<BleDeviceInfo>(rawInfo);
    if (!info || typeof info.deviceId !== 'string' || !info.deviceId.trim()) {
      console.error('[ble.connect] Invalid device info payload:', info);
      throw new Error('Could not read meter details. Please try again.');
    }
    return {
      deviceId: info.deviceId.trim(),
      protocolVersion: Number(info.protocolVersion ?? 2),
      chip: typeof info.chip === 'string' ? info.chip : 'ESP32',
    };
  }

  /**
   * Reading/subscribing to protected status characteristics triggers the ESP32's
   * encrypted MITM 6-digit passkey bonding flow via the host OS if not yet paired.
   */
  async subscribeAndReadStatus(callbacks: BleSessionCallbacks): Promise<{
    provisionStatus: BleProvisionStatus | null;
    wifiConnected: boolean | null;
    internetReachable: boolean | null;
  }> {
    if (!this.service) {
      throw new Error('Not connected to an ESP32 meter.');
    }

    let provisionStatus: BleProvisionStatus | null = null;
    let wifiConnected: boolean | null = null;
    let internetReachable: boolean | null = null;

    // Provisioning status (...1004)
    try {
      const char = await this.service.getCharacteristic(BLE_UUIDS.PROVISION_STATUS);
      const val = await char.readValue();
      provisionStatus = decodeJson<BleProvisionStatus>(val);
      callbacks.onStatus?.(provisionStatus);
      await char.startNotifications();
      char.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value) return;
        try {
          callbacks.onStatus?.(decodeJson<BleProvisionStatus>(target.value));
        } catch {
          // Ignore malformed partial notification frames
        }
      });
      this.activeChars.push(char);
    } catch (err) {
      console.error('[ble.subscribeAndReadStatus] Pairing/status error:', err);
      throw new Error('Pairing failed. Check the 6-digit code on your meter and try again.');
    }

    // Wi-Fi status (...1006)
    try {
      const char = await this.service.getCharacteristic(BLE_UUIDS.WIFI_STATUS);
      const val = await char.readValue();
      const parsed = decodeJson<{connected: boolean}>(val);
      wifiConnected = Boolean(parsed.connected);
      callbacks.onWifiStatus?.(wifiConnected);
      await char.startNotifications();
      char.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value) return;
        try {
          callbacks.onWifiStatus?.(Boolean(decodeJson<{connected: boolean}>(target.value).connected));
        } catch {
          // Ignore malformed notification
        }
      });
      this.activeChars.push(char);
    } catch {
      // Optional secondary telemetry notification
    }

    // Internet status (...1007)
    try {
      const char = await this.service.getCharacteristic(BLE_UUIDS.INTERNET_STATUS);
      const val = await char.readValue();
      const parsed = decodeJson<{reachable: boolean}>(val);
      internetReachable = Boolean(parsed.reachable);
      callbacks.onInternetStatus?.(internetReachable);
      await char.startNotifications();
      char.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as BluetoothRemoteGATTCharacteristic;
        if (!target.value) return;
        try {
          callbacks.onInternetStatus?.(
            Boolean(decodeJson<{reachable: boolean}>(target.value).reachable),
          );
        } catch {
          // Ignore malformed notification
        }
      });
      this.activeChars.push(char);
    } catch {
      // Optional secondary telemetry notification
    }

    return {provisionStatus, wifiConnected, internetReachable};
  }

  private async writeJson(uuid: string, payload: Record<string, unknown>): Promise<void> {
    if (!this.service) {
      throw new Error('Meter is disconnected. Reconnect and retry.');
    }
    const char = await this.service.getCharacteristic(uuid);
    const bytes = encodeCheckedJson(payload);
    try {
      await char.writeValueWithResponse(bytes);
    } finally {
      // Overwrite transient serialized credential bytes immediately after BLE write.
      bytes.fill(0);
    }
  }

  async writeDeviceAuth(deviceId: string, deviceSecret: string): Promise<void> {
    if (deviceId.length < 1 || deviceId.length > BLE_LIMITS.DEVICE_ID_MAX) {
      throw new Error(`Device ID must be between 1 and ${BLE_LIMITS.DEVICE_ID_MAX} characters.`);
    }
    if (
      deviceSecret.length < BLE_LIMITS.DEVICE_SECRET_MIN ||
      deviceSecret.length > BLE_LIMITS.DEVICE_SECRET_MAX
    ) {
      throw new Error(
        `Device secret must be between ${BLE_LIMITS.DEVICE_SECRET_MIN} and ${BLE_LIMITS.DEVICE_SECRET_MAX} characters.`,
      );
    }
    await this.writeJson(BLE_UUIDS.DEVICE_AUTH, {deviceId, deviceSecret});
  }

  async writeWifiConfig(ssid: string, password: string): Promise<void> {
    if (!ssid || !password) {
      throw new Error('Both Wi-Fi SSID and password are required by the ESP32 firmware.');
    }
    if (utf8ByteLength(ssid) > BLE_LIMITS.WIFI_SSID_MAX) {
      throw new Error(`Wi-Fi SSID cannot exceed ${BLE_LIMITS.WIFI_SSID_MAX} bytes.`);
    }
    if (utf8ByteLength(password) > BLE_LIMITS.WIFI_PASSWORD_MAX) {
      throw new Error(`Wi-Fi password cannot exceed ${BLE_LIMITS.WIFI_PASSWORD_MAX} bytes.`);
    }
    await this.writeJson(BLE_UUIDS.WIFI_CONFIG, {ssid, password});
  }

  async writeSupabaseConfig(supabaseUrl: string, supabaseApiKey: string): Promise<void> {
    const trimmedUrl = supabaseUrl.trim();
    const trimmedKey = supabaseApiKey.trim();
    if (!trimmedUrl.startsWith('https://')) {
      throw new Error('Supabase URL must start with https://.');
    }
    if (utf8ByteLength(trimmedUrl) > BLE_LIMITS.SUPABASE_URL_MAX) {
      throw new Error(`Supabase URL cannot exceed ${BLE_LIMITS.SUPABASE_URL_MAX} bytes.`);
    }
    if (!trimmedKey) {
      throw new Error('Supabase anon/publishable key is required.');
    }
    if (utf8ByteLength(trimmedKey) > BLE_LIMITS.SUPABASE_API_KEY_MAX) {
      throw new Error(`Supabase API key cannot exceed ${BLE_LIMITS.SUPABASE_API_KEY_MAX} bytes.`);
    }
    await this.writeJson(BLE_UUIDS.SUPABASE_CONFIG, {
      supabaseUrl: trimmedUrl,
      supabaseApiKey: trimmedKey,
    });
  }

  async writeTimeSync(utcIsoNoSuffix: string): Promise<void> {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(utcIsoNoSuffix)) {
      throw new Error('Time sync timestamp must match YYYY-MM-DDTHH:mm:ss (UTC, no suffix).');
    }
    await this.writeJson(BLE_UUIDS.TIME_SYNC, {timestamp: utcIsoNoSuffix});
  }

  async writeCommand(command: 'restart' | 'clearWifi'): Promise<void> {
    await this.writeJson(BLE_UUIDS.COMMAND, {command});
  }

  get isConnected(): boolean {
    return Boolean(this.server?.connected);
  }

  disconnect(): void {
    for (const char of this.activeChars) {
      try {
        void char.stopNotifications().catch(() => undefined);
      } catch {
        // Ignore errors while tearing down notifications
      }
    }
    this.activeChars = [];

    if (this.device && this.disconnectListener) {
      try {
        this.device.removeEventListener('gattserverdisconnected', this.disconnectListener);
      } catch {
        // Ignore cleanup errors
      }
      this.disconnectListener = null;
    }

    try {
      if (this.server?.connected) {
        this.server.disconnect();
      }
    } catch {
      // Ignore disconnect errors
    }

    this.service = null;
    this.server = null;
    this.device = null;
  }
}

export function describeProvisionState(state: string): {label: string; tone: 'neutral' | 'ok' | 'warn' | 'error'} {
  switch (state) {
    case 'paired':
      return {label: 'Paired', tone: 'ok'};
    case 'saved':
      return {label: 'Saved', tone: 'ok'};
    case 'time_synced':
      return {label: 'Clock synced', tone: 'ok'};
    case 'wifi_cleared':
      return {label: 'Wi-Fi cleared', tone: 'ok'};
    case 'command_accepted':
      return {label: 'Accepted', tone: 'ok'};
    case 'pairing':
      return {label: 'Pairing…', tone: 'warn'};
    case 'saving_wifi':
    case 'saving_cloud':
    case 'saving_device_secret':
      return {label: 'Saving…', tone: 'warn'};
    case 'syncing_time':
      return {label: 'Syncing clock…', tone: 'warn'};
    case 'security_failed':
      return {label: 'Pairing failed', tone: 'error'};
    case 'write_rejected':
    case 'write_busy':
      return {label: 'Please retry', tone: 'error'};
    case 'invalid_json':
    case 'invalid_wifi':
    case 'invalid_cloud':
    case 'invalid_device_secret':
    case 'invalid_time':
      return {label: 'Invalid input', tone: 'error'};
    case 'save_failed':
      return {label: 'Could not save', tone: 'error'};
    case 'time_sync_failed':
      return {label: 'Clock sync failed', tone: 'error'};
    case 'unknown_command':
      return {label: 'Unsupported action', tone: 'error'};
    default:
      return {label: 'Ready', tone: 'neutral'};
  }
}
