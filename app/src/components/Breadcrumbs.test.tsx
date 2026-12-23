import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Crumbs } from './Breadcrumbs';

const markup = (...names: string[]) => renderToStaticMarkup(
  <Crumbs path={names.map((name, id) => ({ id, name }))} rootName="me" onOpen={() => {}} />,
);
const shown = (html: string) => [...html.matchAll(/<(?:button|span)[^>]*class="crumb[^>]*>(.*?)<\/(?:button|span)>/g)]
  .map(([, inner]) => (inner.includes('<svg') ? '…' : inner.replace(/<[^>]+>/g, '')));

describe('Crumbs', () => {
  it('list the way to the open folder, the scanned location by its short name', () => {
    const html = markup('/home/me', 'projects', 'web');
    expect(shown(html)).toEqual(['me', 'projects', 'web']);
    expect(html).toContain('title="/home/me"');
    expect(html).toMatch(/aria-current="location"[^>]*title="web"/);
  });

  it('put the folders in the middle of a long way into a menu', () => {
    expect(shown(markup('/home/me', 'a', 'b', 'c'))).toEqual(['me', 'a', 'b', 'c']);
    expect(shown(markup('/home/me', 'a', 'b', 'c', 'd'))).toEqual(['me', '…', 'c', 'd']);
    expect(shown(markup('/home/me', 'a', 'b', 'c', 'd', 'e'))).toEqual(['me', '…', 'd', 'e']);
    expect(markup('/', 'a', 'b', 'c', 'd')).toContain('aria-haspopup="menu" aria-expanded="false"');
  });
});
