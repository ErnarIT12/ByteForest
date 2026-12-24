import { useEffect, useMemo, useRef, useState } from 'react';
import { groupScans } from '../historyModel';
import { useNow } from '../hooks/useNow';
import { usePastScans } from '../pastScans';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { PastScansCard } from './PastScansCard';

/** Every location that was scanned, with the one on the screen first and open. */
export function PastScans() {
  const past = usePastScans((s) => s.list);
  const recent = useAppStore((s) => s.recentScans);
  const shown = useAppStore((s) => s.resultTarget);
  const groups = useMemo(() => groupScans(past, recent, shown), [past, recent, shown]);
  /** Locations that the user opened or closed. */
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const now = useNow();

  // A location goes away with its last scan, and with it whatever had the focus there.
  const count = useRef(0);
  useEffect(() => {
    const fewer = groups.length < count.current;
    count.current = groups.length;
    if (fewer && document.activeElement === document.body) {
      document.querySelector<HTMLElement>('main h1')?.focus();
    }
  }, [groups.length]);

  if (groups.length === 0) return <p className="cleanup-card past-scans-none">{strings.historyEmpty}</p>;
  return groups.map(({ target, scans }, index) => {
    const place = target.toLowerCase();
    const open = chosen.get(place) ?? index === 0;
    return (
      <PastScansCard key={place} target={target} scans={scans} now={now} open={open}
        onToggle={() => setChosen(new Map(chosen).set(place, !open))} />
    );
  });
}
