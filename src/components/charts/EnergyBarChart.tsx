import React from 'react';
import type {EnergySummaryRow} from '../../types/energy';

interface EnergyBarChartProps {
  rows: EnergySummaryRow[];
}

export const EnergyBarChart: React.FC<EnergyBarChartProps> = ({rows}) => {
  const maxVal = Math.max(...rows.map((r) => r.energy_kwh), 0);

  if (rows.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
        No device data available for this interval.
      </div>
    );
  }

  return (
    <div className="space-y-3" role="img" aria-label="Interval energy consumption comparison by device">
      {rows.map((row, idx) => {
        const pct = maxVal > 0 ? Math.max(0, Math.min(100, (row.energy_kwh / maxVal) * 100)) : 0;
        const isTop = idx === 0 && row.energy_kwh > 0;
        return (
          <div key={row.device_id} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 text-xs sm:text-sm">
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {row.display_name}
                {isTop && (
                  <span className="ml-2 text-xs font-normal text-blue-600 dark:text-blue-400">
                    · Highest usage
                  </span>
                )}
              </span>
              <span className="tabular-data shrink-0 text-slate-700 dark:text-slate-300">
                {row.energy_kwh.toFixed(3)} kWh
              </span>
            </div>
            <div className="h-2.5 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-sm transition-all duration-200 ${
                  isTop ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-400 dark:bg-slate-500'
                }`}
                style={{width: `${pct}%`}}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
