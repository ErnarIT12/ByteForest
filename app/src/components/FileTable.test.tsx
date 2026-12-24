import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FileMatch } from '../api';
import { FileTable } from './FileTable';

/** 25 December 2025 as a FILETIME. */
const CHRISTMAS = 134_111_111_111_111_111;

const file = (id: number, more: Partial<FileMatch> = {}): FileMatch => ({
  id, name: `f${id}.bin`, path: `/home/me/data/f${id}.bin`, size: 2048, is_dir: false, modified: CHRISTMAS, ...more,
});
const files = (count: number) => Array.from({ length: count }, (_, i) => file(i + 1));

function table(rows: FileMatch[], props: { total?: number; folders?: boolean; live?: boolean } = {}): string {
  const { total = rows.length, folders = false, live = true } = props;
  return renderToStaticMarkup(
    <FileTable scanId={1} live={live} onOpen={() => {}}
      found={{ total, total_bytes: 0, files: rows, kind: folders ? 'folders' : 'files', sort: 'size_desc' }} />,
  );
}

const count = (html: string, part: string) => html.split(part).length - 1;
const BOX = 'type="checkbox"';

describe('FileTable', () => {
  it('tells the name, the folder, the last change and the size of every file', () => {
    const html = table([file(1)]);
    expect(html).toContain('<bdi>f1.bin</bdi>');
    expect(html).toContain('title="/home/me/data/f1.bin"');
    expect(html).toContain('<span class="path-name"><bdi>data</bdi></span>');
    expect(html).toMatch(/<td class="col-date">[^<]*2025<\/td><td class="col-size">2\.0 KB<\/td>/);
    expect(table([file(1, { modified: 0 })])).toContain('<td class="col-date">—</td>');
  });

  it('spells out what could make a name look like another one', () => {
    const html = table([file(1, { name: 'a\u202Egnp.exe', path: '/home/me/a\u202Egnp.exe' })]);
    expect(html).toContain('<bdi>a[U+202E]gnp.exe</bdi>');
    expect(html).toContain('title="/home/me/a[U+202E]gnp.exe"');
  });

  it('shows a page at a time, with one row that Tab leads to', () => {
    const html = table(files(250));
    expect(count(html, 'data-row')).toBe(100);
    expect(html).toContain('Show 100 more');
    expect(html).toContain('aria-label="Select the 100 shown"');
    // The checkbox, the name and the way to the file manager.
    expect(count(html, 'tabindex="0"')).toBe(3);
    expect(count(html, 'tabindex="-1"')).toBe(99 * 3);
  });

  it('names the column that it is sorted by, and only that one', () => {
    const html = table([file(1)]);
    expect(html).toContain('<th scope="col" class="col-size" aria-sort="descending">');
    expect(count(html, 'aria-sort')).toBe(1);
    expect(count(html, 'aria-description="Sortable"')).toBe(3);
  });

  it('offers nothing in a snapshot that needs the files themselves', () => {
    const html = table(files(2), { live: false });
    expect(count(html, BOX)).toBe(0);
    expect(html).not.toContain('Explorer');
    expect(count(html, '<th ')).toBe(4);
  });

  it('says when more match than it lists, and that folders in a listed one are left out', () => {
    expect(table(files(2))).not.toContain('files-end');
    expect(table(files(2), { total: 5000 })).toContain('Only the first 2 files are listed.');
    expect(table(files(2), { folders: true })).toContain('What lies in a listed folder is not listed again.');
    expect(table(files(2), { folders: true, total: 5000 })).toContain('Only the first 2 folders are listed.');
  });
});
