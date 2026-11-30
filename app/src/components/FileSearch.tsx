import { useMemo, useState } from 'react';
import type { FileCategory, FileFilter, SearchKind } from '../api';
import { formatBytes, formatInt } from '../format';
import { useColorScheme } from '../hooks/useColorScheme';
import { useFileSearch } from '../hooks/useFileSearch';
import { useMapPalette } from '../hooks/useSettings';
import { presetFilter, type SearchPresetId } from '../searchPresets';
import { useAppStore, type SearchPreset } from '../store';
import { strings } from '../strings';
import { CATEGORIES, categoryColor } from '../metals';
import { FileSearchResults, SelectionFooter } from './FileSearchResults';
import { Icon, Search, X } from './Icon';
import { SearchPresetStrip } from './SearchPresetStrip';

const MIN_SIZES = [
  { label: 'Any', value: 0 },
  { label: '10 MB+', value: 10 * 1024 ** 2 },
  { label: '100 MB+', value: 100 * 1024 ** 2 },
  { label: '1 GB+', value: 1024 ** 3 },
  { label: '10 GB+', value: 10 * 1024 ** 3 },
] as const;

interface FileSearchProps {
  scanId: number;
  active: boolean;
  onOpen: (id: number) => void;
  opening: boolean;
  navigationError: string | null;
}

export function FileSearch(props: FileSearchProps) {
  const preset = useAppStore((s) => s.searchPreset);
  return <FileSearchBody key={preset?.seq ?? 0} {...props} initialPreset={preset} />;
}

function FileSearchBody({ scanId, active, onOpen, opening, navigationError, initialPreset }: FileSearchProps & {
  initialPreset: SearchPreset | null;
}) {
  const theme = useColorScheme();
  const palette = useMapPalette();
  const isMac = useAppStore((s) => s.isMac);
  const isLive = useAppStore((s) => s.resultSource.kind === 'live');
  const writable = useAppStore((s) => !s.scanning && s.resultSource.kind === 'live');

  const [name, setName] = useState('');
  const [extension, setExtension] = useState(() => initialPreset?.extension ?? '');
  const [minSize, setMinSize] = useState(0);
  const [category, setCategory] = useState<FileCategory | ''>(() => initialPreset?.category ?? '');
  const [scope, setScope] = useState<{ id: number; name: string } | null>(() => initialPreset?.under ?? null);
  const [kind, setKind] = useState<SearchKind>(() => (initialPreset?.caches ? 'folders' : 'files'));
  const [names, setNames] = useState<string[]>(() => (initialPreset?.caches ? presetFilter('caches').names : []));
  const [extensions, setExtensions] = useState<string[]>([]);
  const [activePreset, setActivePreset] = useState<SearchPresetId | null>(() =>
    initialPreset?.caches ? 'caches' : null,
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const filter = useMemo<FileFilter>(
    () => ({
      name,
      extension,
      min_size: minSize,
      category: category || undefined,
      under: scope?.id,
      kind,
      names,
      extensions,
    }),
    [name, extension, minSize, category, scope, kind, names, extensions],
  );
  const { current, breakdown, currentPresetStats } = useFileSearch(scanId, active, filter);
  const results = current?.results;
  const folders = kind === 'folders';
  const edited = () => {
    setActivePreset(null);
    setActionError(null);
  };

  const resetAllFilters = () => {
    setActivePreset(null);
    setKind('files');
    setName('');
    setExtension('');
    setExtensions([]);
    setNames([]);
    setMinSize(0);
    setCategory('');
    setActionError(null);
  };

  const togglePreset = (id: SearchPresetId) => {
    setActionError(null);
    if (activePreset === id) {
      setActivePreset(null);
      setKind('files');
      setNames([]);
      setExtensions([]);
      setMinSize(0);
      return;
    }
    const next = presetFilter(id);
    setActivePreset(id);
    setKind(next.kind);
    setNames(next.names);
    setExtensions(next.extensions);
    setMinSize(next.min_size);
    setName('');
    setExtension('');
    setCategory('');
  };

  const hasFilters = Boolean(
    name || extension || minSize > 0 || category || activePreset || extensions.length > 0 || folders,
  );
  const noun = strings.searchNouns[folders ? 'folders' : 'files'];
  const revealLabel = isMac ? strings.showInFinder : strings.showInExplorer;
  const alertMessage = navigationError || actionError || current?.error;

  return (
    <section className="file-search" aria-label="Largest files">
      {scope && (
        <div className="search-scope" role="group" aria-label={strings.searchScopeLabel}>
          <span title={scope.name}>{strings.searchInFolder(scope.name)}</span>
          <button type="button" className="btn" onClick={() => setScope(null)}>
            {strings.searchClearScope}
          </button>
        </div>
      )}

      <div className="file-search-header">
        <div className="file-toolbar">
          <div className="swift-search">
            <Icon icon={Search} className="swift-search-icon" />
            <input
              type="search"
              value={name}
              maxLength={255}
              aria-label={folders ? 'Folder name' : 'File name'}
              placeholder={folders ? 'Filter folders' : strings.searchFilesInstead}
              onChange={(event) => {
                setName(event.target.value);
                edited();
              }}
            />
            {name.length > 0 && (
              <button
                type="button"
                className="swift-clear"
                aria-label="Clear search"
                onClick={() => {
                  setName('');
                  edited();
                }}
              >
                <Icon icon={X} />
              </button>
            )}
          </div>

          {!folders && (
            <div className="swift-ext-field">
              <span className="swift-ext-prefix" aria-hidden="true">.</span>
              <input
                value={extension.replace(/^\./, '')}
                maxLength={64}
                aria-label="Extension"
                placeholder={extensions.length > 0 ? extensions.join(', ') : 'ext'}
                onChange={(event) => {
                  setExtension(event.target.value.replace(/^\./, ''));
                  setExtensions([]);
                  edited();
                }}
              />
              {(extension.length > 0 || extensions.length > 0) && (
                <button
                  type="button"
                  className="swift-clear"
                  aria-label="Clear extension"
                  onClick={() => {
                    setExtension('');
                    setExtensions([]);
                    edited();
                  }}
                >
                  <Icon icon={X} />
                </button>
              )}
            </div>
          )}

          <div className="segmented" role="group" aria-label="Minimum size">
            {MIN_SIZES.map(({ label, value }) => (
              <button
                key={value}
                type="button"
                aria-pressed={minSize === value}
                onClick={() => {
                  setMinSize(value);
                  edited();
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {hasFilters && (
            <button type="button" className="btn" onClick={resetAllFilters}>
              Reset
            </button>
          )}
        </div>

        <SearchPresetStrip activePreset={activePreset} stats={currentPresetStats} togglePreset={togglePreset} />

        {folders ? (
          <div className="file-mode-banner">
            <span>{strings.searchFoldersHint}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setKind('files');
                setNames([]);
                setExtensions([]);
                edited();
              }}
            >
              {strings.searchFilesInstead}
            </button>
          </div>
        ) : (
          <div className="category-strip" role="group" aria-label={strings.searchCategory}>
            <button
              type="button"
              className="chip"
              aria-pressed={!category}
              onClick={() => {
                setCategory('');
                edited();
              }}
            >
              {strings.searchAnyType}
              {breakdown && <small>{formatInt(breakdown.total_files)}</small>}
            </button>
            {CATEGORIES.map((type) => {
              const count = breakdown?.categories.find((c) => c.category === type)?.files;
              if (breakdown && count === 0 && category !== type) return null;
              return (
                <button
                  key={type}
                  type="button"
                  className="chip"
                  aria-pressed={category === type}
                  onClick={() => {
                    setCategory(category === type ? '' : type);
                    edited();
                  }}
                >
                  <span
                    className="category-dot"
                    aria-hidden="true"
                    style={{ background: categoryColor(theme, type, 'file', palette) }}
                  />
                  {strings.categoryNames[type]}
                  {count !== undefined && count > 0 && <small>{formatInt(count)}</small>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="file-status-bar">
        <p className="file-result-summary" role="status">
          {opening
            ? 'Locating file…'
            : !current
              ? 'Searching…'
              : results &&
                (results.total === 0
                  ? strings.searchNone(folders)
                  : strings.searchSummary(
                      formatInt(results.files.length),
                      formatInt(results.total),
                      noun,
                      formatBytes(results.total_bytes),
                    ))}
        </p>
      </div>

      {alertMessage && (
        <p className="file-result-alert" role="alert">{alertMessage}</p>
      )}

      {results && <FileSearchResults files={results.files} folders={folders} scanId={scanId}
        isLive={isLive} writable={writable} revealLabel={revealLabel} onOpen={onOpen} onError={setActionError} />}

      {writable && active && <SelectionFooter />}
    </section>
  );
}
