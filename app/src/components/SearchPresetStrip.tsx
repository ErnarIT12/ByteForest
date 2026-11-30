import { formatBytes } from '../format';
import { SEARCH_PRESET_IDS, type SearchPresetId } from '../searchPresets';
import { strings } from '../strings';
import { Box, Database, Disc, GitBranch, HardDrive, Icon, Layers, Package, type LucideIcon } from './Icon';

const PRESET_ICONS: Record<SearchPresetId, LucideIcon> = {
  caches: Layers, node_modules: Package, target: Box, venv: Database,
  git: GitBranch, diskImages: Disc, huge: HardDrive,
};

export function SearchPresetStrip({ activePreset, stats, togglePreset }: {
  activePreset: SearchPresetId | null;
  stats: Partial<Record<SearchPresetId, { total: number; bytes: number }>> | null;
  togglePreset: (id: SearchPresetId) => void;
}) {
  return (
    <div className="preset-strip" role="group" aria-label={strings.searchPresetsLabel}>
      {SEARCH_PRESET_IDS.map((id) => {
        const icon = PRESET_ICONS[id];
        const stat = stats?.[id];
        const pressed = activePreset === id;
        return (
          <button
            key={id}
            type="button"
            className="preset-card"
            aria-pressed={pressed}
            data-empty={stat && stat.total === 0 ? 'true' : undefined}
            onClick={() => togglePreset(id)}
          >
            <span className="preset-icon" aria-hidden="true">
              <Icon icon={icon} />
            </span>
            <span>{strings.searchPresetNames[id]}</span>
            {stat !== undefined && (
              <span className="preset-size">{formatBytes(stat.bytes)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
