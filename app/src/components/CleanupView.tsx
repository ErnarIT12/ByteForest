import { useId, useRef, type RefObject } from 'react';
import { sectionsOf, type CleanupSection } from '../cleanupModel';
import { useSuggestions } from '../cleanupSuggestions';
import { formatBytes } from '../format';
import { useCleanupSuggestions } from '../hooks/useCleanupSuggestions';
import { canChangeDisk } from '../snapshotsModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { CleanupGroupCard, SelectAll } from './CleanupGroupCard';
import { CleanupQueue } from './CleanupQueue';
import { SnapshotBanner } from './SnapshotBanner';

function Level({ section, scanId, readOnly }: {
  section: CleanupSection;
  scanId: number;
  readOnly: boolean;
}) {
  const open = useSuggestions((s) => s.open);
  const heading = useId();
  const { title, text } = strings.cleanupLevels[section.level];
  return (
    <section className="cleanup-card suggestion-level" aria-labelledby={heading}>
      <header>
        {section.level === 'safe' && !readOnly && <SelectAll groups={section.groups} title={title} />}
        <h2 id={heading}>{title}</h2>
        <span className="suggestion-size">{formatBytes(section.bytes)}</span>
        <p>{text}</p>
      </header>
      <ul>
        {section.groups.map((group) => (
          <CleanupGroupCard key={group.rule} group={group} scanId={scanId} open={open.has(group.rule)}
            readOnly={readOnly} />
        ))}
      </ul>
    </section>
  );
}

/** What could go in the result `scanId`, by the thought it needs. */
function Suggestions({ scanId, readOnly, panel }: {
  scanId: number;
  readOnly: boolean;
  panel: RefObject<HTMLElement | null>;
}) {
  const { groups, error } = useCleanupSuggestions(scanId);
  if (error !== null) return (
    <div className="cleanup-card suggestions-note" role="alert">
      <p>{strings.suggestionsFailed(error)}</p>
      <button type="button" className="btn" onClick={() => {
        useSuggestions.getState().retry();
        panel.current?.focus();
      }}>{strings.tryAgain}</button>
    </div>
  );
  if (groups === null) return <p className="suggestions-loading" role="status">{strings.suggestionsLoading}</p>;
  if (groups.length === 0) return (
    <div className="cleanup-card suggestions-note">
      <p>{strings.suggestionsNone} {strings.suggestionsNoneHint}</p>
      <button type="button" className="btn" onClick={() => useAppStore.setState({ resultView: 'files' })}>
        {strings.suggestionsOpenFiles}
      </button>
    </div>
  );
  return sectionsOf(groups).map((section) => (
    <Level key={section.level} section={section} scanId={scanId} readOnly={readOnly} />
  ));
}

/** The Cleanup screen: what could go beside what was selected to go. */
export function CleanupView({ scanId }: { scanId: number }) {
  const readOnly = useAppStore((s) => !canChangeDisk(s.resultSource));
  const panel = useRef<HTMLElement>(null);
  return (
    <main className="explorer cleanup-view cleanup-split">
      <header className="scan-heading"><h1>{strings.cleanupTitle}</h1></header>
      <section className="suggestions" aria-label={strings.suggestionsLabel} ref={panel} tabIndex={-1}>
        <SnapshotBanner />
        <Suggestions scanId={scanId} readOnly={readOnly} panel={panel} />
      </section>
      <CleanupQueue readOnly={readOnly} />
    </main>
  );
}
