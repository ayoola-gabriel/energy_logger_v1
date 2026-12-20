import React, {useMemo, useState} from 'react';
import {AlertCircle, Bluetooth, KeyRound, Plus, RefreshCw} from 'lucide-react';
import {useTimeZone} from '../../context/TimeZoneContext';
import {
  formatCurrent,
  formatEnergy,
  formatFrequency,
  formatPower,
  formatPowerFactor,
  formatRelativeAge,
  formatTimestamp,
  formatVoltage,
  isTelemetryStale,
} from '../../lib/format';
import type {DeviceWithLatest} from '../../types/energy';

interface DashboardViewProps {
  devices: DeviceWithLatest[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenAddDevice: (mode: 'ble' | 'manual') => void;
  onSelectDeviceHistory: (deviceId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  devices,
  loading,
  error,
  onRefresh,
  onOpenAddDevice,
  onSelectDeviceHistory,
}) => {
  const {timeZone} = useTimeZone();
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const totals = useMemo(() => {
    let activePower = 0;
    let reportingCount = 0;
    let staleCount = 0;
    for (const d of devices) {
      if (d.latest) {
        reportingCount += 1;
        activePower += d.latest.power;
        if (isTelemetryStale(d.latest.timestamp)) staleCount += 1;
      }
    }
    return {activePower, reportingCount, staleCount};
  }, [devices]);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Dashboard
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {devices.length} {devices.length === 1 ? 'meter' : 'meters'} ·{' '}
            {totals.reportingCount} reporting
            {totals.staleCount > 0 ? ` · ${totals.staleCount} stale` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="min-h-[42px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setAddMenuOpen((prev) => !prev)}
              aria-expanded={addMenuOpen}
              aria-haspopup="menu"
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add device</span>
            </button>
            {addMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setAddMenuOpen(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  className="absolute right-0 mt-2 z-30 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-1.5 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      onOpenAddDevice('ble');
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-3 rounded-lg text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Bluetooth className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Automatic Registration</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      onOpenAddDevice('manual');
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-3 rounded-lg text-left text-sm text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Manual registration</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>



      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="text-xs font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Aggregate Power Strip */}
      {!loading && devices.length > 0 && (
        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-5 py-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Combined latest load</p>
            <p className="mt-1 text-2xl font-semibold tabular-data text-slate-900 dark:text-slate-100">
              {formatPower(totals.activePower)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-5 py-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">Reporting meters</p>
            <p className="mt-1 text-2xl font-semibold tabular-data text-slate-900 dark:text-slate-100">
              {totals.reportingCount} / {devices.length}
            </p>
          </div>
        </div>
      )}

      {/* Loading Skeletons */}
      {loading && devices.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4 animate-pulse"
            >
              <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            </div>
          ))}
        </div>
      ) : devices.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-14 text-center">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No energy meters registered yet
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Provision a new ESP32 energy meter over Web Bluetooth, or register an already-provisioned meter manually.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onOpenAddDevice('ble')}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
            >
              <Bluetooth className="w-4 h-4" />
              <span>Provision via BLE</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenAddDevice('manual')}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Manual registration</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((device) => {
            const latest = device.latest;
            const stale = latest ? isTelemetryStale(latest.timestamp) : false;

            return (
              <article
                key={device.device_id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                        {device.display_name}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        <span className="font-mono">{device.device_id}</span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                        !latest
                          ? 'text-slate-500 dark:text-slate-400'
                          : stale
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {!latest ? 'Awaiting data' : stale ? 'Stale' : 'Live'}
                    </span>
                  </div>

                  {latest ? (
                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 pt-4 border-t border-slate-100 dark:border-slate-800/80">
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Active power</dt>
                        <dd className="mt-0.5 text-lg font-semibold tabular-data text-slate-900 dark:text-slate-100">
                          {formatPower(latest.power)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Energy (cum.)</dt>
                        <dd className="mt-0.5 text-lg font-semibold tabular-data text-slate-900 dark:text-slate-100">
                          {formatEnergy(latest.energy)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Voltage</dt>
                        <dd className="mt-0.5 text-sm font-medium tabular-data text-slate-800 dark:text-slate-200">
                          {formatVoltage(latest.voltage)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Current</dt>
                        <dd className="mt-0.5 text-sm font-medium tabular-data text-slate-800 dark:text-slate-200">
                          {formatCurrent(latest.current)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Frequency</dt>
                        <dd className="mt-0.5 text-xs tabular-data text-slate-700 dark:text-slate-300">
                          {formatFrequency(latest.frequency)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500 dark:text-slate-400">Power factor</dt>
                        <dd className="mt-0.5 text-xs tabular-data text-slate-700 dark:text-slate-300">
                          {formatPowerFactor(latest.power_factor)}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-sm text-slate-500 dark:text-slate-400">
                      No telemetry received yet. Confirm the meter has Wi-Fi, Supabase config, and matching secret.
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                  <span
                    className="truncate tabular-data"
                    title={latest ? formatTimestamp(latest.timestamp, timeZone) : undefined}
                  >
                    {latest
                      ? `${formatTimestamp(latest.timestamp, timeZone)} · ${formatRelativeAge(latest.timestamp)}`
                      : 'No timestamp'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectDeviceHistory(device.device_id)}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    History
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
