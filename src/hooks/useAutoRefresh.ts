import {useEffect, useRef} from 'react';

export const AUTO_REFRESH_INTERVAL_MS = 60_000;

/**
 * Runs a callback on a fixed interval (default: every 60 seconds) while the tab
 * is visible and the browser is online. Automatically runs a catch-up refresh
 * when returning to a tab or coming back online after at least one interval.
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  enabled: boolean = true,
  intervalMs: number = AUTO_REFRESH_INTERVAL_MS,
): void {
  const callbackRef = useRef(callback);
  const lastRunRef = useRef<number>(Date.now());

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    const trigger = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      lastRunRef.current = Date.now();
      void callbackRef.current();
    };

    const id = window.setInterval(trigger, intervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRunRef.current >= intervalMs) {
        trigger();
      }
    };

    const handleOnline = () => {
      trigger();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [enabled, intervalMs]);
}
