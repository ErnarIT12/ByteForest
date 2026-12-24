import { useMemo, useRef } from 'react';
import { getTreemap } from '../api';
import { useDiscardPile } from '../discardPile';
import { useDebouncedSize } from '../hooks/useDebouncedSize';
import { useMapInput } from '../hooks/useMapInput';
import { useMapLayout, type LoadLayout } from '../hooks/useMapLayout';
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
import { treemapZoom } from '../treemapZoom';
import { MapFrame } from './MapFrame';
import { MapLayers, type Paint } from './MapLayers';

/** The squarified treemap of the focused folder. */
export function TreemapCanvas() {
  const focusId = useAppStore((s) => s.focusId);
  const selectedId = useAppStore((s) => s.selectedId);
  const queuedIds = useDiscardPile((s) => s.idSet);
  const look = useMapLook();
  const scale = useUiScale() / 100;

  const frame = useRef<HTMLDivElement>(null);
  const size = useDebouncedSize(frame);
  const load = useMemo<LoadLayout<TreemapLayout> | null>(() => (focusId === null ? null : async (width, height, dpr) => {
    const header = Math.round(HEADER_CSS_PX * dpr * scale);
    return buildLayout(await getTreemap(focusId, width, height, header), dpr, header, width, height);
  }), [focusId, scale]);
  const { layout, failed, retry } = useMapLayout(size, load);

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
    }, look);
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
      onRetry={retry}
    >
      <MapLayers layout={layout} zoom={treemapZoom} paint={paint} marks={marks} />
    </MapFrame>
  );
}
