import { DRIVE_WARN_PCT, formatWholePercent, platterArcOffset } from '../overviewModel';
import { strings } from '../strings';

/** How full a drive is. Where the word "used" has no room, only screen readers get it. */
export function PlatterRing({ percent, showUsed = false }: { percent: number; showUsed?: boolean }) {
  return (
    <div className="platter-ring" data-warning={percent >= DRIVE_WARN_PCT || undefined}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        {[30, 26, 22].map((radius, index) => (
          <circle key={radius} className="platter-track" cx="32" cy="32" r={radius}
            strokeDasharray={index === 1 ? '3 3' : '1 3'} />
        ))}
        <circle className="platter-used" cx="32" cy="32" r="30" pathLength="100"
          strokeDasharray="100" strokeDashoffset={platterArcOffset(percent)} />
      </svg>
      <span>
        <strong>{formatWholePercent(percent)}</strong>
        <small className={showUsed ? undefined : 'sr-only'}> {strings.driveUsed}</small>
      </span>
    </div>
  );
}
