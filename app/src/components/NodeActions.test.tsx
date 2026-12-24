import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { NodeDetails } from '../api';
import { NodeActions } from './NodeActions';

const actions = (over: Partial<NodeDetails>) => renderToStaticMarkup(
  <NodeActions scanId={1} stale={false} details={{
    node: { id: 3, name: 'photos', is_dir: true },
    path: '/home/me/photos',
    has_native_path: true,
    protected: null,
    ...over,
  } as NodeDetails} />,
);

describe('NodeActions', () => {
  it('offers what frees space, and everything else in a menu', () => {
    const markup = actions({});
    expect(markup.match(/<button/g)).toHaveLength(3);
    expect(markup).toContain('>Add to cleanup</button>');
    expect(markup).toMatch(/class="btn danger"[^>]*>Move to Recycle Bin…</);
    expect(markup).toContain('aria-haspopup="menu" aria-label="More actions for photos"');
    expect(markup).not.toMatch(/disabled=|<p>/);
  });

  it('says why a protected folder stays, and keeps its menu', () => {
    const markup = actions({ protected: 'system' });
    expect(markup.match(/disabled=""/g)).toHaveLength(2);
    expect(markup).toMatch(/<p>[^<]+<\/p>/);
  });
});
