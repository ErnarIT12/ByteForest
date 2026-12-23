import { useEffect, useMemo, useRef, useState } from 'react';
import { getNode, getSunburst } from '../api';
import { useDiscardPile } from '../discardPile';
import { useDebouncedSize } from '../hooks/useDebouncedSize';
import { useMapInput } from '../hooks/useMapInput';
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
import { MapFrame } from './MapFrame';
import { MapLayers, type Paint } from './MapLayers';

/** The sunburst of the focused folder. */
export function SunburstCanvas() {
  const focusId = useAppStore((s) => s.focusId);
  const scanId = useAppStore((s) => s.resultScanId);
  const selectedId = useAppStore((s) => s.selectedId);
  const generation = useAppStore((s) => s.generation);
  const baselineSeq = useAppStore((s) => s.baselineSeq);
  const comparing = useAppStore((s) => s.baseline !== null);
  const queuedIds = useDiscardPile((s) => s.idSet);
  const look = useMapLook();
  const locationName = useResultName();
  const locationId = useAppStore((s) => s.focusPath[0]?.id);
  const scale = useUiScale() / 100;

  const frame = useRef<HTMLDivElement>(null);
  const size = useDebouncedSize(frame);
  const [fetched, setFetched] = useState<{ layout: SunburstLayout; generation: number } | null>(null);
  // A layout of a previous scan result is never shown, clicked or hovered.
  const layout = fetched && fetched.generation === generation ? fetched.layout : null;
  const [failed, setFailed] = useState<string | null>(null);

  // Fetch arcs whenever the focus, the result, the comparison or the canvas size changes.
  useEffect(() => {
    if (focusId === null || scanId === null || !size || size.w < 8 || size.h < 8) return;
    let alive = true;
    const width = Math.round(size.w * size.dpr);
    const height = Math.round(size.h * size.dpr);
    Promise.all([getSunburst(scanId, focusId), getNode(focusId)]).then(
      ([arcs, node]) => {
        if (!alive) return;
        setFailed(null);
        setFetched({
          layout: buildSunburstLayout(
            arcs,
            { id: node.id, name: node.name, size: node.size },
            size.dpr,
            width,
            height,
          ),
          generation,
        });
      },
      (e) => alive && setFailed(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [focusId, scanId, size, generation, baselineSeq]);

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
    >
      <MapLayers size={layout} paint={paint} marks={marks} />
    </MapFrame>
  );
}
