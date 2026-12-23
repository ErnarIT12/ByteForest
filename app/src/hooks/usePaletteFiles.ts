import { useEffect, useState } from 'react';
import { searchFiles, type SearchKind, type SearchResults } from '../api';
import { enoughToSearch } from '../paletteModel';
import { messageOf } from '../problems';
import { useAppStore } from '../store';

/** Pause in typing before the search starts. */
const TYPING_MS = 120;
/** How many files are listed, and as many folders; the rest is one step away. */
const LISTED = 5;

export interface PaletteFiles {
  scanId: number;
  /** What was searched for. */
  name: string;
  found: Record<SearchKind, SearchResults>;
}

interface Answer {
  /** The question it belongs to. */
  to: string;
  files: PaletteFiles | null;
  error: string | null;
}

/**
 * Files and folders of the result on screen that have `text` in their name. Until the answer is
 * there `files` holds the one before, unless it is about another result.
 */
export function usePaletteFiles(text: string) {
  const scanId = useAppStore((s) => (s.root === null ? null : s.resultScanId));
  const generation = useAppStore((s) => s.generation);
  const name = enoughToSearch(text) ? text : '';
  const question = scanId === null || !name ? null : `${scanId}:${generation}:${name}`;
  const [last, setLast] = useState<Answer | null>(null);

  useEffect(() => {
    if (scanId === null || question === null) return;
    let wanted = true;
    const ask = (kind: SearchKind) =>
      searchFiles(scanId, { name, extension: '', min_size: 0, kind, limit: LISTED });
    const timer = window.setTimeout(() => {
      Promise.all([ask('folders'), ask('files')]).then(
        ([folders, files]) => {
          if (wanted) setLast({ to: question, files: { scanId, name, found: { folders, files } }, error: null });
        },
        (error: unknown) => {
          if (wanted) setLast({ to: question, files: null, error: messageOf(error) });
        },
      );
    }, TYPING_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [scanId, name, question]);

  const pending = question !== null && last?.to !== question;
  return {
    files: question !== null && last?.files?.scanId === scanId ? last.files : null,
    pending,
    error: question !== null && !pending ? (last?.error ?? null) : null,
  };
}
