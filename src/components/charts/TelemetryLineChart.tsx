import React, {useId, useMemo, useState} from 'react';
import {useTimeZone} from '../../context/TimeZoneContext';
import {formatShortDateTime} from '../../lib/format';

export interface ChartPoint {
  timestamp: string;
  tsMs: number;
  value: number;
}

interface TelemetryLineChartProps {
  title: string;
  unit: string;
  decimals: number;
  strokeClassName: string;
  strokeHex: string;
  points: ChartPoint[];
}

const WIDTH = 680;
const HEIGHT = 210;
const PAD_LEFT = 54;
const PAD_RIGHT = 18;
const PAD_TOP = 16;
const PAD_BOTTOM = 30;

export const TelemetryLineChart: React.FC<TelemetryLineChartProps> = ({
  title,
  unit,
  decimals,
  strokeClassName,
  strokeHex,
  points,
}) => {
  const {timeZone} = useTimeZone();
  const gradId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const metrics = useMemo(() => {
    if (points.length === 0) return null;
    const values = points.map((p) => p.value);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const avg = values.reduce((acc, v) => acc + v, 0) / values.length;
    const span = rawMax - rawMin;
    const padding = span > 0 ? span * 0.12 : Math.max(Math.abs(rawMax) * 0.08, 1);
    const yMin = Math.max(0, rawMin - padding);
    const yMax = rawMax + padding;
    const tMin = points[0].tsMs;
    const tMax = points[points.length - 1].tsMs;
    return {rawMin, rawMax, avg, yMin, yMax, tMin, tMax};
  }, [points]);

  if (!metrics || points.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{unit}</span>
        </div>
        <div className="mt-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          No telemetry points recorded in this time range.
        </div>
      </section>
    );
  }

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const toX = (tsMs: number, idx: number) => {
    if (points.length === 1 || metrics.tMax === metrics.tMin) {
      return PAD_LEFT + (points.length === 1 ? plotW / 2 : (idx / (points.length - 1)) * plotW);
    }
    return PAD_LEFT + ((tsMs - metrics.tMin) / (metrics.tMax - metrics.tMin)) * plotW;
  };

  const toY = (val: number) => {
    const denom = metrics.yMax - metrics.yMin || 1;
    return PAD_TOP + plotH - ((val - metrics.yMin) / denom) * plotH;
  };

  const coords = points.map((p, i) => ({
    x: toX(p.tsMs, i),
    y: toY(p.value),
    point: p,
  }));

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD_TOP + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD_TOP + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [0, 0.5, 1].map((t) => {
    const value = metrics.yMin + (metrics.yMax - metrics.yMin) * t;
    return {y: toY(value), label: value.toFixed(decimals === 3 ? 2 : decimals)};
  });

  const xTicks =
    coords.length === 1
      ? [{x: coords[0].x, label: formatShortDateTime(coords[0].point.timestamp, timeZone)}]
      : [
          {x: coords[0].x, label: formatShortDateTime(coords[0].point.timestamp, timeZone)},
          {
            x: coords[Math.floor(coords.length / 2)].x,
            label: formatShortDateTime(coords[Math.floor(coords.length / 2)].point.timestamp, timeZone),
          },
          {
            x: coords[coords.length - 1].x,
            label: formatShortDateTime(coords[coords.length - 1].point.timestamp, timeZone),
          },
        ];

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * WIDTH;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length; i++) {
      const dist = Math.abs(coords[i].x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  const active = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {hoverIdx !== null ? formatShortDateTime(active.point.timestamp, timeZone, true) : 'Latest reading'}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
          <span className={`tabular-data text-sm font-semibold ${strokeClassName}`}>
            {active.point.value.toFixed(decimals)} {unit}
          </span>
          <span className="tabular-data">Min {metrics.rawMin.toFixed(decimals)}</span>
          <span className="tabular-data">Avg {metrics.avg.toFixed(decimals)}</span>
          <span className="tabular-data">Max {metrics.rawMax.toFixed(decimals)}</span>
        </div>
      </div>

      <div className="mt-4 w-full">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full h-auto block cursor-crosshair touch-pan-y select-none"
          role="img"
          aria-label={`${title} trend chart in ${unit}`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeHex} stopOpacity="0.16" />
              <stop offset="100%" stopColor={strokeHex} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y Labels */}
          {yTicks.map((tick, i) => (
            <g key={i}>
              <line
                x1={PAD_LEFT}
                x2={WIDTH - PAD_RIGHT}
                y1={tick.y}
                y2={tick.y}
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth={1}
              />
              <text
                x={PAD_LEFT - 8}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {/* Area & Line */}
          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {coords.length > 1 && (
            <path
              d={linePath}
              fill="none"
              stroke={strokeHex}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Crosshair & Active Point */}
          {hoverIdx !== null && (
            <line
              x1={active.x}
              x2={active.x}
              y1={PAD_TOP}
              y2={PAD_TOP + plotH}
              className="stroke-slate-400 dark:stroke-slate-600"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}
          <circle cx={active.x} cy={active.y} r={4} fill={strokeHex} />

          {/* X Axis Labels */}
          {xTicks.map((tick, i) => (
            <text
              key={i}
              x={tick.x}
              y={HEIGHT - 8}
              textAnchor={
                xTicks.length === 1
                  ? 'middle'
                  : i === 0
                    ? 'start'
                    : i === xTicks.length - 1
                      ? 'end'
                      : 'middle'
              }
              className="fill-slate-500 dark:fill-slate-400 font-mono text-[10px]"
            >
              {tick.label}
            </text>
          ))}
        </svg>
      </div>
    </section>
  );
};
