import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DiscardItem, DiscardSummary } from '../api';
import { strings } from '../strings';
import { LastCopiesNote, UnseenNote, UnseenNotes } from './MoveNotes';

const item = (id: number, marks: Partial<DiscardItem> = {}): DiscardItem => ({
  id, name: `n${id}`, path: `/n${id}`, size: 1, is_dir: true, verified_copy: false,
  incomplete: false, in_cloud: false, ...marks,
});

describe('what the sizes do not tell', () => {
  it('is not mentioned when there is nothing', () => {
    expect(renderToStaticMarkup(<UnseenNote item={item(1)} isDir />)).toBe('');
    expect(renderToStaticMarkup(<UnseenNotes items={[item(1), item(2)]} />)).toBe('');
  });

  it('is explained for a single item without repeating its name', () => {
    const html = renderToStaticMarkup(<UnseenNote item={item(1, { incomplete: true, in_cloud: true })} isDir />);
    expect(html).toContain(strings.holdsMore);
    expect(html).toContain(strings.partlyInCloud);
    expect(html).not.toContain('n1');
    expect(renderToStaticMarkup(<UnseenNote item={item(1, { in_cloud: true })} isDir={false} />))
      .toContain(strings.onlyInCloud);
  });

  it('names the items of a list it is about and counts the rest', () => {
    const incomplete = [1, 2, 3, 4, 5].map((id) => item(id, { incomplete: true }));
    const html = renderToStaticMarkup(<UnseenNotes items={[...incomplete, item(6), item(7, { in_cloud: true })]} />);
    const [first, second] = html.split('</p>');
    expect(first).toContain(strings.manyHoldMore('5', false));
    expect(first).toContain('<bdi>n1</bdi>, <bdi>n2</bdi>, <bdi>n3</bdi> and 2 more');
    expect(second).toContain(strings.manyInCloud('1', true));
    expect(second).toContain('<bdi>n7</bdi>');
    expect(html).not.toContain('n6');
  });
});

describe('names in the notes', () => {
  it('cannot pass for others', () => {
    const summary = {
      last_copies: [{ id: 1, name: 'photo\u202Egnp.exe', copies: 2 }],
      last_copies_total: 1,
    } as DiscardSummary;
    expect(renderToStaticMarkup(<LastCopiesNote summary={summary} />))
      .toContain('<bdi>photo[U+202E]gnp.exe</bdi>');
  });
});
