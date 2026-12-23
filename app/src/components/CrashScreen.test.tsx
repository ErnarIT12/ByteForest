import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { strings } from '../strings';
import { CrashGuard, CrashScreen } from './CrashScreen';

it('shows the interface until it fails', () => {
  expect(renderToStaticMarkup(<CrashGuard><p>fine</p></CrashGuard>)).toBe('<p>fine</p>');
  expect(CrashGuard.getDerivedStateFromError(new TypeError('x is null')))
    .toEqual({ message: 'TypeError: x is null' });
  expect(CrashGuard.getDerivedStateFromError(undefined)).toEqual({ message: 'undefined' });
});

it('says what happened and offers to reload', () => {
  const html = renderToStaticMarkup(<CrashScreen message="TypeError: x is null" />);
  expect(html).toContain('TypeError: x is null');
  expect(html).toContain(strings.crashReload);
});
