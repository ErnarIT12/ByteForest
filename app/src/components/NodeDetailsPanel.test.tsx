import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NodeDetails, NodeView } from '../api';
import { DetailsHeader, DetailsList } from './NodeDetailsPanel';

const GB = 1024 ** 3;

function details(over: Partial<NodeDetails> = {}, node: Partial<NodeView> = {}): NodeDetails {
  return {
    node: {
      id: 3, name: 'photos', is_dir: true, size: 2 * GB, alloc: 3 * GB, files: 1, dirs: 1200, mtime: 0, ...node,
    } as NodeView,
    path: '/home/me/photos',
    has_native_path: true,
    protected: null,
    incomplete: false,
    in_cloud: false,
    ...over,
  };
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('DetailsHeader', () => {
  it('names the item beside its size, its place and its share of the scan', () => {
    const markup = renderToStaticMarkup(<DetailsHeader details={details()} name="photos" scanSize={8 * GB} />);
    expect(markup.replace(/<[^>]+>/g, '')).toBe('photos2.0 GB/home/me/photos25% of scan');
    expect(markup).toContain('<h2 title="photos">');
    expect(markup).toContain('title="/home/me/photos"');
    expect(markup).toContain('width:25%');
  });

  it('has no share of an empty scan', () => {
    const markup = renderToStaticMarkup(<DetailsHeader details={details({}, { size: 0 })} name="photos" scanSize={0} />);
    expect(text(markup)).toContain('— of scan');
    expect(markup).toContain('width:0%');
  });
});

describe('DetailsList', () => {
  const list = (shown: NodeDetails, comparing = false) =>
    text(renderToStaticMarkup(<DetailsList details={shown} comparing={comparing} />));

  it('counts what a folder contains, but not for a file', () => {
    expect(list(details())).toBe('Contents 1 file · 1,200 folders On disk (estimate) 3.0 GB Modified —');
    expect(list(details({}, { is_dir: false }))).not.toContain('Contents');
  });

  it('tells what the figures leave out', () => {
    expect(list(details({ incomplete: true }))).toContain('could not be read');
    expect(list(details({ in_cloud: true }))).not.toBe(list(details({ in_cloud: true }, { is_dir: false })));
  });

  it('tells the change only while two scans are compared', () => {
    const grown = details({}, { diff: { status: 'grown', delta: GB, removed: { count: 2, bytes: GB } } as NodeView['diff'] });
    expect(list(grown)).not.toContain('+1.0 GB');
    expect(list(grown, true)).toContain('+1.0 GB');
    expect(list(grown, true)).toMatch(/2 items.*1\.0 GB/);
  });
});
