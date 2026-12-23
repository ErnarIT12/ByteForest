import { useMemo, useState } from 'react';
import { useDiscardPile } from '../discardPile';
import { formatCount, formatInt } from '../format';
import { useDiscardSync } from '../hooks/useDiscardSync';
import { useDrivesRetry } from '../hooks/useDrivesRetry';
import { setSidebarCollapsed, useSidebarCollapsed } from '../hooks/useSidebarCollapsed';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useShortcutHint } from '../hooks/useShortcutHint';
import { locationsOf, type Location } from '../locations';
import { chooseFolderAndScan, openLocation } from '../scanController';
import { DRIVE_WARN_PCT } from '../overviewModel';
import { useAppStore } from '../store';
import { strings } from '../strings';
import { VIEWS, openView, type View } from '../views';
import { DrivesRetryItem } from './DrivesRetry';
import { FolderPlus, Icon, PanelLeftClose, PanelLeftOpen, Settings as SettingsGlyph } from './Icon';
import { TreeGlyph } from './TreeGlyph';

/** Prefer the icon rail on compact windows unless the user expands it. */
export const SIDEBAR_NARROW_QUERY = '(max-width: 1099px)';

function DiscardSync() {
  useDiscardSync();
  return null;
}

/** How many items are selected for cleanup; nothing while there are none. */
function QueuedCount() {
  const count = useDiscardPile((s) => s.ids.length);
  if (count === 0) return null;
  return (
    <span className="sidebar-count">
      <span aria-hidden="true">{formatCount(count)}</span>
      <span className="sr-only">{strings.queuedCount(formatInt(count))}</span>
    </span>
  );
}

function ViewButton({ view: { id, label, icon, ofScan } }: { view: View }) {
  const current = useAppStore((s) => s.resultView === id);
  const empty = useAppStore((s) => ofScan && s.root === null);
  const hint = useShortcutHint(id);
  return (
    <button type="button" className="sidebar-item" aria-current={current ? 'page' : undefined} disabled={empty}
      onClick={() => openView(id)} {...hint} title={empty ? strings.viewNeedsScan(label) : hint.title}>
      <Icon icon={icon} className="sidebar-icon" />
      <span className="sidebar-text">{label}</span>
      {id === 'cleanup' && <QueuedCount />}
    </button>
  );
}

/** Every view has its place from the start, so that the first result does not move the locations. */
export function ScanViews() {
  return (
    <section className="sidebar-section" aria-label={strings.viewsLabel}>
      {VIEWS.map((view) => <ViewButton key={view.id} view={view} />)}
    </section>
  );
}

function LocationList({ locations, target, onChoose }: {
  locations: Location[];
  target: string | null;
  onChoose(value: string): void;
}) {
  return (
    <ul className="sidebar-list">
      {locations.map((location) => {
        const active = location.value === target;
        return (
          <li key={location.value}>
            <button type="button" className="sidebar-item"
              title={[location.title, location.detail].filter(Boolean).join(' · ')}
              aria-current={active ? 'true' : undefined} onClick={() => onChoose(location.value)}>
              <Icon icon={location.icon} className="sidebar-icon" />
              {location.mark && <span className="sidebar-mark" aria-hidden="true">{location.mark}</span>}
              <span className="sidebar-text">
                <span className="sidebar-name">{location.name}</span>
                {location.detail && <span className="sidebar-detail">{location.detail}</span>}
                {location.used !== null && (
                  <span className={`sidebar-meter${location.used * 100 >= DRIVE_WARN_PCT ? ' meter-warn' : ''}`} role="img"
                    aria-label={strings.driveUsageLabel(`${Math.round(location.used * 100)}%`)}>
                    <span style={{ width: `${100 * location.used}%` }} />
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SettingsNavButton() {
  const onSettings = useAppStore((s) => s.resultView === 'settings');
  const hint = useShortcutHint('settings');
  return (
    <div className="settings">
      <button
        type="button"
        className="sidebar-item"
        aria-label={strings.settings}
        aria-current={onSettings ? 'page' : undefined}
        onClick={() => openView('settings')}
        {...hint}
      >
        <Icon icon={SettingsGlyph} className="sidebar-icon" />
        <span className="sidebar-text">{strings.settings}</span>
      </button>
    </div>
  );
}

/** Full-height left sidebar: brand header, workspace views, locations and Settings. */
export function Sidebar() {
  const drives = useAppStore((s) => s.drives);
  const userFolders = useAppStore((s) => s.userFolders);
  const target = useAppStore((s) => s.target);
  const isMac = useAppStore((s) => s.isMac);
  const collapsed = useSidebarCollapsed();
  const narrow = useMediaQuery(SIDEBAR_NARROW_QUERY);
  const folderHint = useShortcutHint('folder');
  const drivesRetry = useDrivesRetry();
  const [compactOverride, setCompactOverride] = useState({ narrow, expanded: false });
  const compactExpanded = compactOverride.narrow === narrow ? compactOverride.expanded : false;
  const rail = narrow ? !compactExpanded : collapsed;
  const toggleRail = () => {
    if (narrow) setCompactOverride({ narrow, expanded: rail });
    else setSidebarCollapsed(!rail);
  };

  const locations = useMemo(() => locationsOf(drives ?? [], userFolders, target), [drives, userFolders, target]);

  return (
    <nav
      className="sidebar"
      aria-label={strings.sidebarLabel}
      data-rail={rail ? 'true' : undefined}
      data-mac={isMac ? 'true' : undefined}
    >
      <DiscardSync />
      <header className="sidebar-head" data-tauri-drag-region>
        {!rail && (
          <span className="brand-mark" data-tauri-drag-region>
            <TreeGlyph size={16} frameless />
            <span className="caption-name" data-tauri-drag-region>{strings.appName}</span>
          </span>
        )}
        <button
          type="button"
          className="icon-btn sidebar-toggle"
          aria-expanded={!rail}
          aria-controls="sidebar-body"
          aria-label={rail ? strings.sidebarExpand : strings.sidebarCollapse}
          title={rail ? strings.sidebarExpand : strings.sidebarCollapse}
          onClick={toggleRail}
        >
          <Icon icon={rail ? PanelLeftOpen : PanelLeftClose} />
        </button>
      </header>
      <div id="sidebar-body" className="sidebar-body">
        <ScanViews />
        <section className="sidebar-section" aria-labelledby="sidebar-locations">
          <h2 id="sidebar-locations" className="sidebar-heading">{strings.locationsTitle}</h2>
          <DrivesRetryItem {...drivesRetry} />
          {drives === null ? (
            <p className="sidebar-note">{strings.loadingDrives}</p>
          ) : locations.length === 0 && !isMac && drivesRetry.problem === null ? (
            <p className="sidebar-note">{strings.noDrives}</p>
          ) : (
            <LocationList locations={locations} target={target} onChoose={openLocation} />
          )}
          <button type="button" className="sidebar-item sidebar-action"
            onClick={chooseFolderAndScan} {...folderHint}>
            <Icon icon={FolderPlus} className="sidebar-icon" />
            <span className="sidebar-text">
              <span className="sidebar-name">{strings.chooseFolder}</span>
            </span>
          </button>
        </section>
      </div>
      <SettingsNavButton />
    </nav>
  );
}
