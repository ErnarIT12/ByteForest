import { useEffect } from 'react';
import { MAX_DISCARD_IDS, type Protection } from '../api';
import type { QueueLoss } from '../discardMemory';
import { lossText, outcomeText, type DiscardOutcome } from '../discardModel';
import { useDiscardPile } from '../discardPile';
import { foundText } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { useFileActions } from '../fileActions';
import { formatBytes, formatInt } from '../format';
import { shortName } from '../names';
import { useAppStore, type AppStore } from '../store';
import { strings } from '../strings';
import { resultName } from './useResultName';

const NOTICE_MS = 6000;

const say = (text: string) => useFileActions.getState().setNotice(text);
export function tellRefusal(refusal: { name: string; protection: Protection } | { moving: true }): void {
  say('moving' in refusal ? strings.moveRunning
    : strings.protectedNotice(shortName(refusal.name), strings.protectedReason[refusal.protection]));
}
const tellOverflow = ({ left }: { left: number }) => say(strings.discardFull(formatInt(MAX_DISCARD_IDS), left));
const tellLoss = (loss: QueueLoss) => say(lossText(loss));
const tellFound = (found: { groups: number; bytes: number }) => say(foundText(found));
const tellScanned = () => {
  const s = useAppStore.getState();
  say(strings.scanReady(shortName(resultName(s)), formatBytes(s.root?.size ?? 0)));
};
export function tellMoved(outcome: DiscardOutcome): void {
  const { isMac, reportProblem } = useAppStore.getState();
  if (outcome.error === null) say(outcomeText(outcome, isMac));
  else reportProblem(strings.moveItemsFailed, outcome.error);
}
/** Another scan ends a search as well, and that is nothing that went wrong. */
export function tellSearchEnded(error: string): void {
  if (error === strings.dupesInterrupted) say(error);
  else useAppStore.getState().reportProblem(strings.dupesFailed, error);
}

/** The scan that is on the screen, unless it is a saved one. */
const liveResult = (s: AppStore) => (s.resultSource.kind === 'live' ? s.resultScanId : null);

/** Views that show nothing of the result, so nobody would see there that it has come. */
const silent: readonly AppStore['resultView'][] = ['overview', 'settings'];
const notSilent = (view: AppStore['resultView']) => !silent.includes(view);
const inCleanup = (view: AppStore['resultView']) => view === 'cleanup';
const inDupes = (view: AppStore['resultView']) => view === 'dupes';
const nowhere = () => false;

/** Does `tell` with `news`, unless a view is open that tells it itself. */
function useNews<T>(
  news: T | null,
  tell: (news: T) => void,
  told: (view: AppStore['resultView']) => boolean,
): void {
  useEffect(() => {
    if (news !== null && !told(useAppStore.getState().resultView)) tell(news);
  }, [news, tell, told]);
}

/** Says what happened outside the open view, and clears the notice line after a while. */
export function useNotices(): void {
  useNews(useAppStore(liveResult), tellScanned, notSilent);
  useNews(useDiscardPile((s) => s.refusal), tellRefusal, nowhere);
  useNews(useDiscardPile((s) => s.overflow), tellOverflow, nowhere);
  useNews(useDiscardPile((s) => s.outcome), tellMoved, inCleanup);
  useNews(useDiscardPile((s) => s.left), tellLoss, inCleanup);
  useNews(useDupesSearch((s) => s.found), tellFound, inDupes);
  useNews(useDupesSearch((s) => s.error), tellSearchEnded, inDupes);

  const notice = useFileActions((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => useFileActions.getState().setNotice(''), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
}
