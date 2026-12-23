/** The places that are scanned with one click. */
import type { UserFolder, VolumeSummary } from './api';
import { Download, FileText, Folder, FolderOpen, HardDrive, House, Monitor, type LucideIcon } from './components/Icon';
import { formatBytes } from './format';
import { driveName, folderLabel } from './scanTargets';
import { strings } from './strings';

export interface Location {
  /** Value stored as the target: a drive letter or a folder path. */
  value: string;
  name: string;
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
    detail: '',
    title: folder.path,
    icon: FOLDER_ICONS[folder.kind] ?? Folder,
    used: null,
  };
}

/** Drives, the user's folders, and `target` when it is neither. */
export function locationsOf(
  drives: readonly VolumeSummary[],
  userFolders: readonly UserFolder[],
  target: string | null,
): Location[] {
  const known = [...drives.map(ofDrive), ...userFolders.map(ofUserFolder)];
  if (!target || known.some(({ value }) => value === target)) return known;
  return [...known, {
    value: target,
    name: folderLabel(target),
    detail: '',
    title: target,
    icon: FolderOpen,
    used: null,
  }];
}
