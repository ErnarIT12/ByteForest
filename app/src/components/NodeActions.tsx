import type { NodeDetails } from '../api';
import { buildMenuEntries, mainEntries } from '../contextMenu';
import { useDiscardPile } from '../discardPile';
import { useFileActions } from '../fileActions';
import { menuBeside } from '../menuButton';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Ellipsis, Icon } from './Icon';
import { OnceButton } from './OnceButton';

/**
 * What can be done with an item: the likeliest things as buttons, all of them in a menu. While
 * the item is `stale`, another one is selected already and nothing is done with this one.
 */
export function NodeActions({ scanId, details, stale }: { scanId: number; details: NodeDetails; stale: boolean }) {
  const { id } = details.node;
  const isMac = useAppStore((s) => s.isMac);
  const isRoot = useAppStore((s) => s.rootId === id);
  const readOnly = useAppStore((s) => !canChangeDisk(s.resultSource));
  const scanning = useAppStore((s) => s.scanning);
  const queued = useDiscardPile((s) => s.idSet.has(id));
  const entries = buildMenuEntries(details, { isMac, isRoot, queued, readOnly, scanning });
  const why = entries.find((entry) => entry.type === 'note')?.text;

  return (
    <div className="node-actions">
      {/* After a move the next item is selected, with the same buttons. */}
      {mainEntries(entries).map(({ action, label, disabled, danger, title }) => (
        <OnceButton key={danger ? 'move' : action.startsWith('discard') ? 'queue' : action}
          className={danger ? 'btn danger' : 'btn'} disabled={disabled} title={title}
          onPress={() => !stale && useFileActions.getState().act(action, scanId, details)}>
          {label}
        </OnceButton>
      ))}
      <button type="button" className="icon-btn" aria-haspopup="menu"
        aria-label={strings.moreActionsFor(details.node.name)} title={strings.moreActions}
        onClick={({ currentTarget }) => {
          const at = menuBeside(currentTarget);
          if (at && !stale) void useFileActions.getState().openMenu(scanId, id, at.x, at.y, at.above);
        }}>
        <Icon icon={Ellipsis} />
      </button>
      {why && <p>{why}</p>}
    </div>
  );
}
