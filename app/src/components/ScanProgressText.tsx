import { useEffect, useState } from 'react';
import type { ScanProgress } from '../api';
import { formatCount, formatSeconds } from '../format';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** "Walking folders 43% · 1.2M files · 3.4 s" for the running scan, with a live clock. */
export function ScanProgressText() {
  const progress = useAppStore((s) => s.progress);
  const startedAt = useAppStore((s) => s.scanStartedAt);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);

  return <ScanProgressLine progress={progress} elapsed={startedAt === null ? 0 : now - startedAt} />;
}

export function ScanProgressLine({ progress, elapsed }: { progress: ScanProgress | null; elapsed: number }) {
  const files = progress?.files ?? 0;
  // Once everything has been read, the share says nothing about what is left to do.
  const reading = progress?.phase === 'Reading' || progress?.phase === 'Walking';
  const share = reading ? progress.share : null;
  return (
    // Not a live region: the 100 ms clock would make screen readers chatter.
    // ScanAnnouncer announces the start and the end of a scan instead.
    <span className="progress-text" aria-live="off">
      <span className="progress-phase">
        <span className="spinner" aria-hidden="true" />
        <span>
          {progress ? strings.phase[progress.phase] : strings.starting}
          {/* Rounded down: 100% would say that it is done. */}
          {share !== null && <> <span className="progress-share">{Math.floor(share * 100)}%</span></>}
        </span>
      </span>
      {/* The file table is read before any file in it is known. */}
      {files > 0 && <span>{formatCount(files)} {strings.files}</span>}
      <span>{files > 0 && '· '}{formatSeconds(elapsed)}</span>
    </span>
  );
}
