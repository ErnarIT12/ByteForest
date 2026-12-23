import { useEffect } from 'react';
import { MAX_DISCARD_IDS, type Protection } from '../api';
import { lossText, outcomeText, type DiscardOutcome } from '../discardModel';
import { useDiscardPile } from '../discardPile';
import { foundText } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { useFileActions } from '../fileActions';
import { formatInt } from '../format';
import { useAppStore, type AppStore } from '../store';
import { strings } from '../strings';

const NOTICE_MS = 6000;

const refusalText = ({ name, protection }: { name: string; protection: Protection }) =>
  strings.protectedNotice(name, strings.protectedReason[protection]);
const overflowText = ({ left }: { left: number }) =>
  strings.discardFull(formatInt(MAX_DISCARD_IDS), formatInt(left), left === 1);
const movedText = (outcome: DiscardOutcome) => outcomeText(outcome, useAppStore.getState().isMac);
const asIs = (text: string) => text;

/** Puts `news` on the notice line, unless `view`, which tells it itself, is open. */
function useNotice<T>(
  news: T | null,
  text: (news: T) => string,
  view: AppStore['resultView'] | null,
): void {
  useEffect(() => {
    if (news === null || useAppStore.getState().resultView === view) return;
    useFileActions.getState().setNotice(text(news));
  }, [news, text, view]);
}

/** Says what happened outside the open view, and clears the notice line after a while. */
export function useNotices(): void {
  useNotice(useDiscardPile((s) => s.refusal), refusalText, null);
  useNotice(useDiscardPile((s) => s.overflow), overflowText, null);
  useNotice(useDiscardPile((s) => s.outcome), movedText, 'cleanup');
  useNotice(useDiscardPile((s) => s.left), lossText, 'cleanup');
  useNotice(useDupesSearch((s) => s.found), foundText, 'dupes');
  useNotice(useDupesSearch((s) => s.error), asIs, 'dupes');

  const notice = useFileActions((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => useFileActions.getState().setNotice(''), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
}
