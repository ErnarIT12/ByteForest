import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PastScan } from '../api';
import { StorageTrend } from './StorageTrend';

const GB = 1024 ** 3;
const scan = (day: number, gigabytes: number): PastScan => ({
  target: 'C:',
  finished_unix_ms: new Date(2026, 10, day, 12).getTime(),
  bytes: gigabytes * GB,
  method: 'Walk',
  snapshot: null,
});
const chart = (scans: PastScan[]) => renderToStaticMarkup(<StorageTrend scans={scans} />);
/** As many scans as `count`, one more gigabyte each, newest first. */
const growing = (count: number) => Array.from({ length: count }, (_, i) => scan(count - i, 100 + count - i));

describe('StorageTrend', () => {
  it('can be read without seeing it, from the newest scan on', () => {
    const html = chart([scan(20, 12), scan(19, 10), scan(3, 11)]);
    expect(html).toContain('<figcaption>Size over time</figcaption>');
    const slider = html.match(/<input[^>]*>/)?.[0] ?? '';
    expect(slider).toContain('type="range"');
    expect(slider).toContain('max="2"');
    expect(slider).toContain('value="2"');
    expect(slider).toContain('aria-valuetext="12.0 GB, Nov 20, 2026, 12:00 PM, +2.0 GB since the scan before"');
  });

  it('names both ends of the time', () => {
    expect(chart([scan(20, 12), scan(19, 10), scan(3, 11)])).toContain('<span>Nov 3, 2026</span><span>Nov 20, 2026</span>');
  });

  it('marks every scan as long as there is room for it', () => {
    const dots = (count: number) => chart(growing(count)).match(/class="chart-point"/g)?.length ?? 0;
    expect(dots(20)).toBe(20);
    expect(dots(200)).toBe(0);
  });

  it('keeps its points round: outside of the drawing, which is stretched to the width', () => {
    const [drawing, beside] = chart([scan(21, 12), scan(11, 10), scan(1, 11)]).split('</svg>');
    expect(drawing).not.toContain('chart-point');
    expect([...beside.matchAll(/class="chart-point" style="left:([^%]+)%/g)].map(([, left]) => left)).toEqual(['0', '50', '100']);
  });

  it('leaves out what the numbers beside the location already say', () => {
    expect(chart(growing(2))).toBe('');
  });
});
