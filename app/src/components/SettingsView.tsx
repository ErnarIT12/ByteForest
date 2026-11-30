import { useEffect, useRef, useState } from 'react';
import { useReducedMotion, useSettingsStore } from '../hooks/useSettings';
import { type SettingsSectionId } from '../settingsModel';
import { strings } from '../strings';
import { SettingsAboutSection } from './SettingsAboutSection';
import { SettingsAppearanceSection } from './SettingsAppearanceSection';
import {
  SettingsCleanupSection,
  SettingsOverviewSection,
  SettingsSnapshotsSection,
} from './SettingsOperationalSections';
import { SettingsScanningSection } from './SettingsScanningSection';

const NAV_ITEMS: readonly { id: SettingsSectionId; label: string }[] = [
  { id: 'appearance', label: strings.settingsSectionAppearance },
  { id: 'scanning', label: strings.settingsSectionScanning },
  { id: 'snapshots', label: strings.settingsSectionSnapshots },
  { id: 'overview', label: strings.settingsSectionOverview },
  { id: 'cleanup', label: strings.settingsSectionCleanup },
  { id: 'about', label: strings.settingsSectionAbout },
];

/** Full Settings workspace: sticky left section navigation and instant-apply right controls column. */
export function SettingsView() {
  const loadError = useSettingsStore((s) => s.loadError);
  const saveError = useSettingsStore((s) => s.saveError);
  const reducedMotion = useReducedMotion();
  const [active, setActive] = useState<SettingsSectionId>('appearance');
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const onScroll = () => {
      const top = container.getBoundingClientRect().top + 48;
      let current: SettingsSectionId = 'appearance';
      for (const { id } of NAV_ITEMS) {
        const el = document.getElementById(`settings-${id}`);
        if (el && el.getBoundingClientRect().top <= top) current = id;
      }
      setActive(current);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, []);

  const jumpTo = (id: SettingsSectionId) => {
    setActive(id);
    const target = document.getElementById(`settings-${id}`);
    target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  const errorMessage = saveError || loadError;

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
