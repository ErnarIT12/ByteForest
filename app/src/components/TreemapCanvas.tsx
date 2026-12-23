import { useEffect, useMemo, useRef, useState } from 'react';
import { getTreemap } from '../api';
import { useDiscardPile } from '../discardPile';
import { useDebouncedSize } from '../hooks/useDebouncedSize';
import { useMapInput } from '../hooks/useMapInput';
import { useMapLook } from '../hooks/useMapLook';
import { useUiScale } from '../hooks/useSettings';
import { NOTHING, treemapShape } from '../mapShape';
import { useAppStore } from '../store';
import { strings } from '../strings';
import {
  HEADER_CSS_PX,
  buildLayout,
  paintHighlights,
  paintTreemap,
  paintTreemapDiff,
  type TreemapLayout,
} from '../treemapPaint';
import { MapFrame } from './MapFrame';
import { MapLayers, type Paint } from './MapLayers';

/** The squarified treemap of the focused folder. */
export function TreemapCanvas() {
  const focusId = useAppStore((s) => s.focusId);
  const selectedId = useAppStore((s) => s.selectedId);
  const generation = useAppStore((s) => s.generation);
  const queuedIds = useDiscardPile((s) => s.idSet);
  const look = useMapLook();
  const scale = useUiScale() / 100;

  const frame = useRef<HTMLDivElement>(null);
  const size = useDebouncedSize(frame);
  /** The last fetched layout and the scan result it belongs to. */
  const [fetched, setFetched] = useState<{ layout: TreemapLayout; generation: number } | null>(null);
  // A layout of a previous scan result is never shown, clicked or hovered.
  const layout = fetched && fetched.generation === generation ? fetched.layout : null;
  const [failed, setFailed] = useState<string | null>(null);

  // Fetch rectangles whenever the focus, the result or the canvas size changes.
  useEffect(() => {
    if (focusId === null || !size || size.w < 8 || size.h < 8) return;
    let alive = true;
    const width = Math.round(size.w * size.dpr);
    const height = Math.round(size.h * size.dpr);
    const header = Math.round(HEADER_CSS_PX * size.dpr * scale);
    getTreemap(focusId, width, height, header).then(
      (rects) => {
        if (!alive) return;
        setFailed(null);
        setFetched({ layout: buildLayout(rects, size.dpr, header, width, height), generation });
      },
      (e) => alive && setFailed(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [focusId, size, generation, scale]);

  const shape = useMemo(() => layout && treemapShape(layout), [layout]);
  const selected = selectedId === null ? NOTHING : (layout?.index.get(selectedId) ?? NOTHING);
  const input = useMapInput(shape, selected);
  const hovered = input.hover?.i ?? NOTHING;
  const queued = useMemo(() => {
    const found: number[] = [];
    for (const id of queuedIds) {
      const i = layout?.index.get(id);
      if (i) found.push(i);
    }
    return found;
  }, [layout, queuedIds]);

  const paint = useMemo<Paint | null>(() => layout && ((ctx, token) => {
    paintTreemap(ctx, layout, look, token('--tm-bg'), scale);
    paintTreemapDiff(ctx, layout, {
      grow: token('--delta-grow'),
      shrink: token('--delta-shrink'),
      halo: token('--tm-sel-inner'),
    });
  }), [layout, look, scale]);
  const marks = useMemo<Paint | null>(() => layout && ((ctx, token) => {
    paintHighlights(ctx, layout, hovered, selected, queued, {
      accent: token('--accent'),
      hoverFill: token('--tm-hover-fill'),
      hoverLine: token('--tm-hover-line'),
      selectedInner: token('--tm-sel-inner'),
      queued: token('--tm-discard'),
    });
  }), [layout, hovered, selected, queued]);

  return (
    <MapFrame
      ref={frame}
      label={strings.treemapLabel}
      kind={strings.treemapRoleDescription}
      folderId={layout?.rects[0]?.id}
      size={layout}
      input={input}
      selected={selected > 0 ? layout?.rects[selected] ?? null : null}
      hovered={layout?.rects[hovered] ?? null}
      viewSize={layout?.rects[0]?.size ?? 0}
      empty={layout !== null && layout.rects.length <= 1}
      failed={failed}
    >
      <MapLayers size={layout} paint={paint} marks={marks} />
    </MapFrame>
  );
}
