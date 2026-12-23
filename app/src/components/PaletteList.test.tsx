import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry, PaletteGroup } from '../paletteModel';
import { Folder } from './Icon';
import { PaletteList, optionId } from './PaletteList';

const entry = (id: string, more: Partial<PaletteEntry> = {}): PaletteEntry =>
  ({ id, label: id, icon: Folder, run: () => {}, ...more });
const groups: PaletteGroup[] = [
  { id: 'views', title: 'Go to', entries: [entry('map', { keys: { key: '2', mod: true } })] },
  { id: 'files', title: 'Files', entries: [entry('node-3', { path: 'C:\\Demo', size: 2048 })] },
];
const markup = (active?: PaletteEntry, isMac = false) =>
  renderToStaticMarkup(<PaletteList groups={groups} active={active} isMac={isMac} onPoint={() => {}} onRun={() => {}} />);

describe('PaletteList', () => {
  it('is a list of options in named groups, one of which is chosen', () => {
    const html = markup(groups[1].entries[0]);
    expect(html).toContain('role="listbox"');
    expect(html).toContain('<div role="group" aria-labelledby="palette-group-views"><div id="palette-group-views"');
    expect(html.match(/role="option"/g)).toHaveLength(2);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain(`id="${optionId(groups[1].entries[0])}" aria-selected="true"`);
  });

  it('shows the keys of the system, and where a file lies and how large it is', () => {
    expect(markup()).toContain('<kbd>Ctrl+2</kbd>');
    expect(markup(undefined, true)).toContain('<kbd>⌘2</kbd>');
    expect(markup()).toContain('<bdi>Demo</bdi>');
    expect(markup()).toContain('<span class="palette-size">2.0 KB</span>');
  });
});
