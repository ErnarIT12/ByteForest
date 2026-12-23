import { useRef } from 'react';
import type { SearchKind } from '../api';
import { NAME_FIELD, useFileSearch } from '../fileSearch';
import { AGES, FOLDER_KIND_IDS, MIN_SIZES, scopeIn } from '../searchModel';
import { strings } from '../strings';
import { FilterChips, TypeChips } from './FilterChips';
import { Icon, X } from './Icon';
import { SearchField } from './SearchField';

const KINDS: readonly SearchKind[] = ['files', 'folders'];

function KindSwitch() {
  const kind = useFileSearch((s) => s.kind);
  const change = useFileSearch((s) => s.change);
  return (
    <div className="segmented" role="group" aria-label={strings.searchKind}>
      {KINDS.map((option) => (
        <button key={option} type="button" aria-pressed={kind === option}
          onClick={() => change({ kind: option })}>
          {strings.searchKinds[option]}
        </button>
      ))}
    </div>
  );
}

function ExtensionField() {
  const extension = useFileSearch((s) => s.extension);
  const change = useFileSearch((s) => s.change);
  return (
    <div className="swift-ext-field">
      <span className="swift-ext-prefix" aria-hidden="true">.</span>
      <input value={extension} maxLength={64} aria-label={strings.searchExtension} placeholder="ext"
        onChange={(event) => change({ extension: event.target.value.replace(/^\./, '') })} />
      {extension.length > 0 && (
        <button type="button" className="swift-clear" aria-label={strings.searchClearExtension}
          onClick={() => change({ extension: '' })}>
          <Icon icon={X} />
        </button>
      )}
    </div>
  );
}

function NumberSelect({ label, options, value, onChange }: {
  label: string;
  options: readonly { value: number; label: string }[];
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <select className="swift-select" aria-label={label} value={value} data-set={value > 0 || undefined}
      onChange={(event) => onChange(Number(event.target.value))}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

/** What the Largest files screen is to list. */
export function FileFilters({ scanId }: { scanId: number }) {
  const name = useFileSearch((s) => s.name);
  const minSize = useFileSearch((s) => s.minSize);
  const unchangedDays = useFileSearch((s) => s.unchangedDays);
  const category = useFileSearch((s) => s.category);
  const folderKind = useFileSearch((s) => s.folders);
  const folders = useFileSearch((s) => s.kind === 'folders');
  const scope = useFileSearch((s) => scopeIn(s, scanId));
  const sizes = useFileSearch((s) => s.sizes[s.kind].of);
  const change = useFileSearch((s) => s.change);
  const filters = useRef<HTMLDivElement>(null);
  return (
    <div ref={filters} className="file-filters">
      {scope && (
        <div className="search-scope" role="group" aria-label={strings.searchScopeLabel}>
          <span title={scope.name}>{strings.searchInFolder(scope.name)}</span>
          <button type="button" className="btn" onClick={() => {
            change({ scope: null });
            // The button goes away with the folder.
            filters.current?.querySelector('input')?.focus();
          }}>
            {strings.searchClearScope}
          </button>
        </div>
      )}
      <div className="file-toolbar">
        <KindSwitch />
        <SearchField id={NAME_FIELD} label={strings.searchName(folders)} hint={strings.searchNameHint(folders)} value={name}
          onChange={(value) => change({ name: value })} />
        {!folders && <ExtensionField />}
        <NumberSelect label={strings.searchMinSize} options={MIN_SIZES} value={minSize}
          onChange={(value) => change({ minSize: value })} />
        <NumberSelect label={strings.searchAge} options={AGES} value={unchangedDays}
          onChange={(value) => change({ unchangedDays: value })} />
      </div>
      {folders ? (
        <FilterChips label={strings.searchFolderKind} all={strings.searchAnyFolder} options={FOLDER_KIND_IDS}
          name={(id) => strings.searchFolderKinds[id]} chosen={folderKind} sizes={sizes}
          onChoose={(id) => change({ folders: id })} />
      ) : (
        <TypeChips chosen={category} sizes={sizes} onChoose={(type) => change({ category: type })} />
      )}
    </div>
  );
}
