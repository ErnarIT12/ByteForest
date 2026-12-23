import { strings } from '../strings';
import { Icon, Search, X } from './Icon';

/** The field for a part of a name, with a button that empties it. */
export function SearchField({ id, label, hint, value, onChange }: {
  id?: string;
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="swift-search">
      <Icon icon={Search} className="swift-search-icon" />
      <input id={id} type="search" value={value} maxLength={255} aria-label={label} placeholder={hint}
        onChange={(event) => onChange(event.target.value)} />
      {value.length > 0 && (
        <button type="button" className="swift-clear" aria-label={strings.searchClearName}
          onClick={() => onChange('')}>
          <Icon icon={X} />
        </button>
      )}
    </div>
  );
}
