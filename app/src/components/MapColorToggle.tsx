import { COLOR_MODES, DIFF_COLOR_MODE, setTreemapColorMode, useTreemapColorMode } from '../hooks/useTreemapColorMode';
import { useAppStore } from '../store';
import { strings } from '../strings';

/** Folders | File types | Age (and Changes while comparing): what the colors of the map tell. */
export function MapColorToggle() {
  const current = useTreemapColorMode();
  const comparing = useAppStore((s) => s.baseline !== null);
  const modes = comparing ? [...COLOR_MODES, DIFF_COLOR_MODE] : COLOR_MODES;
  return (
    <div className="segmented" role="group" aria-label={strings.colorModeLabel}>
      {modes.map(({ mode, name }) => (
        <button key={mode} type="button" aria-pressed={mode === current} onClick={() => setTreemapColorMode(mode)}>
          {name}
        </button>
      ))}
    </div>
  );
}
