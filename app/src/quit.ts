import { quitApp } from './api';
import { useFileActions } from './fileActions';
import { heldBy } from './interlock';
import { useAppStore } from './store';
import { strings } from './strings';

/** Closes the app. While items are being moved it has to be asked twice. */
export function requestQuit(): void {
  const { notice, setNotice } = useFileActions.getState();
  if (heldBy() === 'moving' && notice !== strings.quitWhileMoving) {
    setNotice(strings.quitWhileMoving);
    return;
  }
  quitApp().catch((error: unknown) => {
    useAppStore.setState({ errorTitle: strings.quitFailed, error: String(error) });
  });
}
