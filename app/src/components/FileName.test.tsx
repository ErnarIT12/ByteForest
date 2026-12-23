import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PathText } from './FileName';

const text = (path: string) => renderToStaticMarkup(<PathText path={path} />);

describe('PathText', () => {
  it('shows the whole path in parts that give way one after the other, but for the separators', () => {
    expect(text('/home/me/app/target')).toBe('<span class="path-text">'
      + '<span class="path-head" style="min-width:3ch"><span><bdi>/home/me</bdi></span>/</span>'
      + '<span class="path-parent" style="min-width:3ch"><span><bdi>app</bdi></span>/</span>'
      + '<span class="path-name"><bdi>target</bdi></span></span>');
  });

  it('reserves no more room for a folder than its name needs', () => {
    expect(text('/a/b')).toContain('<span class="path-parent" style="min-width:3ch"><span><bdi>/a</bdi></span>/</span>');
    expect(text('/home/x/b')).toContain('<span class="path-parent" style="min-width:2ch"><span><bdi>x</bdi></span>/</span>');
  });

  it('leaves out the parts that a short path does not have', () => {
    expect(text('name')).toBe('<span class="path-text"><span class="path-name"><bdi>name</bdi></span></span>');
  });
});
