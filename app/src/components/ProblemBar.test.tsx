import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Problem } from '../problems';
import { strings } from '../strings';
import { ProblemNote } from './ProblemBar';

vi.mock('../scanController', () => ({ requestElevation: vi.fn() }));

const shown = (problem: Problem, elevating = false) => renderToStaticMarkup(
  <ProblemNote problem={problem} elevating={elevating} onRestart={() => {}} onDismiss={() => {}} />,
);

describe('ProblemNote', () => {
  const problem = { title: 'Could not scan Private', text: strings.scanDenied };

  it('is told at once and can be dismissed', () => {
    const html = shown(problem);
    expect(html).toContain('role="alert"');
    expect(html).toContain('<strong>Could not scan Private.</strong> ByteForest is not allowed to read it.');
    expect(html).toContain(`aria-label="${strings.dismiss}"`);
    expect(html).not.toContain(strings.restartAsAdmin);
  });

  it('offers the restart where it may help, once', () => {
    const denied = { ...problem, restart: 'C:\\Private' };
    expect(shown(denied)).toContain(`>${strings.restartAsAdmin}</button>`);
    expect(shown(denied, true)).toContain(`disabled="">${strings.waitingForPermission}</button>`);
  });
});
