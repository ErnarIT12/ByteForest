import type { VolumeSummary } from '../api';
import { formatBytes } from '../format';
import { driveName } from '../scanTargets';
import { forecastOf } from '../spaceForecast';
import { strings } from '../strings';

/** The second figure: the new total, or the difference where the total would not show it. */
function Later({ now, later, alloc }: { now: string | null; later: string | null; alloc: number }) {
  if (alloc === 0) return strings.freeNothingMore;
  if (later === null || later === now) {
    return <>{strings.freeAbout} <b>{formatBytes(alloc)}</b> {strings.freeMore}</>;
  }
  return <>{strings.freeAbout} <b>{later}</b></>;
}

/**
 * How much of `drive` is free now, and once the bin is emptied with the selected items in it,
 * which take up `alloc` bytes. The bar repeats what the text says.
 */
export function SpaceForecast({ drive, alloc, isMac }: {
  drive: VolumeSummary | null;
  alloc: number;
  isMac: boolean;
}) {
  const forecast = drive && forecastOf(drive, alloc);
  const now = drive && formatBytes(drive.free);
  return (
    <div className="forecast">
      <dl>
        {drive && (
          <div>
            <dt title={driveName(drive)}>{strings.freeNow(driveName(drive))}</dt><dd><b>{now}</b></dd>
          </div>
        )}
        <div>
          <dt>{strings.freeLater(isMac)}</dt>
          <dd><Later now={now} later={forecast && formatBytes(forecast.free)} alloc={alloc} /></dd>
        </div>
      </dl>
      {forecast && (
        <div className="forecast-bar" data-tight={forecast.tight || undefined} aria-hidden="true">
          <span className="stays" style={{ width: `${100 * forecast.stays}%` }} />
          {alloc > 0 && <span className="goes" style={{ width: `${100 * forecast.goes}%` }} />}
        </div>
      )}
    </div>
  );
}
