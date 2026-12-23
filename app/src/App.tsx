import { useEffect, useState } from 'react';
import { DropOverlay } from './components/DropOverlay';
import { ElevationBar } from './components/ElevationBar';
import { EmptyState } from './components/EmptyState';
import { ErrorToast } from './components/ErrorToast';
import { FileActionsHost } from './components/FileActionsHost';
import { Explorer } from './components/Explorer';
import { OverviewView } from './components/OverviewView';
import { ScanAnnouncer } from './components/ScanAnnouncer';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { TopBar } from './components/TopBar';
import { listenToDupesEvents } from './dupesSearch';
import { listenToScanEvents, loadEnvironment } from './scanController';
import { isTypingTarget } from './keys';
import { handleQuitShortcut } from './quitShortcut';
import { useAppStore } from './store';

/** Window shell: full-height sidebar, minimal right-pane top bar, active view and status bar. */
export default function App() {
  const root = useAppStore((s) => s.root);
  const scanId = useAppStore((s) => s.resultScanId);
  const view = useAppStore((s) => s.resultView);
  const scanning = useAppStore((s) => s.scanning);
  const [split, setSplit] = useState(0.55);

  useEffect(() => {
    const signal = { cancelled: false };
    const ready = Promise.all([listenToScanEvents(signal), listenToDupesEvents()]);
    return () => {
      signal.cancelled = true;
      ready.then((all) => all.forEach((unlisten) => unlisten())).catch(() => {});
    };
  }, []);
  useEffect(() => loadEnvironment(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleQuitShortcut(e, useAppStore.getState().isMac)) return;
      if (
        e.key === 'Backspace' &&
        !isTypingTarget(e.target) &&
        useAppStore.getState().resultView !== 'settings'
      ) {
        e.preventDefault();
        useAppStore.getState().goUp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const main =
    view === 'settings' ? (
      <SettingsView />
    ) : !root && (scanning || view === 'map') ? (
      <EmptyState />
    ) : view === 'overview' || !root || scanId === null ? (
      <OverviewView />
    ) : (
      <Explorer key={scanId} root={root} scanId={scanId} split={split} onSplitChange={setSplit} />
    );

  return (
    <div className="app">
      <TopBar />
      <ElevationBar />
      <Sidebar />
      {main}
      <StatusBar />
      <ErrorToast />
      <FileActionsHost />
      <ScanAnnouncer />
      <DropOverlay />
    </div>
  );
}
