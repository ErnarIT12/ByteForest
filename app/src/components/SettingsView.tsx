import { useEffect } from 'react';
import { initializeSettings, useSettingsStore } from '../hooks/useSettings';
import { NAV_ITEMS, useSettingsNavigation } from '../hooks/useSettingsNavigation';
import { strings } from '../strings';
import { SettingsAboutSection } from './SettingsAboutSection';
import { SettingsAppearanceSection } from './SettingsAppearanceSection';
import {
  SettingsCleanupSection,
  SettingsOverviewSection,
  SettingsSnapshotsSection,
} from './SettingsOperationalSections';
import { SettingsScanningSection } from './SettingsScanningSection';

/** Full Settings workspace: sticky left section navigation and instant-apply right controls column. */
export function SettingsView() {
  const loadError = useSettingsStore((s) => s.loadError);
  const saveError = useSettingsStore((s) => s.saveError);
  const { active, scrollRef, jumpTo } = useSettingsNavigation();
  const errorMessage = saveError || loadError;

  // Tries again if the settings could not be read before.
  useEffect(() => void initializeSettings(), []);

  return (
    <main ref={scrollRef} className="settings-page" aria-label={strings.settings}>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={strings.settingsSections}>
          {NAV_ITEMS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="settings-nav-item"
              aria-current={active === id ? 'true' : undefined}
              onClick={() => jumpTo(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {errorMessage && (
            <p className="settings-alert" role="alert">
              {errorMessage}
            </p>
          )}
          <SettingsAppearanceSection />
          <SettingsScanningSection />
          <SettingsSnapshotsSection />
          <SettingsOverviewSection />
          <SettingsCleanupSection />
          <SettingsAboutSection />
        </div>
      </div>
    </main>
  );
}
