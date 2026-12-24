import { useState } from 'react';
import { buildSnapshotEntries } from '../contextMenu';
import { menuBeside } from '../menuButton';
import { runSnapshotAction } from '../snapshots';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { ContextMenu } from './ContextMenu';

/** Top bar button that opens the Snapshots menu (save, compare, stop comparing). */
export function SnapshotsMenu() {
  const [at, setAt] = useState<ReturnType<typeof menuBeside>>(null);
  const [busy, setBusy] = useState(false);
  const scanning = useAppStore((s) => s.scanning);
  const hasResult = useAppStore((s) => s.resultScanId !== null);
  const comparing = useAppStore((s) => s.baseline !== null);

  return (
    <>
      <button
        type="button"
        className="btn"
        aria-haspopup="menu"
        aria-expanded={at !== null}
        disabled={scanning || !hasResult || busy}
        onClick={({ currentTarget }) => setAt(menuBeside(currentTarget))}
      >
        {strings.snapshots}
      </button>
      {at && (
        <ContextMenu
          {...at}
          label={strings.snapshotsMenuLabel}
          entries={buildSnapshotEntries({ comparing })}
          onSelect={(action) => {
            setAt(null);
            setBusy(true);
            void runSnapshotAction(action).finally(() => setBusy(false));
          }}
          onClose={() => setAt(null)}
        />
      )}
    </>
  );
}
