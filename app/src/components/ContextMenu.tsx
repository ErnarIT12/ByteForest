import { useEffect, useLayoutEffect, useRef } from 'react';
import { clampMenuPosition, nextEnabledIndex, type MenuEntry, type MenuKey } from '../contextMenu';
import { coverWindow } from '../interlock';
import { menuClosedOn } from '../menuButton';
import { leaveFading } from '../motion';
import { FileName } from './FileName';
import './contextMenu.css';

interface Props<Action extends string | number> {
  x: number;
  y: number;
  /** Top of the button that opened the menu, which it leaves uncovered. */
  above?: number;
  label: string;
  entries: MenuEntry<Action>[];
  onSelect(action: Action): void;
  onClose(): void;
}

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End']);

/** A small keyboard accessible context menu positioned at a point of the viewport. */
export function ContextMenu<Action extends string | number>({
  x, y, above, label, entries, onSelect, onClose,
}: Props<Action>) {
  const ref = useRef<HTMLDivElement>(null);
  /** What had the focus before the menu took it. */
  const opener = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const enabled = entries.flatMap((e) => (e.type === 'item' ? [!e.disabled] : []));

  useLayoutEffect(coverWindow, []);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => { if (el) leaveFading(el); };
  }, []);

  // Keep the menu inside the window and focus its first usable entry.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Its full size: it is still a little smaller on its way in.
    const { left, top } = clampMenuPosition(
      x, y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight, above);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.transformOrigin = `${x - left}px ${y - top}px`;
    el.style.visibility = 'visible';
    if (!el.contains(document.activeElement)) opener.current = document.activeElement;
    el.querySelectorAll<HTMLElement>('[role="menuitem"]')[Math.max(0, enabled.indexOf(true))]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- position the menu once per opening
  }, [x, y, above]);

  // Return focus to whatever opened the menu when it goes away (unless the user clicked
  // elsewhere, which already moved the focus).
  useEffect(() => () => {
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
  }, []);

  // Close on anything that would leave the menu pointing at the wrong place.
  useEffect(() => {
    const close = () => onCloseRef.current();
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      menuClosedOn(e.target as Node);
      close();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('wheel', close, { capture: true, passive: true });
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, []);

  const items = () => [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (NAV_KEYS.has(e.key)) {
      e.preventDefault();
      const list = items();
      const current = list.indexOf(document.activeElement as HTMLElement);
      list[nextEnabledIndex(enabled, current, e.key as MenuKey)]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={label}
      style={{ left: x, top: y, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {entries.map((entry, i) => {
        if (entry.type === 'separator') return <hr key={`sep-${i}`} className="context-menu-sep" aria-hidden="true" />;
        // The disabled entries carry the same text for assistive technology.
        if (entry.type === 'note') return <p key={`note-${i}`} className="context-menu-note" aria-hidden="true">{entry.text}</p>;
        return (
          <button
            key={entry.action}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={entry.disabled || undefined}
            title={entry.title}
            className={`context-menu-item${entry.danger ? ' danger' : ''}`}
            onClick={() => !entry.disabled && onSelect(entry.action)}
            onMouseEnter={(e) => !entry.disabled && e.currentTarget.focus()}
          >
            <FileName text={entry.label} />
          </button>
        );
      })}
    </div>
  );
}
