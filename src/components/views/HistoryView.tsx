import React, {useCallback, useEffect, useState} from 'react';
import {AlertCircle, ChevronLeft, ChevronRight, RefreshCw} from 'lucide-react';
import {useTimeZone} from '../../context/TimeZoneContext';
import {useAutoRefresh} from '../../hooks/useAutoRefresh';
import {fetchTelemetryHistory} from '../../lib/api';
import {reportError} from '../../lib/errors';
import {
  formatCurrent,
  formatEnergy,
  formatFrequency,
  formatPower,
  formatPowerFactor,
  formatTimestamp,
  formatVoltage,
} from '../../lib/format';
import type {DeviceWithLatest, TelemetryRow} from '../../types/energy';

interface HistoryViewProps {
  devices: DeviceWithLatest[];
  initialDeviceId: string | null;
}

const PAGE_SIZE = 20;

export const HistoryView: React.FC<HistoryViewProps> = ({devices, initialDeviceId}) => {
  const {timeZone, timeZoneShort} = useTimeZone();
  const [selectedId, setSelectedId] = useState<string>(
    initialDeviceId ?? devices[0]?.device_id ?? '',
  );
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<TelemetryRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialDeviceId && devices.some((d) => d.device_id === initialDeviceId)) {
      setSelectedId(initialDeviceId);
      setPage(0);
    } else if (!selectedId && devices.length > 0) {
      setSelectedId(devices[0].device_id);
      setPage(0);
    }
  }, [initialDeviceId, devices, selectedId]);

  const loadHistory = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!selectedId) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await fetchTelemetryHistory(selectedId, page, PAGE_SIZE);
        setRows(res.rows);
        setTotalCount(res.totalCount);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(reportError('HistoryView', err, 'Could not load history. Please try again.'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedId, page],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Keep page 0 up to date automatically as new 1-minute rows arrive.
  useAutoRefresh(() => loadHistory({silent: true}), Boolean(selectedId) && page === 0);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  if (devices.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">History</h1>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Add an energy meter first to inspect its telemetry history.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">History</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Newest telemetry records first · {PAGE_SIZE} per page
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loading}
          className="min-h-[42px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Device Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {devices.map((d) => {
          const active = d.device_id === selectedId;
          return (
            <button
              key={d.device_id}
              type="button"
              onClick={() => {
                setSelectedId(d.device_id);
                setPage(0);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {d.display_name}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Fewer-than-20 Notice */}
      {!loading && !error && totalCount > 0 && totalCount < PAGE_SIZE && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Showing all {totalCount} available {totalCount === 1 ? 'record' : 'records'} (fewer than {PAGE_SIZE} exist for this device yet).
        </p>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Timestamp ({timeZoneShort})</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Voltage</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Current</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Power</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Energy (cum.)</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Frequency</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">PF</th>
                <th className="py-3 px-4 whitespace-nowrap">Record ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
              {loading && rows.length === 0 ? (
                Array.from({length: 6}).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={8} className="py-3.5 px-4">
                      <div className="h-4 rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    No telemetry records have been uploaded for this meter yet.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 tabular-data whitespace-nowrap text-slate-900 dark:text-slate-100">
                      {formatTimestamp(row.timestamp, timeZone)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap">
                      {formatVoltage(row.voltage)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap">
                      {formatCurrent(row.current)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">
                      {formatPower(row.power)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap">
                      {formatEnergy(row.energy)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap">
                      {formatFrequency(row.frequency)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-data whitespace-nowrap">
                      {formatPowerFactor(row.power_factor)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {row.id}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
          <span className="tabular-data">
            {totalCount === 0
              ? '0 records'
              : `Showing ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, totalCount)} of ${totalCount}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="min-h-[38px] inline-flex items-center gap-1 px-3 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <span className="tabular-data px-1">
              {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="min-h-[38px] inline-flex items-center gap-1 px-3 rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
