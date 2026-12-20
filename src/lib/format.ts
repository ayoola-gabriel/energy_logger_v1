// Readings older than 5 minutes are flagged as stale (ESP32 uploads once per minute).
export const STALE_THRESHOLD_MS = 5 * 60 * 1000;

export function formatNumber(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

export function formatVoltage(v: number | null | undefined): string {
  return `${formatNumber(v, 1)} V`;
}

export function formatCurrent(a: number | null | undefined): string {
  return `${formatNumber(a, 3)} A`;
}

export function formatPower(w: number | null | undefined): string {
  if (w === null || w === undefined || !Number.isFinite(w)) return '—';
  return `${w.toFixed(1)} W`;
}

export function formatEnergy(kwh: number | null | undefined): string {
  return `${formatNumber(kwh, 3)} kWh`;
}

export function formatFrequency(hz: number | null | undefined): string {
  return `${formatNumber(hz, 1)} Hz`;
}

export function formatPowerFactor(pf: number | null | undefined): string {
  return formatNumber(pf, 2);
}

export function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat(undefined, {timeZone: tz});
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(preference?: string | null): string {
  if (!preference || preference === 'auto') {
    return getBrowserTimeZone();
  }
  return isValidTimeZone(preference) ? preference : getBrowserTimeZone();
}

/**
 * Parses a telemetry timestamp into a Date instant.
 * Naive ISO strings without a timezone suffix (e.g. "2026-12-19T08:15:00")
 * are treated as UTC so they are never misread as local wall-clock time.
 */
export function parseTelemetryDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  let normalized = iso.trim();
  if (!normalized) return null;
  // Convert Postgres space separator ("YYYY-MM-DD HH:mm:ss...") to ISO "T".
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(normalized)) {
    normalized = normalized.replace(' ', 'T');
  }
  const hasZoneSuffix = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(normalized);
  if (!hasZoneSuffix && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(normalized)) {
    normalized = `${normalized}Z`;
  }
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function getTimeZoneShortName(timeZone?: string, date: Date = new Date()): string {
  const tz = resolveTimeZone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(date);
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? tz;
  } catch {
    return tz;
  }
}

function getDatePartsInTimeZone(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((p) => p.type === type)?.value ?? '0';
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
  };

  let hour = lookup('hour');
  if (hour === 24) hour = 0;

  return {
    year: lookup('year'),
    month: lookup('month'),
    day: lookup('day'),
    hour,
    minute: lookup('minute'),
    second: lookup('second'),
  };
}

/**
 * Returns the UTC offset in minutes for the given instant in `timeZone`.
 * Positive east of UTC (e.g. +60 for UTC+01:00), negative west (e.g. -480 for UTC-08:00).
 */
export function getTimeZoneOffsetMinutes(timeZone?: string, date: Date = new Date()): number {
  const tz = resolveTimeZone(timeZone);
  const p = getDatePartsInTimeZone(date, tz);
  const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const roundedDateMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtcMs - roundedDateMs) / 60000);
}

export function getTimeZoneOffsetLabel(timeZone?: string, date: Date = new Date()): string {
  const offsetMin = getTimeZoneOffsetMinutes(timeZone, date);
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function formatTimestamp(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return 'No readings yet';
  const date = parseTelemetryDate(iso);
  if (!date) return iso;
  const tz = resolveTimeZone(timeZone);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: tz,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date);
}

export function formatShortDateTime(
  iso: string | null | undefined,
  timeZone?: string,
  includeZone: boolean = false,
): string {
  if (!iso) return '—';
  const date = parseTelemetryDate(iso);
  if (!date) return iso;
  const tz = resolveTimeZone(timeZone);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: tz,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(includeZone ? {timeZoneName: 'short'} : {}),
  }).format(date);
}

export function formatRelativeAge(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return 'Never';
  const date = parseTelemetryDate(iso);
  if (!date) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - date.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function isTelemetryStale(iso: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!iso) return false;
  const date = parseTelemetryDate(iso);
  if (!date) return true;
  return nowMs - date.getTime() > STALE_THRESHOLD_MS;
}

export function toDatetimeLocalValue(date: Date, timeZone?: string): string {
  const tz = resolveTimeZone(timeZone);
  const p = getDatePartsInTimeZone(date, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/**
 * Interprets a "YYYY-MM-DDTHH:mm" wall-clock string as belonging to `timeZone`
 * and returns the corresponding UTC Date instant (DST-aware).
 */
export function parseDatetimeLocalInTimeZone(value: string, timeZone?: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const tz = resolveTimeZone(timeZone);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');

  const guessUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  // Two-pass offset resolution accurately handles DST transitions.
  const firstOffsetMin = getTimeZoneOffsetMinutes(tz, new Date(guessUtcMs));
  const firstPassMs = guessUtcMs - firstOffsetMin * 60000;
  const secondOffsetMin = getTimeZoneOffsetMinutes(tz, new Date(firstPassMs));
  const resolvedMs = guessUtcMs - secondOffsetMin * 60000;
  const result = new Date(resolvedMs);
  return Number.isNaN(result.getTime()) ? null : result;
}

export function getStartOfDayInTimeZone(date: Date, timeZone?: string): Date {
  const tz = resolveTimeZone(timeZone);
  const p = getDatePartsInTimeZone(date, tz);
  const pad = (n: number) => String(n).padStart(2, '0');
  const startStr = `${p.year}-${pad(p.month)}-${pad(p.day)}T00:00:00`;
  return parseDatetimeLocalInTimeZone(startStr, tz) ?? new Date(date);
}
