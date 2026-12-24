import { useEffect, useRef } from 'react';

/** A checkbox for several things: ticked when all of them are selected, dashed when some are. */
export function SelectAllBox({ label, title, selected, total, disabled, onChange }: {
  label: string;
  title?: string;
  selected: number;
  total: number;
  disabled: boolean;
  /** Whether all of them are to be selected or none. */
  onChange: (all: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const some = selected > 0 && selected < total;
  // There is no attribute for the third state.
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  return (
    <input ref={box} type="checkbox" checked={total > 0 && selected === total} disabled={disabled}
      aria-label={label} title={title} onChange={(event) => onChange(event.target.checked)} />
  );
}
