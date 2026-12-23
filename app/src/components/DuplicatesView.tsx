import type { HashProgress, NodeView } from '../api';
import { useDiscardPile } from '../discardPile';
import { MIN_SIZES, progressPercent } from '../dupesModel';
import { formatBytes, formatInt } from '../format';
import { useDuplicates } from '../hooks/useDuplicates';
import { useEffectiveTheme, useMapPalette } from '../hooks/useSettings';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { CATEGORIES, categoryColor } from '../metals';
import { DuplicateGroupCard, KEEP_RULES } from './DuplicateGroupCard';
import { Icon, Search, X } from './Icon';
import { ProgressBar } from './ProgressBar';

function SelectionFooter() {
  const count = useDiscardPile((s) => s.ids.length);
  if (count === 0) return null;
  return (
    <footer className="selection-bar">
      <span>{strings.dupesSelectedCount(formatInt(count))}</span>
      <button
        type="button"
        className="btn primary"
        onClick={() => useAppStore.setState({ resultView: 'cleanup' })}
      >
        {strings.dupesReviewSelection}
      </button>
    </footer>
  );
}

function SearchProgress({ progress }: { progress: HashProgress | null }) {
  return (
    <div className="dupes-progress" role="status" aria-live="polite">
      <div className="dupes-progress-text">
        {progress
          ? strings.dupesProgressDetail(
              strings.dupesPhase[progress.phase],
              formatInt(progress.files_done),
              formatInt(progress.files_total),
              formatBytes(progress.bytes_done),
              formatBytes(progress.bytes_total),
            )
          : strings.dupesPhase.Partial}
      </div>
      <ProgressBar label={strings.dupesProgressLabel} value={progressPercent(progress) / 100} />
    </div>
  );
}

export function DuplicatesView({ scanId, root, onOpen, opening, navigationError }: {
  scanId: number;
  root: NodeView;
  onOpen: (id: number) => void;
  opening: boolean;
  navigationError: string | null;
}) {
  const theme = useEffectiveTheme();
  const palette = useMapPalette();
  const busy = useDiscardPile((s) => s.busy);
  const d = useDuplicates(scanId);

  if (!d.isLive) {
    return (
      <main className="explorer dupes-view">
        <header className="scan-heading"><h1>{strings.dupesTitle}</h1></header>
        <section className="dupes-panel dupes-readonly" aria-label={strings.dupesAria}>
          <p>{strings.dupesSnapshotNotice}</p>
        </section>
      </main>
    );
  }

  const activeError = navigationError || d.error;
  const estimateText = opening
    ? 'Locating file…'
    : !d.estimated
      ? strings.dupesEstimating
      : d.estimate && (
          d.estimate.files === 0
            ? strings.dupesCandidatesNone
            : strings.dupesCandidatesEstimate(
                formatInt(d.estimate.files),
                formatInt(d.estimate.groups),
                formatBytes(d.estimate.bytes),
              )
        );

  return (
    <main className="explorer dupes-view">
      <header className="scan-heading">
        <h1>{strings.dupesTitle}</h1>
        <dl className="scan-totals">
          <div><dt>Scanned</dt><dd>{formatBytes(root.size)}</dd></div>
          <div><dt>Files</dt><dd>{formatInt(root.files)}</dd></div>
        </dl>
      </header>

      <section className="dupes-panel" aria-label={strings.dupesAria}>
        <div className="dupes-header-card">
          {d.scope && (
            <div className="search-scope" role="group" aria-label={strings.dupesScopeLabel}>
              <span title={d.scope.name}>{strings.dupesInFolder(d.scope.name)}</span>
              <button type="button" className="btn" onClick={() => d.change({ scope: null })}>
                {strings.dupesSearchEntireScan}
              </button>
            </div>
          )}

          <div className="dupes-filters">
            <div className="swift-search">
              <Icon icon={Search} className="swift-search-icon" />
              <input
                type="search"
                value={d.name}
                maxLength={255}
                aria-label={strings.dupesFileName}
                placeholder={strings.dupesFileNamePlaceholder}
                onChange={(event) => d.change({ name: event.target.value })}
              />
              {d.name.length > 0 && (
                <button type="button" className="swift-clear" aria-label="Clear search" onClick={() => d.change({ name: '' })}>
                  <Icon icon={X} />
                </button>
              )}
            </div>
            <select
              className="swift-select"
              aria-label={strings.dupesMinSize}
              value={d.minSize}
              onChange={(event) => d.change({ minSize: Number(event.target.value) })}
            >
              {MIN_SIZES.map(({ label, value }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <label className="dupes-checkbox">
              <input
                type="checkbox"
                checked={d.includeHidden}
                onChange={(event) => d.change({ includeHidden: event.target.checked })}
              />
              <span>{strings.dupesIncludeHidden}</span>
            </label>
          </div>

          <div className="category-strip" role="group" aria-label={strings.searchCategory}>
            <button type="button" className="chip" aria-pressed={!d.category} onClick={() => d.change({ category: '' })}>
              {strings.searchAnyType}
            </button>
            {CATEGORIES.map((type) => (
              <button
                key={type}
                type="button"
                className="chip"
                aria-pressed={d.category === type}
                onClick={() => d.change({ category: d.category === type ? '' : type })}
              >
                <span className="category-dot" aria-hidden="true" style={{ background: categoryColor(theme, type, 'file', palette) }} />
                {strings.categoryNames[type]}
              </button>
            ))}
          </div>

          <div className="dupes-action-bar">
            <div className="dupes-estimate" role="status">{estimateText}</div>
            <div className="dupes-action-buttons">
              {d.job ? (
                <button type="button" className="btn" disabled={d.job.cancelling} onClick={d.cancel}>
                  {d.job.cancelling ? strings.dupesCancelling : strings.dupesCancel}
                </button>
              ) : (
                <button type="button" className="btn primary" disabled={!d.canStart}
                  title={d.scanning ? strings.scanRunning : undefined} onClick={d.start}>
                  {d.result ? strings.dupesRecheck : strings.dupesFind}
                </button>
              )}
            </div>
          </div>

          {d.job && <SearchProgress progress={d.job.progress} />}

          {activeError && <p className="dupes-error" role="alert">{activeError}</p>}

          {d.result && (
            <div className="dupes-results-header">
              <div className="dupes-results-summary">
                <strong>
                  {d.result.total_groups === 0
                    ? strings.dupesNoneFound
                    : strings.dupesResultSummary(
                        formatInt(d.result.total_groups),
                        d.result.total_groups === 1,
                        formatInt(d.result.total_files),
                        formatBytes(d.result.reclaimable_bytes),
                      )}
                </strong>
                {d.result.total_groups > d.result.groups.length && (
                  <span className="dupes-meta-note">
                    {strings.dupesResultCapped(formatInt(d.result.groups.length), formatInt(d.result.total_groups))}
                  </span>
                )}
                {d.result.skipped > 0 && (
                  <span className="dupes-meta-note">
                    {strings.dupesSkippedNotice(formatInt(d.result.skipped), d.result.skipped === 1)}
                  </span>
                )}
              </div>
              {d.result.groups.length > 0 && (
                <div className="dupes-autoselect" role="group" aria-label={strings.dupesAutoSelectLabel}>
                  {KEEP_RULES.map(({ rule, label }) => (
                    <button
                      key={rule}
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => d.applyKeepRule(rule, d.result!.groups)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="dupes-groups-scroll">
          {d.visibleGroups.length > 0 && (
            <>
              <ul className="dupes-groups">
                {d.visibleGroups.map((group) => (
                  <DuplicateGroupCard
                    key={`${group.size}:${group.hash}`}
                    group={group}
                    busy={busy}
                    onKeep={d.applyKeepRule}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
              {d.remainingGroups > 0 && (
                <div className="dupes-show-more">
                  <button type="button" className="btn" onClick={d.showMore}>
                    {strings.showMoreRows(formatInt(d.nextBatchSize), formatInt(d.remainingGroups))}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <SelectionFooter />
      </section>
    </main>
  );
}
