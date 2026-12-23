import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { Copy, Icon, Minus, Square, X } from './Icon';

const reportError = (error: unknown) =>
  useAppStore.getState().reportProblem(strings.windowControlFailed, error);

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let active = true;
    let syncSeq = 0;
    const reportIfActive = (error: unknown) => {
      if (active) reportError(error);
    };
    const sync = () => {
      const seq = ++syncSeq;
      return win.isMaximized().then((value) => {
        if (active && seq === syncSeq) setMaximized(value);
      });
    };
    void sync().catch(reportIfActive);
    const stop = win.onResized(() => {
      if (active) void sync().catch(reportIfActive);
    });
    return () => {
      active = false;
      void stop.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  const toggleLabel = maximized ? 'Restore window' : 'Maximize window';
  return (
    <div className="caption-buttons" role="group" aria-label="Window controls">
      <button type="button" disabled={!isTauri()} aria-label="Minimize window" title="Minimize window"
        onClick={() => void getCurrentWindow().minimize().catch(reportError)}>
        <Icon icon={Minus} />
      </button>
      <button type="button" disabled={!isTauri()} aria-label={toggleLabel} title={toggleLabel}
        onClick={() => void getCurrentWindow().toggleMaximize().catch(reportError)}>
        {maximized ? <Icon icon={Copy} /> : <Icon icon={Square} />}
      </button>
      <button type="button" disabled={!isTauri()} className="caption-close" aria-label="Close window" title="Close window"
        onClick={() => void getCurrentWindow().close().catch(reportError)}>
        <Icon icon={X} />
      </button>
    </div>
  );
}
