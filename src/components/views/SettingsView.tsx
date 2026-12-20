import React, {useEffect, useMemo, useState} from 'react';
import {AlertCircle, CheckCircle2, LogOut, Moon, Sun} from 'lucide-react';
import {useAuth} from '../../context/AuthContext';
import {getAvailableTimeZones, useTimeZone} from '../../context/TimeZoneContext';
import type {ThemeMode} from '../../hooks/useTheme';
import {deleteDeviceProfile, updateDeviceProfile} from '../../lib/api';
import {detectBleCapability} from '../../lib/ble';
import {reportError} from '../../lib/errors';
import {formatTimestamp} from '../../lib/format';
import type {DeviceWithLatest} from '../../types/energy';
import {PWAInstallButton} from '../PWAInstallButton';

interface SettingsViewProps {
  theme: ThemeMode;
  onSetTheme: (mode: ThemeMode) => void;
  devices: DeviceWithLatest[];
  onDataChanged: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  onSetTheme,
  devices,
  onDataChanged,
}) => {
  const {user, signOut} = useAuth();
  const {
    timeZonePref,
    browserTimeZone,
    timeZone,
    timeZoneOffset,
    setTimeZonePref,
  } = useTimeZone();
  const availableTimeZones = useMemo(() => getAvailableTimeZones(), []);
  const bleCap = useMemo(() => detectBleCapability(), []);
  const [clockIso, setClockIso] = useState(() => new Date().toISOString());

  useEffect(() => {
    const id = window.setInterval(() => setClockIso(new Date().toISOString()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const [deviceDraftNames, setDeviceDraftNames] = useState<Record<string, string>>({});
  const [confirmRemoveDeviceId, setConfirmRemoveDeviceId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await fn();
      await onDataChanged();
      setNotice(successMessage);
    } catch (err) {
      setError(reportError('SettingsView', err, 'Could not save changes. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDeviceMeta = async (device: DeviceWithLatest) => {
    const nextName = (deviceDraftNames[device.device_id] ?? device.display_name).trim();
    if (!nextName) {
      setError('Enter a display name.');
      return;
    }
    await runAction(async () => {
      await updateDeviceProfile(device.device_id, {display_name: nextName});
    }, `Saved "${nextName}".`);
  };

  const handleRemoveDeviceProfile = async (deviceId: string) => {
    await runAction(async () => {
      await deleteDeviceProfile(deviceId);
      setConfirmRemoveDeviceId(null);
    }, 'Meter removed.');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Profile &amp; settings</h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Account, appearance, meter metadata, and browser capabilities
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-3.5 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Account */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Account</h2>
            <p className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
              {user?.email ?? 'Signed in'}
            </p>
            <p className="mt-0.5 text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
              UID: {user?.id}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </section>

      {/* Appearance & App Install */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">Appearance</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Choose your preferred light or dark theme
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onSetTheme('light')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-md text-xs font-medium cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTheme('dark')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-md text-xs font-medium cursor-pointer ${
                theme === 'dark'
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dark</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <label htmlFor="settings-timezone" className="block text-sm font-medium">
              Time zone
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-data">
              {formatTimestamp(clockIso, timeZone)} · {timeZoneOffset}
            </p>
          </div>
          <select
            id="settings-timezone"
            value={timeZonePref}
            onChange={(e) => setTimeZonePref(e.target.value)}
            className="min-h-[42px] sm:w-72 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
          >
            <option value="auto">Auto ({browserTimeZone})</option>
            {availableTimeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium">Web Bluetooth status</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {bleCap.supported
                ? `Supported in ${bleCap.browserLabel} (secure context verified)`
                : bleCap.reason}
            </p>
          </div>
          <span
            className={`text-xs font-medium whitespace-nowrap ${
              bleCap.supported
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {bleCap.supported ? 'Available' : 'Unavailable'}
          </span>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium">Installable app</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Only static shell assets are cached offline; credentials and telemetry stay network-only.
            </p>
          </div>
          <PWAInstallButton />
        </div>
      </section>

      {/* Device Metadata */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold">Registered meter profiles</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Update display names. Secret hashes live exclusively in the private server registry and are never queried by this app.
          </p>
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No meter profiles found.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {devices.map((device) => {
              const draftName = deviceDraftNames[device.device_id] ?? device.display_name;
              return (
                <li key={device.device_id} className="py-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {device.device_id}
                    </span>
                    {confirmRemoveDeviceId === device.device_id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveDeviceProfile(device.device_id)}
                          className="min-h-[34px] px-2.5 rounded-md bg-red-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Confirm remove profile
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveDeviceId(null)}
                          className="min-h-[34px] px-2 text-xs text-slate-500 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveDeviceId(device.device_id)}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                      >
                        Remove profile
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      aria-label={`Display name for ${device.device_id}`}
                      value={draftName}
                      onChange={(e) =>
                        setDeviceDraftNames((prev) => ({
                          ...prev,
                          [device.device_id]: e.target.value,
                        }))
                      }
                      className="flex-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveDeviceMeta(device)}
                      className="min-h-[42px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
