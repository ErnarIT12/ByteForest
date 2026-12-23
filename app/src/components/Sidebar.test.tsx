import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScanViews } from './Sidebar';

describe('ScanViews', () => {
  it('has a place for every view from the start and says what opens the others', () => {
    // Without a DOM the store is in its first state: nothing has been scanned.
    const buttons = [...renderToStaticMarkup(<ScanViews />).matchAll(/<button[^>]*>.*?<\/button>/g)].map(([html]) => html);
    const named = (html: string) => html.replace(/<[^>]*>/g, '');
    expect(buttons.map(named)).toEqual(
      ['Overview', 'Disk map', 'Largest files', 'Duplicates', 'Scan history', 'Cleanup']);
    const off = buttons.filter((html) => html.includes(' disabled=""'));
    expect(off.map(named)).toEqual(['Largest files', 'Duplicates', 'Scan history', 'Cleanup']);
    for (const html of off) expect(html).toContain(`title="${named(html)}: scan a location first"`);
  });
});
