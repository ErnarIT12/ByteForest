import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { rowForKey } from '../rowKeys';

/** What can have the focus in a row. */
const CONTROLS = 'button, input, a[href]';

/** The row an element lies in: its element and its number. */
function rowOf(target: Element): { row: HTMLElement; index: number } | null {
  const row = target.closest<HTMLElement>('[data-row]');
  return row && { row, index: Number(row.dataset.row) };
}

/**
 * Lets the arrow keys, Page Up and Down, Home and End move through the rows of a list, so that
 * Tab passes the list instead of walking through every row. Rows carry their number in
 * `data-row`, and only the controls of the row `active` get a `tabIndex` of 0.
 *
 * When the row that has the focus goes away, the focus moves to the one that takes its place;
 * `continueAt` names another one, for a control below the list that goes away. `content` tells
 * lists apart that are shown one after another: Tab leads to the first row of a new one.
 */
export function useRowKeys<T extends HTMLElement>(count: number, content = '') {
  const list = useRef<T>(null);
  const [at, setAt] = useState({ content, index: 0 });
  const active = at.content === content ? Math.min(at.index, Math.max(0, count - 1)) : 0;
  /** The control that had the focus last: the number of its row and its place in it. */
  const focused = useRef<{ index: number; place: number } | null>(null);

  /** Focuses the control at `place` of the row `index`, or another one if that is disabled. */
  const focusRow = (index: number, place: number) => {
    const row = list.current?.querySelector(`[data-row="${index}"]`);
    const controls = [...(row?.querySelectorAll<HTMLButtonElement>(CONTROLS) ?? [])];
    const usable = controls.filter((control) => !control.disabled);
    const wanted = controls[place];
    (usable.includes(wanted) ? wanted : usable[0])?.focus();
  };

  // After every change: a page of rows can have others in it and still as many as before.
  useEffect(() => {
    const last = focused.current;
    if (!last || count === 0) return;
    const at = document.activeElement;
    if (at === document.body) focusRow(Math.min(last.index, count - 1), last.place);
    else if (!list.current?.contains(at)) focused.current = null;
  });

  return {
    active,
    continueAt: (index: number) => {
      focused.current = { index, place: 0 };
    },
    props: {
      ref: list,
      onFocus: ({ target }: FocusEvent<T>) => {
        const found = rowOf(target);
        if (!found) return;
        const place = [...found.row.querySelectorAll<Element>(CONTROLS)].indexOf(target);
        focused.current = { index: found.index, place };
        setAt({ content, index: found.index });
      },
      // Not called for a control that React removes: then the user did not leave the list.
      onBlur: () => {
        focused.current = null;
      },
      onKeyDown: (event: KeyboardEvent<T>) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const next = rowForKey(event.key, active, count);
        if (next === null || !focused.current) return;
        event.preventDefault();
        focusRow(next, focused.current.place);
      },
    },
  };
}
