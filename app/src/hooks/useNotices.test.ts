import { beforeEach, describe, expect, it } from 'vitest';
import { useFileActions } from '../fileActions';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { tellMoved, tellRefusal, tellSearchEnded } from './useNotices';

const told = () => ({ notice: useFileActions.getState().notice, problem: useAppStore.getState().problem });

describe('what comes of work in another view', () => {
  beforeEach(() => {
    useAppStore.getState().reset();
    useFileActions.setState({ notice: '' });
  });

  it('is a notice about the items that were moved, a problem if the move failed', () => {
    const outcome = { moved: 2, bytes: 1024, failed: [], stopped: false, error: null };
    tellMoved(outcome);
    expect(told()).toEqual({ notice: expect.stringMatching(/^Moved 2 items \(1\.0 KB\)/), problem: null });
    useFileActions.setState({ notice: '' });
    tellMoved({ ...outcome, moved: 0, bytes: 0, error: 'access denied' });
    expect(told()).toEqual({ notice: '', problem: { title: 'Could not move the items', text: 'Access denied.' } });
  });

  it('is a word about why something did not get into the list for cleanup', () => {
    tellRefusal({ name: 'Windows', protection: 'system' });
    expect(told().notice).toMatch(/^"Windows" was not added\. Part of the operating system/);
    tellRefusal({ moving: true });
    expect(told().notice).toBe(strings.moveRunning);
  });

  it('is no problem when another scan ended the search for duplicates', () => {
    tellSearchEnded(strings.dupesInterrupted);
    expect(told()).toEqual({ notice: strings.dupesInterrupted, problem: null });
    tellSearchEnded('internal error');
    expect(told().problem).toEqual({ title: 'Could not finish the duplicate search', text: 'Internal error.' });
  });
});
