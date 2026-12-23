import { useEffect } from 'react';
import { MAX_DISCARD_IDS, type Protection } from '../api';
import { lossText, outcomeText, type DiscardOutcome } from '../discardModel';
import { useDiscardPile } from '../discardPile';
import { foundText } from '../dupesModel';
import { useDupesSearch } from '../dupesSearch';
import { useFileActions } from '../fileActions';
import { formatBytes, formatInt } from '../format';
import { useAppStore, type AppStore } from '../store';
import { strings } from '../strings';
import { resultName } from './useResultName';

const NOTICE_MS = 6000;

const refusalText = ({ name, protection }: { name: string; protection: Protection }) =>
  strings.protectedNotice(name, strings.protectedReason[protection]);
const overflowText = ({ left }: { left: number }) =>
  strings.discardFull(formatInt(MAX_DISCARD_IDS), left);
const movedText = (outcome: DiscardOutcome) => outcomeText(outcome, useAppStore.getState().isMac);
const asIs = (text: string) => text;
const scannedText = () => {
  const s = useAppStore.getState();
  return strings.scanReady(resultName(s), formatBytes(s.root?.size ?? 0));
};

/** The scan that is on the screen, unless it is a saved one. */
const liveResult = (s: AppStore) => (s.resultSource.kind === 'live' ? s.resultScanId : null);

/** Views that show nothing of the result, so nobody would see there that it has come. */
const silent: readonly AppStore['resultView'][] = ['overview', 'settings'];
const notSilent = (view: AppStore['resultView']) => !silent.includes(view);
const inCleanup = (view: AppStore['resultView']) => view === 'cleanup';
const inDupes = (view: AppStore['resultView']) => view === 'dupes';
const nowhere = () => false;

/** Puts `news` on the notice line, unless a view is open that tells it itself. */
function useNotice<T>(
  news: T | null,
  text: (news: T) => string,
  told: (view: AppStore['resultView']) => boolean,
): void {
  useEffect(() => {
    if (news === null || told(useAppStore.getState().resultView)) return;
    useFileActions.getState().setNotice(text(news));
  }, [news, text, told]);
}

/** Says what happened outside the open view, and clears the notice line after a while. */
export function useNotices(): void {
  useNotice(useAppStore(liveResult), scannedText, notSilent);
  useNotice(useDiscardPile((s) => s.refusal), refusalText, nowhere);
  useNotice(useDiscardPile((s) => s.overflow), overflowText, nowhere);
  useNotice(useDiscardPile((s) => s.outcome), movedText, inCleanup);
  useNotice(useDiscardPile((s) => s.left), lossText, inCleanup);
  useNotice(useDupesSearch((s) => s.found), foundText, inDupes);
  useNotice(useDupesSearch((s) => s.error), asIs, inDupes);

  const notice = useFileActions((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => useFileActions.getState().setNotice(''), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
}
