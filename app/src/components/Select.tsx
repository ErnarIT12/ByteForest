import { ChevronDown, Icon } from './Icon';

/** One of a few numbers, chosen from a list of the system. The arrow is ours: every engine draws another one. */
export function Select({ label, options, value, set, onChange }: {
  label: string;
  options: readonly { value: number; label: string }[];
  value: number;
  /** The choice leaves something out, which has to be seen. */
  set?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <span className="select-field">
      <select className="swift-select" aria-label={label} value={value} data-set={set || undefined}
        onChange={(event) => onChange(Number(event.target.value))}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <Icon icon={ChevronDown} />
    </span>
  );
}
