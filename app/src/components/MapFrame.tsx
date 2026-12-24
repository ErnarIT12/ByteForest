import type { ReactNode, RefObject } from 'react';
import { useFileActions } from '../fileActions';
import { formatBytes } from '../format';
import type { useMapInput } from '../hooks/useMapInput';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { FileName } from './FileName';
import type { DrawingSize } from './MapLayers';
import { MapTooltip, type TooltipSubject } from './MapTooltip';

/** Why something, or everything, is not to be seen. */
export function MapNote({ failed, onRetry, empty, bytes, sought }: {
  failed: string | null;
  onRetry(): void;
  /** Nothing is drawn. */
  empty: boolean;
  /** Size of the open folder. */
  bytes: number;
  /** Name of the selected item if it is not drawn. */
  sought?: string;
}) {
  if (failed) return (
    <div className="treemap-note" role="alert">
      <strong>{strings.mapFailed}</strong>
      <span>{failed}</span>
      <button type="button" className="btn" onClick={onRetry}>{strings.tryAgain}</button>
    </div>
  );
  if (sought) return (
    <div className="map-chip">
      <span className="map-chip-name"><FileName text={sought} /></span> {strings.mapTooSmall}
    </div>
  );
  return empty && <div className="treemap-note">{bytes > 0 ? strings.mapAllSmall : strings.mapNothing}</div>;
}

/** What both maps have around their drawing: the keyboard focus, what is said about them and the tooltip. */
export function MapFrame({
  ref, label, kind, folderId, size, input: { hover, props }, selected, hovered, viewSize, keepMiddle, empty, failed,
  onRetry, children,
}: {
  ref: RefObject<HTMLDivElement | null>;
  label: string;
  kind: string;
  /** The folder that is drawn. */
  folderId: number | undefined;
  /** Size of the drawing, null while there is none. */
  size: DrawingSize | null;
  input: ReturnType<typeof useMapInput>;
  selected: TooltipSubject | null;
  /** What is under the pointer, if there is something to tell about it. */
  hovered: TooltipSubject | null;
  /** Size of the open folder, for shares. */
  viewSize: number;
  /** The middle has something to read that the tooltip is not to hide. */
  keepMiddle?: boolean;
  /** There is nothing in the drawing. */
  empty: boolean;
  /** Why there is no drawing. */
  failed: string | null;
  onRetry(): void;
  children: ReactNode;
}) {
  /** What a list opened here. It lies in the open folder, so if it is not drawn, it is too small. */
  const sought = useAppStore(({ reveal, selectedId, focusId }) =>
    (focusId === folderId && reveal?.path.at(-1) === selectedId ? reveal?.filename : undefined));
  /** The tooltip would show behind it. */
  const menuOpen = useFileActions((s) => s.menu !== null);
  const tryAgain = () => {
    onRetry();
    // The button goes, the map stays.
    ref.current?.focus();
  };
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
      <MapNote failed={failed} onRetry={tryAgain} empty={empty} bytes={viewSize}
        sought={selected ? undefined : sought} />
      {hover && hovered && !menuOpen && (
        <MapTooltip subject={hovered} hover={hover} viewSize={viewSize} keepMiddle={keepMiddle} />
      )}
    </div>
  );
}
