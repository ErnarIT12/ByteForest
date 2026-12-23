import { useEffect, useRef, useState } from 'react';
import { setTreemapColorMode, useTreemapColorMode } from '../hooks/useTreemapColorMode';
import { locateNode, type ChangeEntry, type LocationStep, type NodeView } from '../api';
import { useAppStore } from '../store';
import { Breadcrumbs } from './Breadcrumbs';
import { ChangesList } from './ChangesList';
import { CompareBanner } from './CompareBanner';
import { SnapshotBanner } from './SnapshotBanner';
import { HistoryView } from './HistoryView';
import { CleanupView } from './CleanupView';
import { DuplicatesView } from './DuplicatesView';
import { FilesView } from './FilesView';
import { NodeDetailsPanel } from './NodeDetailsPanel';
import { ScanTotals } from './ScanTotals';
import { strings } from '../strings';
import { MapViewToggle } from './MapViewToggle';
import { Splitter } from './Splitter';
import { TreemapCanvas } from './TreemapCanvas';
import { DiffLegend, TreemapLegend } from './TreemapLegend';
import { SunburstCanvas } from './SunburstCanvas';
import { TreePanel } from './TreePanel';

/** Isolated map canvas subscriber so toggling Treemap/Sunburst does not re-render Explorer. */
function DiskMapCanvas() {
  const mapView = useAppStore((s) => s.mapView);
  return mapView === 'sunburst' ? <SunburstCanvas /> : <TreemapCanvas />;
}

/** Isolated inspector subscriber so selection/focus changes do not re-render the whole workspace. */
function InspectorPane({ scanId, rootId, scanSize }: {
  scanId: number;
  rootId: number;
  scanSize: number;
}) {
  const focusId = useAppStore((s) => s.focusId);
  const selected = useAppStore((s) => s.selectedId);
  const generation = useAppStore((s) => s.generation);
  const activeId = selected ?? focusId ?? rootId;
  const heading = selected !== null
    ? 'Selection details'
    : focusId === rootId
      ? 'Scan details'
      : 'Folder details';
  return (
    <aside className="inspector">
      <h2>{heading}</h2>
      <NodeDetailsPanel key={`${scanId}:${activeId}:${generation}`} scanId={scanId} id={activeId} scanSize={scanSize} />
    </aside>
  );
}

/** The Explorer screen: disk map and file browser. */
export function Explorer({ root, scanId, split, onSplitChange }: {
  root: NodeView;
  scanId: number;
  split: number;
  onSplitChange: (value: number) => void;
}) {
  const [treeShare, setTreeShare] = useState(0.43);
  const view = useAppStore((s) => s.resultView);
  const comparing = useAppStore((s) => s.baseline !== null);
  const colorMode = useTreemapColorMode();
  const revealSeq = useAppStore((s) => (s.reveal?.showTree ? s.reveal.seq : 0));

  // Keyed local state resets cleanly when the view or the reveal request changes without
  // calling `setState` synchronously during render.
  const resetKey = String(revealSeq);
  const navKey = `${view}:${resetKey}`;
  const [mapOnlyState, setMapOnlyState] = useState({ key: resetKey, value: false });
  const [changesState, setChangesState] = useState({ key: resetKey, value: false });
  const [navState, setNavState] = useState<{ key: string; opening: boolean; error: string | null }>({
    key: navKey,
    opening: false,
    error: null,
  });

  const mapOnly = mapOnlyState.key === resetKey ? mapOnlyState.value : false;
  const changesMode = changesState.key === resetKey ? changesState.value : false;
  const opening = navState.key === navKey ? navState.opening : false;
  const error = navState.key === navKey ? navState.error : null;

  const setMapOnly = (value: boolean) => setMapOnlyState({ key: resetKey, value });
  const setChangesMode = (value: boolean) => setChangesState({ key: resetKey, value });

  const request = useRef(0);
  const treeButton = useRef<HTMLButtonElement>(null);
  // The Changes view only exists while comparing.
  const changes = changesMode && comparing;
  // The list of changes takes the room of the details, which are about one item of the tree.
  const inspecting = !mapOnly && !changes;

  // Drops a pending "locate file" request so it cannot switch the pane back.
  useEffect(() => {
    request.current += 1;
  }, [view]);

  const showPane = (list: 'tree' | 'changes') => {
    request.current += 1;
    setNavState({ key: navKey, opening: false, error: null });
    setChangesMode(list === 'changes');
  };

  const openResult = async (
    id: number,
    show: (scanId: number, steps: LocationStep[]) => void = useAppStore.getState().revealSearchResult,
  ) => {
    const sequence = ++request.current;
    const isCurrent = () =>
      sequence === request.current && useAppStore.getState().resultScanId === scanId;
    setNavState({ key: navKey, opening: true, error: null });
    try {
      const steps = await locateNode(scanId, id);
      if (!isCurrent()) return;
      show(scanId, steps);
      setChangesMode(false);
      setMapOnly(false);
      requestAnimationFrame(() => treeButton.current?.focus());
    } catch (failure) {
      if (isCurrent()) setNavState({ key: navKey, opening: false, error: String(failure) });
      return;
    }
    if (isCurrent()) setNavState((prev) => (prev.key === navKey ? { ...prev, opening: false } : prev));
  };

  // Something that is gone has only the folder it was in to show.
  const openChange = (change: ChangeEntry) => void openResult(
    change.id,
    change.status === 'removed' ? useAppStore.getState().showFolder : undefined,
  );

  if (view === 'files') return (
    <FilesView scanId={scanId} root={root} opening={opening} navigationError={error}
      onOpen={(id) => void openResult(id)} />
  );
  if (view === 'dupes') return (
    <DuplicatesView key={scanId} scanId={scanId} root={root} onOpen={(id) => void openResult(id)}
      opening={opening} navigationError={error} />
  );
  if (view === 'history') return (
    <HistoryView scanId={scanId} opening={opening} navigationError={error} onOpen={openChange} />
  );
  if (view === 'cleanup') return <CleanupView scanId={scanId} />;
  return (
    <main
      className={mapOnly ? 'explorer map-expanded' : 'explorer'}
      // Flexible tracks share the width split : (1 - split) whatever the content; the
      // minimums keep both panes usable in a narrow window.
      style={{ gridTemplateColumns: mapOnly ? 'minmax(0, 1fr)' : `minmax(300px, ${split}fr) 8px minmax(300px, ${1 - split}fr)`,
        gridTemplateRows: mapOnly ? undefined
          : inspecting ? `auto minmax(110px, ${treeShare}fr) 8px minmax(100px, ${1 - treeShare}fr)`
            : 'auto minmax(0, 1fr)' }}
    >
      <header className="scan-heading">
        <h1 title={root.name}>{root.name}</h1>
        <ScanTotals root={root} />
      </header>
      <section className="map-panel">
        <div className="map-toolbar">
          <MapViewToggle />
          <Breadcrumbs />
          <div className="segmented" role="group" aria-label={strings.colorModeLabel}>
            <button type="button" aria-pressed={colorMode === 'depth'}
              onClick={() => setTreemapColorMode('depth')}>{strings.colorModeFolders}</button>
            <button type="button" aria-pressed={colorMode === 'category'}
              onClick={() => setTreemapColorMode('category')}>{strings.colorModeTypes}</button>
          </div>
          <button type="button" className="map-mode" aria-controls="result-browser"
            aria-expanded={!mapOnly} onClick={() => setMapOnly(!mapOnly)}>
            {mapOnly ? 'Show file list' : 'Expand map'}
          </button>
        </div>
        {colorMode === 'category' && <TreemapLegend />}
        {comparing && <DiffLegend />}
        <DiskMapCanvas />
      </section>
      {!mapOnly && <Splitter value={split} min={0.45} max={0.82} onChange={onSplitChange} />}
      <section id="result-browser" hidden={mapOnly} className="explorer-sidebar" aria-label="Scan results">
        <SnapshotBanner />
        <CompareBanner />
        <div className="explorer-modes" role="group" aria-label="Result view">
          <button type="button" ref={treeButton} aria-pressed={!changes} onClick={() => showPane('tree')}>Tree</button>
          {comparing && (
            <button type="button" aria-pressed={changes} onClick={() => showPane('changes')}>{strings.changesMode}</button>
          )}
        </div>
        <div className="explorer-view" hidden={changes}>
          <TreePanel root={root} scanId={scanId} />
        </div>
        {changes && (
          <div className="explorer-view">
            <ChangesList scanId={scanId} active={changes} opening={opening} navigationError={error}
              onOpen={openChange} />
          </div>
        )}
      </section>
      {inspecting && <Splitter horizontal value={treeShare} min={0.25} max={0.8} onChange={setTreeShare} />}
      {inspecting && <InspectorPane scanId={scanId} rootId={root.id} scanSize={root.size} />}
    </main>
  );
}
