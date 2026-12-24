/** The places that are scanned with one click. */
import type { UserFolder, VolumeSummary } from './api';
import { Download, FileText, Folder, FolderOpen, HardDrive, House, Monitor, type LucideIcon } from './components/Icon';
import { formatBytes } from './format';
import { driveName, folderLabel, locationOf, scanTargetFor } from './scanTargets';
import { sameScanTarget } from './snapshotsModel';
import { strings } from './strings';

export interface Location {
  /** Value stored as the target: a drive letter or a folder path. */
  value: string;
  name: string;
  /** The letter that tells a drive from the others where only the icon fits; empty for folders. */
  mark: string;
  /** Second line (free space); empty for folders. */
  detail: string;
  title: string;
  icon: LucideIcon;
  /** Share of the volume in use (0..1), or null when unknown. */
  used: number | null;
}

const FOLDER_ICONS: Record<string, LucideIcon> = {
  desktop: Monitor,
  downloads: Download,
  documents: FileText,
};

function ofDrive(drive: VolumeSummary): Location {
  const isHome = drive.path !== undefined && drive.fs === '' && drive.total <= 0;
  const name = driveName(drive);
  return {
    value: drive.path ?? drive.letter ?? '',
    name,
    mark: isHome ? '' : drive.letter ?? ([...name][0] ?? '').toUpperCase(),
    detail: drive.total > 0 ? strings.driveFree(formatBytes(drive.free)) : '',
    title: drive.path ?? name,
    icon: isHome ? House : HardDrive,
    used: drive.total > 0 ? Math.max(0, Math.min(1, 1 - drive.free / drive.total)) : null,
  };
}

function ofUserFolder(folder: UserFolder): Location {
  return {
    value: folder.path,
    name: strings.userFolderNames[folder.kind as keyof typeof strings.userFolderNames] ?? folder.name,
    mark: '',
    detail: '',
    title: folder.path,
    icon: FOLDER_ICONS[folder.kind] ?? Folder,
    used: null,
  };
}

function ofFolder(path: string): Location {
  return { value: path, name: folderLabel(path), mark: '', detail: '', title: path, icon: FolderOpen, used: null };
}

/** Drives, the user's folders, and `target` when it is neither. */
export function locationsOf(
  drives: readonly VolumeSummary[],
  userFolders: readonly UserFolder[],
  target: string | null,
): Location[] {
  const known = [...drives.map(ofDrive), ...userFolders.map(ofUserFolder)];
  if (!target || known.some(({ value }) => value === target)) return known;
  return [...known, ofFolder(target)];
}

/** How the location that a scan of `target` was about is called, and whether it is a folder. */
export function locationScanned(
  target: string,
  drives: readonly VolumeSummary[],
  userFolders: readonly UserFolder[],
): Pick<Location, 'name' | 'icon'> & { isFolder: boolean } {
  const { name, icon, used } = locationsOf(drives, userFolders, null)
    .find(({ value }) => sameScanTarget(scanTargetFor(value), target)) ?? ofFolder(target);
  // "D:" is a drive even when none is connected as that.
  const isFolder = used === null && locationOf(target) === target;
  return { name, icon: isFolder ? icon : HardDrive, isFolder };
}
