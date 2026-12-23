import { WindowControls } from './WindowControls';
import { scanTargetFor } from '../scanTargets';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FastScanButton } from './FastScanButton';
import { HistoryButtons } from './HistoryButtons';
import { PaletteButton } from './PaletteButton';
import { ScanButton } from './ScanButton';
import { ScanProgressText } from './ScanProgressText';

/** Minimal right-pane top bar: clean "Overview" title on Overview, scan target & controls on scan views. */
export function TopBar() {
  const hasResults = useAppStore((s) => s.root !== null);
  const view = useAppStore((s) => s.resultView);
  const scanning = useAppStore((s) => s.scanning);
  const isMac = useAppStore((s) => s.isMac);
  const target = useAppStore((s) => s.target);
  const scanTarget = useAppStore((s) => s.scanTarget);
  const source = useAppStore((s) => s.resultSource);
  const resultTarget = useAppStore((s) => s.resultTarget);
  const lastScan = useAppStore((s) => s.recentScans.find((entry) => entry.target === s.resultTarget));
  const isSnapshot = source.kind === 'snapshot';
  const onSettings = view === 'settings';
  const onOverview = !scanning && view === 'overview';
  // Next to the progress stands what is being scanned; a snapshot view shows what the snapshot
  // holds, not the sidebar selection.
  const shownTarget = scanning
    ? scanTarget
    : isSnapshot && resultTarget !== null
      ? resultTarget
      : target === null ? null : scanTargetFor(target);
  return (
    <header className="topbar" data-tauri-drag-region>
      <HistoryButtons />
      {onSettings ? (
        <>
          <h1 className="topbar-title" data-tauri-drag-region>{strings.settings}</h1>
          {scanning && <ScanProgressText />}
        </>
      ) : onOverview ? (
        <h1 className="topbar-title" data-tauri-drag-region>{strings.overviewTitle}</h1>
      ) : !hasResults && !scanning && view === 'map' ? (
        <h1 className="topbar-title" data-tauri-drag-region>{strings.mapTitle}</h1>
      ) : hasResults ? (
        <div className="topbar-controls">
          {shownTarget && (
            <span className="topbar-target" title={shownTarget} aria-label={strings.topbarTargetLabel(shownTarget)}>
              {shownTarget}
            </span>
          )}
          {isSnapshot && <span className="badge snapshot-badge">{strings.snapshotBadge}</span>}
          {!isSnapshot && !scanning && lastScan && shownTarget === resultTarget && (
            <time className="last-scan" dateTime={new Date(lastScan.finishedAt).toISOString()}
              title={new Date(lastScan.finishedAt).toLocaleString()}>
              Scanned {new Date(lastScan.finishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </time>
          )}
          <ScanButton compact />
          <FastScanButton />
          {scanning && <ScanProgressText />}
        </div>
      ) : null}
      <div className="caption-space" data-tauri-drag-region />
      <PaletteButton />
      {!isMac && <WindowControls />}
    </header>
  );
}
