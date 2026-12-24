import { useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { DropOverlay } from './components/DropOverlay';
import { ElevationBar } from './components/ElevationBar';
import { EmptyState } from './components/EmptyState';
import { FileActionsHost } from './components/FileActionsHost';
import { Explorer } from './components/Explorer';
import { HistoryView } from './components/HistoryView';
import { OverviewView } from './components/OverviewView';
import { ProblemBar } from './components/ProblemBar';
import { ScanAnnouncer } from './components/ScanAnnouncer';
import { SettingsView } from './components/SettingsView';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { TopBar } from './components/TopBar';
import { refreshDrivesOnReturn } from './drives';
import { listenToDupesEvents } from './dupesSearch';
import { useViewFocus } from './hooks/useViewFocus';
import { watchLastInput } from './motion';
import { trackPlaces } from './navHistory';
import { watchPastScans } from './pastScans';
import { listenToScanEvents, loadEnvironment } from './scanController';
import { handleMouseButton, handleShortcut } from './shortcuts';
import { useAppStore } from './store';
import { handleBrowserMenu } from './webviewGuard';

/** Window shell: full-height sidebar, minimal right-pane top bar, active view and status bar. */
export default function App() {
  const root = useAppStore((s) => s.root);
  const scanId = useAppStore((s) => s.resultScanId);
  const view = useAppStore((s) => s.resultView);
  const scanning = useAppStore((s) => s.scanning);
  const [split, setSplit] = useState(0.55);
  useViewFocus(`${view}:${scanId}:${scanning}`);

  useEffect(() => {
    const signal = { cancelled: false };
    const ready = Promise.all([listenToScanEvents(signal), listenToDupesEvents()]);
    return () => {
      signal.cancelled = true;
      ready.then((all) => all.forEach((unlisten) => unlisten())).catch(() => {});
    };
  }, []);
  useEffect(() => {
    loadEnvironment();
    window.addEventListener('focus', refreshDrivesOnReturn);
    return () => window.removeEventListener('focus', refreshDrivesOnReturn);
  }, []);

  useEffect(watchLastInput, []);
  useEffect(trackPlaces, []);
  useEffect(watchPastScans, []);

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      // Developers reach "Inspect" with Shift.
      if (!(import.meta.env.DEV && e.shiftKey)) handleBrowserMenu(e, window.getSelection());
    };
    window.addEventListener('keydown', handleShortcut);
    window.addEventListener('mouseup', handleMouseButton);
    window.addEventListener('contextmenu', onMenu);
    return () => {
      window.removeEventListener('keydown', handleShortcut);
      window.removeEventListener('mouseup', handleMouseButton);
      window.removeEventListener('contextmenu', onMenu);
    };
  }, []);

  const main =
    view === 'settings' ? (
      <SettingsView />
    ) : !root && view === 'map' ? (
      <EmptyState />
    ) : !root && view === 'history' ? (
      <HistoryView />
    ) : view === 'overview' || !root || scanId === null ? (
      <OverviewView />
    ) : null;

  return (
    <div className="app">
      <TopBar />
      <ProblemBar />
      <ElevationBar />
      <Sidebar />
      {main}
      {root && scanId !== null && (
        <Explorer key={scanId} root={root} scanId={scanId} split={split} onSplitChange={setSplit} />
      )}
      <StatusBar />
      <FileActionsHost />
      <ShortcutsDialog />
      <CommandPalette />
      <ScanAnnouncer />
      <DropOverlay />
    </div>
  );
}
