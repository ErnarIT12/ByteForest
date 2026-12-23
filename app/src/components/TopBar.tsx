import { WindowControls } from './WindowControls';
import { scanTargetFor } from '../scanTargets';
import { formatTime, formatUnixMsFull } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FastScanButton } from './FastScanButton';
import { PathText } from './FileName';
import { HistoryButtons } from './HistoryButtons';
import { PaletteButton } from './PaletteButton';
import { ScanButton } from './ScanButton';
import { ScanProgressText } from './ScanProgressText';

/** The bar over every view: its title, or the shown location with what can be done with it, and a running scan. */
export function TopBar() {
  const hasResult = useAppStore((s) => s.root !== null);
  const view = useAppStore((s) => s.resultView);
  const scanning = useAppStore((s) => s.scanning);
  const isMac = useAppStore((s) => s.isMac);
  // The views of a result have its name as their heading, and the first scan has one on the map.
  const title = view === 'settings' ? strings.settings
    : view === 'overview' ? strings.overviewTitle
    : view === 'map' && !hasResult && !scanning ? strings.mapTitle
    : null;
  const ofResult = title === null && hasResult;
  // The first scan fills the map; everywhere else it is told, and can be stopped, up here.
  const showsScan = scanning && (hasResult || view !== 'map');
  return (
    <header className="topbar" data-tauri-drag-region>
      <HistoryButtons />
      {title && <h1 className="topbar-title" data-tauri-drag-region>{title}</h1>}
      {(ofResult || showsScan) && (
        <div className="topbar-controls">
          {ofResult && <ShownTarget />}
          <ScanButton compact />
          {ofResult && <FastScanButton />}
          {showsScan && <ScanProgressText />}
        </div>
      )}
      <div className="caption-space" data-tauri-drag-region />
      <PaletteButton />
      {!isMac && <WindowControls />}
    </header>
  );
}

/** What is on screen, and since when; while another scan runs, what is being scanned. */
function ShownTarget() {
  const scanning = useAppStore((s) => s.scanning);
  const target = useAppStore((s) => s.target);
  const scanTarget = useAppStore((s) => s.scanTarget);
  const source = useAppStore((s) => s.resultSource);
  const resultTarget = useAppStore((s) => s.resultTarget);
  const isSnapshot = source.kind === 'snapshot';
  // A snapshot view shows what the snapshot holds, not the sidebar selection.
  const shown = scanning ? scanTarget
    : isSnapshot && resultTarget !== null ? resultTarget
    : target === null ? null : scanTargetFor(target);
  return (
    <>
      {shown && (
        <span className="topbar-target" title={shown}>
          <span className="sr-only">{strings.topbarTargetLabel}</span>
          <PathText path={shown} />
        </span>
      )}
      {isSnapshot && <span className="badge snapshot-badge">{strings.snapshotBadge}</span>}
      {source.kind === 'live' && source.finished_unix_ms && !scanning && shown === resultTarget && (
        <time className="last-scan" dateTime={new Date(source.finished_unix_ms).toISOString()}
          title={formatUnixMsFull(source.finished_unix_ms)}>
          {strings.scannedAt(formatTime(source.finished_unix_ms))}
        </time>
      )}
    </>
  );
}
