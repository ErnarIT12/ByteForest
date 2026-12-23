/** Folders dropped on the window: what a drop would do, and doing it. */
import { isLocalFolder } from './api';
import { useDiscardPile } from './discardPile';
import { useFileActions } from './fileActions';
import { scanFolder } from './scanController';
import { strings } from './strings';

/** Either the folder that a drop would scan, or why nothing would happen. */
export type DropOffer = { path: string; refusal: null } | { path: null; refusal: string };

/** What dropping `paths` would do right now; null for something without files, like a text. */
export async function offerFor(paths: readonly string[]): Promise<DropOffer | null> {
  if (paths.length === 0) return null;
  const refuse = (refusal: string): DropOffer => ({ path: null, refusal });
  if (useDiscardPile.getState().busy) return refuse(strings.dropWhileMoving);
  if (useDiscardPile.getState().confirming || useFileActions.getState().confirm) {
    return refuse(strings.dropWhileAsking);
  }
  if (paths.length > 1) return refuse(strings.dropOnlyOne);
  const [path] = paths;
  const isFolder = await isLocalFolder(path).catch(() => false);
  return isFolder ? { path, refusal: null } : refuse(strings.dropNoFolder);
}

/** Scans the dropped folder, or says why not. */
export async function acceptDrop(paths: readonly string[]): Promise<void> {
  const offer = await offerFor(paths);
  if (!offer) return;
  if (offer.path === null) useFileActions.getState().setNotice(offer.refusal);
  else await scanFolder(offer.path);
}
