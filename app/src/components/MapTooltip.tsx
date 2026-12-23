import { OTHER_ARC_ID, type Rect } from '../api';
import { besidePointer } from '../besidePointer';
import { diffTone } from '../diffMarks';
import { formatBytes, formatDelta, formatFiletime, formatPercent } from '../format';
import type { Hover } from '../hooks/useMapInput';
import { useUiScale } from '../hooks/useSettings';
import { strings } from '../strings';
import { fileGlyph } from './FileKindIcon';
import { FileName, PathText } from './FileName';
import { Icon } from './Icon';

/** What the tooltip describes: a treemap rectangle or a sunburst arc. */
export type TooltipSubject = Pick<Rect, 'id' | 'name' | 'size' | 'is_dir' | 'category' | 'modified' | 'diff'>;

/** Width as in the styles, and the height with every line, at an interface size of 100 %. */
const BOX = { width: 280, height: 170 };

/** What is under the pointer: all of it is known at once, so the box never changes its size. */
export function MapTooltip({ subject, hover, viewSize, keepMiddle = false }: {
  subject: TooltipSubject;
  hover: Hover;
  /** Size of the open folder, for the share. */
  viewSize: number;
  /** The middle of the map has something to read. */
  keepMiddle?: boolean;
}) {
  const scale = useUiScale() / 100;
  const place = besidePointer(
    hover,
    { width: BOX.width * scale, height: BOX.height * scale },
    { width: window.innerWidth, height: window.innerHeight },
    keepMiddle ? hover.middle : undefined,
  );
  // The small rest of a folder is no item: it has neither a name nor a date.
  const merged = subject.id === OTHER_ARC_ID;
  const tone = diffTone(subject.diff);

  return (
    <div className="tooltip" style={place} role="tooltip">
      <div className="tooltip-name">
        {!merged && <Icon icon={fileGlyph(subject.name, subject.is_dir)} />}
        <span>{merged ? strings.smallerItems : <FileName text={subject.name} />}</span>
      </div>
      <div className="tooltip-size">
        <strong>{formatBytes(subject.size)}</strong>
        <span>{formatPercent(viewSize > 0 ? (100 * subject.size) / viewSize : 0)} {strings.ofView}</span>
      </div>
      {tone && subject.diff && (
        <div className="tooltip-diff" data-tone={tone}>
          {tone === 'added'
            ? strings.tooltipNew(formatDelta(subject.diff.delta))
            : strings.tooltipChanged(formatDelta(subject.diff.delta))}
        </div>
      )}
      <PathText path={hover.folder} />
      {subject.category && <div>{strings.tooltipCategory(strings.categoryNames[subject.category])}</div>}
      {!subject.is_dir && !merged && (
        <div>{strings.tooltipLastChange(formatFiletime(subject.modified) || strings.ageUnknown)}</div>
      )}
    </div>
  );
}
