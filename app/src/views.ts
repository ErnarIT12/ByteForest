/** The screens of the app. */
import { Activity, Copy, FileText, History, LayoutGrid, Trash2, type LucideIcon } from './components/Icon';
import { useAppStore, type AppStore } from './store';
import { strings } from './strings';

export interface View {
  id: Exclude<AppStore['resultView'], 'settings'>;
  label: string;
  icon: LucideIcon;
  /** Shows something of the result, so there is nothing to see before the first one. */
  ofScan: boolean;
}

/** In the order of the sidebar, which their keys follow. */
export const VIEWS: readonly View[] = [
  { id: 'overview', label: strings.overviewTitle, icon: Activity, ofScan: false },
  { id: 'map', label: strings.mapTitle, icon: LayoutGrid, ofScan: false },
  { id: 'files', label: strings.filesTitle, icon: FileText, ofScan: true },
  { id: 'dupes', label: strings.dupesTitle, icon: Copy, ofScan: true },
  { id: 'history', label: strings.historyTitle, icon: History, ofScan: false },
  { id: 'cleanup', label: strings.cleanupTitle, icon: Trash2, ofScan: true },
];

export const openView = (resultView: AppStore['resultView']) => useAppStore.setState({ resultView });
