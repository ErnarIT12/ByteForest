import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { strings } from '../strings';
import { DrivesRetryItem, DrivesRetryTile } from './DrivesRetry';

const forms = [['in the sidebar', DrivesRetryItem], ['on the Overview', DrivesRetryTile]] as const;

describe.each(forms)('drives that could not be read, %s', (_, Form) => {
  const shown = (asking: boolean) =>
    renderToStaticMarkup(<Form problem="The device is not ready." asking={asking} retry={() => {}} />);

  it('says so instead of claiming that there are none, and why', () => {
    const html = shown(false);
    expect(html).toContain(strings.drivesFailed);
    expect(html).toContain(strings.tryAgain);
    expect(html).toContain('The device is not ready.');
    expect(html).not.toContain(strings.noDrives);
  });

  it('tells that it is asking again', () => {
    expect(shown(true)).toContain(strings.loadingDrives);
  });
});
