import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VolumeSummary } from '../api';
import { DriveTile } from './OverviewResourcesCard';

const GB = 1024 ** 3;
const system: VolumeSummary = { letter: 'C', label: 'System', fs: 'NTFS', total: 100 * GB, free: 25 * GB };
const render = (drive: VolumeSummary, busy = false) =>
  renderToStaticMarkup(<DriveTile drive={drive} busy={busy} onScan={() => {}} />);

describe('DriveTile', () => {
  it('is read as text and has one button that scans the drive', () => {
    const html = render(system);
    // The line of figures breaks only before "of".
    expect(html.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|').replaceAll('\u00a0', '_'))
      .toBe('|75%| used|C: System|25.0_GB_free of_100_GB|Scan|');
    expect(html.match(/<button[^>]*>/g)).toEqual(['<button type="button" class="btn" aria-label="Scan C: System">']);
  });

  it('cannot start a second scan', () => {
    expect(render(system, true)).toContain('<button type="button" class="btn" disabled=""');
  });

  it('warns of a drive that is nearly full', () => {
    expect(render({ ...system, free: 10 * GB })).toContain('data-warning="true"');
    expect(render(system)).not.toContain('data-warning');
  });
});
