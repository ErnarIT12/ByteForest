import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initializeSettings } from './hooks/useSettings';
import App from './App';
import './styles.css';
import './controls.css';
import './explorer.css';
import './cleanup.css';
import './treemap.css';
import './sidebar.css';
import './overview.css';
import './settings.css';

void initializeSettings();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
