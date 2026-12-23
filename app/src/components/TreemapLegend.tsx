import { useMapLook } from '../hooks/useMapLook';
import type { MapLook } from '../mapColors';
import { CATEGORIES, ageColor, categoryColor } from '../metals';
import { strings } from '../strings';

/** Key of the colors in `look`. Those that only tell folders apart mean nothing by themselves. */
export function ColorLegend({ look: { theme, palette, mode } }: { look: MapLook }) {
  if (mode === 'depth') return null;
  const entry = (name: string, color: string) => (
    <li key={name}>
      <span className="legend-swatch" aria-hidden="true" style={{ background: color }} />
      {name}
    </li>
  );
  if (mode === 'category') return (
    <ul className="treemap-legend" aria-label={strings.legendLabel}>
      {CATEGORIES.map((category) => entry(strings.categoryNames[category], categoryColor(theme, category, 'file', palette)))}
    </ul>
  );
  return (
    <div className="treemap-legend">
      <span id="age-legend">{strings.legendAge}</span>
      <ol aria-labelledby="age-legend">
        {strings.ageSteps.map((name, step) => entry(name, ageColor(theme, step, 'file', palette)))}
        {entry(strings.ageUnknown, ageColor(theme, null, 'file', palette))}
      </ol>
    </div>
  );
}

export function TreemapLegend() {
  return <ColorLegend look={useMapLook()} />;
}

/** Key of the change marks of the map, shown while comparing with a snapshot. */
export function DiffLegend() {
  const items = [
    ['grown', strings.diffLegendGrown],
    ['added', strings.diffLegendNew],
    ['shrunk', strings.diffLegendShrunk],
  ] as const;
  return (
    <ul className="treemap-legend diff-legend" aria-label={strings.diffLegendLabel}>
      {items.map(([tone, text]) => (
        <li key={tone}>
          <span className="legend-mark" data-tone={tone} aria-hidden="true" />
          {text}
        </li>
      ))}
    </ul>
  );
}
