import { COLOR_MODES, setTreemapColorMode, useTreemapColorMode } from '../hooks/useTreemapColorMode';
import { strings } from '../strings';

/** Folders | File types | Age: what the colors of the map tell. */
export function MapColorToggle() {
  const current = useTreemapColorMode();
  return (
    <div className="segmented" role="group" aria-label={strings.colorModeLabel}>
      {COLOR_MODES.map(({ mode, name }) => (
        <button key={mode} type="button" aria-pressed={mode === current} onClick={() => setTreemapColorMode(mode)}>
          {name}
        </button>
      ))}
    </div>
  );
}
