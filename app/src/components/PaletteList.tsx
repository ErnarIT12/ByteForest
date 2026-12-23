import { memo, type MouseEvent } from 'react';
import { formatBytes } from '../format';
import { chordText } from '../keys';
import type { PaletteEntry, PaletteGroup } from '../paletteModel';
import { strings } from '../strings';
import { FileName, PathText } from './FileName';
import { Icon } from './Icon';

export const LIST_ID = 'palette-list';
export const optionId = (entry: PaletteEntry) => `palette-${entry.id}`;

interface Handlers {
  onPoint: (entry: PaletteEntry) => void;
  onRun: (entry: PaletteEntry) => void;
}

const Row = memo(function Row({ entry, active, isMac, onPoint, onRun }: Handlers & {
  entry: PaletteEntry;
  active: boolean;
  isMac: boolean;
}) {
  const { label, detail, path, size, icon, keys, danger } = entry;
  return (
    <div
      role="option"
      id={optionId(entry)}
      aria-selected={active}
      className={danger ? 'palette-row danger' : 'palette-row'}
      // A pointer that merely rests here while the list moves below it points at nothing.
      onPointerMove={({ movementX, movementY }) => {
        if (!active && (movementX !== 0 || movementY !== 0)) onPoint(entry);
      }}
      onClick={() => onRun(entry)}
    >
      <Icon icon={icon} />
      <span className="palette-label"><FileName text={label} /></span>
      <span className="palette-detail">{path === undefined ? detail : <PathText path={path} />}</span>
      {size !== undefined && <span className="palette-size">{formatBytes(size)}</span>}
      {keys && <kbd>{chordText(keys, isMac)}</kbd>}
    </div>
  );
});

/** The entries of the palette in their groups. The focus stays in the field above them. */
export function PaletteList({ groups, active, isMac, ...handlers }: Handlers & {
  groups: readonly PaletteGroup[];
  active: PaletteEntry | undefined;
  isMac: boolean;
}) {
  return (
    <div id={LIST_ID} className="palette-list" role="listbox" aria-label={strings.paletteTitle} tabIndex={-1}
      onMouseDown={(event: MouseEvent) => event.preventDefault()}>
      {groups.map(({ id, title, entries }) => (
        <div key={id} role="group" aria-labelledby={`palette-group-${id}`}>
          <div id={`palette-group-${id}`} className="palette-group"><FileName text={title} /></div>
          {entries.map((entry) => (
            <Row key={entry.id} entry={entry} active={entry.id === active?.id} isMac={isMac} {...handlers} />
          ))}
        </div>
      ))}
    </div>
  );
}
