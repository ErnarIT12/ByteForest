import { Component, type ReactNode } from 'react';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { WindowControls } from './WindowControls';

interface CrashState {
  /** What went wrong, once something did. */
  message: string | null;
}

/** Shows a way out when the interface fails; without it the window would just be empty. */
export class CrashGuard extends Component<{ children: ReactNode }, CrashState> {
  state: CrashState = { message: null };

  static getDerivedStateFromError(error: unknown): CrashState {
    return { message: String(error) };
  }

  render() {
    const { message } = this.state;
    return message === null ? this.props.children : <CrashScreen message={message} />;
  }
}

export function CrashScreen({ message }: { message: string }) {
  const isMac = useAppStore((s) => s.isMac);
  return (
    <div className="crash">
      <header className="topbar" data-tauri-drag-region>
        <div className="caption-space" data-tauri-drag-region />
        {!isMac && <WindowControls />}
      </header>
      <main className="empty">
        <div className="empty-card" role="alert">
          <h1>{strings.crashTitle}</h1>
          <p>{strings.crashBody}</p>
          <p className="crash-message">{message}</p>
          <div className="empty-actions">
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>
              {strings.crashReload}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
