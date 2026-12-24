/** Thin bar for work with a known end; `value` runs from 0 to 1. */
export function ProgressBar({ label, value }: { label: string; value: number }) {
  const share = Math.min(1, Math.max(0, value));
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
    >
      <span className="progress-fill" style={{ transform: `scaleX(${share})` }} />
    </div>
  );
}
