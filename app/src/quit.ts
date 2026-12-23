import { quitApp } from './api';
import { useAppStore } from './store';
import { strings } from './strings';

/** Closes the app. */
export function requestQuit(): void {
  quitApp().catch((error: unknown) => {
    useAppStore.setState({ errorTitle: strings.quitFailed, error: String(error) });
  });
}
