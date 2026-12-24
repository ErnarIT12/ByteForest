import { formatBytes } from '../format';
import { useLegendSizes, type LegendSizes } from '../hooks/useLegendSizes';
import { useMapLook } from '../hooks/useMapLook';
import { AGE_UNKNOWN, type MapLook } from '../mapColors';
import { toggleHighlight } from '../mapHighlight';
import { CATEGORIES, ageColor, categoryColor } from '../metals';
import { strings } from '../strings';

/**
 * Key of the colors in `look`, whose entries single out on the map what they stand for. Colors
 * that only tell folders apart mean nothing by themselves.
 */
export function ColorLegend({ look: { theme, palette, mode, only }, sizes, onToggle }: {
  look: MapLook;
  sizes: LegendSizes;
  onToggle: (entry: string) => void;
}) {
  if (mode === 'depth') return null;
  const row = (entry: string, name: string, color: string) => {
    const size = entry in sizes ? formatBytes(sizes[entry]) : null;
    return (
      <li key={entry}>
        <button type="button" className="legend-key" aria-pressed={only.has(entry)}
          title={strings.legendHighlight(size)} onClick={() => onToggle(entry)}>
          <span className="legend-swatch" aria-hidden="true" style={{ background: color }} />
          {name}
          <small>{size}</small>
        </button>
      </li>
    );
  };
  if (mode === 'category') return (
    <ul className="treemap-legend color-legend" aria-label={strings.legendLabel}>
      {CATEGORIES.map((type) => row(type, strings.categoryNames[type], categoryColor(theme, type, 'file', palette)))}
    </ul>
  );
  // Hardly any file has no date. The entry would often take a row of its own for nothing.
  const undated = sizes[AGE_UNKNOWN] > 0 || only.has(AGE_UNKNOWN);
  return (
    <div className="treemap-legend color-legend">
      <span id="age-legend">{strings.legendAge}</span>
      <ol aria-labelledby="age-legend">
        {strings.ageSteps.map((name, step) => row(String(step), name, ageColor(theme, step, 'file', palette)))}
        {undated && row(AGE_UNKNOWN, strings.ageUnknown, ageColor(theme, null, 'file', palette))}
      </ol>
    </div>
  );
}

export function TreemapLegend() {
  const look = useMapLook();
  const sizes = useLegendSizes(look.mode);
  return <ColorLegend look={look} sizes={sizes} onToggle={(entry) => toggleHighlight(look.mode, entry)} />;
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
