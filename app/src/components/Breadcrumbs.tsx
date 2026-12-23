import { useEffect, useRef, useState } from 'react';
import { useResultName } from '../hooks/useResultName';
import { useShortcutHint } from '../hooks/useShortcutHint';
import { menuBeside } from '../menuButton';
import { useAppStore, type Crumb } from '../store';
import { strings } from '../strings';
import { ContextMenu } from './ContextMenu';
import { FileName } from './FileName';
import { ArrowUp, ChevronRight, Ellipsis, Icon } from './Icon';

/** The way from the scan root to the open folder; each folder on it zooms out on click. */
export function Breadcrumbs() {
  const path = useAppStore((s) => s.focusPath);
  const goUp = useAppStore((s) => s.goUp);
  const hint = useShortcutHint('up');
  const rootName = useResultName();
  const current = useRef<HTMLSpanElement>(null);
  const pressed = useRef(false);

  // The folder that was pressed is no button any more, so the keyboard goes on at its name.
  useEffect(() => {
    if (pressed.current) current.current?.focus();
    pressed.current = false;
  }, [path]);
  const open = (id: number) => {
    pressed.current = true;
    useAppStore.getState().setFocus(id);
  };

  return (
    <nav className="breadcrumbs" aria-label={strings.breadcrumbsLabel}>
      <button
        type="button"
        className="icon-btn"
        aria-label={strings.up}
        aria-disabled={path.length <= 1}
        onClick={goUp}
        {...hint}
      >
        <Icon icon={ArrowUp} />
      </button>
      <Crumbs path={path} rootName={rootName} current={current} onOpen={open} />
    </nav>
  );
}

/** Folders that are listed; when there are more, those in the middle are in a menu. */
const SHOWN = 4;

export function Crumbs({ path, rootName, current, onOpen }: {
  path: readonly Crumb[];
  /** What the first folder is called here; its own name is its whole path. */
  rootName: string;
  /** Takes the element of the open folder. */
  current?: React.Ref<HTMLSpanElement>;
  onOpen(id: number): void;
}) {
  const hidden = path.length > SHOWN ? path.slice(1, -2) : [];
  return (
    <ol>
      {path.map((crumb, i) => {
        if (i > 1 && i <= hidden.length) return null;
        const name = <FileName text={i === 0 ? rootName : crumb.name} />;
        return (
          <li key={crumb.id}>
            {i > 0 && <Icon icon={ChevronRight} className="crumb-sep" />}
            {i === 1 && hidden.length > 0 ? <HiddenCrumbs folders={hidden} onOpen={onOpen} />
              : i === path.length - 1 ? (
                <span ref={current} className="crumb current" aria-current="location" tabIndex={-1} title={crumb.name}>
                  {name}
                </span>
              ) : (
                <button type="button" className="crumb" title={crumb.name} onClick={() => onOpen(crumb.id)}>
                  {name}
                </button>
              )}
          </li>
        );
      })}
    </ol>
  );
}

function HiddenCrumbs({ folders, onOpen }: { folders: readonly Crumb[]; onOpen(id: number): void }) {
  const [at, setAt] = useState<ReturnType<typeof menuBeside>>(null);
  return (
    <>
      <button type="button" className="crumb" aria-haspopup="menu" aria-expanded={at !== null}
        aria-label={strings.breadcrumbsMore} title={strings.breadcrumbsMore}
        onClick={({ currentTarget }) => setAt(menuBeside(currentTarget))}>
        <Icon icon={Ellipsis} />
      </button>
      {at && (
        <ContextMenu {...at} label={strings.breadcrumbsMore}
          entries={folders.map(({ id, name }) => ({ type: 'item', action: id, label: name, disabled: false, danger: false }))}
          onSelect={onOpen} onClose={() => setAt(null)} />
      )}
    </>
  );
}
