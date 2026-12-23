import { useCallback, useMemo, useState } from 'react';
import type { DuplicateGroup, DuplicateResult, HashProgress, NodeView } from '../api';
import type { MenuEntry } from '../contextMenu';
import { goesWith, useDiscardPile } from '../discardPile';
import { KEEP_RULES, MIN_SIZES, keepChoices, progressPercent, ruleInForce, type Keep, type KeepRule } from '../dupesModel';
import { formatBytes, formatInt } from '../format';
import { useDuplicates } from '../hooks/useDuplicates';
import { menuBeside } from '../menuButton';
import { strings } from '../strings';
import { ContextMenu } from './ContextMenu';
import { DuplicateList } from './DuplicateList';
import { TypeChips } from './FilterChips';
import { ChevronDown, Icon } from './Icon';
import { ProgressBar } from './ProgressBar';
import { ScanTotals } from './ScanTotals';
import { SearchField } from './SearchField';
import { SelectionFooter } from './SelectionFooter';

function SearchProgress({ progress }: { progress: HashProgress | null }) {
  return (
    <div className="dupes-progress">
      <p>
        {progress
          ? strings.dupesProgressDetail(
              strings.dupesPhase[progress.phase],
              formatInt(progress.files_done),
              formatInt(progress.files_total),
              formatBytes(progress.bytes_done),
              formatBytes(progress.bytes_total),
            )
          : strings.dupesPhase.Partial}
      </p>
      <ProgressBar label={strings.dupesProgressLabel} value={progressPercent(progress) / 100} />
    </div>
  );
}

/** What a search has found, in a line, and in smaller ones what it left out. */
function Found({ result }: { result: DuplicateResult }) {
  const { groups, total_groups, total_files, reclaimable_bytes, skipped } = result;
  return (
    <>
      <p>
        <strong>
          {total_groups === 0 ? strings.dupesNoneFound
            : strings.dupesResultSummary(total_groups, total_files, formatBytes(reclaimable_bytes))}
        </strong>
      </p>
      {total_groups > groups.length && <p>{strings.dupesResultCapped(groups.length, total_groups)}</p>}
      {skipped > 0 && <p>{strings.dupesSkippedNotice(skipped)}</p>}
    </>
  );
}

const keepEntry = (keep: Keep): MenuEntry<Keep> =>
  ({ type: 'item', action: keep, label: strings.dupesKeep[keep], disabled: false, danger: false });
const KEEP_ENTRIES: MenuEntry<Keep>[] = [...KEEP_RULES.map(keepEntry), { type: 'separator' }, keepEntry('all')];

/** Chooses for all `groups` at once which copy stays, and says which one it is. */
function KeepEverywhere({ groups, chosen, open, onMenu }: {
  groups: readonly DuplicateGroup[];
  chosen: KeepRule | null;
  open: boolean;
  onMenu: (button: Element) => void;
}) {
  const choices = useMemo(() => keepChoices(groups), [groups]);
  const rule = useDiscardPile((s) => ruleInForce(choices, goesWith(s), chosen));
  const busy = useDiscardPile((s) => s.busy);
  return (
    <button type="button" className="btn keep-button" disabled={busy} aria-haspopup="menu" aria-expanded={open}
      onClick={({ currentTarget }) => onMenu(currentTarget)}>
      {strings.dupesInEveryGroup(rule ? strings.dupesKeep[rule] : undefined)}
      <Icon icon={ChevronDown} />
    </button>
  );
}

/** The key of the menu for all groups; those of single groups have their hash in theirs. */
const EVERYWHERE = '';

export function DuplicatesView({ scanId, root, onOpen, opening, navigationError }: {
  scanId: number;
  root: NodeView;
  onOpen: (id: number) => void;
  opening: boolean;
  navigationError: string | null;
}) {
  const d = useDuplicates(scanId);
  const [menu, setMenu] = useState<{
    at: NonNullable<ReturnType<typeof menuBeside>>;
    key: string;
    groups: readonly DuplicateGroup[];
  } | null>(null);
  const openMenu = useCallback((button: Element, key: string, groups: readonly DuplicateGroup[]) => {
    const at = menuBeside(button);
    if (at) setMenu({ at, key, groups });
  }, []);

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

  const { estimate, result } = d;
  const error = navigationError || d.error;
  const groups = result?.groups ?? [];
  const estimated = () => {
    if (!estimate) return d.loading && strings.dupesEstimating;
    if (estimate.files === 0) return strings.dupesCandidatesNone;
    return strings.dupesCandidatesEstimate(estimate.files, estimate.groups, formatBytes(estimate.bytes));
  };

  return (
    <main className="explorer dupes-view">
      <header className="scan-heading">
        <h1>{strings.dupesTitle}</h1>
        <ScanTotals root={root} />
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
            <SearchField label={strings.dupesFileName} hint={strings.dupesFileNamePlaceholder} value={d.name}
              onChange={(name) => d.change({ name })} />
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

          <TypeChips chosen={d.category} onChoose={(category) => d.change({ category })} />

          <div className="dupes-action-bar">
            {d.job && <SearchProgress progress={d.job.progress} />}
            <div className="dupes-estimate" role="status">
              {!d.job && (opening ? strings.searchLocating : result ? <Found result={result} /> : estimated())}
            </div>
            <div className="dupes-action-buttons">
              {groups.length > 0 && !d.job && (
                <KeepEverywhere groups={groups} chosen={d.chosen} open={menu?.key === EVERYWHERE}
                  onMenu={(button) => openMenu(button, EVERYWHERE, groups)} />
              )}
              {d.job ? (
                <button type="button" className="btn" disabled={d.job.cancelling} onClick={d.cancel}>
                  {d.job.cancelling ? strings.dupesCancelling : strings.dupesCancel}
                </button>
              ) : (
                <button type="button" className={`btn${result ? '' : ' primary'}`} disabled={!d.canStart}
                  title={d.scanning ? strings.scanRunning : undefined} onClick={d.start}>
                  {result ? strings.dupesRecheck : strings.dupesFind}
                </button>
              )}
            </div>
          </div>

          {error && <p className="dupes-error" role="alert">{error}</p>}
        </div>

        <DuplicateList key={d.key} scanId={scanId} groups={groups} loading={d.loading} chosen={d.chosen}
          menuOf={menu?.key ?? null} onMenu={openMenu} onOpen={onOpen} />

        <SelectionFooter />
      </section>
      {menu && (
        <ContextMenu {...menu.at} label={strings.dupesKeepMenu} entries={KEEP_ENTRIES}
          onSelect={(keep) => {
            setMenu(null);
            d.keep(keep, menu.groups);
          }}
          onClose={() => setMenu(null)} />
      )}
    </main>
  );
}
