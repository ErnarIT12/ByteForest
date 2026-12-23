import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { VolumeSummary } from '../api';
import { SpaceForecast } from './SpaceForecast';

const GB = 1024 ** 3;
const drive: VolumeSummary = { letter: 'C', label: 'System', fs: 'NTFS', total: 100 * GB, free: 8 * GB };
const render = (over: Partial<Parameters<typeof SpaceForecast>[0]> = {}) =>
  renderToStaticMarkup(<SpaceForecast drive={drive} alloc={12 * GB} isMac={false} {...over} />);
/** Every row of the text as "what: how much". */
const rows = (html: string) => [...html.matchAll(/<dt[^>]*>(.*?)<\/dt><dd>(.*?)<\/dd>/g)]
  .map(([, what, much]) => `${what}: ${much.replace(/<[^>]*>/g, '')}`);

describe('SpaceForecast', () => {
  it('tells how much is free now and how much will be', () => {
    const html = render();
    expect(rows(html)).toEqual(['Free on C: System: 8.0 GB', 'Once the bin is emptied: about 20.0 GB']);
    expect(html).toContain('width:80%');
    expect(html).toContain('width:12%');
    expect(html).not.toContain('data-tight');
    expect(rows(render({ isMac: true }))[1]).toBe('Once the Trash is emptied: about 20.0 GB');
  });

  it('names the difference when it is too small to show in the total', () => {
    expect(rows(render({ alloc: 10 * 1024 ** 2 }))[1]).toBe('Once the bin is emptied: about 10.0 MB more');
    expect(rows(render({ alloc: 0 }))[1]).toBe('Once the bin is emptied: nothing more');
  });

  it('warns when the drive stays nearly full', () => {
    expect(render({ alloc: GB })).toContain('data-tight');
  });

  it('tells what goes when nothing is known about the drive', () => {
    const html = render({ drive: null });
    expect(rows(html)).toEqual(['Once the bin is emptied: about 12.0 GB more']);
    expect(html).not.toContain('forecast-bar');
  });
});
