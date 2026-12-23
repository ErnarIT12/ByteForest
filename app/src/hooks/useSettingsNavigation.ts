import { useEffect, useRef, useState } from 'react';
import type { SettingsSectionId } from '../settingsModel';
import { strings } from '../strings';
import { openView } from '../views';
import { useReducedMotion } from './useSettings';

export const NAV_ITEMS: readonly { id: SettingsSectionId; label: string }[] = [
  { id: 'appearance', label: strings.settingsSectionAppearance },
  { id: 'scanning', label: strings.settingsSectionScanning },
  { id: 'snapshots', label: strings.settingsSectionSnapshots },
  { id: 'overview', label: strings.settingsSectionOverview },
  { id: 'cleanup', label: strings.settingsSectionCleanup },
  { id: 'about', label: strings.settingsSectionAbout },
];

/** Puts a section at the top of the screen and the focus on its heading. */
function showSection(id: SettingsSectionId, behavior: ScrollBehavior): void {
  const section = document.getElementById(`settings-${id}`);
  section?.querySelector('h2')?.focus({ preventScroll: true });
  section?.scrollIntoView({ behavior, block: 'start' });
}

/** Opens the Settings at a section. */
export function openSettings(id: SettingsSectionId): void {
  openView('settings');
  requestAnimationFrame(() => showSection(id, 'auto'));
}

export function useSettingsNavigation() {
  const reducedMotion = useReducedMotion();
  const [active, setActive] = useState<SettingsSectionId>('appearance');
  const scrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const onScroll = () => {
      const top = container.getBoundingClientRect().top + 48;
      const heading = document.activeElement;
      if (heading instanceof HTMLHeadingElement && container.contains(heading)) {
        const bounds = heading.getBoundingClientRect();
        if (bounds.top >= container.getBoundingClientRect().top && bounds.bottom <= container.getBoundingClientRect().bottom) {
          const section = NAV_ITEMS.find(({ id }) => heading.id === `settings-heading-${id}`);
          if (section) {
            setActive(section.id);
            return;
          }
        }
      }
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 1) {
        setActive('about');
        return;
      }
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
    showSection(id, reducedMotion ? 'auto' : 'smooth');
  };

  return { active, scrollRef, jumpTo };
}
