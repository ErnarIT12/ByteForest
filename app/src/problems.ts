/** What is said when something goes wrong. */
import { isAcceptableStartupTarget } from './elevation';
import { strings } from './strings';

/** Something that went wrong, in words that help. It is on the screen until it is dismissed. */
export interface Problem {
  title: string;
  text: string;
  /** The location that a restart as administrator may open. */
  restart?: string;
}

/** The words of an error: the back end sends them alone or with a cause, the browser as an `Error`. */
export function messageOf(error: unknown): string {
  return typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : String(error);
}

/**
 * Why the location called `name`, which is scanned as `target`, has no result, and what helps.
 * `error` is a `ScanProblem`, or whatever else kept the scan from starting.
 */
export function scanProblem(
  error: unknown,
  { target, name, elevated, isMac }: { target: string; name: string; elevated: boolean | null; isMac: boolean },
): Problem {
  const title = strings.scanFailed(name);
  const cause = typeof error === 'object' && error !== null && 'cause' in error ? error.cause : null;
  if (cause === 'missing') return { title, text: strings.scanMissing };
  if (cause !== 'denied') return { title, text: messageOf(error) };
  if (isMac) return { title, text: strings.scanDeniedMac };
  const text = strings.scanDenied;
  return elevated === false && isAcceptableStartupTarget(target) ? { title, text, restart: target } : { title, text };
}
