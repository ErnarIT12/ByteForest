import type { ReactNode } from 'react';
import type { FileCategory } from '../api';
import { formatBytes } from '../format';
import { useEffectiveTheme, useMapPalette } from '../hooks/useSettings';
import { CATEGORIES, categoryColor } from '../metals';
import { shownOptions } from '../searchModel';
import { strings } from '../strings';

/** Bytes by option; null while they are not known yet. */
type SizesOf<T extends string> = Partial<Record<T, number>> | null;

/** One of the `options`, or all of them, to be listed. */
export function FilterChips<T extends string>({ label, all, options, name, chosen, sizes, onChoose }: {
  label: string;
  /** What no choice is called. */
  all: string;
  options: readonly T[];
  name: (option: T) => ReactNode;
  chosen: T | '';
  sizes: SizesOf<T>;
  onChoose: (option: T | '') => void;
}) {
  return (
    <div className="category-strip" role="group" aria-label={label}>
      <button type="button" className="chip" aria-pressed={!chosen} onClick={() => onChoose('')}>{all}</button>
      {shownOptions(options, chosen, sizes).map((option) => {
        const bytes = sizes?.[option];
        return (
          <button key={option} type="button" className="chip"
            aria-pressed={chosen === option} data-set={chosen === option || undefined}
            onClick={() => onChoose(chosen === option ? '' : option)}>
            {name(option)}{' '}
            {bytes !== undefined && <small>{formatBytes(bytes)}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Without `sizes` every type is offered. */
export function TypeChips({ chosen, sizes = {}, onChoose }: {
  chosen: FileCategory | '';
  sizes?: SizesOf<FileCategory>;
  onChoose: (type: FileCategory | '') => void;
}) {
  const theme = useEffectiveTheme();
  const palette = useMapPalette();
  return (
    <FilterChips label={strings.searchCategory} all={strings.searchAnyType} options={CATEGORIES}
      chosen={chosen} sizes={sizes} onChoose={onChoose} name={(type) => (
        <>
          <span className="category-dot" aria-hidden="true"
            style={{ background: categoryColor(theme, type, 'file', palette) }} />
          {strings.categoryNames[type]}
        </>
      )} />
  );
}
