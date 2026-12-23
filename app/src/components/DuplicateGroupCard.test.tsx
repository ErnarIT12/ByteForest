import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DuplicateGroupCard } from './DuplicateGroupCard';

const copies = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  name: 'report.pdf',
  path: `/home/me/work/year ${i + 1}/report.pdf`,
  mtime: 0,
  category: 'other' as const,
}));
const nothing = () => {};

/** The card of twelve copies, ten of them with a row, whose header is the row 20 of the list. */
const card = (active: number | null) =>
  renderToStaticMarkup(
    <DuplicateGroupCard scanId={1} groupKey="a" start={20} shown={10} active={active} chosen={null} menuOpen={false}
      group={{ size: 2048, reclaimable: 11 * 2048, hash: 'abc', copies }}
      onMenu={nothing} onMore={nothing} onOpen={nothing} />,
  );
const reachable = (html: string) => [...html.matchAll(/<(button|input)[^>]*tabindex="0"[^>]*>/g)].map(([tag]) => tag);

describe('the card of a group of duplicates', () => {
  it('says what they are, what stays and how many more there are', () => {
    const html = card(null);
    expect(html).toContain('12 copies of 2.0\u00a0KB');
    expect(html).toContain('aria-label="Keep all: report.pdf"');
    expect(html.match(/<tr /g)).toHaveLength(10);
    expect(html).toContain('Show 2 more<');
  });

  it('numbers its rows on from its place in the list', () => {
    const rows = [...card(null).matchAll(/data-row="(\d+)"/g)].map(([, row]) => Number(row));
    expect(rows).toEqual(Array.from({ length: 12 }, (_, i) => 20 + i));
  });

  it('lets Tab lead to the controls of one row only', () => {
    expect(reachable(card(null))).toEqual([]);
    const [header, ...others] = reachable(card(20));
    expect(header).toContain('aria-haspopup="menu"');
    expect(others).toEqual([]);
    const [box, name, ...rest] = reachable(card(22));
    expect(box).toContain('Select /home/me/work/year 2/report.pdf for cleanup');
    expect(name).toContain('Show in disk map');
    expect(rest).toEqual([]);
    expect(reachable(card(31))).toHaveLength(1);
  });

  it('sets apart what tells the folders of the copies from each other', () => {
    expect(card(null)).toMatch(/path-head.*?\/home\/me\/work<\/bdi><\/span>\/<\/span><span class="path-name"><bdi>year 1</);
  });
});
