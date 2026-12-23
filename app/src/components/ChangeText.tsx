import { formatDelta } from '../format';
import { strings } from '../strings';

/** "+1.2 GB" in the color of growth, "−1.2 GB" in the other one, "No change" in neither. */
export function ChangeText({ bytes }: { bytes: number }) {
  if (bytes === 0) return strings.changeNone;
  return <span className={bytes > 0 ? 'delta grown' : 'delta shrunk'}>{formatDelta(bytes)}</span>;
}
