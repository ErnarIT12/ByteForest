import type { ReactNode, Ref } from 'react';
import { formatBytes } from '../format';
import type { useMapInput } from '../hooks/useMapInput';
import { strings } from '../strings';
import type { DrawingSize } from './MapLayers';
import { TreemapTooltip, type TooltipSubject } from './TreemapTooltip';

/** What both maps have around their drawing: the keyboard focus, what is said about them and the tooltip. */
export function MapFrame({
  ref, label, kind, size, input: { hover, props }, selected, hovered, generation, viewSize, note, children,
}: {
  ref: Ref<HTMLDivElement>;
  label: string;
  kind: string;
  /** Size of the drawing, null while there is none. */
  size: DrawingSize | null;
  input: ReturnType<typeof useMapInput>;
  selected: TooltipSubject | null;
  /** What is under the pointer, if there is something to tell about it. */
  hovered: TooltipSubject | null;
  generation: number;
  /** Size of the open folder, for shares. */
  viewSize: number;
  /** Text in the middle: why there is nothing to see. */
  note: string | null;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      className="treemap"
      data-ready={size ? true : undefined}
      role="group"
      aria-roledescription={kind}
      aria-label={label}
      tabIndex={0}
      style={{ cursor: hover ? 'pointer' : 'default' }}
      {...props}
    >
      {children}
      <div className="sr-only" aria-live="polite">
        {selected &&
          strings.treemapSelected(
            selected.name,
            selected.is_dir ? strings.folder : strings.file,
            formatBytes(selected.size),
          )}
      </div>
      {note && <div className="treemap-note">{note}</div>}
      {hover && hovered && size && (
        <TreemapTooltip
          rect={hovered}
          generation={generation}
          viewSize={viewSize}
          x={hover.x}
          y={hover.y}
          flipX={hover.x > (size.width / size.dpr) * 0.6}
          flipY={hover.y > (size.height / size.dpr) * 0.6}
        />
      )}
    </div>
  );
}
