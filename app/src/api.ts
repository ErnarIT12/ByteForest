/**
 * Typed wrappers over the Tauri IPC surface of ByteForest.
 *
 * Argument objects use camelCase keys (Tauri converts them to the Rust snake_case names):
 * `node`, `sort`, `offset`, `limit`, `width`, `height`, `target`.
 * Scan events (`scan://progress`, `scan://done`, `scan://error`) all carry `scan_id`, the value
 * `startScan` resolved to. Starting a scan cancels the previous one, so the UI MUST ignore events
 * whose `scan_id` is not the latest id it started (a superseded scan may still report "cancelled").
 * Every command rejects with a plain string message on failure
 * (for example "no scan yet" or "unknown node").
 */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview, type DragDropEvent } from '@tauri-apps/api/webview';

/** Order of a directory's children (serde names of the Rust enum). */
export type SortKey = 'SizeDesc' | 'NameAsc' | 'ModifiedDesc';

export type ScanMethod = 'Mft' | 'Walk';
export type Phase = 'Reading' | 'Parsing' | 'Walking' | 'Building';

/** A well-known folder of the current user (Desktop, Downloads, Documents). */
export interface UserFolder {
  kind: string;
  name: string;
  path: string;
}

export interface VolumeSummary {
  /** Upper-case drive letter, e.g. "C". */
  letter?: string;
  /** Absolute mount or folder path on macOS. */
  path?: string;
  label: string;
  fs: string;
  /** Bytes. */
  total: number;
  /** Bytes. */
  free: number;
}

/** How a node differs from the snapshot being compared against (serde names of the Rust enum). */
export type DiffStatus = 'added' | 'grown' | 'shrunk' | 'unchanged';

/** Count and size of entries that were added or have disappeared. */
export interface GoneInfo {
  bytes: number;
  count: number;
}

/** Comparison result of one node; only present while comparing with a snapshot. */
export interface NodeDiff {
  status: DiffStatus;
  /** Size in the snapshot; null for new nodes. */
  base: number | null;
  /** Bytes gained (positive) or lost (negative) since the snapshot. */
  delta: number;
  /** Things inside a folder that are in the snapshot but gone now. */
  removed: GoneInfo | null;
}

export interface NodeView {
  id: number;
  name: string;
  size: number;
  alloc: number;
  files: number;
  dirs: number;
  is_dir: boolean;
  has_children: boolean;
  /** Windows FILETIME (100-ns ticks since 1601-01-01). */
  mtime: number;
  percent_of_parent: number;
  /** Set by the backend only while comparing with a snapshot, and only when something changed. */
  diff?: NodeDiff | null;
}

/** File category (serde names of the Rust enum). */
export type FileCategory =
  | 'video'
  | 'archive'
  | 'diskimage'
  | 'codebuild'
  | 'media'
  | 'system'
  | 'other';

/** One treemap rectangle, in the pixel space passed to `getTreemap`. */
export interface Rect {
  id: number;
  /** Node id of the parent (null for the tree root). */
  parent: number | null;
  name: string;
  /** Logical size of the subtree in bytes. */
  size: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 for the requested node itself. */
  depth: number;
  is_dir: boolean;
  /** Category of a file; null for folders. */
  category: FileCategory | null;
  /** Last change of a file as a Windows FILETIME; 0 when it is not known and for folders. */
  modified: number;
  /** Set only while comparing with a snapshot, and only when something changed. */
  diff?: NodeDiff | null;
}

/** Id of the merged "other" arc of a sunburst (`u32::MAX`). */
export const OTHER_ARC_ID = 4294967295;

/** One sunburst ring segment; angles are radians clockwise from 12 o'clock. */
export interface SunburstArc {
  /** Node id, or `OTHER_ARC_ID` for the merged arc of small items (empty `name`). */
  id: number;
  /** Node id of the parent arc (the requested node for the first ring). */
  parent: number;
  name: string;
  size: number;
  /** 1 is the ring around the centre disc. */
  depth: number;
  start: number;
  end: number;
  is_dir: boolean;
  category: FileCategory | null;
  /** As in `Rect`; 0 for the merged arc too. */
  modified: number;
  diff?: NodeDiff | null;
}

export interface ScanProgress {
  /** Id returned by `startScan`. */
  scan_id: number;
  files: number;
  dirs: number;
  bytes: number;
  phase: Phase;
  /** How much of the scan is done, from 0 to 1; null when nothing tells. */
  share: number | null;
}

export interface ScanStats {
  files: number;
  dirs: number;
  bytes: number;
  elapsed_ms: number;
  method: ScanMethod;
  fallback_reason: string | null;
  skipped_records: number;
  errors: number;
}

/** What the scan exclusions cut out of a scan. */
export interface ExcludedInfo {
  items: number;
  bytes: number;
}

export interface ScanDone {
  scan_id: number;
  /** When the scan finished. Its automatic snapshot carries the same time. */
  finished_unix_ms: number;
  stats: ScanStats;
  root: NodeView;
  /** Present only when the exclusions removed something. */
  excluded?: ExcludedInfo | null;
}

/** Why a scan has no result. `startScan` rejects with this, too. */
export interface ScanProblem {
  /** `cancelled` by `cancelScan` or by a newer scan; `denied` and `missing` are about the location. */
  cause: 'cancelled' | 'denied' | 'missing' | 'other';
  message: string;
}

export interface ScanErrorEvent extends ScanProblem {
  scan_id: number;
}

/** Message of a search for duplicates that was stopped. */
export const DUPES_CANCELLED = 'cancelled';

/** Maximum page size of `getChildren`. */
export const MAX_CHILDREN = 1000;

export const listDrives = () => invoke<VolumeSummary[]>('list_drives');
export const pickFolder = () => invoke<string | null>('pick_folder');
/** False for files, for network and device paths and for what is not there. */
export const isLocalFolder = (path: string) => invoke<boolean>('is_local_folder', { path });
/** Files and folders that are dragged over the window or dropped on it. */
export const onFileDrag = async (cb: (e: DragDropEvent) => void): Promise<UnlistenFn> =>
  getCurrentWebview().onDragDropEvent((e) => cb(e.payload));
export const listUserFolders = () => invoke<UserFolder[]>('user_folders');
/** Resolves to the scan id. `target` is a drive ("C:", "c:\\", "C") or an existing folder path. */
export const startScan = (target: string) => invoke<number>('start_scan', { target });
export const cancelScan = () => invoke<void>('cancel_scan');
export const getChildren = (node: number, sort: SortKey, offset: number, limit: number, scanId?: number) =>
  invoke<NodeView[]>('get_children', { node, sort, offset, limit, scanId });
export const getNode = (node: number) => invoke<NodeView>('get_node', { node });
export interface FileFilter {
  name: string;
  extension: string;
  min_size: number;
  /** Only files of this category. */
  category?: FileCategory;
  /** Only files inside this node's subtree. */
  under?: number;
  /** `files` (default) or outermost `folders` sized by their whole subtree. */
  kind?: SearchKind;
  /** Exact names, case-insensitive. */
  names?: string[];
  /** Any-of extensions (files only). */
  extensions?: string[];
  /** Only what had not changed for this many days when it was scanned; a folder with all in it. */
  unchanged_days?: number;
  sort?: SearchSort;
  /** Rows wanted, 1000 at most. With 0 only the totals are of interest. */
  limit?: number;
}

export type SearchKind = 'files' | 'folders';
export type SearchSort =
  | 'size_desc' | 'size_asc' | 'modified_asc' | 'modified_desc' | 'name_asc' | 'name_desc';

export interface FileMatch {
  id: number;
  name: string;
  path: string;
  /** Total size for folders. */
  size: number;
  is_dir: boolean;
  /** FILETIME of the last change, for a folder of anything in it; 0 when it is unknown. */
  modified: number;
}

export interface SearchResults {
  total: number;
  /** Summed size of every match, not only the listed ones. */
  total_bytes: number;
  files: FileMatch[];
}

export interface CategoryTotal {
  category: FileCategory;
  bytes: number;
  files: number;
}

export interface ExtTotal {
  /** Lowercase, without the dot; empty for files without an extension. */
  ext: string;
  category: FileCategory;
  bytes: number;
  files: number;
}

/** File-type totals of a folder; `categories` holds all seven categories in a fixed order. */
export interface Breakdown {
  categories: CategoryTotal[];
  extensions: ExtTotal[];
  other_extensions: { bytes: number; files: number };
  /** Sizes recorded on the folders themselves; part of `total_bytes`, in no category. */
  folder_bytes: number;
  total_bytes: number;
  total_files: number;
}

export interface LocationStep {
  id: number;
  name: string;
  position: number | null;
}

/** Why an item must stay on the disk. */
export type Protection = 'system' | 'programs' | 'profile' | 'app_data';

/** What the size of an entry does not tell about moving it. */
export interface Unseen {
  /** The folder holds more than the scan shows, and all of it goes along. */
  incomplete: boolean;
  /** The contents, or those of a file in the folder, are in a cloud and not on this disk. */
  in_cloud: boolean;
}

export interface NodeDetails extends Unseen {
  node: NodeView;
  path: string;
  has_native_path: boolean;
  /** Set when the item cannot be moved to the Recycle Bin / Trash. */
  protected: Protection | null;
}

export const searchFiles = (scanId: number, filter: FileFilter) =>
  invoke<SearchResults>('search_files', { scanId, filter });
/** File-type breakdown of a folder; `top` (1..50, default 10) limits the extension list. */
export const folderBreakdown = (scanId: number, node: number, top?: number) =>
  invoke<Breakdown>('folder_breakdown', { scanId, node, top });
/** Bytes in a folder by how long they had not changed when the result was taken. */
export interface AgeTotals {
  /** Within the first of the limits, between it and the next one, and beyond the last. */
  steps: number[];
  /** Without a known date. */
  unknown: number;
}

/** `days` are the limits between the ages, the shortest first. */
export const folderAges = (scanId: number, node: number, days: readonly number[]) =>
  invoke<AgeTotals>('folder_ages', { scanId, node, days });
export const locateNode = (scanId: number, node: number) =>
  invoke<LocationStep[]>('locate_node', { scanId, node });
export const nodeDetails = (scanId: number, node: number) =>
  invoke<NodeDetails>('node_details', { scanId, node });
export const copyNodePath = (scanId: number, node: number) =>
  invoke<void>('copy_node_path', { scanId, node });
export const revealNodeInFileManager = (scanId: number, node: number) =>
  invoke<void>('reveal_node_in_file_manager', { scanId, node });

/** What `moveNodeToTrash` removed from the tree. */
export interface TrashResult {
  bytes: number;
  files: number;
  dirs: number;
  /** Parent of the removed node. */
  parent: number;
  /** The neighbour in the parent's size order; null when the folder is empty now. */
  next: number | null;
}
/** Moves a node to the Recycle Bin / Trash; the path is resolved by the backend from the tree. */
export const moveNodeToTrash = (scanId: number, node: number) =>
  invoke<TrashResult>('move_node_to_trash', { scanId, node });

/** A node a batch moved to the Recycle Bin / Trash. */
export interface MovedItem {
  id: number;
  bytes: number;
  files: number;
  dirs: number;
  /** Parent of the removed node. */
  parent: number;
}

/** A node a batch could not move, with the reason. */
export interface FailedItem {
  id: number;
  name: string;
  error: string;
}

/** What `moveNodesToTrash` did; the totals cover the moved items only. */
export interface BatchTrashResult {
  moved: MovedItem[];
  failed: FailedItem[];
  /** The batch ended early; what is in neither list was left alone. */
  stopped: boolean;
  bytes: number;
  files: number;
  dirs: number;
}

/**
 * How much thought a suggestion needs: programs create it again by themselves, getting it back
 * takes a download or a decision, or only the system or its own program can remove it.
 */
export type CleanupLevel = 'safe' | 'review' | 'manual';

/** Why something is suggested for cleanup. */
export type CleanupRule =
  | 'temp_files'
  | 'browser_cache'
  | 'app_cache'
  | 'package_cache'
  | 'build_output'
  | 'crash_dumps'
  | 'partial_downloads'
  | 'dependencies'
  | 'game_engine_cache'
  | 'ai_models'
  | 'old_installers'
  | 'previous_windows'
  | 'hibernation'
  | 'recycle_bin'
  | 'update_downloads'
  | 'virtual_disks'
  | 'device_backups';

/** A file or folder that could go. */
export interface CleanupItem {
  id: number;
  name: string;
  path: string;
  /** Space it takes on the disk. */
  bytes: number;
  is_dir: boolean;
  /** The latest known change of anything in it, as a FILETIME; 0 when no date is known. */
  newest: number;
}

/** Everything one rule found; no item lies inside another one. */
export interface CleanupGroup {
  rule: CleanupRule;
  level: CleanupLevel;
  /** Space of all items, also of those that are not listed. */
  bytes: number;
  count: number;
  /** The largest items. */
  items: CleanupItem[];
  /** What can be selected all at once; empty unless the group is safe. */
  ids: number[];
}

/** What could be cleaned up in the result `scanId`, a scan or a snapshot. Only reads. */
export const cleanupSuggestions = (scanId: number) =>
  invoke<CleanupGroup[]>('cleanup_suggestions', { scanId });

/** One entry of the Discard Pile as the backend sees it. */
export interface DiscardItem extends Unseen {
  id: number;
  name: string;
  path: string;
  /** Total size for folders. */
  size: number;
  is_dir: boolean;
  /** The duplicate finder compared this file, which only holds for the scan it is part of. */
  verified_copy: boolean;
}

/** Identical files that would all go with the queue. */
export interface LastCopies {
  /** One of the files. */
  id: number;
  name: string;
  copies: number;
}

/** The queued nodes that still exist; nested ones are folded into their ancestor. */
export interface DiscardSummary {
  items: DiscardItem[];
  count: number;
  bytes: number;
  /** The room they take up on the disk. */
  alloc: number;
  /** Protected places among the queued nodes; never part of `items`. */
  refused: { id: number; name: string; protection: Protection }[];
  /** Confirmed duplicates of which no copy would stay; at most as many as the search lists. */
  last_copies: LastCopies[];
  last_copies_total: number;
}

/** Most node ids the Discard Pile commands accept at once. */
export const MAX_DISCARD_IDS = 10_000;

/** An entry as an earlier scan described it. */
export interface KnownEntry {
  path: string;
  is_dir: boolean;
}
/** The node of each entry in the result `scanId`; null for one that is gone or changed its kind. */
export const findNodes = (scanId: number, entries: KnownEntry[]) =>
  invoke<(number | null)[]>('find_nodes', { scanId, entries });

/** Describes the queued nodes: outermost, still existing ones only. */
export const discardSummary = (scanId: number, nodes: number[]) =>
  invoke<DiscardSummary>('discard_summary', { scanId, nodes });
/** Moves the outermost of `nodes` to the Recycle Bin / Trash one by one; failures are reported per item. */
export const moveNodesToTrash = (scanId: number, nodes: number[]) =>
  invoke<BatchTrashResult>('move_nodes_to_trash', { scanId, nodes });
/** Shows the Recycle Bin / Trash in the file manager. */
export const openTrash = () => invoke<void>('open_trash');
/** Ends the running batch before its next item; `moveNodesToTrash` then resolves with its report. */
export const cancelTrash = () => invoke<void>('cancel_trash');

/** How far a batch is: `done` items had their turn, moved or not. */
export interface TrashProgress {
  done: number;
  total: number;
}

export const onTrashProgress = (
  cb: (e: TrashProgress & { scan_id: number }) => void,
): Promise<UnlistenFn> =>
  listen<TrashProgress & { scan_id: number }>('trash://progress', (e) => cb(e.payload));

/**
 * Rectangles of the subtree under `node`, breadth-first (parents first). `header` (pixels)
 * reserves a name strip at the top of non-root directories at least 3 strips wide and tall.
 */
export const getTreemap = (node: number, width: number, height: number, header = 0) =>
  invoke<Rect[]>('get_treemap', { node, width, height, header });
/** Arcs of the subtree under `node`, ring by ring (inner rings first); `maxDepth` is 1..=12. */
export const getSunburst = (scanId: number, node: number, maxDepth?: number) =>
  invoke<SunburstArc[]>('get_sunburst', { scanId, node, maxDepth });
export const quitApp = () => invoke<void>('quit_app');
/** Fires when the window was to be closed and stayed open, because items are being moved. */
export const onCloseHeld = (cb: () => void): Promise<UnlistenFn> => listen('close-held', () => cb());
export const isElevated = () => invoke<boolean>('is_elevated');

export type ThemePreference = 'dark' | 'light' | 'system';
export type AccentPreference = 'silver' | 'copper' | 'brass';
export type BackgroundPreference = 'graphite' | 'carbon' | 'neutral';
export type MapPalette = 'metals' | 'monochrome' | 'high_contrast';
export type MapColorMode = 'depth' | 'category' | 'age';
export type Density = 'comfortable' | 'compact';
export type ReduceMotion = 'system' | 'on' | 'off';
export type UiScale = 90 | 100 | 110 | 125;
export type OverviewRefreshSecs = 1 | 2 | 5;
export type AppFolder = 'settings' | 'logs' | 'snapshots';

/** User settings stored in `%APPDATA%\ByteForest\settings.json`. */
export interface Settings {
  legacy_preferences_migrated: boolean;
  theme: ThemePreference;
  accent: AccentPreference;
  background: BackgroundPreference;
  map_palette: MapPalette;
  map_color_mode: MapColorMode;
  density: Density;
  ui_scale: UiScale;
  reduce_motion: ReduceMotion;
  always_elevated: boolean;
  /** Names, wildcards and absolute paths left out of every scan. */
  exclusions: string[];
  /** Include hidden, system, and dot-prefixed files by default in duplicate searches. */
  include_hidden_by_default: boolean;
  /** Automatic snapshots to keep (0 = off, at most 50). */
  auto_snapshot_keep: number;
  /** Overview polling interval in seconds (1, 2, or 5). */
  overview_refresh_secs: OverviewRefreshSecs;
  /** Pause Overview polling when the window is hidden. */
  overview_pause_hidden: boolean;
  /** Ask for confirmation before moving items to the Recycle Bin / Trash. */
  confirm_before_trash: boolean;
}

/** Restarts the app as administrator (exits on success). Rejects with "declined" if UAC is refused. */
export const restartElevated = (target?: string) =>
  invoke<void>('restart_elevated', { target: target ?? null });
/** The `--scan` startup argument; resolves once, then null. */
export const takeStartupScan = () => invoke<string | null>('take_startup_scan');
/** What was found in the settings file. */
export interface LoadedSettings {
  settings: Settings;
  /** The file holds no settings any more, so `settings` are the defaults. */
  damaged: boolean;
}

/** Rejects when the settings file is there but cannot be read. */
export const getSettings = () => invoke<LoadedSettings>('get_settings');
export const setSettings = (settings: Settings) => invoke<void>('set_settings', { settings });
export const openAppFolder = (folder: AppFolder) => invoke<void>('open_app_folder', { folder });

/** Saves a CSV or JSON report of a folder through a save dialog; the path, or null if cancelled. */
export const exportReport = (scanId: number, node: number) =>
  invoke<string | null>('export_report', { scanId, node });

/** Summary of a started comparison. */
export interface BaselineInfo {
  /** What was scanned when the snapshot was taken. */
  label: string;
  created_unix_ms: number;
  /** Net change of the whole scan since the snapshot, bytes. */
  total_delta: number;
  added: GoneInfo;
  removed: GoneInfo;
}

/** The biggest changes since the snapshot, with what they do not add up to on their own. */
export interface ChangeList {
  added: GoneInfo;
  removed: GoneInfo;
  /** Biggest change first. */
  changes: ChangeEntry[];
}

export interface ChangeEntry {
  /** The changed item; for something that is gone, the folder it was in. */
  id: number;
  name: string;
  path: string;
  status: DiffStatus | 'removed';
  base: number | null;
  current: number;
  delta: number;
}

/** Saves the scan through a save dialog; resolves to the file path, or null when cancelled. */
export const saveSnapshot = (scanId: number) => invoke<string | null>('save_snapshot', { scanId });
/** Picks a snapshot file and compares the scan with it; null when the dialog was cancelled. */
export const compareWithSnapshot = (scanId: number) =>
  invoke<BaselineInfo | null>('compare_with_snapshot', { scanId });
export const clearBaseline = () => invoke<void>('clear_baseline');
/** What grew, shrank, is new or is gone since the snapshot (`limit` is capped at 200). */
export const topChanges = (scanId: number, limit: number) =>
  invoke<ChangeList>('top_changes', { scanId, limit });

/** A finished scan that is remembered. */
export interface PastScan {
  /** What was scanned: "C:" or a folder path. */
  target: string;
  finished_unix_ms: number;
  /** Total size; null until the snapshot was read for it. */
  bytes: number | null;
  /** Null when nobody noted it. */
  method: ScanMethod | null;
  /** Its automatic snapshot, which the commands below take, as long as there is one. */
  snapshot: string | null;
}

/** Where the shown result came from; a snapshot result is read-only. */
export type ResultSource =
  | { kind: 'live'; finished_unix_ms?: number }
  | { kind: 'snapshot'; created_unix_ms: number };

/** What `openSnapshot` returns: the new current result, like `scan://done`. */
export interface OpenedSnapshot {
  scan_id: number;
  /** What was scanned when the snapshot was taken. */
  target: string;
  files: number;
  dirs: number;
  bytes: number;
  root: NodeView;
  source: { kind: 'snapshot'; created_unix_ms: number };
}

/** The scans that are remembered, newest first. */
export const listPastScans = () => invoke<PastScan[]>('list_past_scans');
/** Makes the snapshot the current (read-only) result. Rejects while a scan is running. */
export const openSnapshot = (id: string) => invoke<OpenedSnapshot>('open_snapshot', { id });
/** Compares the live result with a saved snapshot. */
export const compareWithAutoSnapshot = (scanId: number, id: string) =>
  invoke<BaselineInfo>('compare_with_auto_snapshot', { scanId, id });
export const forgetPastScans = (target: string, finishedUnixMs: number | null) =>
  invoke<void>('forget_past_scans', { target, finishedUnixMs });
/** Fires after a scan was recorded or its snapshot was deleted. */
export const onSnapshotsChanged = (cb: () => void): Promise<UnlistenFn> =>
  listen('snapshots-changed', () => cb());

export const onScanProgress = (cb: (p: ScanProgress) => void): Promise<UnlistenFn> =>
  listen<ScanProgress>('scan://progress', (e) => cb(e.payload));
export const onScanDone = (cb: (d: ScanDone) => void): Promise<UnlistenFn> =>
  listen<ScanDone>('scan://done', (e) => cb(e.payload));
export const onScanError = (cb: (e: ScanErrorEvent) => void): Promise<UnlistenFn> =>
  listen<ScanErrorEvent>('scan://error', (e) => cb(e.payload));

export const applicationIcon = (scanId: number, node: number) =>
  invoke<ArrayBuffer>('application_icon', { scanId, node });

/** Filter passed to duplicate candidate estimation, cache lookup, and hashing. */
export interface DuplicateFilter {
  /** Smallest file size in bytes (empty files are never matched). */
  min_size: number;
  /** Restrict search to files inside this directory node's subtree. */
  under?: number;
  /** Restrict search to files of this category. */
  category?: FileCategory;
  /** Case-insensitive substring matched against file names; empty matches any. */
  name: string;
  /** Include hidden, system, and dot-prefixed files and folders. */
  include_hidden: boolean;
}

/** Instant size-grouping estimate before reading file contents from disk. */
export interface DuplicateCandidatesInfo {
  groups: number;
  files: number;
  bytes: number;
}

/** One copy inside a confirmed duplicate group. */
export interface DuplicateCopy {
  id: number;
  name: string;
  path: string;
  /** Windows FILETIME (100-ns ticks since 1601-01-01). */
  mtime: number;
  category: FileCategory;
}

/** One confirmed group of identical files. */
export interface DuplicateGroup {
  size: number;
  reclaimable: number;
  /** 64-character lowercase hex BLAKE3 content hash. */
  hash: string;
  copies: DuplicateCopy[];
}

/** Confirmed duplicate search result. */
export interface DuplicateResult {
  groups: DuplicateGroup[];
  total_groups: number;
  total_files: number;
  reclaimable_bytes: number;
  skipped: number;
  bytes_read: number;
}

/** Step of a duplicate hashing job (serde names of the Rust enum). */
export type HashPhase = 'Partial' | 'Full';

export interface HashProgress {
  phase: HashPhase;
  files_done: number;
  files_total: number;
  bytes_done: number;
  bytes_total: number;
}

export interface DupesProgressEvent {
  job_id: number;
  progress: HashProgress;
}

/** The end of a search; `getCachedDuplicates` has the groups. */
export interface DupesDoneEvent {
  job_id: number;
  total_groups: number;
  reclaimable_bytes: number;
}

export interface DupesErrorEvent {
  job_id: number;
  message: string;
}

export const duplicateCandidates = (scanId: number, filter: DuplicateFilter) =>
  invoke<DuplicateCandidatesInfo>('duplicate_candidates', { scanId, filter });
export const getCachedDuplicates = (scanId: number, filter: DuplicateFilter) =>
  invoke<DuplicateResult | null>('get_cached_duplicates', { scanId, filter });
/** Starts a search under the new number `jobId`, which all its events carry. */
export const startDuplicates = (scanId: number, jobId: number, filter: DuplicateFilter) =>
  invoke<void>('start_duplicates', { scanId, jobId, filter });
export const cancelDuplicates = (jobId: number) => invoke<void>('cancel_duplicates', { jobId });

export const onDupesProgress = (cb: (e: DupesProgressEvent) => void): Promise<UnlistenFn> =>
  listen<DupesProgressEvent>('dupes://progress', (e) => cb(e.payload));
export const onDupesDone = (cb: (e: DupesDoneEvent) => void): Promise<UnlistenFn> =>
  listen<DupesDoneEvent>('dupes://done', (e) => cb(e.payload));
export const onDupesError = (cb: (e: DupesErrorEvent) => void): Promise<UnlistenFn> =>
  listen<DupesErrorEvent>('dupes://error', (e) => cb(e.payload));

/** Metric used to rank application groups on Overview. */
export type ProcessSort = 'memory' | 'cpu';

/** One running process returned by `get_system_overview`. */
export interface ProcessInfo {
  name: string;
  pid: number;
  memory_bytes: number;
  cpu_pct: number;
}

/** Processes sharing one executable name, collapsed into a single application row. */
export interface ProcessGroup {
  /** Normalized (trimmed, lowercase) executable name; stable across polls. */
  key: string;
  /** Display name without a trailing `.exe`. */
  name: string;
  /** Total processes in the group; `members` may hold fewer (backend cap). */
  member_count: number;
  memory_bytes: number;
  cpu_pct: number;
  members: ProcessInfo[];
}

/** Snapshot of CPU, memory, and top application groups from `get_system_overview`. */
export interface SystemOverview {
  cpu_usage_pct: number;
  cpu_brand: string;
  cpu_cores: number;
  mem_used_bytes: number;
  mem_total_bytes: number;
  top_groups: ProcessGroup[];
}

export const getSystemOverview = (sort: ProcessSort = 'memory') =>
  invoke<SystemOverview>('get_system_overview', { sort });
