import { describe, expect, it } from 'vitest';
import type { ScanProblem } from './api';
import { messageOf, problemOf, scanProblem } from './problems';
import { strings } from './strings';

describe('messageOf', () => {
  it('takes the words of an error in whatever form it comes', () => {
    expect(messageOf('disk gone')).toBe('disk gone');
    expect(messageOf(new Error('disk gone'))).toBe('disk gone');
    expect(messageOf({ cause: 'other', message: 'disk gone' })).toBe('disk gone');
    expect(messageOf(null)).toBe('null');
  });
});

describe('problemOf', () => {
  const text = (error: unknown) => problemOf('Could not show the item', error).text;

  it('makes a sentence of what the system says', () => {
    expect(problemOf('Could not show the item', 'scan results have changed'))
      .toEqual({ title: 'Could not show the item', text: 'Scan results have changed.' });
    expect(text('Access is denied. (os error 5)')).toBe('Access is denied. (os error 5)');
    expect(text(' disk full\n')).toBe('Disk full.');
  });

  it('leaves a name at the beginning as it is written', () => {
    expect(text('node_modules: in use')).toBe('node_modules: in use.');
    expect(text('photos: in use')).toBe('photos: in use.');
  });
});

describe('scanProblem', () => {
  const place = { target: 'C:\\Users\\me\\Private', name: 'Private', elevated: false, isMac: false };
  const denied: ScanProblem = { cause: 'denied', message: 'access denied' };

  it('names the location and offers the restart that may help', () => {
    expect(scanProblem(denied, place)).toEqual({
      title: 'Could not scan Private',
      text: 'ByteForest is not allowed to read it.',
      restart: 'C:\\Users\\me\\Private',
    });
  });

  it('offers no restart where it would change nothing', () => {
    for (const other of [
      // It has the rights already, or nobody knows yet.
      { elevated: true }, { elevated: null },
      // A network path is not scanned after a restart.
      { target: '\\\\server\\share' }, { target: '/root' },
    ]) {
      expect(scanProblem(denied, { ...place, ...other })).not.toHaveProperty('restart');
    }
  });

  it('sends Mac users to the setting that helps there', () => {
    const problem = scanProblem(denied, { ...place, target: '/Users/me/Library', isMac: true });
    expect(problem.text).toContain('Full Disk Access');
    expect(problem).not.toHaveProperty('restart');
  });

  it('says that nothing is there any more', () => {
    expect(scanProblem({ cause: 'missing', message: 'os error 3' }, place))
      .toEqual({ title: 'Could not scan Private', text: strings.scanMissing });
  });

  it('leaves the word to the system about anything else', () => {
    for (const error of [{ cause: 'other', message: 'The disk is damaged.' }, 'The disk is damaged.']) {
      expect(scanProblem(error, place)).toEqual({ title: 'Could not scan Private', text: 'The disk is damaged.' });
    }
  });
});
