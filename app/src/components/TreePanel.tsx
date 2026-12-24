import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { useDensity, useUiScale } from '../hooks/useSettings';
import { useResultName } from '../hooks/useResultName';
import { useTreeKeys } from '../hooks/useTreeKeys';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import type { FolderTree } from '../folderTree';
import { treeRowHeight } from '../settingsModel';
import { TREE_ID, focusTree } from '../showNode';
import { waitsForClick } from '../treeNav';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { MoreRow, TreeRow } from './TreeRow';

/** The virtualized list of the folder tree `tree` of one scan result. */
export function TreePanel({ tree, scanId }: { tree: FolderTree; scanId: number }) {
  const { model, loadMore, requestMore, setExpanded, crumbsOf } = tree;
  const { rows, target } = useStore(tree.shown);
  const density = useDensity();
  const uiScale = useUiScale();
  const rowHeight = treeRowHeight(density, uiScale);
  const selectedId = useAppStore((s) => s.selectedId);
  const focusId = useAppStore((s) => s.focusId);
  const select = useAppStore((s) => s.select);
  const comparing = useAppStore((s) => s.baseline !== null);
  const queued = useDiscardPile((s) => s.idSet);
  const setFocus = useAppStore((s) => s.setFocus);
  const rootName = useResultName();

  const scrollRef = useRef<HTMLDivElement>(null);

  // The app does not use React Compiler; the virtualizer re-renders this component itself.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    initialOffset: () => tree.rowsAbove() * rowHeight,
    overscan: 12,
    // Room for the focus ring around the list.
    scrollPaddingStart: 4,
    scrollPaddingEnd: 4,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const rowIndex = useMemo(() => {
    const m = new Map<number, number>();
    rows.forEach((r, i) => r.kind === 'node' && m.set(r.id, i));
    return m;
  }, [rows]);

  useEffect(() => {
    const row = target === null ? undefined : rowIndex.get(target);
    if (row === undefined) return;
    virtualizer.scrollToIndex(row, { align: 'auto' });
    tree.reached();
  }, [target, rowIndex, virtualizer, tree]);

  // Load the next page when a directory's "loading" line scrolls into view.
  const items = virtualizer.getVirtualItems();
  const selectedRow = (selectedId === null ? undefined : rowIndex.get(selectedId)) ?? -1;
  const waits = (row: number) => !virtualizer.range || waitsForClick(row, selectedRow, virtualizer.range);
  const visibleMore = items
    .map((it) => rows[it.index])
    .filter((r, i) => r?.kind === 'more' && !r.gap && !waits(items[i].index))
    .map((r) => (r.kind === 'more' ? r.parent : -1))
    .join(',');
  useEffect(() => {
    if (!visibleMore) return;
    for (const id of visibleMore.split(',')) void loadMore(Number(id));
  }, [visibleMore, loadMore]);

  const toggle = useCallback(
    (id: number) => setExpanded(id, !model.get(id)?.expanded),
    [model, setExpanded],
  );
  const activate = useCallback(
    (id: number) => {
      const path = crumbsOf(id);
      if (path && model.get(id)?.node.is_dir) setFocus(id, path);
    },
    [crumbsOf, model, setFocus],
  );

  const moveTo = (id: number) => {
    select(id);
    tree.bringIntoView(id);
  };
  const onKeyDown = useTreeKeys({ tree, rows, scanId, rowOf: rowIndex, onMove: moveTo, onActivate: activate });

  const openMenu = useCallback(
    (id: number, x: number, y: number) => void useFileActions.getState().openMenu(scanId, id, x, y),
    [scanId],
  );

  return (
    <div
      className={comparing ? 'tree-panel comparing' : 'tree-panel'}
      style={{ '--tree-row-h': `${rowHeight}px` } as CSSProperties}
    >
      <div className="tree-header" aria-hidden="true">
        <div className="cell name">{strings.colName}</div>
        <div className="cell num col-size">{strings.colSize}</div>
        {comparing && <div className="cell num col-delta">{strings.colChange}</div>}
        <div className="cell percent">{strings.colPercent}</div>
        <div className="cell num col-files">{strings.colFiles}</div>
        <div className="cell date col-modified">{strings.colModified}</div>
      </div>
      <div
        ref={scrollRef}
        id={TREE_ID}
        className="tree-scroll"
        role="tree"
        aria-label={strings.treeLabel}
        tabIndex={0}
        aria-activedescendant={selectedId !== null && rowIndex.has(selectedId) ? `tree-row-${selectedId}` : undefined}
        onKeyDown={onKeyDown}
        onScroll={(e) => tree.noteRowsAbove(e.currentTarget.scrollTop / rowHeight)}
      >
        <div className="tree-canvas" style={{ height: virtualizer.getTotalSize() }}>
          {items.map((it) => {
            const r = rows[it.index];
            if (!r) return null;
            if (r.kind === 'more') {
              const failed = !!model.get(r.parent)?.failed;
              const load = () => {
                requestMore(r.parent);
                // The button moves away with the line.
                focusTree();
              };
              return (
                <MoreRow key={`more-${r.parent}`} level={r.level} failed={failed} top={it.start}
                  onLoad={failed || r.gap || waits(it.index) ? load : undefined} />
              );
            }
            const entry = model.get(r.id)!;
            return (
              <TreeRow
                key={r.id}
                node={entry.node}
                name={entry.parent === null ? rootName : entry.node.name}
                expanded={entry.expanded}
                isRoot={entry.parent === null}
                level={r.level}
                showDelta={comparing}
                selected={r.id === selectedId}
                focused={r.id === focusId}
                queued={queued.has(r.id)}
                top={it.start}
                onSelect={select}
                onToggle={toggle}
                onActivate={activate}
                onContextMenu={openMenu}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
