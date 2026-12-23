import { chordText } from '../keys';
import { shortcutGroups, useShortcutList, type ShortcutGroup } from '../shortcutList';
import { SHORTCUTS } from '../shortcuts';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Icon, X } from './Icon';
import { Modal } from './Modal';
import './shortcutsDialog.css';

const close = () => useShortcutList.setState({ open: false });

function Group({ group: { title, lines }, isMac }: { group: ShortcutGroup; isMac: boolean }) {
  return (
    <section>
      <h2>{title}</h2>
      <dl>
        {lines.map(({ label, keys }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {keys.map((chord) => {
                const text = chordText(chord, isMac);
                return <kbd key={text}>{text}</kbd>;
              })}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Every key that works in the app, over the window. */
export function ShortcutsDialog() {
  const open = useShortcutList((s) => s.open);
  const isMac = useAppStore((s) => s.isMac);
  if (!open) return null;
  return (
    <Modal light labelledBy="shortcuts-title" className="shortcuts" onCancel={close}>
      <header>
        <h1 id="shortcuts-title">{strings.shortcutsTitle}</h1>
        <button type="button" className="icon-btn" aria-label={strings.close} title={strings.close} onClick={close}>
          <Icon icon={X} />
        </button>
      </header>
      <div className="shortcut-groups">
        {shortcutGroups(SHORTCUTS, isMac).map((group) => <Group key={group.title} group={group} isMac={isMac} />)}
      </div>
    </Modal>
  );
}
