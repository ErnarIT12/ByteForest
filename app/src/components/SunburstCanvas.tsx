import { useMemo, useRef } from 'react';
import { getNode, getSunburst } from '../api';
import { useDiscardPile } from '../discardPile';
import { useDebouncedSize } from '../hooks/useDebouncedSize';
import { useMapInput } from '../hooks/useMapInput';
import { useMapLayout, type LoadLayout } from '../hooks/useMapLayout';
import { useMapLook } from '../hooks/useMapLook';
import { useResultName } from '../hooks/useResultName';
import { useUiScale } from '../hooks/useSettings';
import { MIDDLE, NOTHING, sunburstShape } from '../mapShape';
import { useAppStore } from '../store';
import { strings } from '../strings';
import {
  buildSunburstLayout,
  paintSunburst,
  paintSunburstHighlights,
  type SunburstLayout,
} from '../sunburstPaint';
import { sunburstZoom } from '../sunburstZoom';
import { MapFrame } from './MapFrame';
import { MapLayers, type Paint } from './MapLayers';

/** The sunburst of the focused folder. */
export function SunburstCanvas() {
  const focusId = useAppStore((s) => s.focusId);
  const scanId = useAppStore((s) => s.resultScanId);
  const selectedId = useAppStore((s) => s.selectedId);
  const comparing = useAppStore((s) => s.baseline !== null);
  const queuedIds = useDiscardPile((s) => s.idSet);
  const look = useMapLook();
  const zoom = useMemo(() => sunburstZoom(look), [look]);
  const locationName = useResultName();
  const locationId = useAppStore((s) => s.focusPath[0]?.id);
  const scale = useUiScale() / 100;

  const frame = useRef<HTMLDivElement>(null);
  const size = useDebouncedSize(frame);
  const load = useMemo<LoadLayout<SunburstLayout> | null>(() => (
    focusId === null || scanId === null ? null : async (width, height, dpr) => {
      const [arcs, { id, name, size: bytes }] = await Promise.all([getSunburst(scanId, focusId), getNode(focusId)]);
      return buildSunburstLayout(arcs, { id, name, size: bytes }, dpr, width, height);
    }), [focusId, scanId]);
  const { layout, failed, retry } = useMapLayout(size, load);

  const shape = useMemo(() => layout && sunburstShape(layout), [layout]);
  const selected = selectedId === null ? NOTHING : (layout?.index.get(selectedId) ?? NOTHING);
  const input = useMapInput(shape, selected);
  const hovered = input.hover?.i ?? NOTHING;
  const queued = useMemo(() => {
    const found: number[] = [];
    for (const id of queuedIds) {
      const i = layout?.index.get(id);
      if (i !== undefined) found.push(i);
    }
    return found;
  }, [layout, queuedIds]);

  const paint = useMemo<Paint | null>(() => layout && ((ctx, token) => {
    paintSunburst(
      ctx,
      layout,
      look,
      {
        background: token('--tm-bg'),
        centerFill: token('--surface-raised'),
        ink: token('--text'),
        inkSub: token('--text-2'),
      },
      comparing
        ? {
            grow: token('--delta-grow'),
            shrink: token('--delta-shrink'),
            halo: token('--tm-sel-inner'),
          }
        : null,
      scale,
      // The scanned location is called as everywhere else, not by its whole path.
      layout.root.id === locationId ? locationName : layout.root.name,
    );
  }), [layout, look, comparing, scale, locationId, locationName]);
  const marks = useMemo<Paint | null>(() => layout && ((ctx, token) => {
    paintSunburstHighlights(ctx, layout, hovered, hovered === MIDDLE, selected, queued, {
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
      label={strings.sunburstLabel}
      kind={strings.sunburstRoleDescription}
      folderId={layout?.root.id}
      size={layout}
      input={input}
      selected={layout?.arcs[selected] ?? null}
      hovered={layout?.arcs[hovered] ?? null}
      viewSize={layout?.root.size ?? 0}
      keepMiddle
      empty={layout?.arcs.length === 0}
      failed={failed}
      onRetry={retry}
    >
      <MapLayers layout={layout} zoom={zoom} paint={paint} marks={marks} />
    </MapFrame>
  );
}
