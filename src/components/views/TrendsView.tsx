import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {AlertCircle, RefreshCw} from 'lucide-react';
import {useAutoRefresh} from '../../hooks/useAutoRefresh';
import {fetchTelemetryRange} from '../../lib/api';
import {reportError} from '../../lib/errors';
import {parseTelemetryDate} from '../../lib/format';
import type {DeviceWithLatest, TelemetryRow} from '../../types/energy';
import {TelemetryLineChart} from '../charts/TelemetryLineChart';

interface TrendsViewProps {
  devices: DeviceWithLatest[];
}

type TrendRange = '1h' | '6h' | '24h' | '7d';

const RANGE_MS: Record<TrendRange, number> = {
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
};

export const TrendsView: React.FC<TrendsViewProps> = ({devices}) => {
  const [selectedId, setSelectedId] = useState(devices[0]?.device_id ?? '');
  const [range, setRange] = useState<TrendRange>('24h');
  const [rows, setRows] = useState<TelemetryRow[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId && devices.length > 0) {
      setSelectedId(devices[0].device_id);
    }
  }, [devices, selectedId]);

  const loadTrends = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!selectedId) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const end = new Date();
        const start = new Date(end.getTime() - RANGE_MS[range]);
        const res = await fetchTelemetryRange(selectedId, start.toISOString(), end.toISOString(), 600);
        setRows(res.rows);
        setTruncated(res.truncated);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(reportError('TrendsView', err, 'Could not load charts. Please try again.'));
          setRows([]);
          setTruncated(false);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedId, range],
  );

  useEffect(() => {
    void loadTrends();
  }, [loadTrends]);

  useAutoRefresh(() => loadTrends({silent: true}), Boolean(selectedId));

  const series = useMemo(() => {
    const toMs = (ts: string) => parseTelemetryDate(ts)?.getTime() ?? Date.parse(ts);
    const voltage = rows.map((r) => ({
      timestamp: r.timestamp,
      tsMs: toMs(r.timestamp),
      value: r.voltage,
    }));
    const current = rows.map((r) => ({
      timestamp: r.timestamp,
      tsMs: toMs(r.timestamp),
      value: r.current,
    }));
    const power = rows.map((r) => ({
      timestamp: r.timestamp,
      tsMs: toMs(r.timestamp),
      value: r.power,
    }));
    return {voltage, current, power};
  }, [rows]);

  if (devices.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Trends</h1>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Add an energy meter first to plot voltage, current, and power trends.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Trends</h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Voltage, current, and active power over time · Hover or tap charts to inspect values
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTrends()}
          disabled={loading}
          className="min-h-[42px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          {devices.map((d) => {
            const active = d.device_id === selectedId;
            return (
              <button
                key={d.device_id}
                type="button"
                onClick={() => setSelectedId(d.device_id)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer ${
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

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {(['1h', '6h', '24h', '7d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`min-h-[34px] px-3 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
                range === r
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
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

      {truncated && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Showing the first 600 samples in this window for smooth rendering. Choose a shorter time range for full minute-by-minute detail.
        </p>
      )}

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <TelemetryLineChart
            title="Active power"
            unit="W"
            decimals={1}
            strokeClassName="text-blue-600 dark:text-blue-400"
            strokeHex="#2563EB"
            points={series.power}
          />
          <TelemetryLineChart
            title="Voltage"
            unit="V"
            decimals={1}
            strokeClassName="text-emerald-600 dark:text-emerald-400"
            strokeHex="#16A34A"
            points={series.voltage}
          />
          <TelemetryLineChart
            title="Current"
            unit="A"
            decimals={3}
            strokeClassName="text-amber-600 dark:text-amber-400"
            strokeHex="#D97706"
            points={series.current}
          />
        </div>
      )}
    </div>
  );
};
