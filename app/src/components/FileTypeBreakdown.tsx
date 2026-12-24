import { useEffect, useState } from 'react';
import { folderBreakdown, type Breakdown, type FileCategory } from '../api';
import { formatBytes, formatInt, formatPercent } from '../format';
import { openFilesIn } from '../fileSearch';
import { useEffectiveTheme, useMapPalette } from '../hooks/useSettings';
import { strings } from '../strings';
import { categoryColor } from '../metals';
import { useAppStore } from '../store';

const TOP_EXTENSIONS = 8;

interface Loaded {
  key: string;
  breakdown?: Breakdown;
  failed?: boolean;
}

/** File types inside a folder: category bars and the largest extensions; rows open the search. */
export function FileTypeBreakdown({ scanId, id, name }: { scanId: number; id: number; name: string }) {
  const theme = useEffectiveTheme();
  const palette = useMapPalette();
  // A move to the bin changes what is in the folder.
  const generation = useAppStore((s) => s.generation);
  const key = `${scanId}:${id}:${generation}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let alive = true;
    folderBreakdown(scanId, id, TOP_EXTENSIONS).then(
      (breakdown) => { if (alive) setLoaded({ key, breakdown }); },
      () => { if (alive) setLoaded({ key, failed: true }); },
    );
    return () => { alive = false; };
  }, [scanId, id, key]);

  // The types of the last folder stay until those of this one are here.
  const breakdown = loaded?.breakdown;
  const search = (only: { category?: FileCategory; extension?: string }) => openFilesIn({ id, name }, only);
  const share = (bytes: number) =>
    breakdown && breakdown.total_bytes > 0 ? (100 * bytes) / breakdown.total_bytes : 0;
  const categories = breakdown?.categories.filter((c) => c.files > 0).sort((a, b) => b.bytes - a.bytes) ?? [];

  return (
    <section className="file-types" aria-label={strings.fileTypes} aria-busy={loaded?.key !== key}>
      <h3>{strings.fileTypes}</h3>
      {!loaded && <p className="muted" role="status">{strings.fileTypesLoading}</p>}
      {loaded?.failed && <p className="muted" role="alert">{strings.fileTypesFailed}</p>}
      {breakdown && breakdown.total_files > 0 && (
        <>
          <ul className="type-rows">
            {categories.map((c) => {
              const label = strings.categoryNames[c.category];
              const fill = categoryColor(theme, c.category, 'file', palette);
              return (
                <li key={c.category}>
                  <button type="button" className="type-row"
                    aria-label={strings.breakdownRow(label, formatBytes(c.bytes), formatPercent(share(c.bytes)))}
                    onClick={() => search({ category: c.category })}>
                    <span className="type-name">
                      <span className="legend-swatch" aria-hidden="true" style={{ background: fill }} />
                      {label}
                    </span>
                    <span className="type-size">{formatBytes(c.bytes)}</span>
                    <span className="type-share">{formatPercent(share(c.bytes))}</span>
                    <span className="type-bar" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, share(c.bytes))}%`, background: fill }} />
                    </span>
                  </button>
                </li>
              );
            })}
            {breakdown.folder_bytes > 0 && (
              <li>
                <div className="type-row static">
                  <span className="type-name">{strings.folderMetadata}</span>
                  <span className="type-size">{formatBytes(breakdown.folder_bytes)}</span>
                  <span className="type-share">{formatPercent(share(breakdown.folder_bytes))}</span>
                </div>
              </li>
            )}
          </ul>
          {breakdown.extensions.length > 0 && (
            <>
              <h4>{strings.topExtensions}</h4>
              <ul className="type-rows">
                {breakdown.extensions.map((e) => {
                  const body = (
                    <>
                      <span className="type-name">{e.ext ? `.${e.ext}` : strings.noExtension}</span>
                      <span className="type-size">{formatBytes(e.bytes)}</span>
                      <span className="type-share">{formatInt(e.files)}</span>
                    </>
                  );
                  return (
                    <li key={e.ext}>
                      {e.ext ? (
                        <button type="button" className="type-row" onClick={() => search({ extension: e.ext })}>
                          {body}
                        </button>
                      ) : (
                        <div className="type-row static">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
