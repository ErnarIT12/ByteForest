import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Select } from './Select';

const options = [{ value: 0, label: 'Any size' }, { value: 5, label: '5 MB+' }];
const markup = (value: number, set?: boolean) =>
  renderToStaticMarkup(<Select label="Smallest size" options={options} value={value} set={set} onChange={() => {}} />);

describe('Select', () => {
  it('is a list of the system with an arrow of its own', () => {
    expect(markup(5)).toMatch(/<select class="swift-select" aria-label="Smallest size">.*<option value="5" selected="">5 MB\+<\/option><\/select><svg/);
    expect(markup(5)).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('shows that it leaves something out', () => {
    expect(markup(5, true)).toContain('data-set="true"');
    expect(markup(0, false)).not.toContain('data-set');
  });
});
