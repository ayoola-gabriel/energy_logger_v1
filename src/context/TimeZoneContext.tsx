import React, {createContext, useCallback, useContext, useMemo, useState} from 'react';
import {
  getBrowserTimeZone,
  getTimeZoneOffsetLabel,
  getTimeZoneShortName,
  isValidTimeZone,
  resolveTimeZone,
} from '../lib/format';

const STORAGE_KEY = 'energymeter-timezone';

const FALLBACK_TIME_ZONES = [
  'UTC',
  'Africa/Lagos',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Pacific/Auckland',
];

export function getAvailableTimeZones(): string[] {
  try {
    const intlWithSupported = Intl as typeof Intl & {
      supportedValuesOf?: (key: 'timeZone') => string[];
    };
    const list = intlWithSupported.supportedValuesOf?.('timeZone');
    if (Array.isArray(list) && list.length > 0) {
      return list.includes('UTC') ? list : ['UTC', ...list];
    }
  } catch {
    // Fall back to curated IANA list below
  }
  return FALLBACK_TIME_ZONES;
}

function getInitialPreference(): string {
  if (typeof window === 'undefined') return 'auto';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'auto') return 'auto';
    if (stored && isValidTimeZone(stored)) return stored;
  } catch {
    // Ignore storage read errors
  }
  return 'auto';
}

interface TimeZoneContextValue {
  /** 'auto' or an explicit IANA timezone ID (e.g. 'Africa/Lagos', 'UTC'). */
  timeZonePref: string;
  /** Resolved browser-detected IANA timezone ID. */
  browserTimeZone: string;
  /** Active IANA timezone ID used for all formatting and interval bounds. */
  timeZone: string;
  /** Short localized timezone abbreviation (e.g. 'PST', 'WAT', 'GMT', 'UTC'). */
  timeZoneShort: string;
  /** Offset label relative to UTC (e.g. 'UTC-08:00', 'UTC+01:00'). */
  timeZoneOffset: string;
  setTimeZonePref: (pref: string) => void;
}

const TimeZoneContext = createContext<TimeZoneContextValue | null>(null);

export const TimeZoneProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const browserTimeZone = useMemo(() => getBrowserTimeZone(), []);
  const [timeZonePref, setPrefState] = useState<string>(getInitialPreference);

  const setTimeZonePref = useCallback((next: string) => {
    const valid = next === 'auto' || isValidTimeZone(next) ? next : 'auto';
    setPrefState(valid);
    try {
      window.localStorage.setItem(STORAGE_KEY, valid);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const value = useMemo<TimeZoneContextValue>(() => {
    const timeZone = resolveTimeZone(timeZonePref);
    const now = new Date();
    return {
      timeZonePref,
      browserTimeZone,
      timeZone,
      timeZoneShort: getTimeZoneShortName(timeZone, now),
      timeZoneOffset: getTimeZoneOffsetLabel(timeZone, now),
      setTimeZonePref,
    };
  }, [timeZonePref, browserTimeZone, setTimeZonePref]);

  return <TimeZoneContext.Provider value={value}>{children}</TimeZoneContext.Provider>;
};

export function useTimeZone(): TimeZoneContextValue {
  const ctx = useContext(TimeZoneContext);
  if (!ctx) {
    const browserTimeZone = getBrowserTimeZone();
    return {
      timeZonePref: 'auto',
      browserTimeZone,
      timeZone: browserTimeZone,
      timeZoneShort: getTimeZoneShortName(browserTimeZone),
      timeZoneOffset: getTimeZoneOffsetLabel(browserTimeZone),
      setTimeZonePref: () => undefined,
    };
  }
  return ctx;
}
