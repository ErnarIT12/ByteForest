import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { useDiscardPile } from '../discardPile';
import { formatInt } from '../format';
import { usePaletteFiles } from '../hooks/usePaletteFiles';
import { useSelectedItem } from '../hooks/useSelectedItem';
import { isPressed } from '../keys';
import { commandGroups, foundGroups, itemGroup } from '../paletteCommands';
import { entryForKey, findEntries, usePalette, type PaletteEntry } from '../paletteModel';
import { shortcut } from '../shortcuts';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Icon, Search } from './Icon';
import { Modal } from './Modal';
import { LIST_ID, PaletteList, optionId } from './PaletteList';
import './commandPalette.css';

/** Pause before the number of results is read out. */
const SPEAK_MS = 500;

const close = () => usePalette.setState({ open: false });

/** Closes first, so that what the entry opens or moves the focus to is not covered. */
function run(entry: PaletteEntry): void {
  flushSync(close);
  entry.run();
}

/** Everything that is listed for `text`, and what is still being looked for. */
function useEntries(text: string) {
  const app = useAppStore(useShallow(
    ({ root, resultTarget, resultSource, scanning, baseline, drives, userFolders, target, isMac }) =>
      ({ root, resultTarget, resultSource, scanning, baseline, drives, userFolders, target, isMac }),
  ));
  const rootId = useAppStore((s) => s.rootId);
  const item = useSelectedItem();
  const queued = useDiscardPile((s) => !!item && s.idSet.has(item.details.node.id));
  const { files, pending, error } = usePaletteFiles(text);

  const commands = useMemo(() => {
    if (item === undefined) return [];
    const forItem = item && itemGroup(item.scanId, item.details, {
      isMac: app.isMac,
      isRoot: item.details.node.id === rootId,
      queued,
      readOnly: !canChangeDisk(app.resultSource),
      scanning: app.scanning,
    });
    return [...(forItem ? [forItem] : []), ...commandGroups(app)];
  }, [app, item, queued, rootId]);

  const groups = useMemo(
    () => [...findEntries(commands, text), ...(files ? foundGroups(files, text) : [])],
    [commands, files, text],
  );
  return { groups, pending: pending || item === undefined, error, isMac: app.isMac };
}

/** `text` after it has stayed the same for a moment. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(text), SPEAK_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  return settled;
}

function Palette() {
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState('');
  const text = typed.trim();
  const { groups, pending, error, isMac } = useEntries(text);
  const entries = groups.flatMap((group) => group.entries);
  const at = Math.max(0, entries.findIndex(({ id }) => id === chosen));
  const active: PaletteEntry | undefined = entries[at];
  const note = error ?? (!pending && !active ? strings.paletteNone(text) : null);
  const count = strings.paletteCount(formatInt(entries.length), entries.length === 1);
  const status = useSettled(pending || !text ? '' : (note ?? count));

  const point = (entry: PaletteEntry) => setChosen(entry.id);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Such a key belongs to the input method, which offers its own choice. WebKit reports the
    // end of the input before the key that ended it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { windows, mac } = shortcut('palette');
    const next = entryForKey(event.key, at, entries.length);
    if (next !== null) {
      point(entries[next]);
      // The nearest edge, and above the first entry of a group its title.
      document.getElementById(optionId(entries[next]))?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      if (active && !event.repeat) run(active);
    } else if ((isMac ? mac : windows).some((chord) => isPressed(event.nativeEvent, chord, isMac))) {
      close();
    } else if (event.key !== 'Tab') {
      return;
    }
    // Tab has nowhere to go: the field is all there is to focus, and Esc leads out.
    event.preventDefault();
  };

  return (
    <Modal light labelledBy="palette-title" className="palette" first={input} onCancel={close}>
      <h1 id="palette-title" className="sr-only">{strings.paletteTitle}</h1>
      <div className="palette-field">
        <Icon icon={Search} />
        <input
          ref={input}
          type="text"
          role="combobox"
          value={typed}
          maxLength={255}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={strings.paletteHint}
          placeholder={strings.paletteHint}
          aria-autocomplete="list"
          aria-expanded={active !== undefined}
          aria-controls={LIST_ID}
          aria-activedescendant={active && optionId(active)}
          onChange={(event) => {
            setTyped(event.target.value);
            setChosen('');
            document.getElementById(LIST_ID)?.scrollTo(0, 0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <PaletteList groups={groups} active={active} isMac={isMac} onPoint={point} onRun={run} />
      {note && <p className={active ? 'palette-note' : 'palette-note alone'}>{note}</p>}
      <div className="sr-only" role="status">{status}</div>
    </Modal>
  );
}

/** One field that finds views, actions, locations and the files of the scan. */
export function CommandPalette() {
  return usePalette((s) => s.open) ? <Palette /> : null;
}
