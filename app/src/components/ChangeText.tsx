import { changeText } from '../historyModel';

/** "+1.2 GB" in the color of growth, "−1.2 GB" in the other one, "No change" in neither. */
export function ChangeText({ bytes }: { bytes: number }) {
  const text = changeText(bytes);
  if (bytes === 0) return text;
  return <span className={bytes > 0 ? 'delta grown' : 'delta shrunk'}>{text}</span>;
}
