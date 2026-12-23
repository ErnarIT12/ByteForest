/** How much of a drive is free now, and once the bin with the selected items is emptied. */
import type { VolumeSummary } from './api';
import { DRIVE_WARN_PCT } from './overviewModel';

const holds = (volume: string, target: string) =>
  target === volume || target.startsWith(volume.endsWith('/') ? volume : `${volume}/`);

/** The drive that `target`, a drive ("C:") or a folder, is on; null when it is not listed. */
export function driveOf(
  drives: readonly VolumeSummary[] | null,
  target: string | null,
): VolumeSummary | null {
  if (!drives || target === null) return null;
  const letter = /^([A-Za-z]):/.exec(target)?.[1].toUpperCase();
  const [closest = null] = drives
    .filter((drive) => drive.total > 0
      && (letter ? drive.letter === letter : drive.path !== undefined && holds(drive.path, target)))
    .sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0));
  return closest;
}

export interface SpaceForecast {
  /** Bytes that are free then. */
  free: number;
  /** The share of the drive (0..1) that stays in use, and the one that goes. */
  stays: number;
  goes: number;
  /** The drive is nearly full even then. */
  tight: boolean;
}

/** What becomes of `drive` when `alloc` bytes of what is on it go for good. */
export function forecastOf({ total, free }: VolumeSummary, alloc: number): SpaceForecast {
  const now = Math.min(total, Math.max(0, free));
  const goes = Math.min(total - now, alloc);
  const stays = total - now - goes;
  return {
    free: now + goes,
    stays: stays / total,
    goes: goes / total,
    tight: stays * 100 >= DRIVE_WARN_PCT * total,
  };
}
