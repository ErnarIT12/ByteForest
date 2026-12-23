import type { DrivesRetry } from '../hooks/useDrivesRetry';
import { strings } from '../strings';
import { Icon, RefreshCw } from './Icon';

/** In the sidebar, where the drives would be. On the rail only its icon is to be seen. */
export function DrivesRetryItem({ problem, asking, retry }: DrivesRetry) {
  if (problem === null) return null;
  return (
    <button type="button" className="sidebar-item drives-retry" aria-busy={asking}
      title={strings.drivesFailedBecause(problem)} onClick={retry}>
      <Icon icon={RefreshCw} className="sidebar-icon" />
      <span className="sidebar-text">
        <span className="sidebar-name">{strings.drivesFailed}</span>
        <span className="sidebar-note">{asking ? strings.loadingDrives : strings.tryAgain}</span>
      </span>
    </button>
  );
}

/** On the Overview, where the drives would be. */
export function DrivesRetryTile({ problem, asking, retry }: DrivesRetry) {
  if (problem === null) return null;
  return (
    <div className="resource-missing">
      <strong>{strings.drivesFailed}</strong>
      <span>{problem}</span>
      <button type="button" className="btn" aria-busy={asking} onClick={retry}>
        {asking ? strings.loadingDrives : strings.tryAgain}
      </button>
    </div>
  );
}
