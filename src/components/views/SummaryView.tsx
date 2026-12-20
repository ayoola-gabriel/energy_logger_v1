import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AlertCircle, RefreshCw} from 'lucide-react';
import {useTimeZone} from '../../context/TimeZoneContext';
import {useAutoRefresh} from '../../hooks/useAutoRefresh';
import {fetchEnergySummary} from '../../lib/api';
import {reportError} from '../../lib/errors';
import {
  formatCurrent,
  formatEnergy,
  formatPower,
  formatVoltage,
  getStartOfDayInTimeZone,
  parseDatetimeLocalInTimeZone,
  toDatetimeLocalValue,
} from '../../lib/format';
import type {EnergySummaryRow} from '../../types/energy';
import {EnergyBarChart} from '../charts/EnergyBarChart';

interface SummaryViewProps {
  hasDevices: boolean;
}

type RangePreset = 'today' | '24h' | '7d' | '30d' | 'custom';

function computePresetBounds(preset: RangePreset, timeZone: string): {start: Date; end: Date} {
  const end = new Date();
  let start: Date;
  if (preset === 'today') {
    start = getStartOfDayInTimeZone(end, timeZone);
  } else if (preset === '24h') {
    start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
  } else if (preset === '7d') {
    start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else {
    start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
  return {start, end};
}

export const SummaryView: React.FC<SummaryViewProps> = ({hasDevices}) => {
  const {timeZone, timeZoneShort} = useTimeZone();
  const [preset, setPreset] = useState<RangePreset>('7d');
  const [customStart, setCustomStart] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), timeZone),
  );
  const [customEnd, setCustomEnd] = useState(() => toDatetimeLocalValue(new Date(), timeZone));
  const [rows, setRows] = useState<EnergySummaryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prevTimeZoneRef = useRef(timeZone);

  useEffect(() => {
    const prevTz = prevTimeZoneRef.current;
    if (prevTz === timeZone) return;
    prevTimeZoneRef.current = timeZone;
    setCustomStart((prev) => {
      const parsed = parseDatetimeLocalInTimeZone(prev, prevTz);
      return parsed ? toDatetimeLocalValue(parsed, timeZone) : prev;
    });
    setCustomEnd((prev) => {
      const parsed = parseDatetimeLocalInTimeZone(prev, prevTz);
      return parsed ? toDatetimeLocalValue(parsed, timeZone) : prev;
    });
  }, [timeZone]);

  const loadSummary = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!hasDevices) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        let start: Date;
        let end: Date;
        if (preset === 'custom') {
          const parsedStart = parseDatetimeLocalInTimeZone(customStart, timeZone);
          const parsedEnd = parseDatetimeLocalInTimeZone(customEnd, timeZone);
          if (!parsedStart || !parsedEnd || parsedStart >= parsedEnd) {
            throw new Error('Start time must be before end time.');
          }
          start = parsedStart;
          end = parsedEnd;
        } else {
          const bounds = computePresetBounds(preset, timeZone);
          start = bounds.start;
          end = bounds.end;
        }

        const data = await fetchEnergySummary({
          startIso: start.toISOString(),
          endIso: end.toISOString(),
        });
        setRows(data);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(reportError('SummaryView', err, 'Could not load summary. Please try again.'));
          setRows([]);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [hasDevices, preset, customStart, customEnd, timeZone],
  );

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  // Refresh rolling interval summaries every minute (skip fixed custom bounds).
  useAutoRefresh(() => loadSummary({silent: true}), hasDevices && preset !== 'custom');

  const aggregate = useMemo(() => {
    let totalKwh = 0;
    let totalSamples = 0;
    let peakPower: number | null = null;
    let totalResets = 0;
    for (const r of rows) {
      totalKwh += r.energy_kwh;
      totalSamples += r.sample_count;
      totalResets += r.reset_count;
      if (r.peak_power_w !== null) {
        peakPower = peakPower === null ? r.peak_power_w : Math.max(peakPower, r.peak_power_w);
      }
    }
    const topConsumer = rows.length > 0 && rows[0].energy_kwh > 0 ? rows[0] : null;
    return {totalKwh, totalSamples, peakPower, totalResets, topConsumer};
  }, [rows]);

  if (!hasDevices) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Summary</h1>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          Add an energy meter first to review interval consumption summaries.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Summary</h1>
          {/* <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Interval energy computed server-side from cumulative counter deltas (reset &amp; rollover safe)
          </p> */}
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          className="min-h-[42px] inline-flex items-center gap-2 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {id: 'today', label: 'Today'},
              {id: '24h', label: '24h'},
              {id: '7d', label: '7 days'},
              {id: '30d', label: '30 days'},
              {id: 'custom', label: 'Custom'},
            ] as const
          ).map((item) => {
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="summary-start" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              Start ({timeZoneShort})
            </label>
            <input
              id="summary-start"
              type="datetime-local"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="mt-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="summary-end" className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              End ({timeZoneShort})
            </label>
            <input
              id="summary-end"
              type="datetime-local"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="mt-1 min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="min-h-[42px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
          >
            Apply range
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Aggregate KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total interval energy</p>
          <p className="mt-1 text-2xl font-semibold tabular-data">
            {loading ? '—' : formatEnergy(aggregate.totalKwh)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {aggregate.totalSamples.toLocaleString()} samples
            {aggregate.totalResets > 0 ? ` · ${aggregate.totalResets} counter reset(s) handled` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Peak active power</p>
          <p className="mt-1 text-2xl font-semibold tabular-data">
            {loading ? '—' : formatPower(aggregate.peakPower)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Across selected meters
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Highest energy consumer</p>
          <p className="mt-1 text-lg font-semibold truncate text-blue-600 dark:text-blue-400">
            {loading ? '—' : aggregate.topConsumer ? aggregate.topConsumer.display_name : 'No usage recorded'}
          </p>
          <p className="mt-1 text-xs tabular-data text-slate-500 dark:text-slate-400">
            {aggregate.topConsumer ? formatEnergy(aggregate.topConsumer.energy_kwh) : '0.000 kWh'}
          </p>
        </div>
      </div>

      {/* Comparison Bar Chart */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Consumption by device (kWh)
        </h2>
        <div className="mt-4">
          {loading ? (
            <div className="space-y-3 animate-pulse">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-8 rounded bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : (
            <EnergyBarChart rows={rows} />
          )}
        </div>
      </section>

      {/* Breakdown Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold">Per-device interval breakdown</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Device</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Interval kWh</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Avg power</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Peak power</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Avg voltage</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Avg current</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Samples</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Resets</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs sm:text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    {loading ? 'Calculating summary…' : 'No meters matched the current selection.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.device_id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {row.display_name}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {row.device_id}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-data font-medium whitespace-nowrap">
                      {formatEnergy(row.energy_kwh)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {formatPower(row.avg_power_w)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {formatPower(row.peak_power_w)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {formatVoltage(row.avg_voltage_v)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {formatCurrent(row.avg_current_a)}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {row.sample_count}
                    </td>
                    <td className="py-3 px-4 text-right tabular-data whitespace-nowrap">
                      {row.reset_count}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
