import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { onCloseHeld } from './api';
import { initializeSettings } from './hooks/useSettings';
import App from './App';
import { CrashGuard } from './components/CrashScreen';
import { requestQuit } from './quit';
import './styles.css';
import './controls.css';
import './explorer.css';
import './files.css';
import './duplicates.css';
import './cleanup.css';
import './treemap.css';
import './sidebar.css';
import './overview.css';
import './settings.css';
import './forcedColors.css';

void initializeSettings();
// Not in the interface: the window must be possible to close when that has failed.
onCloseHeld(requestQuit).catch(() => {});
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashGuard>
      <App />
    </CrashGuard>
  </StrictMode>,
);
