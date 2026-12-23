import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PastScan } from '../api';
import { PastScansCard } from './PastScansCard';

const GB = 1024 ** 3;
const at = (day: number, hour = 12) => new Date(2026, 10, day, hour).getTime();
const scan = (day: number, gigabytes: number, more: Partial<PastScan> = {}): PastScan => ({
  target: 'D:\\Data\\Old work',
  finished_unix_ms: at(day),
  bytes: gigabytes * GB,
  method: 'Walk',
  snapshot: `${day}.bfsnap`,
  ...more,
});

/** The text of the card, tag by tag. */
const card = (scans: PastScan[], open: boolean) => {
  const html = renderToStaticMarkup(
    <PastScansCard target={scans[0].target} scans={scans} now={at(20, 14)} open={open} onToggle={() => {}} />,
  );
  return { html, text: html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ') };
};

describe('PastScansCard', () => {
  it('says how large the location is and what changed over all scans, before it is opened', () => {
    const { html, text } = card([scan(20, 12), scan(19, 15), scan(3, 10)], false);
    expect(text).toContain('Old work');
    expect(text).toContain('12.0 GB 2 h ago +2.0 GB since Nov 3, 2026');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Scan Old work again"');
    expect(html).not.toContain('<table');
  });

  it('lists the scans with the change since the one before', () => {
    const { html, text } = card([scan(20, 12), scan(19, 12), scan(18, 15, { snapshot: null }), scan(3, 10)], true);
    expect(html).toContain('aria-expanded="true"');
    expect(text).toContain('Nov 20, 2026, 12:00 PM 12.0 GB No change Open');
    expect(text).toContain('Nov 19, 2026, 12:00 PM 12.0 GB −3.0 GB Open');
    expect(text).toContain('Nov 18, 2026, 12:00 PM 15.0 GB +5.0 GB Size only');
    expect(text).toContain('Nov 3, 2026, 12:00 PM 10.0 GB — Open');
  });

  it('says which scans count differently, where there are some', () => {
    const asAdmin = card([scan(20, 90, { method: 'Mft' }), scan(19, 12), scan(18, 80, { method: 'Mft' })], true).text;
    expect(asAdmin).toContain('Scans as administrator count files in another way');
    expect(asAdmin).toContain('Nov 20, 2026, 12:00 PM · as administrator 90.0 GB +10.0 GB');
    expect(asAdmin).toContain('Nov 19, 2026, 12:00 PM 12.0 GB —');
    expect(card([scan(20, 90, { method: 'Mft' }), scan(18, 80, { method: 'Mft' })], true).text).not.toContain('administrator');
  });

  it('starts with a few rows, one of which is reached with Tab', () => {
    const { html, text } = card(Array.from({ length: 9 }, (_, i) => scan(20 - i, 12)), true);
    expect(html.match(/<th scope="row"/g)).toHaveLength(5);
    expect(text).toContain('Show 4 more');
    // The button and the menu of the first row
    expect(html.match(/<tbody.*<\/tbody>/s)?.[0].match(/tabindex="0"/gi)).toHaveLength(2);
  });

  it('has something to say about a scan whose size nobody knows', () => {
    const { text } = card([scan(20, 0, { bytes: null })], true);
    expect(text).toContain('— 2 h ago');
    expect(text).not.toContain('since');
  });
});
