import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bluetooth,
  CheckCircle2,
  Clock,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Wifi,
  X,
} from 'lucide-react';
import {
  BLE_LIMITS,
  BleMeterSession,
  describeProvisionState,
  detectBleCapability,
} from '../lib/ble';
import {useTimeZone} from '../context/TimeZoneContext';
import {registerDevice} from '../lib/api';
import {
  formatUtcTimestampNoSuffix,
  generateDeviceSecret,
  sha256Hex,
  utf8ByteLength,
} from '../lib/crypto';
import {formatTimestamp} from '../lib/format';
import {reportError} from '../lib/errors';
import {supabaseAnonKey, supabaseUrl} from '../lib/supabase';
import type {BleDeviceInfo, BleProvisionStatus} from '../types/energy';

interface AddDeviceModalProps {
  isOpen: boolean;
  initialMode?: 'ble' | 'manual';
  onClose: () => void;
  onDeviceRegistered: () => Promise<void> | void;
}

type BleStep = 'connect' | 'auth' | 'network' | 'time' | 'done';

export const AddDeviceModal: React.FC<AddDeviceModalProps> = ({
  isOpen,
  initialMode = 'ble',
  onClose,
  onDeviceRegistered,
}) => {
  const {timeZone} = useTimeZone();
  const bleCapability = useMemo(() => detectBleCapability(), []);
  const [mode, setMode] = useState<'ble' | 'manual'>(
    initialMode === 'ble' && !bleCapability.supported ? 'ble' : initialMode,
  );

  // BLE state
  const sessionRef = useRef<BleMeterSession | null>(null);
  const [bleStep, setBleStep] = useState<BleStep>('connect');
  const [bleBusy, setBleBusy] = useState(false);
  const [bleError, setBleError] = useState<string | null>(null);
  const [bleNotice, setBleNotice] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<BleDeviceInfo | null>(null);
  const [provisionStatus, setProvisionStatus] = useState<BleProvisionStatus | null>(null);
  const [wifiLive, setWifiLive] = useState<boolean | null>(null);
  const [internetLive, setInternetLive] = useState<boolean | null>(null);

  const [bleDisplayName, setBleDisplayName] = useState('');
  const [authDone, setAuthDone] = useState(false);

  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [wifiSaved, setWifiSaved] = useState(false);

  const [cloudUrl, setCloudUrl] = useState(supabaseUrl);
  const [cloudKey, setCloudKey] = useState(supabaseAnonKey);
  const [cloudSaved, setCloudSaved] = useState(false);

  const [timePreview, setTimePreview] = useState(() => formatUtcTimestampNoSuffix());
  const [timeSynced, setTimeSynced] = useState(false);

  // Manual state
  const [manualDeviceId, setManualDeviceId] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [showManualSecret, setShowManualSecret] = useState(false);
  const [manualDisplayName, setManualDisplayName] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSuccess, setManualSuccess] = useState<string | null>(null);

  const teardownBle = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.disconnect();
      sessionRef.current = null;
    }
    setConnected(false);
  }, []);

  const resetSensitiveFields = useCallback(() => {
    setManualSecret('');
    setWifiPassword('');
    setShowManualSecret(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setBleError(null);
      setBleNotice(null);
      setManualError(null);
      setManualSuccess(null);
      setTimePreview(formatUtcTimestampNoSuffix());
      setCloudUrl(supabaseUrl);
      setCloudKey(supabaseAnonKey);
    } else {
      teardownBle();
      resetSensitiveFields();
      setBleStep('connect');
      setDeviceInfo(null);
      setProvisionStatus(null);
      setWifiLive(null);
      setInternetLive(null);
      setAuthDone(false);
      setWifiSaved(false);
      setCloudSaved(false);
      setTimeSynced(false);
      setBleDisplayName('');
      setWifiSsid('');
      setManualDeviceId('');
      setManualDisplayName('');
    }
  }, [isOpen, initialMode, teardownBle, resetSensitiveFields]);

  useEffect(() => {
    return () => {
      teardownBle();
    };
  }, [teardownBle]);

  const handleClose = () => {
    teardownBle();
    resetSensitiveFields();
    onClose();
  };

  const handleScanAndPair = async (showAllDevices: boolean = false) => {
    setBleError(null);
    setBleNotice(null);
    setBleBusy(true);
    teardownBle();

    const session = new BleMeterSession();
    sessionRef.current = session;

    try {
      const info = await session.connect(
        {
          onDisconnect: () => {
            setConnected(false);
            setBleNotice('Meter disconnected.');
          },
        },
        {showAllDevices},
      );
      setDeviceInfo(info);
      setBleDisplayName((prev) => prev || `Meter ${info.deviceId.slice(-4)}`);
      setConnected(true);

      const initial = await session.subscribeAndReadStatus({
        onStatus: (status) => setProvisionStatus(status),
        onWifiStatus: (val) => setWifiLive(val),
        onInternetStatus: (val) => setInternetLive(val),
        onDisconnect: () => {
          setConnected(false);
          setBleNotice('Meter disconnected.');
        },
      });

      if (initial.provisionStatus) setProvisionStatus(initial.provisionStatus);
      if (initial.wifiConnected !== null) setWifiLive(initial.wifiConnected);
      if (initial.internetReachable !== null) setInternetLive(initial.internetReachable);

      setBleStep('auth');
    } catch (err) {
      teardownBle();
      const rawMessage = err instanceof Error ? err.message : '';
      // User cancelling the browser device picker is not a hardware fault.
      if (/cancelled|canceled/i.test(rawMessage)) {
        setBleNotice('Scan cancelled.');
      } else {
        setBleError(reportError('BLE.pair', err, 'Could not connect to your meter. Please try again.'));
      }
    } finally {
      setBleBusy(false);
    }
  };

  const handleProvisionAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionRef.current || !deviceInfo) {
      setBleError('Reconnect to your meter and try again.');
      return;
    }

    setBleError(null);
    setBleNotice(null);
    setBleBusy(true);

    // Raw secret exists solely inside this function scope and is cleared before returning.
    let transientSecret = '';
    try {
      transientSecret = generateDeviceSecret();
      const secretHash = await sha256Hex(transientSecret);

      // Step 1: Write raw secret exclusively over the encrypted bonded BLE link.
      await sessionRef.current.writeDeviceAuth(deviceInfo.deviceId, transientSecret);

      // Clear raw secret immediately before calling Supabase Edge Function.
      transientSecret = '';

      // Step 2: Register strictly device_id, lowercase SHA-256 hash, and safe metadata.
      await registerDevice({
        device_id: deviceInfo.deviceId,
        device_secret_hash: secretHash,
        display_name: bleDisplayName.trim() || undefined,
      });

      setAuthDone(true);
      setBleNotice('Meter paired and saved to your account.');
      await onDeviceRegistered();
      setBleStep('network');
    } catch (err) {
      setBleError(reportError('BLE.auth', err, 'Could not pair this meter. Please try again.'));
    } finally {
      transientSecret = '';
      setBleBusy(false);
    }
  };

  const handleWriteWifi = async () => {
    if (!sessionRef.current) {
      setBleError('Reconnect to your meter and try again.');
      return;
    }
    setBleError(null);
    setBleNotice(null);

    if (!wifiSsid.trim() || !wifiPassword) {
      setBleError('Enter both your Wi-Fi name and password.');
      return;
    }
    if (utf8ByteLength(wifiSsid.trim()) > BLE_LIMITS.WIFI_SSID_MAX) {
      setBleError(`Wi-Fi name is too long (max ${BLE_LIMITS.WIFI_SSID_MAX} characters).`);
      return;
    }
    if (utf8ByteLength(wifiPassword) > BLE_LIMITS.WIFI_PASSWORD_MAX) {
      setBleError(`Wi-Fi password is too long (max ${BLE_LIMITS.WIFI_PASSWORD_MAX} characters).`);
      return;
    }

    setBleBusy(true);
    try {
      await sessionRef.current.writeWifiConfig(wifiSsid.trim(), wifiPassword);
      setWifiSaved(true);
      setBleNotice('Wi-Fi settings saved.');
    } catch (err) {
      setBleError(reportError('BLE.wifi', err, 'Could not save Wi-Fi settings.'));
    } finally {
      // Clear password from transient React state immediately after write attempt.
      setWifiPassword('');
      setBleBusy(false);
    }
  };

  const handleWriteCloud = async () => {
    if (!sessionRef.current) {
      setBleError('Reconnect to your meter and try again.');
      return;
    }
    setBleError(null);
    setBleNotice(null);
    setBleBusy(true);
    try {
      await sessionRef.current.writeSupabaseConfig(cloudUrl, cloudKey);
      setCloudSaved(true);
      setBleNotice('WiFi & Cloud settings saved.');
    } catch (err) {
      setBleError(reportError('BLE.cloud', err, 'Could not save cloud settings.'));
    } finally {
      setBleBusy(false);
    }
  };

  const writeWifiAndCloudandNext = async () => {
    await handleWriteWifi();
    await handleWriteCloud();
    setBleStep('time');
  };

  const handleWriteTimeSync = async () => {
    if (!sessionRef.current) {
      setBleError('Reconnect to your meter and try again.');
      return;
    }
    setBleError(null);
    setBleNotice(null);
    setBleBusy(true);
    try {
      const nowUtc = formatUtcTimestampNoSuffix(new Date());
      setTimePreview(nowUtc);
      await sessionRef.current.writeTimeSync(nowUtc);
      setTimeSynced(true);
      setBleNotice('Meter clock synced.');
    } catch (err) {
      setBleError(reportError('BLE.timeSync', err, 'Could not sync meter clock.'));
    } finally {
      setBleBusy(false);
    }
  };

  const handleFinishBle = () => {
    teardownBle();
    resetSensitiveFields();
    setBleStep('done');
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setManualSuccess(null);

    const deviceId = manualDeviceId.trim();
    if (!deviceId || deviceId.length > BLE_LIMITS.DEVICE_ID_MAX) {
      setManualError('Enter a valid Device ID.');
      return;
    }
    if (
      manualSecret.length < BLE_LIMITS.DEVICE_SECRET_MIN ||
      manualSecret.length > BLE_LIMITS.DEVICE_SECRET_MAX
    ) {
      setManualError('Device secret must be 32–512 characters.');
      return;
    }

    setManualBusy(true);
    let transient = manualSecret;
    // Immediately clear raw secret from component state before async network work.
    setManualSecret('');
    setShowManualSecret(false);

    try {
      const hash = await sha256Hex(transient);
      transient = '';

      const res = await registerDevice({
        device_id: deviceId,
        device_secret_hash: hash,
        display_name: manualDisplayName.trim() || undefined,
      });

      setManualSuccess(`Meter "${res.device.display_name}" registered.`);
      setManualDeviceId('');
      setManualDisplayName('');
      await onDeviceRegistered();
    } catch (err) {
      setManualError(
        reportError('ManualRegister', err, 'Could not register this meter. Please try again.'),
      );
    } finally {
      transient = '';
      setManualSecret('');
      setManualBusy(false);
    }
  };

  if (!isOpen) return null;

  const statusMeta = provisionStatus ? describeProvisionState(provisionStatus.state) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-device-title"
    >
      <div className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 id="add-device-title" className="text-base font-semibold tracking-tight">
            Add energy meter
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close dialog"
            className="min-h-[40px] min-w-[40px] -m-1 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4 shrink-0">
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ble'}
              onClick={() => setMode('ble')}
              className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'ble'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Bluetooth className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Automatic</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              onClick={() => {
                teardownBle();
                setMode('manual');
              }}
              className={`min-h-[40px] inline-flex items-center justify-center gap-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'manual'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Manual entry</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {mode === 'ble' ? (
            !bleCapability.supported ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-100"
                >
                  <p className="font-semibold">
                    Web Bluetooth unavailable on {bleCapability.browserLabel}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed">{bleCapability.reason}</p>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {bleCapability.blockedByPolicy
                    ? 'Your browser supports Web Bluetooth, but embedded preview frames disallow hardware access. Open the app URL directly in Chrome or Edge to pair with your ESP32.'
                    : 'For automatic provisioning, open EnergyMeter over HTTPS (or localhost) in Chrome or Microsoft Edge on desktop or Android. Otherwise, register a pre-provisioned meter manually below.'}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  {bleCapability.blockedByPolicy && (
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '/'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 px-4 text-sm font-medium text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      Open app in new tab
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setMode('manual')}
                    className="flex-1 min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer"
                  >
                    Switch to Manual Registration
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Step Progress */}
                <ol className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 pb-3">
                  {[
                    {id: 'connect', label: '1. Pair'},
                    {id: 'auth', label: '2. Auth'},
                    {id: 'network', label: '3. Wi-Fi'},
                    {id: 'time', label: '4. Time'},
                  ].map((item) => {
                    const order = ['connect', 'auth', 'network', 'time', 'done'];
                    const active = bleStep === item.id;
                    const passed = order.indexOf(bleStep) > order.indexOf(item.id);
                    return (
                      <li
                        key={item.id}
                        className={`whitespace-nowrap ${
                          active
                            ? 'font-semibold text-blue-600 dark:text-blue-400'
                            : passed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ''
                        }`}
                      >
                        {item.label}
                      </li>
                    );
                  })}
                </ol>

                {/* Live ESP32 Status Strip */}
                {deviceInfo && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {deviceInfo.deviceId}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {deviceInfo.chip} · Protocol v{deviceInfo.protocolVersion} ·{' '}
                        {connected ? 'Connected' : 'Disconnected'}
                      </span>
                    </div>
                    {provisionStatus && statusMeta && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600 dark:text-slate-300">
                        <span>
                          State:{' '}
                          <strong
                            className={
                              statusMeta.tone === 'ok'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : statusMeta.tone === 'error'
                                  ? 'text-red-700 dark:text-red-400'
                                  : statusMeta.tone === 'warn'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : ''
                            }
                          >
                            {statusMeta.label}
                          </strong>
                        </span>
                        <span>· Wi-Fi: {wifiLive ?? provisionStatus.wifiConnected ? 'Connected' : 'Offline'}</span>
                        <span>
                          · Internet: {internetLive ?? provisionStatus.internetConnected ? 'Reachable' : 'Unreachable'}
                        </span>
                        <span>· RTC: {provisionStatus.timeSynchronized ? 'Synced' : 'Unsynced'}</span>
                      </div>
                    )}
                  </div>
                )}

                {bleError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 dark:text-red-200"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{bleError}</span>
                  </div>
                )}

                {bleNotice && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{bleNotice}</span>
                  </div>
                )}

                {bleStep === 'connect' && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Power on the meter and keep it nearby. When prompted by your OS, enter the 6-digit pairing passkey printed on the meter&apos;s LCD.
                    </p>
                    {/* <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Tip: disconnect nRF Connect or any other Bluetooth app first (the ESP32 stops advertising while connected). HTTPS protects this web page and Supabase requests, while BLE encryption comes from the ESP32&apos;s LE Secure Connections bonding flow.
                    </p> */}
                    <button
                      type="button"
                      disabled={bleBusy}
                      onClick={() => void handleScanAndPair(false)}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                    >
                      <Bluetooth className="w-4 h-4" aria-hidden="true" />
                      <span>{bleBusy ? 'Scanning & pairing…' : 'Scan for EnergyMeter'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={bleBusy}
                      onClick={() => void handleScanAndPair(true)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      Device not listed? Show all nearby devices
                    </button>
                  </div>
                )}

                {bleStep === 'auth' && deviceInfo && (
                  <form onSubmit={handleProvisionAuth} className="space-y-4">
                    {/* <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-xs text-slate-600 dark:text-slate-300">
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <span>
                        A fresh 32-byte random secret will be generated in memory, written over encrypted BLE to this meter, and hashed with SHA-256. Only the hash is sent to Supabase—never the raw secret.
                      </span>
                    </div> */}

                    <div>
                      <label htmlFor="ble-display-name" className="block text-sm font-medium">
                        Display name
                      </label>
                      <input
                        id="ble-display-name"
                        type="text"
                        maxLength={80}
                        value={bleDisplayName}
                        onChange={(e) => setBleDisplayName(e.target.value)}
                        placeholder="Main panel meter"
                        className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="submit"
                        disabled={bleBusy || !connected}
                        className="flex-1 min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                      >
                        {bleBusy ? 'Provisioning secret…' : 'Register & Next'}
                      </button>
                      {!connected && (
                        <button
                          type="button"
                          onClick={() => void handleScanAndPair()}
                          className="min-h-[44px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium cursor-pointer"
                        >
                          Reconnect
                        </button>
                      )}
                    </div>
                  </form>
                )}

                {bleStep === 'network' && (
                  <div className="space-y-5">
                    <div className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Wifi className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        <span>Wi-Fi configuration</span>
                        {wifiSaved && (
                          <span className="text-xs font-normal text-emerald-700 dark:text-emerald-400">
                            · Sent
                          </span>
                        )}
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="ble-wifi-ssid" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            SSID (max 32 bytes)
                          </label>
                          <input
                            id="ble-wifi-ssid"
                            type="text"
                            maxLength={32}
                            value={wifiSsid}
                            onChange={(e) => setWifiSsid(e.target.value)}
                            placeholder="Network name"
                            className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="ble-wifi-pass" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                            Password (max 64 bytes)
                          </label>
                          <input
                            id="ble-wifi-pass"
                            type="password"
                            maxLength={64}
                            autoComplete="off"
                            value={wifiPassword}
                            onChange={(e) => setWifiPassword(e.target.value)}
                            placeholder="Wi-Fi password"
                            className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                          />
                        </div>
                      </div>
                      {/* <button
                        type="button"
                        disabled={bleBusy || !connected}
                        onClick={() => void handleWriteWifi()}
                        className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        Write Wi-Fi to meter
                      </button> */}
                    </div>

{/* 
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Cloud className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        <span>Supabase endpoint configuration</span>
                        {cloudSaved && (
                          <span className="text-xs font-normal text-emerald-700 dark:text-emerald-400">
                            · Sent
                          </span>
                        )}
                      </div>
                      <div>
                        <label htmlFor="ble-cloud-url" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Supabase URL (HTTPS, max 128 bytes)
                        </label>
                        <input
                          id="ble-cloud-url"
                          type="url"
                          maxLength={128}
                          value={cloudUrl}
                          onChange={(e) => setCloudUrl(e.target.value)}
                          placeholder="https://project-ref.supabase.co"
                          className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label htmlFor="ble-cloud-key" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Anon / publishable key (max 256 bytes)
                        </label>
                        <input
                          id="ble-cloud-key"
                          type="text"
                          maxLength={256}
                          value={cloudKey}
                          onChange={(e) => setCloudKey(e.target.value)}
                          placeholder="Public anon or publishable key"
                          className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={bleBusy || !connected}
                        onClick={() => void handleWriteCloud()}
                        className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        Write Supabase config to meter
                      </button>
                    </div> */}

                    <div className="flex items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => writeWifiAndCloudandNext()}
                        className="ml-auto min-h-[44px] px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
                      >
                        Continue to Time Sync
                      </button>
                    </div>
                  </div>
                )}

                {bleStep === 'time' && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      <span>UTC Clock Synchronization</span>
                      {timeSynced && (
                        <span className="text-xs font-normal text-emerald-700 dark:text-emerald-400">
                          · Synced
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Sends your device&apos;s current UTC time without a timezone suffix, matching the ESP32 RTC format:
                    </p>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 space-y-1">
                      <div className="flex items-center justify-between text-sm font-mono">
                        <span>{timePreview} UTC</span>
                        <button
                          type="button"
                          onClick={() => setTimePreview(formatUtcTimestampNoSuffix())}
                          aria-label="Refresh timestamp"
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-data">
                        Local display: {formatTimestamp(`${timePreview}Z`, timeZone)}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        disabled={bleBusy || !connected}
                        onClick={() => void handleWriteTimeSync()}
                        className="flex-1 min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        Sync UTC time
                      </button>
                      <button
                        type="button"
                        onClick={handleFinishBle}
                        className="flex-1 min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
                      >
                        Finish & disconnect
                      </button>
                    </div>
                  </div>
                )}

                {bleStep === 'done' && (
                  <div className="space-y-4 py-2">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-base font-semibold">Provisioning finished</p>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                          {authDone
                            ? `${deviceInfo?.deviceId ?? 'Meter'} is registered to your account.`
                            : 'Disconnected cleanly from the meter.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="w-full min-h-[44px] rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>
            )
          ) : (
            <form onSubmit={handleManualSubmit} className="space-y-4">
              {/* <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
                Manual registration does <strong>not</strong> write the secret to your ESP32. The exact same secret must already be provisioned on that meter. Only its SHA-256 hash is sent to Supabase.
              </div> */}

              {manualError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-sm text-red-800 dark:text-red-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{manualError}</span>
                </div>
              )}

              {manualSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{manualSuccess}</span>
                </div>
              )}

              <div>
                <label htmlFor="manual-device-id" className="block text-sm font-medium">
                  Device ID
                </label>
                <input
                  id="manual-device-id"
                  type="text"
                  required
                  maxLength={BLE_LIMITS.DEVICE_ID_MAX}
                  value={manualDeviceId}
                  onChange={(e) => setManualDeviceId(e.target.value)}
                  placeholder="A1B2C3D4E5F6"
                  className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label htmlFor="manual-device-secret" className="block text-sm font-medium">
                  Device secret (12–512 characters)
                </label>
                <div className="mt-1.5 relative">
                  <input
                    id="manual-device-secret"
                    type={showManualSecret ? 'text' : 'password'}
                    required
                    minLength={BLE_LIMITS.DEVICE_SECRET_MIN}
                    maxLength={BLE_LIMITS.DEVICE_SECRET_MAX}
                    autoComplete="off"
                    spellCheck={false}
                    value={manualSecret}
                    onChange={(e) => setManualSecret(e.target.value)}
                    placeholder="Meter secret key"
                    className="block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3.5 pr-12 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowManualSecret((prev) => !prev)}
                    aria-label={showManualSecret ? 'Hide device secret' : 'Show device secret'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    {showManualSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Cleared from app memory immediately on submit. Never stored or logged.
                </p>
              </div>

              <div>
                <label htmlFor="manual-display-name" className="block text-sm font-medium">
                  Display name (optional)
                </label>
                <input
                  id="manual-display-name"
                  type="text"
                  maxLength={80}
                  value={manualDisplayName}
                  onChange={(e) => setManualDisplayName(e.target.value)}
                  placeholder="Workshop subpanel"
                  className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={manualBusy}
                className="w-full min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {manualBusy ? 'Hashing & registering…' : 'Register device'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
