import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  LayoutDashboard,
  Moon,
  Plus,
  Settings,
  Sun,
  Zap,
} from 'lucide-react';
import {AddDeviceModal} from './components/AddDeviceModal';
import {AuthGate} from './components/AuthGate';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {DashboardView} from './components/views/DashboardView';
import {HistoryView} from './components/views/HistoryView';
import {SettingsView} from './components/views/SettingsView';
import {SummaryView} from './components/views/SummaryView';
import {TrendsView} from './components/views/TrendsView';
import {AuthProvider, useAuth} from './context/AuthContext';
import {TimeZoneProvider} from './context/TimeZoneContext';
import {useAutoRefresh} from './hooks/useAutoRefresh';
import {useTheme} from './hooks/useTheme';
import {
  fetchDeviceProfiles,
  fetchLatestTelemetryByDevice,
} from './lib/api';
import {reportError} from './lib/errors';
import type {AppTab, DeviceProfile, DeviceWithLatest, TelemetryRow} from './types/energy';

const NAV_ITEMS: Array<{id: AppTab; label: string; icon: React.ComponentType<{className?: string}>}> = [
  {id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard},
  {id: 'history', label: 'History', icon: Clock},
  {id: 'summary', label: 'Summary', icon: BarChart3},
  {id: 'trends', label: 'Trends', icon: Activity},
  {id: 'settings', label: 'Settings', icon: Settings},
];

const AuthenticatedShell: React.FC = () => {
  const {user} = useAuth();
  const {theme, setTheme, toggleTheme} = useTheme();

  const [tab, setTab] = useState<AppTab>('dashboard');
  const [profiles, setProfiles] = useState<DeviceProfile[]>([]);
  const [latestMap, setLatestMap] = useState<Record<string, TelemetryRow | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalMode, setAddModalMode] = useState<'ble' | 'manual'>('ble');
  const [historyFocusDeviceId, setHistoryFocusDeviceId] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (options?: {silent?: boolean}) => {
      if (!user) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const fetchedProfiles = await fetchDeviceProfiles();
        setProfiles(fetchedProfiles);
        const ids = fetchedProfiles.map((p) => p.device_id);
        if (ids.length > 0) {
          const latest = await fetchLatestTelemetryByDevice(ids);
          setLatestMap(latest);
        } else {
          setLatestMap({});
        }
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(reportError('loadOverview', err, 'Could not load your meters. Please try again.'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user],
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Pull new telemetry rows every minute matching the ESP32 upload cadence.
  useAutoRefresh(() => loadOverview({silent: true}), Boolean(user));

  const devicesWithLatest: DeviceWithLatest[] = useMemo(() => {
    return profiles.map((profile) => ({
      ...profile,
      latest: latestMap[profile.device_id] ?? null,
    }));
  }, [profiles, latestMap]);

  const openAddDevice = (mode: 'ble' | 'manual') => {
    setAddModalMode(mode);
    setAddModalOpen(true);
  };

  return (
    <div className="min-h-dvh flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 lg:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] z-30">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-900 dark:bg-blue-600 text-white shrink-0">
            <Zap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight whitespace-nowrap">
            EnergyMeter
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map(({id, label, icon: Icon}) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3 rounded-lg text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <PWAInstallButton compact />
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 md:pl-60 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Mobile Top Bar (52px) */}
        <header className="md:hidden sticky top-0 z-30 h-[52px] px-4 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-sm">
          <div className="inline-flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-900 dark:bg-blue-600 text-white">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-tight">EnergyMeter</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openAddDevice('ble')}
              aria-label="Add device"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-blue-600 text-white cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10">
          {tab === 'dashboard' && (
            <DashboardView
              devices={devicesWithLatest}
              loading={loading}
              error={error}
              onRefresh={() => void loadOverview()}
              onOpenAddDevice={openAddDevice}
              onSelectDeviceHistory={(deviceId) => {
                setHistoryFocusDeviceId(deviceId);
                setTab('history');
              }}
            />
          )}
          {tab === 'history' && (
            <HistoryView devices={devicesWithLatest} initialDeviceId={historyFocusDeviceId} />
          )}
          {tab === 'summary' && (
            <SummaryView hasDevices={devicesWithLatest.length > 0} />
          )}
          {tab === 'trends' && <TrendsView devices={devicesWithLatest} />}
          {tab === 'settings' && (
            <SettingsView
              theme={theme}
              onSetTheme={setTheme}
              devices={devicesWithLatest}
              onDataChanged={loadOverview}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (60px, well under 15% cap with 52px top bar) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 h-[60px] pb-safe border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-sm"
      >
        {NAV_ITEMS.map(({id, label, icon: Icon}) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="truncate max-w-full px-1">{label}</span>
            </button>
          );
        })}
      </nav>

      <AddDeviceModal
        isOpen={addModalOpen}
        initialMode={addModalMode}
        onClose={() => setAddModalOpen(false)}
        onDeviceRegistered={loadOverview}
      />

      <OfflineIndicator />
    </div>
  );
};

const RootRouter: React.FC = () => {
  const {user, loading, configured} = useAuth();
  const {theme, toggleTheme} = useTheme();

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300 text-sm">
        Restoring session…
      </div>
    );
  }

  if (!configured || !user) {
    return <AuthGate theme={theme} onToggleTheme={toggleTheme} />;
  }

  return <AuthenticatedShell />;
};

export default function App() {
  return (
    <AuthProvider>
      <TimeZoneProvider>
        <RootRouter />
      </TimeZoneProvider>
    </AuthProvider>
  );
}
