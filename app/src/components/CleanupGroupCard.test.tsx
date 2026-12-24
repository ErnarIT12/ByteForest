import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CleanupGroup, CleanupItem } from '../api';
import { CleanupGroupCard } from './CleanupGroupCard';

const item = (id: number, path = `/home/me/p${id}/target`): CleanupItem =>
  ({ id, name: path.slice(path.lastIndexOf('/') + 1), path, bytes: 10, is_dir: true, newest: 0 });

const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1));

function card(group: Partial<CleanupGroup>, props: { open?: boolean; readOnly?: boolean } = {}): string {
  const listed = group.items ?? items(3);
  return renderToStaticMarkup(
    <CleanupGroupCard scanId={1} open={props.open ?? true} readOnly={props.readOnly ?? false}
      group={{ rule: 'build_output', level: 'safe', bytes: 30, count: listed.length, items: listed, ids: [], ...group }} />,
  );
}

const count = (html: string, part: string) => html.split(part).length - 1;
const BOX = 'type="checkbox"';

describe('CleanupGroupCard', () => {
  it('lets what is safe be selected all at once or one by one', () => {
    const html = card({});
    expect(html).toContain('aria-label="Select all: Build output"');
    expect(html).toContain('aria-label="Select /home/me/p1/target for cleanup"');
    expect(count(html, BOX)).toBe(4);
    expect(html).not.toContain('checked');
  });

  it('lets what needs a review be selected one by one only', () => {
    const html = card({ rule: 'ai_models', level: 'review' });
    expect(html).not.toContain('Select all');
    expect(count(html, BOX)).toBe(3);
  });

  it('tells how to free what cannot be moved, and offers no selection', () => {
    const html = card({ rule: 'virtual_disks', level: 'manual' });
    expect(count(html, BOX)).toBe(0);
    expect(html).toContain('<code>docker system prune</code>');
  });

  it('offers no selection in a snapshot', () => {
    expect(count(card({}, { readOnly: true }), BOX)).toBe(0);
  });

  it('lists nothing while it is closed', () => {
    const html = card({}, { open: false });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('3 items');
    expect(html).not.toContain('/home/me/');
  });

  it('lists a page at a time and counts what the backend does not list', () => {
    const paged = card({ items: items(150) });
    expect(count(paged, 'data-row')).toBe(100);
    expect(paged).toContain('Show 50 more');
    const capped = card({ items: items(3), count: 1200 });
    expect(capped).toContain('1,200 items');
    expect(capped).toContain('and 1,197 smaller ones');
  });

  it('leads Tab to one row and the arrow keys to the others', () => {
    // The row has a checkbox and a path; the button that opens the group and the box for all
    // of it have no tabindex of their own.
    expect(count(card({}), 'tabindex="0"')).toBe(2);
    expect(count(card({}), 'tabindex="-1"')).toBe(4);
  });

  it('spells out characters that would hide what an item is', () => {
    const html = card({ items: [item(1, '/home/me/a/photo\u202Egnp.exe')] });
    expect(html).toContain('<bdi>photo[U+202E]gnp.exe</bdi>');
    expect(html).toContain('title="/home/me/a/photo[U+202E]gnp.exe"');
  });
});
