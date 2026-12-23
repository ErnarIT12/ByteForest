import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PathText } from './FileName';

const text = (path: string) => renderToStaticMarkup(<PathText path={path} />);

describe('PathText', () => {
  it('shows the whole path in parts that give way one after the other', () => {
    expect(text('/home/me/app/target')).toBe('<span class="path-text"><span class="path-head"><bdi>/home/me/</bdi></span>'
      + '<span class="path-parent"><bdi>app/</bdi></span><span class="path-name"><bdi>target</bdi></span></span>');
  });

  it('leaves out the parts that a short path does not have', () => {
    expect(text('name')).toBe('<span class="path-text"><span class="path-name"><bdi>name</bdi></span></span>');
  });
});
