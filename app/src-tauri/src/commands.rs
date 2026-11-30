//! IPC commands called by the front end, plus the pure helpers they rely on.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use bf_core::{
    DuplicateFilter, ExclusionSet, FileFilter, MAX_SUNBURST_DEPTH, NodeFlags, NodeId, OTHER_ARC_ID,
    Rect, ReportOptions, SnapshotDiff, SnapshotLimits, SortKey, SunburstArc, SunburstOptions, Tree,
    TreemapOptions, category_of, diff, read_snapshot_with_limits, sort_duplicate_groups, write_csv,
    write_snapshot,
};
use bf_scan::{
    CancelToken, DuplicateOutcome, HashOptions, ScanError, ScanRoot, ScanStats, VolumeSummary,
    native_path_of,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::dto::{
    BaselineInfo, ChangeDto, DupesDoneEvent, DupesErrorEvent, DupesProgressEvent,
    DuplicateCandidatesDto, DuplicateCopyDto, DuplicateGroupDto, DuplicateResultDto, ExcludedInfo,
    NodeViewDto, ScanDone, ScanErrorEvent, ScanProgressEvent, SunburstArcDto, TreemapRect,
    diff_dto,
};
#[cfg(windows)]
use crate::elevation::{self, ElevateError};
use crate::settings::{self as store, Settings};
use crate::state::{AppState, Baseline, CompletedScan, DupesCache, Source};
use tauri_plugin_clipboard_manager::ClipboardExt;

/// Largest page `get_children` returns.
const MAX_CHILDREN: u32 = 1000;

/// Tallest directory name strip `get_treemap` accepts, in pixels.
const MAX_HEADER: f32 = 128.0;

/// Parses `C`, `c:`, `C:\` or an existing folder path.
pub fn parse_target(arg: &str) -> Result<ScanRoot, String> {
    #[cfg(windows)]
    let arg = arg.trim();
    if arg.trim().is_empty() {
        return Err("no scan target given".to_string());
    }
    #[cfg(windows)]
    if let Some(letter) = drive_letter(arg) {
        return Ok(ScanRoot::Volume(letter));
    }
    let path = Path::new(arg);
    if !path.exists() {
        return Err(format!("path does not exist: {arg}"));
    }
    if !path.is_dir() {
        return Err(format!("not a folder: {arg}"));
    }
    let absolute = std::path::absolute(path).map_err(|e| format!("{arg}: {e}"))?;
    Ok(ScanRoot::Folder(absolute))
}

/// The upper-case drive letter if `arg` is exactly a drive designator.
#[cfg(windows)]
fn drive_letter(arg: &str) -> Option<char> {
    let mut chars = arg.chars();
    let letter = chars.next().filter(char::is_ascii_alphabetic)?;
    match chars.as_str() {
        "" | ":" | ":\\" | ":/" => Some(letter.to_ascii_uppercase()),
        _ => None,
    }
}

/// Converts a raw node number from the front end into a `NodeId` that exists in `tree`.
pub fn node_id_checked(tree: &Tree, node: u32) -> Result<NodeId, String> {
    let id = NodeId(node);
    if (node as usize) < tree.len() && !tree.is_removed(id) {
        Ok(id)
    } else {
        Err("unknown node".to_string())
    }
}

/// Rejects canvas sizes that are not finite and positive.
pub fn validate_canvas(width: f32, height: f32) -> Result<(), String> {
    if width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0 {
        Ok(())
    } else {
        Err("invalid treemap size".to_string())
    }
}

/// Checks the optional directory header height; `None` means no header.
pub fn validate_header(header: Option<f32>) -> Result<f32, String> {
    match header {
        None => Ok(0.0),
        Some(h) if h.is_finite() && (0.0..=MAX_HEADER).contains(&h) => Ok(h),
        Some(_) => Err("invalid treemap header".to_string()),
    }
}

/// Adds the name, size and parent of each node to its layout rectangle, plus its comparison
/// result when `diff` is active.
pub fn treemap_rects(
    tree: &Tree,
    rects: Vec<Rect>,
    diff: Option<&SnapshotDiff>,
) -> Vec<TreemapRect> {
    rects
        .into_iter()
        .map(|r| {
            let id = NodeId(r.id);
            TreemapRect {
                id: r.id,
                parent: tree.parent(id).map(|p| p.0),
                name: tree.name(id).to_string(),
                size: tree.total(id).size,
                x: r.x,
                y: r.y,
                w: r.w,
                h: r.h,
                depth: r.depth,
                is_dir: r.is_dir,
                category: r.category,
                diff: diff.and_then(|d| diff_dto(d, tree, id)),
            }
        })
        .collect()
}

/// Names, sizes and comparison results for the arcs of a sunburst.
pub fn sunburst_arcs(
    tree: &Tree,
    arcs: Vec<SunburstArc>,
    diff: Option<&SnapshotDiff>,
) -> Vec<SunburstArcDto> {
    let sizes: HashMap<u32, u64> = if arcs.iter().any(|a| a.id == OTHER_ARC_ID) {
        // The merged arc stands for children that were too narrow; its size is what is left
        // of the parent after the listed siblings.
        let mut listed: HashMap<u32, u64> = HashMap::new();
        for a in arcs.iter().filter(|a| a.id != OTHER_ARC_ID) {
            *listed.entry(a.parent).or_default() += tree.total(NodeId(a.id)).size;
        }
        arcs.iter()
            .filter(|a| a.id == OTHER_ARC_ID)
            .map(|a| {
                let children: u64 = tree
                    .children_ids(NodeId(a.parent))
                    .map(|c| tree.total(c).size)
                    .sum();
                let rest = children.saturating_sub(listed.get(&a.parent).copied().unwrap_or(0));
                (a.parent, rest)
            })
            .collect()
    } else {
        HashMap::new()
    };
    arcs.into_iter()
        .map(|a| {
            if a.id == OTHER_ARC_ID {
                return SunburstArcDto {
                    id: a.id,
                    parent: a.parent,
                    name: String::new(),
                    size: sizes.get(&a.parent).copied().unwrap_or(0),
                    depth: a.depth,
                    start: a.start,
                    end: a.end,
                    is_dir: false,
                    category: None,
                    diff: None,
                };
            }
            let id = NodeId(a.id);
            SunburstArcDto {
                id: a.id,
                parent: a.parent,
                name: tree.name(id).to_string(),
                size: tree.total(id).size,
                depth: a.depth,
                start: a.start,
                end: a.end,
                is_dir: a.is_dir,
                category: a.category,
                diff: diff.and_then(|d| diff_dto(d, tree, id)),
            }
        })
        .collect()
}

/// Clones the current tree and its scan id out of the state; the lock is released before
/// returning.
pub(crate) fn current_scan(
    state: &AppState,
    scan_id: Option<u64>,
) -> Result<(u64, Arc<Tree>), String> {
    let guard = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    let scan = guard.as_ref().ok_or("no scan yet")?;
    if scan_id.is_some_and(|id| id != scan.id) {
        return Err("scan results have changed".to_string());
    }
    Ok((scan.id, Arc::clone(&scan.tree)))
}

/// Clones the current tree out of the state; the lock is released before returning.
pub(crate) fn current_tree(state: &AppState, scan_id: Option<u64>) -> Result<Arc<Tree>, String> {
    current_scan(state, scan_id).map(|(_, tree)| tree)
}

/// The comparison for scan `scan_id`, if one is active. Takes only the `baseline` lock.
fn baseline_diff(state: &AppState, scan_id: u64) -> Option<Arc<SnapshotDiff>> {
    let guard = state
        .baseline
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    guard
        .as_ref()
        .filter(|b| b.scan_id == scan_id)
        .map(|b| Arc::clone(&b.diff))
}

/// Drops any comparison. Callers hold at most the `scan` and `tree` locks.
pub(crate) fn drop_baseline(state: &AppState) {
    *state
        .baseline
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = None;
}

/// Cancels any running duplicate search and clears cached duplicate results.
/// Callers hold at most the `scan` and `tree` locks (lock order: `dupes_job`, then `dupes_cache`).
pub(crate) fn drop_dupes(state: &AppState) {
    let mut slot = state
        .dupes_job
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(token) = slot.token.take() {
        token.cancel();
    }
    slot.job_id += 1;
    slot.running = false;
    *state
        .dupes_cache
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = None;
}

/// `C:` for a volume, the absolute path for a folder.
fn scan_label(root: &ScanRoot) -> String {
    match root {
        #[cfg(windows)]
        ScanRoot::Volume(letter) => format!("{letter}:"),
        ScanRoot::Folder(path) => path.to_string_lossy().into_owned(),
    }
}

/// Lists the mounted volumes.
#[tauri::command(async)]
pub fn list_drives() -> Vec<VolumeSummary> {
    let volumes = bf_scan::list_volumes();
    #[cfg(target_os = "macos")]
    let volumes = {
        let home = std::env::home_dir()
            .filter(|path| path.is_dir())
            .and_then(|path| path.into_os_string().into_string().ok());
        let home = home.map(|path| VolumeSummary {
            path,
            label: "Home folder".to_string(),
            fs: String::new(),
            total: 0,
            free: 0,
        });
        home.into_iter().chain(volumes).collect()
    };
    volumes
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folder()
            .map(|folder| {
                folder
                    .into_path()
                    .map_err(|err| err.to_string())?
                    .into_os_string()
                    .into_string()
                    .map_err(|_| "This folder name cannot be represented as Unicode.".to_owned())
            })
            .transpose()
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn pick_folder() -> Result<Option<String>, String> {
    Err("Folder picker is available on macOS.".to_owned())
}

/// A well-known folder of the current user, offered as a quick scan location.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UserFolder {
    /// `desktop`, `downloads` or `documents`.
    pub kind: &'static str,
    pub name: &'static str,
    pub path: String,
}

/// Keeps the candidates that are existing folders with a Unicode path, once each, in the
/// fixed order Desktop, Downloads, Documents (as listed in `candidates`).
fn existing_user_folders(
    candidates: Vec<(&'static str, &'static str, Option<PathBuf>)>,
) -> Vec<UserFolder> {
    let mut folders: Vec<UserFolder> = Vec::new();
    for (kind, name, path) in candidates {
        let Some(path) = path.filter(|path| path.is_dir()) else {
            continue;
        };
        let Ok(path) = path.into_os_string().into_string() else {
            continue;
        };
        if folders.iter().any(|known| known.path == path) {
            continue;
        }
        folders.push(UserFolder { kind, name, path });
    }
    folders
}

/// Desktop, Downloads and Documents of the current user. The system resolves redirected known
/// folders (for example a Documents folder moved to OneDrive); missing ones are left out.
#[tauri::command]
pub fn user_folders(app: AppHandle) -> Vec<UserFolder> {
    let paths = app.path();
    existing_user_folders(vec![
        ("desktop", "Desktop", paths.desktop_dir().ok()),
        ("downloads", "Downloads", paths.download_dir().ok()),
        ("documents", "Documents", paths.document_dir().ok()),
    ])
}

/// Whether the process runs with administrator rights.
#[tauri::command]
pub fn is_elevated() -> bool {
    bf_scan::is_elevated()
}

/// Restarts the app with administrator rights, optionally opening `target` for scanning.
/// Exits the app on success; `Err("declined")` when the user refuses the UAC prompt.
#[cfg(windows)]
#[tauri::command(async)]
pub fn restart_elevated(app: AppHandle, target: Option<String>) -> Result<(), String> {
    let args = elevation::build_elevated_args(target.as_deref());
    match elevation::relaunch_elevated(&args) {
        Ok(()) => {
            app.exit(0);
            Ok(())
        }
        Err(ElevateError::Declined) => Err("declined".to_string()),
        Err(ElevateError::Other(message)) => Err(message),
    }
}

#[cfg(not(windows))]
#[tauri::command]
pub fn restart_elevated() -> Result<(), String> {
    Err("Elevation is available on Windows.".to_owned())
}

/// The `--scan` startup argument; returned once, then `None`.
#[tauri::command]
pub fn take_startup_scan(state: State<'_, AppState>) -> Option<String> {
    state
        .startup_scan
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take()
}

/// Current user settings.
#[tauri::command]
pub fn get_settings() -> Settings {
    store::load_default_path()
}

/// Saves user settings.
#[tauri::command]
pub fn set_settings(settings: Settings) -> Result<(), String> {
    store::save_default_path(&settings.sanitized()).map_err(|e| e.to_string())
}

/// Fixed application data folders that can be opened in the OS file manager.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AppFolder {
    Settings,
    Logs,
    Snapshots,
}

/// Opens one of ByteForest's own data folders in Explorer / Finder, creating it first if needed.
#[tauri::command(async)]
pub fn open_app_folder(app: AppHandle, folder: AppFolder) -> Result<(), String> {
    let dir = match folder {
        AppFolder::Settings => store::settings_path()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .ok_or_else(|| "The settings folder is not available.".to_owned())?,
        AppFolder::Logs => crate::logging::log_dir()
            .ok_or_else(|| "The logs folder is not available.".to_owned())?,
        AppFolder::Snapshots => crate::autosnap::auto_dir(&app)?,
    };
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not prepare folder: {e}"))?;
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}

/// Starts a scan in the background and returns its id. Progress and the outcome arrive as
/// `scan://*` events tagged with that id. Any scan that is still running is cancelled first.
#[tauri::command(async)]
pub fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    target: String,
) -> Result<u64, String> {
    let root = parse_target(&target)?;
    let token = CancelToken::new();
    let scan_id = {
        let mut slot = state
            .scan
            .lock()
            .map_err(|_| "internal error: state poisoned")?;
        if let Some(previous) = slot.token.replace(token.clone()) {
            previous.cancel();
        }
        slot.id += 1;
        slot.running = true;
        // The comparison and duplicate cache belong to the previous scan's tree.
        drop_baseline(&state);
        drop_dupes(&state);
        slot.id
    };
    tracing::info!("scan {scan_id} started: {root:?}");
    std::thread::spawn(move || run_scan(app, scan_id, root, token));
    Ok(scan_id)
}

/// Body of the scan thread: scans, stores the tree and reports the outcome.
fn run_scan(app: AppHandle, scan_id: u64, root: ScanRoot, token: CancelToken) {
    let progress_app = app.clone();
    let progress_token = token.clone();
    let progress = move |progress| {
        // A cancelled or superseded scan stays quiet.
        if !progress_token.is_cancelled() {
            let _ = progress_app.emit("scan://progress", ScanProgressEvent { scan_id, progress });
        }
    };
    let label = scan_label(&root);
    let outcome = catch_unwind(AssertUnwindSafe(|| {
        let result = bf_scan::scan_auto(&root, &progress, &token);
        finish_scan(&app, scan_id, &token, label, result)
    }));
    if outcome.is_err() {
        tracing::error!("scan {scan_id} panicked");
        report(&app, scan_id, |_| {
            Some(("internal error: scan crashed".to_string(), None))
        });
    }
}

/// Cuts the user's exclusions out of a fresh tree and out of its stats. `label` is the scan
/// root (`C:` or a folder path). `None` when nothing was removed.
fn exclude_from_scan(
    tree: &mut Tree,
    stats: &mut ScanStats,
    label: &str,
    patterns: &[String],
) -> Option<ExcludedInfo> {
    if patterns.is_empty() {
        return None;
    }
    let set = ExclusionSet::from_patterns(patterns, label, case_insensitive_names());
    let cut = tree.apply_exclusions(&set, case_insensitive_names());
    stats.files = stats.files.saturating_sub(cut.files);
    stats.dirs = stats.dirs.saturating_sub(cut.dirs);
    stats.bytes = stats.bytes.saturating_sub(cut.bytes);
    (cut.items > 0).then_some(ExcludedInfo {
        items: cut.items,
        bytes: cut.bytes,
    })
}

/// Stores the tree and emits the outcome, but only while `scan_id` is still the current scan.
fn finish_scan(
    app: &AppHandle,
    scan_id: u64,
    token: &CancelToken,
    label: String,
    result: Result<(Tree, bf_scan::ScanStats), ScanError>,
) {
    match result {
        Ok((mut tree, mut stats)) if !token.is_cancelled() => {
            let settings = store::load_default_path();
            let excluded = exclude_from_scan(&mut tree, &mut stats, &label, &settings.exclusions);
            let tree = Arc::new(tree);
            let for_autosave = Arc::clone(&tree);
            let autosave_label = label.clone();
            let mut stored = false;
            let root = tree.view(tree.root());
            tracing::info!(
                "scan {scan_id} done: {} files, {} dirs",
                stats.files,
                stats.dirs
            );
            report(app, scan_id, |state| {
                match state.tree.write() {
                    Ok(mut slot) => {
                        *slot = Some(CompletedScan {
                            id: scan_id,
                            tree,
                            target: label,
                            source: Source::Live,
                        });
                        stored = true;
                    }
                    Err(_) => return Some(("internal error: state poisoned".to_string(), None)),
                }
                drop_baseline(state);
                drop_dupes(state);
                Some((
                    String::new(),
                    Some(ScanDone {
                        scan_id,
                        stats,
                        root,
                        excluded,
                    }),
                ))
            });
            // A superseded scan stores nothing and is not saved either.
            if stored && settings.auto_snapshot_keep > 0 {
                crate::autosnap::spawn_auto_save(
                    app.clone(),
                    for_autosave,
                    autosave_label,
                    usize::from(settings.auto_snapshot_keep),
                );
            }
        }
        Ok(_) | Err(ScanError::Cancelled) => {
            report(app, scan_id, |_| Some(("cancelled".to_string(), None)))
        }
        Err(e) => {
            tracing::warn!("scan {scan_id} failed: {e}");
            report(app, scan_id, |_| Some((e.to_string(), None)));
        }
    }
}

/// Runs `build` and emits its result while holding the scan lock, so a newer `start_scan`
/// cannot interleave. Does nothing if `scan_id` is no longer the current scan.
///
/// `build` returns an error message and, when the scan succeeded, the done payload.
fn report(
    app: &AppHandle,
    scan_id: u64,
    build: impl FnOnce(&AppState) -> Option<(String, Option<ScanDone>)>,
) {
    let state = app.state::<AppState>();
    // A poisoned lock only means an earlier panic; the data is still usable.
    let mut slot = state
        .scan
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if slot.id != scan_id {
        return;
    }
    // Done, failed or cancelled: this scan is no longer running.
    slot.running = false;
    match build(&state) {
        Some((_, Some(done))) => {
            let _ = app.emit("scan://done", done);
        }
        Some((message, None)) => {
            let _ = app.emit("scan://error", ScanErrorEvent { scan_id, message });
        }
        None => {}
    }
}

/// Cancels the running scan, if any.
#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    let slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    if let Some(token) = slot.token.as_ref() {
        token.cancel();
    }
    Ok(())
}

/// One page of a directory's children, sorted by `sort` (`limit` is capped at 1000).
#[tauri::command(async)]
pub fn get_children(
    state: State<'_, AppState>,
    node: u32,
    sort: SortKey,
    offset: u32,
    limit: u32,
    scan_id: Option<u64>,
) -> Result<Vec<NodeViewDto>, String> {
    let (current_id, tree) = current_scan(&state, scan_id)?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, current_id);
    Ok(tree
        .children(id, sort, offset as usize, limit.min(MAX_CHILDREN) as usize)
        .into_iter()
        .map(|view| NodeViewDto::new(view, diff.as_deref(), &tree))
        .collect())
}

/// Details of one node.
#[tauri::command]
pub fn get_node(state: State<'_, AppState>, node: u32) -> Result<NodeViewDto, String> {
    let (scan_id, tree) = current_scan(&state, None)?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, scan_id);
    Ok(NodeViewDto::new(tree.view(id), diff.as_deref(), &tree))
}

/// Full path of a node.
#[tauri::command]
pub fn get_path(state: State<'_, AppState>, node: u32) -> Result<String, String> {
    let tree = current_tree(&state, None)?;
    let id = node_id_checked(&tree, node)?;
    Ok(display_path(&tree, id))
}

/// Walks toward the root without recursion, even for extremely deep trees.
fn lineage(tree: &Tree, id: NodeId) -> impl Iterator<Item = NodeId> + '_ {
    std::iter::successors(Some(id), |&item| tree.parent(item))
}

fn display_path(tree: &Tree, id: NodeId) -> String {
    let mut parts: Vec<_> = lineage(tree, id).map(|item| tree.name(item)).collect();
    parts.reverse();
    let mut path = parts[0].to_owned();
    for name in &parts[1..] {
        if !path.ends_with(std::path::MAIN_SEPARATOR) {
            path.push(std::path::MAIN_SEPARATOR);
        }
        path.push_str(name);
    }
    path
}

fn native_path(tree: &Tree, id: NodeId) -> Result<PathBuf, String> {
    for item in lineage(tree, id) {
        let name = tree.name(item);
        if tree.flags(item).contains(NodeFlags::SYNTHETIC)
            || name.contains('\u{fffd}')
            || (item != tree.root() && {
                let mut components = Path::new(name).components();
                !matches!(components.next(), Some(Component::Normal(part)) if part == name)
                    || components.next().is_some()
            })
            || (cfg!(windows) && item != tree.root() && name.contains(':'))
        {
            return Err("This entry has no usable filesystem path.".to_owned());
        }
    }

    let path = PathBuf::from(display_path(tree, id));
    #[cfg(windows)]
    let path = if id == tree.root() && matches!(tree.name(id).as_bytes(), [_, b':']) {
        PathBuf::from(format!("{}\\", tree.name(id)))
    } else {
        path
    };

    if path.is_absolute() {
        Ok(path)
    } else {
        Err("This entry has no usable filesystem path.".to_owned())
    }
}

#[derive(Serialize)]
pub struct FileMatch {
    id: u32,
    name: String,
    path: String,
    size: u64,
    is_dir: bool,
}

#[derive(Serialize)]
pub struct SearchResults {
    total: usize,
    total_bytes: u64,
    files: Vec<FileMatch>,
}

#[tauri::command]
pub async fn search_files(
    state: State<'_, AppState>,
    scan_id: u64,
    filter: FileFilter,
) -> Result<SearchResults, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    tauri::async_runtime::spawn_blocking(move || {
        let found = tree.largest_files(&filter, 200);
        let files = found
            .ids
            .into_iter()
            .map(|id| FileMatch {
                id: id.0,
                name: tree.name(id).to_owned(),
                path: display_path(&tree, id),
                size: tree.total(id).size,
                is_dir: tree.flags(id).contains(NodeFlags::DIR),
            })
            .collect();
        SearchResults {
            total: found.total,
            total_bytes: found.total_bytes,
            files,
        }
    })
    .await
    .map_err(|err| err.to_string())
}

/// Per-category and per-extension totals of a folder (`top` is clamped to 1..=50, default 10).
#[tauri::command]
pub async fn folder_breakdown(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
    top: Option<u32>,
) -> Result<bf_core::Breakdown, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let id = node_id_checked(&tree, node)?;
    let top = top.unwrap_or(10).clamp(1, 50) as usize;
    tauri::async_runtime::spawn_blocking(move || tree.extension_breakdown(id, top))
        .await
        .map_err(|err| err.to_string())?
        .ok_or_else(|| "unknown node".to_string())
}

#[derive(Serialize)]
pub struct LocationStep {
    id: u32,
    name: String,
    position: Option<usize>,
}

#[tauri::command]
pub async fn locate_node(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<Vec<LocationStep>, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let id = node_id_checked(&tree, node)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut steps: Vec<_> = lineage(&tree, id)
            .map(|item| LocationStep {
                id: item.0,
                name: tree.name(item).to_owned(),
                position: tree.child_position(item, SortKey::SizeDesc),
            })
            .collect();
        steps.reverse();
        steps
    })
    .await
    .map_err(|err| err.to_string())
}

#[derive(Serialize)]
pub struct NodeDetails {
    node: NodeViewDto,
    path: String,
    has_native_path: bool,
}

#[tauri::command]
pub fn node_details(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<NodeDetails, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, scan_id);
    let path = native_path(&tree, id);
    Ok(NodeDetails {
        node: NodeViewDto::new(tree.view(id), diff.as_deref(), &tree),
        has_native_path: path.is_ok(),
        path: path.map_or_else(
            |_| display_path(&tree, id),
            |p| p.to_string_lossy().into_owned(),
        ),
    })
}

fn existing_node_path(state: &AppState, scan_id: u64, node: u32) -> Result<PathBuf, String> {
    let tree = current_tree(state, Some(scan_id))?;
    let path = native_path(&tree, node_id_checked(&tree, node)?)?;
    std::fs::symlink_metadata(&path).map_err(|err| match err.kind() {
        std::io::ErrorKind::NotFound => {
            "This entry no longer exists. Rescan to refresh.".to_owned()
        }
        _ => format!("Unable to access this entry: {err}"),
    })?;
    Ok(path)
}

/// Read an executable's shell icon only when its row becomes visible.
#[tauri::command]
pub async fn application_icon(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(windows)]
    {
        use windows::Storage::{FileProperties::ThumbnailMode, StorageFile, Streams::DataReader};
        use windows::core::HSTRING;

        let path = with_live_scan(&state, scan_id, |tree| {
            native_path(tree, node_id_checked(tree, node)?)
        })?;
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        {
            return Err("No application icon".into());
        }
        let read = tauri::async_runtime::spawn_blocking(move || {
            let file =
                StorageFile::GetFileFromPathAsync(&HSTRING::from(path.as_os_str()))?.join()?;
            let icon = file
                .GetThumbnailAsyncOverloadDefaultOptions(ThumbnailMode::SingleItem, 32)?
                .join()?;
            let size = icon.Size()?;
            if !(1..=65536).contains(&size) {
                return Ok(None);
            }
            let reader = DataReader::CreateDataReader(&icon.GetInputStreamAt(0)?)?;
            let count = reader.LoadAsync(size as u32)?.join()?;
            if u64::from(count) != size {
                return Ok(None);
            }
            let mut bytes = vec![0; count as usize];
            reader.ReadBytes(&mut bytes)?;
            Ok::<_, windows::core::Error>(Some(bytes))
        });
        let bytes = read
            .await
            .map_err(|err| err.to_string())?
            .map_err(|err| err.to_string())?
            .ok_or("No application icon")?;
        Ok(tauri::ipc::Response::new(bytes))
    }
    #[cfg(not(windows))]
    {
        let _ = (state, scan_id, node);
        Err("Application icons are unavailable".into())
    }
}

#[tauri::command(async)]
pub fn copy_node_path(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<(), String> {
    let path = existing_node_path(&state, scan_id, node)?;
    app.clipboard()
        .write_text(path.to_string_lossy())
        .map_err(|err| err.to_string())
}

#[tauri::command(async)]
pub fn reveal_node_in_file_manager(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<(), String> {
    let path = existing_node_path(&state, scan_id, node)?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|err| err.to_string())
}

/// What `move_node_to_trash` removed from the tree.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct TrashResult {
    bytes: u64,
    files: u64,
    dirs: u64,
    /// Parent of the removed node; the UI selects it afterwards.
    parent: u32,
}

/// One node a batch moved to the trash and removed from the tree.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct MovedItem {
    id: u32,
    bytes: u64,
    files: u64,
    dirs: u64,
    /// Parent of the removed node.
    parent: u32,
}

/// One node a batch could not move.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct FailedItem {
    id: u32,
    name: String,
    error: String,
}

/// Outcome of `move_nodes_to_trash`: totals cover the moved items only.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct BatchTrashResult {
    moved: Vec<MovedItem>,
    failed: Vec<FailedItem>,
    bytes: u64,
    files: u64,
    dirs: u64,
}

impl BatchTrashResult {
    fn new(moved: Vec<MovedItem>, failed: Vec<FailedItem>) -> Self {
        let sum = |field: fn(&MovedItem) -> u64| {
            moved
                .iter()
                .fold(0u64, |acc, item| acc.saturating_add(field(item)))
        };
        Self {
            bytes: sum(|m| m.bytes),
            files: sum(|m| m.files),
            dirs: sum(|m| m.dirs),
            moved,
            failed,
        }
    }
}

/// Most node ids a Discard Pile command accepts at once.
const MAX_DISCARD_IDS: usize = 10_000;

/// One row of the Discard Pile.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct DiscardItem {
    id: u32,
    name: String,
    path: String,
    size: u64,
    is_dir: bool,
}

/// The queued items that still exist, nested ones folded into their ancestor.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct DiscardSummary {
    items: Vec<DiscardItem>,
    count: usize,
    bytes: u64,
}

fn checked_batch(nodes: &[u32]) -> Result<(), String> {
    if nodes.len() > MAX_DISCARD_IDS {
        Err(format!("Too many items (at most {MAX_DISCARD_IDS})."))
    } else {
        Ok(())
    }
}

/// Builds the summary of the outermost existing nodes among `nodes`.
fn discard_summary_of(tree: &Tree, nodes: &[u32]) -> DiscardSummary {
    let ids: Vec<NodeId> = nodes.iter().map(|&n| NodeId(n)).collect();
    let items: Vec<DiscardItem> = tree
        .outermost(&ids)
        .into_iter()
        .map(|id| DiscardItem {
            id: id.0,
            name: tree.name(id).to_owned(),
            path: display_path(tree, id),
            size: tree.total(id).size,
            is_dir: tree.flags(id).contains(NodeFlags::DIR),
        })
        .collect();
    let bytes = items
        .iter()
        .fold(0u64, |acc, item| acc.saturating_add(item.size));
    DiscardSummary {
        count: items.len(),
        bytes,
        items,
    }
}

/// Describes the queued nodes for the Discard Pile (outermost, existing ones only).
#[tauri::command]
pub async fn discard_summary(
    state: State<'_, AppState>,
    scan_id: u64,
    nodes: Vec<u32>,
) -> Result<DiscardSummary, String> {
    checked_batch(&nodes)?;
    let tree = current_tree(&state, Some(scan_id))?;
    tauri::async_runtime::spawn_blocking(move || discard_summary_of(&tree, &nodes))
        .await
        .map_err(|err| err.to_string())
}

/// A verified path inside a live scan tree ready to be moved to the trash, along with the
/// scan root and relative parent components used to detect symlink/junction redirection
/// right before deletion.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TrashTarget {
    root: PathBuf,
    rel_parent: Vec<String>,
    path: PathBuf,
}

/// The path of a node that may be moved to the trash, derived only from the tree.
///
/// Refuses the scanned root, filesystem roots and entries without a usable native path.
pub fn trash_target(tree: &Tree, node: u32) -> Result<PathBuf, String> {
    let id = node_id_checked(tree, node)?;
    if id == tree.root() {
        return Err("The scanned root cannot be moved to the trash.".to_owned());
    }
    let path = native_path(tree, id)?;
    if path.parent().is_none() || path.file_name().is_none() {
        return Err("A drive or filesystem root cannot be moved to the trash.".to_owned());
    }
    Ok(path)
}

/// Builds a [`TrashTarget`] with the scan root and relative parent segments for `node`.
fn trash_plan(tree: &Tree, node: u32) -> Result<TrashTarget, String> {
    let path = trash_target(tree, node)?;
    let root = native_path(tree, tree.root())?;
    let id = NodeId(node);
    let mut rel_parent: Vec<String> = lineage(tree, id)
        .skip(1)
        .take_while(|&anc| anc != tree.root())
        .map(|anc| tree.name(anc).to_owned())
        .collect();
    rel_parent.reverse();
    Ok(TrashTarget {
        root,
        rel_parent,
        path,
    })
}

/// Compares two canonical paths component by component (case-insensitively on Windows/macOS).
fn paths_match(a: &Path, b: &Path) -> bool {
    let mut ca = a.components();
    let mut cb = b.components();
    loop {
        match (ca.next(), cb.next()) {
            (None, None) => return true,
            (Some(x), Some(y)) => {
                if x == y {
                    continue;
                }
                if case_insensitive_names() {
                    let (Some(xs), Some(ys)) = (x.as_os_str().to_str(), y.as_os_str().to_str())
                    else {
                        return false;
                    };
                    if xs.to_lowercase() == ys.to_lowercase() {
                        continue;
                    }
                }
                return false;
            }
            _ => return false,
        }
    }
}

/// Verifies on disk right before deletion that `target` still exists and that no intermediate
/// directory between the scan root and `target`'s parent was replaced with a symlink or
/// junction pointing elsewhere.
fn verify_trash_target(target: &TrashTarget) -> Result<(), String> {
    std::fs::symlink_metadata(&target.path).map_err(|err| match err.kind() {
        std::io::ErrorKind::NotFound => {
            "This entry no longer exists. Rescan to refresh.".to_owned()
        }
        _ => format!("Unable to access this entry: {err}"),
    })?;
    let parent = target
        .path
        .parent()
        .ok_or_else(|| "A drive or filesystem root cannot be moved to the trash.".to_owned())?;
    let canonical_root = std::fs::canonicalize(&target.root)
        .map_err(|err| format!("Unable to verify the scan root: {err}"))?;
    let canonical_parent = std::fs::canonicalize(parent)
        .map_err(|err| format!("Unable to verify the parent folder: {err}"))?;
    let mut expected_parent = canonical_root;
    for part in &target.rel_parent {
        expected_parent.push(part);
    }
    if !paths_match(&canonical_parent, &expected_parent) {
        return Err(
            "Refused to move item: a parent folder changed or is a symbolic link.".to_owned(),
        );
    }
    Ok(())
}

/// Runs `f` on the current tree while holding the scan lock, after checking that `scan_id`
/// is still the current scan and that the result is live. A result loaded from a snapshot is
/// refused: its paths may not match the disk, so nothing may be changed there through it.
fn with_live_scan<T>(
    state: &AppState,
    scan_id: u64,
    f: impl FnOnce(&Tree) -> Result<T, String>,
) -> Result<T, String> {
    let slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    if slot.id != scan_id {
        return Err("A scan is in progress or the results have changed.".to_owned());
    }
    if current_source(state)? != Source::Live {
        return Err(SNAPSHOT_READ_ONLY.to_owned());
    }
    let tree = current_tree(state, Some(scan_id))?;
    let result = f(&tree);
    drop(slot);
    result
}

/// The target of `node` for moving it to the trash; refused for snapshot results.
pub(crate) fn trash_target_live(
    state: &AppState,
    scan_id: u64,
    node: u32,
) -> Result<TrashTarget, String> {
    with_live_scan(state, scan_id, |tree| trash_plan(tree, node))
}

/// Message of the refusal to change the disk from a snapshot view.
pub const SNAPSHOT_READ_ONLY: &str = "This view is a snapshot; rescan to make changes.";

/// Where the current result came from.
pub fn current_source(state: &AppState) -> Result<Source, String> {
    let guard = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    Ok(guard.as_ref().ok_or("no scan yet")?.source)
}

/// Moves `target` to the Recycle Bin / Trash on a blocking thread after verifying parent
/// containment on disk, then checks it is gone.
async fn trash_path(target: TrashTarget) -> Result<(), String> {
    let check_path = target.path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        verify_trash_target(&target)?;
        trash::delete(&target.path)
            .map_err(|err| format!("Could not move the item to the trash: {err}"))
    })
    .await
    .map_err(|err| err.to_string())??;
    match std::fs::symlink_metadata(&check_path) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Unable to verify the item was removed: {err}")),
        Ok(_) => Err("The item is still on disk after moving it to the trash.".to_owned()),
    }
}

/// Removes every node of `ids` that still exists from `tree`; ids that are already gone or
/// refuse removal are skipped.
fn remove_all(tree: &mut Tree, ids: &[u32]) -> Vec<MovedItem> {
    let mut moved = Vec::with_capacity(ids.len());
    for &node in ids {
        let Ok(id) = node_id_checked(tree, node) else {
            continue;
        };
        let parent = tree.parent(id).map_or(0, |p| p.0);
        match tree.remove_subtree(id) {
            Ok(removed) => moved.push(MovedItem {
                id: node,
                bytes: removed.bytes,
                files: removed.files,
                dirs: removed.dirs,
                parent,
            }),
            Err(err) => tracing::warn!("could not remove node {node} from the tree: {err}"),
        }
    }
    moved
}

/// What the baseline needs after a removal: the snapshot tree and the changed live tree.
type BaselineRecompute = Option<(Arc<Tree>, Arc<Tree>)>;

/// Removes `ids` (already moved to the trash) from the shared tree under the scan, tree and
/// baseline locks, taken once for the whole batch.
fn apply_removals(
    state: &AppState,
    scan_id: u64,
    ids: &[u32],
) -> Result<(Vec<MovedItem>, BaselineRecompute), String> {
    let slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    if slot.id != scan_id {
        return Err("The item was moved to the trash, but a new scan has started.".to_owned());
    }
    let mut guard = state
        .tree
        .write()
        .map_err(|_| "internal error: state poisoned")?;
    let scan = guard.as_mut().ok_or("no scan yet")?;
    if scan.id != scan_id {
        return Err("The item was moved to the trash, but the scan results changed.".to_owned());
    }
    if scan.source != Source::Live {
        return Err(SNAPSHOT_READ_ONLY.to_owned());
    }
    // Copy-on-write: clones the tree only if a reader still holds the previous `Arc`.
    let moved = remove_all(Arc::make_mut(&mut scan.tree), ids);
    // The comparison must reflect the removal; it is recomputed off the locks.
    let recompute = if moved.is_empty() {
        None
    } else {
        state
            .baseline
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .filter(|b| b.scan_id == scan_id)
            .map(|b| (Arc::clone(&b.base), Arc::clone(&scan.tree)))
    };
    drop(slot);
    Ok((moved, recompute))
}

/// Moves a node to the Recycle Bin / Trash and removes it from the in-memory tree.
#[tauri::command]
pub async fn move_node_to_trash(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<TrashResult, String> {
    let path = trash_target_live(&state, scan_id, node)?;
    trash_path(path).await?;

    let (moved, recompute) = apply_removals(&state, scan_id, &[node])?;
    let item = moved.into_iter().next().ok_or("unknown node")?;
    if let Some((base, current)) = recompute {
        refresh_baseline(&state, scan_id, base, current).await;
    }
    Ok(TrashResult {
        bytes: item.bytes,
        files: item.files,
        dirs: item.dirs,
        parent: item.parent,
    })
}

/// A node of a batch with the target it resolved to (or why it has none).
struct PlannedItem {
    id: u32,
    name: String,
    target: Result<TrashTarget, String>,
}

/// The outermost existing nodes of `nodes`, each with its target derived only from the tree.
fn plan_batch(tree: &Tree, nodes: &[u32]) -> Vec<PlannedItem> {
    let ids: Vec<NodeId> = nodes.iter().map(|&n| NodeId(n)).collect();
    tree.outermost(&ids)
        .into_iter()
        .map(|id| PlannedItem {
            id: id.0,
            name: tree.name(id).to_owned(),
            target: trash_plan(tree, id.0),
        })
        .collect()
}

/// Moves several nodes to the Recycle Bin / Trash, one at a time so a failure does not stop
/// the others, then removes the ones that moved from the in-memory tree in a single step.
#[tauri::command]
pub async fn move_nodes_to_trash(
    state: State<'_, AppState>,
    scan_id: u64,
    nodes: Vec<u32>,
) -> Result<BatchTrashResult, String> {
    checked_batch(&nodes)?;
    let plan = with_live_scan(&state, scan_id, |tree| Ok(plan_batch(tree, &nodes)))?;

    let mut moved_ids = Vec::new();
    let mut failed = Vec::new();
    for item in plan {
        let outcome = match item.target {
            Ok(target) => trash_path(target).await,
            Err(error) => Err(error),
        };
        match outcome {
            Ok(()) => moved_ids.push(item.id),
            Err(error) => failed.push(FailedItem {
                id: item.id,
                name: item.name,
                error,
            }),
        }
    }

    let (moved, recompute) = if moved_ids.is_empty() {
        (Vec::new(), None)
    } else {
        apply_removals(&state, scan_id, &moved_ids)?
    };
    if let Some((base, current)) = recompute {
        refresh_baseline(&state, scan_id, base, current).await;
    }
    Ok(BatchTrashResult::new(moved, failed))
}

/// Recomputes the comparison for `current` and swaps it in, unless the scan or the baseline
/// changed in the meantime. A failure leaves the old diff, whose per-node sizes still follow
/// the live tree; only the summary and the "removed" counts lag until the next compare.
async fn refresh_baseline(state: &AppState, scan_id: u64, base: Arc<Tree>, current: Arc<Tree>) {
    let base_for_diff = Arc::clone(&base);
    let fresh = tauri::async_runtime::spawn_blocking(move || {
        diff(&base_for_diff, &current, case_insensitive_names())
    })
    .await;
    let Ok(fresh) = fresh else {
        tracing::warn!("recomputing the snapshot comparison failed");
        return;
    };
    let slot = state
        .scan
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if slot.id != scan_id {
        return;
    }
    let mut guard = state
        .baseline
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some(b) = guard
        .as_mut()
        .filter(|b| b.scan_id == scan_id && Arc::ptr_eq(&b.base, &base))
    {
        b.diff = Arc::new(fresh);
    }
}

/// Treemap rectangles (at most 20 000) of the subtree under `node`, in a `width` x `height` canvas.
/// `header` (optional, pixels) reserves a name strip at the top of large non-root directories.
#[tauri::command(async)]
pub fn get_treemap(
    state: State<'_, AppState>,
    node: u32,
    width: f32,
    height: f32,
    header: Option<f32>,
) -> Result<Vec<TreemapRect>, String> {
    validate_canvas(width, height)?;
    let dir_header = validate_header(header)?;
    let (scan_id, tree) = current_scan(&state, None)?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, scan_id);
    let opts = TreemapOptions {
        width,
        height,
        dir_header,
        ..Default::default()
    };
    Ok(treemap_rects(
        &tree,
        tree.treemap(id, &opts),
        diff.as_deref(),
    ))
}

/// Sunburst arcs (at most 20 000) of the subtree under `node`, `max_depth` (1..=12, default 6)
/// rings deep. The merged "other" arc has `id = 4294967295` and an empty name.
#[tauri::command(async)]
pub fn get_sunburst(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
    max_depth: Option<u8>,
) -> Result<Vec<SunburstArcDto>, String> {
    let (current_id, tree) = current_scan(&state, Some(scan_id))?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, current_id);
    let mut opts = SunburstOptions::default();
    if let Some(depth) = max_depth {
        opts.max_depth = depth.clamp(1, MAX_SUNBURST_DEPTH);
    }
    Ok(sunburst_arcs(
        &tree,
        tree.sunburst(id, &opts),
        diff.as_deref(),
    ))
}

/// Largest snapshot file `compare_with_snapshot` opens.
pub(crate) const MAX_SNAPSHOT_FILE: u64 = 4 * 1024 * 1024 * 1024;

/// Most rows `top_changes` returns.
const MAX_CHANGES: u32 = 200;

/// Whether file names compare case-insensitively on the supported platforms' usual file
/// systems (NTFS and APFS defaults).
pub(crate) fn case_insensitive_names() -> bool {
    cfg!(windows) || cfg!(target_os = "macos")
}

pub(crate) fn unix_ms_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// `YYYYMMDD-HHMM` in UTC.
pub(crate) fn utc_stamp(unix_ms: i64) -> String {
    let secs = unix_ms.div_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Civil-from-days (proleptic Gregorian), after Howard Hinnant.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}{month:02}{day:02}-{:02}{:02}",
        rem / 3600,
        rem % 3600 / 60
    )
}

/// `byteforest-<target>-<YYYYMMDD-HHMM>.bfsnap` with the target reduced to file-name-safe
/// characters.
pub fn default_snapshot_name(target: &str, unix_ms: i64) -> String {
    format!(
        "byteforest-{}-{}.bfsnap",
        file_name_part(target),
        utc_stamp(unix_ms)
    )
}

/// `byteforest-<name>-<YYYYMMDD-HHMM>.csv` with the name reduced to file-name-safe
/// characters.
pub fn default_report_name(name: &str, unix_ms: i64) -> String {
    format!(
        "byteforest-{}-{}.csv",
        file_name_part(name),
        utc_stamp(unix_ms)
    )
}

/// Letters and digits of `text` with every other run replaced by one `-`, at most 40
/// characters; `scan` when nothing is left.
pub(crate) fn file_name_part(text: &str) -> String {
    let mut safe = String::new();
    for ch in text.chars() {
        let ch = if ch.is_alphanumeric() { ch } else { '-' };
        if ch != '-' || !safe.ends_with('-') {
            safe.push(ch);
        }
    }
    let safe: String = safe.trim_matches('-').chars().take(40).collect();
    let safe = safe.trim_end_matches('-');
    if safe.is_empty() {
        "scan".to_string()
    } else {
        safe.to_string()
    }
}

/// Like [`file_name_part`] but ASCII letters and digits only, so the result is a valid
/// automatic-snapshot id part.
pub(crate) fn file_name_part_ascii(text: &str) -> String {
    let mut safe = String::new();
    for ch in text.chars() {
        let ch = if ch.is_ascii_alphanumeric() { ch } else { '-' };
        if ch != '-' || !safe.ends_with('-') {
            safe.push(ch);
        }
    }
    let safe: String = safe.trim_matches('-').chars().take(40).collect();
    let safe = safe.trim_end_matches('-');
    if safe.is_empty() {
        "scan".to_string()
    } else {
        safe.to_string()
    }
}

/// Writes the snapshot to a unique sibling temp file (`create_new`) and renames it over `path`.
pub(crate) fn write_snapshot_file(
    tree: &Tree,
    label: &str,
    created_unix_ms: i64,
    path: &Path,
) -> Result<(), String> {
    use std::io::Write;
    let (tmp, file) =
        store::create_unique_temp(path).map_err(|e| format!("Could not save the snapshot: {e}"))?;
    let write = || -> Result<(), String> {
        let mut w = std::io::BufWriter::new(file);
        write_snapshot(tree, label, created_unix_ms, &mut w).map_err(|e| e.to_string())?;
        w.flush().map_err(|e| e.to_string())?;
        drop(w);
        std::fs::rename(&tmp, path).map_err(|e| e.to_string())
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Could not save the snapshot: {e}")
    })
}

/// What was loaded from a snapshot file and compared with the current tree.
pub(crate) struct LoadedBaseline {
    pub label: String,
    pub created_unix_ms: i64,
    pub base: Arc<Tree>,
    pub diff: SnapshotDiff,
}

/// Reads and fully validates a snapshot file, refusing non-regular files and files over
/// [`MAX_SNAPSHOT_FILE`]. Opens the file before inspecting metadata and caps the stream so a
/// growing or swapped file cannot bypass the limit.
pub(crate) fn read_snapshot_file(path: &Path) -> Result<bf_core::Snapshot, String> {
    use std::io::Read;
    let file = std::fs::File::open(path).map_err(|e| format!("Cannot open the snapshot: {e}"))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("Cannot open the snapshot: {e}"))?;
    if !meta.is_file() {
        return Err("This snapshot path is not a regular file.".to_owned());
    }
    let len = meta.len();
    if len > MAX_SNAPSHOT_FILE {
        return Err("This snapshot file is too large to open.".to_owned());
    }
    read_snapshot_with_limits(
        std::io::BufReader::new(file.take(len.saturating_add(1))),
        SnapshotLimits::for_compressed_len(len),
    )
    .map_err(|e| format!("Cannot read the snapshot: {e}"))
}

/// Reads a snapshot file and compares it with `current`.
pub(crate) fn load_baseline(path: &Path, current: &Tree) -> Result<LoadedBaseline, String> {
    let snap = read_snapshot_file(path)?;
    let diff = diff(&snap.tree, current, case_insensitive_names());
    Ok(LoadedBaseline {
        label: snap.label,
        created_unix_ms: snap.created_unix_ms,
        base: Arc::new(snap.tree),
        diff,
    })
}

/// Saves the scan as a snapshot file chosen in a save dialog. Returns the path written, or
/// `None` when the dialog was cancelled.
#[tauri::command]
pub async fn save_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tree, target) = {
        let guard = state
            .tree
            .read()
            .map_err(|_| "internal error: state poisoned")?;
        let scan = guard
            .as_ref()
            .filter(|scan| scan.id == scan_id)
            .ok_or("scan results have changed")?;
        (Arc::clone(&scan.tree), scan.target.clone())
    };
    let created = unix_ms_now();
    let name = default_snapshot_name(&target, created);
    let dir = app
        .path()
        .app_local_data_dir()
        .ok()
        .map(|dir| dir.join("snapshots"));
    if let Some(dir) = &dir {
        let _ = std::fs::create_dir_all(dir);
    }

    let dialog_app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = dialog_app
            .dialog()
            .file()
            .add_filter("ByteForest snapshot", &["bfsnap"])
            .set_file_name(name);
        if let Some(dir) = dir.filter(|dir| dir.is_dir()) {
            dialog = dialog.set_directory(dir);
        }
        dialog.blocking_save_file()
    })
    .await
    .map_err(|err| err.to_string())?;
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let mut path = chosen.into_path().map_err(|err| err.to_string())?;
    if path.extension().is_none() {
        path.set_extension("bfsnap");
    }

    tauri::async_runtime::spawn_blocking(move || {
        write_snapshot_file(&tree, &target, created, &path).map(|()| path)
    })
    .await
    .map_err(|err| err.to_string())?
    .map(|path| Some(path.to_string_lossy().into_owned()))
}

/// Folder levels an exported report covers.
const REPORT_DEPTH: u8 = 3;

/// Most rows an exported report holds.
const REPORT_ROWS: usize = 100_000;

/// Writes the report of `id` to a unique sibling temp file (`create_new`) and renames it over
/// `path`. A `.json` extension gives JSON, anything else CSV.
fn write_report_file(tree: &Tree, id: NodeId, path: &Path) -> Result<(), String> {
    use std::io::Write;
    let opts = ReportOptions {
        max_depth: REPORT_DEPTH,
        max_rows: REPORT_ROWS,
        path_separator: std::path::MAIN_SEPARATOR,
    };
    let report = tree
        .report(id, opts)
        .ok_or_else(|| "Could not export the report: unknown node".to_string())?;
    let json = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"));
    let (tmp, file) =
        store::create_unique_temp(path).map_err(|e| format!("Could not export the report: {e}"))?;
    let write = || -> Result<(), String> {
        let mut w = std::io::BufWriter::new(file);
        if json {
            serde_json::to_writer(&mut w, &report).map_err(|e| e.to_string())?;
        } else {
            write_csv(&report, ',', &mut w).map_err(|e| e.to_string())?;
        }
        w.flush().map_err(|e| e.to_string())?;
        drop(w);
        std::fs::rename(&tmp, path).map_err(|e| e.to_string())
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Could not export the report: {e}")
    })
}

/// Exports a CSV or JSON report of a folder (and its biggest contents) to a file chosen in a
/// save dialog. Returns the path written, or `None` when the dialog was cancelled.
#[tauri::command]
pub async fn export_report(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let tree = current_tree(&state, Some(scan_id))?;
    let id = node_id_checked(&tree, node)?;
    let name = default_report_name(tree.name(id), unix_ms_now());
    let dir = app
        .path()
        .document_dir()
        .or_else(|_| app.path().download_dir())
        .ok();

    let dialog_app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = dialog_app
            .dialog()
            .file()
            .add_filter("CSV (spreadsheet)", &["csv"])
            .add_filter("JSON", &["json"])
            .set_file_name(name);
        if let Some(dir) = dir.filter(|dir| dir.is_dir()) {
            dialog = dialog.set_directory(dir);
        }
        dialog.blocking_save_file()
    })
    .await
    .map_err(|err| err.to_string())?;
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let mut path = chosen.into_path().map_err(|err| err.to_string())?;
    if path.extension().is_none() {
        path.set_extension("csv");
    }

    tauri::async_runtime::spawn_blocking(move || write_report_file(&tree, id, &path).map(|()| path))
        .await
        .map_err(|err| err.to_string())?
        .map(|path| Some(path.to_string_lossy().into_owned()))
}

/// Opens a snapshot chosen in an open dialog and compares the scan with it. Returns `None`
/// when the dialog was cancelled.
#[tauri::command]
pub async fn compare_with_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
) -> Result<Option<BaselineInfo>, String> {
    use tauri_plugin_dialog::DialogExt;
    let tree = current_tree(&state, Some(scan_id))?;

    let dialog_app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .add_filter("ByteForest snapshot", &["bfsnap"])
            .blocking_pick_file()
    })
    .await
    .map_err(|err| err.to_string())?;
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|err| err.to_string())?;

    let compared = Arc::clone(&tree);
    let loaded = tauri::async_runtime::spawn_blocking(move || load_baseline(&path, &compared))
        .await
        .map_err(|err| err.to_string())??;

    install_baseline(&state, scan_id, &tree, loaded).map(Some)
}

/// Makes `loaded` the baseline of scan `scan_id`, provided `tree` is still that scan's tree.
pub(crate) fn install_baseline(
    state: &AppState,
    scan_id: u64,
    tree: &Arc<Tree>,
    loaded: LoadedBaseline,
) -> Result<BaselineInfo, String> {
    let summary = loaded.diff.summary();
    let info = BaselineInfo {
        label: loaded.label.clone(),
        created_unix_ms: loaded.created_unix_ms,
        total_delta: summary.total_delta,
        added: summary.added.into(),
        removed: summary.removed.into(),
    };
    // Lock order: scan, tree, baseline. The diff is only valid for the exact tree it was
    // computed from.
    let slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    let current = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    let unchanged = slot.id == scan_id
        && current
            .as_ref()
            .is_some_and(|scan| scan.id == scan_id && Arc::ptr_eq(&scan.tree, tree));
    if !unchanged {
        return Err("The scan results changed while the snapshot was loading.".to_owned());
    }
    *state
        .baseline
        .write()
        .map_err(|_| "internal error: state poisoned")? = Some(Baseline {
        scan_id,
        base: loaded.base,
        diff: Arc::new(loaded.diff),
    });
    Ok(info)
}

/// Stops comparing with a snapshot.
#[tauri::command]
pub fn clear_baseline(state: State<'_, AppState>) {
    drop_baseline(&state);
}

/// The nodes that grew or are new since the snapshot, largest increase first (`limit` is
/// clamped to 1..=200).
#[tauri::command]
pub async fn top_changes(
    state: State<'_, AppState>,
    scan_id: u64,
    limit: u32,
) -> Result<Vec<ChangeDto>, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let diff = baseline_diff(&state, scan_id).ok_or("Not comparing with a snapshot.")?;
    let limit = limit.clamp(1, MAX_CHANGES) as usize;
    tauri::async_runtime::spawn_blocking(move || {
        diff.top_changes(&tree, limit)
            .into_iter()
            .map(|(id, entry)| ChangeDto {
                id: id.0,
                name: tree.name(id).to_owned(),
                path: display_path(&tree, id),
                status: entry.status.into(),
                base: entry.base,
                current: entry.current,
                delta: entry.delta,
            })
            .collect()
    })
    .await
    .map_err(|err| err.to_string())
}

/// Most duplicate groups returned in one IPC payload.
const MAX_DUPLICATE_GROUPS: usize = 500;

/// Lowercase 64-character hex encoding of a 32-byte hash.
fn hex_hash(hash: &[u8; 32]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(64);
    for byte in hash {
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

/// Returns the live scan tree for `scan_id`, refusing snapshot sources.
fn live_tree(state: &AppState, scan_id: u64) -> Result<Arc<Tree>, String> {
    let guard = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    let scan = guard.as_ref().ok_or("no scan yet")?;
    if scan.id != scan_id {
        return Err("scan results have changed".to_string());
    }
    if scan.source != Source::Live {
        return Err(SNAPSHOT_READ_ONLY.to_owned());
    }
    Ok(Arc::clone(&scan.tree))
}

/// Builds a front-end duplicate result from `outcome`, pruning copies removed from `tree`,
/// dropping groups left with fewer than two copies, and recomputing totals across all surviving
/// groups while capping the returned list at [`MAX_DUPLICATE_GROUPS`].
fn build_duplicate_result(tree: &Tree, outcome: &DuplicateOutcome) -> DuplicateResultDto {
    let mut pruned = tree.prune_duplicate_groups(&outcome.groups);
    sort_duplicate_groups(&mut pruned);
    let total_groups = pruned.len();
    let total_files = pruned.iter().fold(0u64, |acc, group| {
        acc.saturating_add(group.ids.len() as u64)
    });
    let reclaimable_bytes = pruned
        .iter()
        .fold(0u64, |acc, group| acc.saturating_add(group.reclaimable()));
    let groups = pruned
        .into_iter()
        .take(MAX_DUPLICATE_GROUPS)
        .map(|group| {
            let reclaimable = group.reclaimable();
            let copies = group
                .ids
                .into_iter()
                .map(|id| {
                    let name = tree.name(id).to_owned();
                    let category = category_of(&name, tree.flags(id));
                    DuplicateCopyDto {
                        id: id.0,
                        name,
                        path: display_path(tree, id),
                        mtime: tree.mtime(id),
                        category,
                    }
                })
                .collect();
            DuplicateGroupDto {
                size: group.size,
                reclaimable,
                hash: hex_hash(&group.hash),
                copies,
            }
        })
        .collect();
    DuplicateResultDto {
        groups,
        total_groups,
        total_files,
        reclaimable_bytes,
        skipped: outcome.skipped,
        bytes_read: outcome.bytes_read,
    }
}

/// Instant size-grouping estimate for `filter` on the live scan `scan_id`.
#[tauri::command]
pub async fn duplicate_candidates(
    state: State<'_, AppState>,
    scan_id: u64,
    filter: DuplicateFilter,
) -> Result<DuplicateCandidatesDto, String> {
    let tree = live_tree(&state, scan_id)?;
    let filter_for_work = filter.clone();
    let candidates =
        tauri::async_runtime::spawn_blocking(move || tree.duplicate_candidates(&filter_for_work))
            .await
            .map_err(|err| err.to_string())?;
    let cached = state
        .dupes_cache
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .as_ref()
        .is_some_and(|c| c.scan_id == scan_id && c.filter == filter);
    Ok(DuplicateCandidatesDto {
        groups: candidates.groups.len(),
        files: candidates.files,
        bytes: candidates.bytes,
        cached,
    })
}

/// Returns the cached duplicate result for `(scan_id, filter)`, pruned against the latest tree
/// so files moved to the trash disappear immediately without re-hashing.
#[tauri::command]
pub async fn get_cached_duplicates(
    state: State<'_, AppState>,
    scan_id: u64,
    filter: DuplicateFilter,
) -> Result<Option<DuplicateResultDto>, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let outcome = state
        .dupes_cache
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .as_ref()
        .filter(|c| c.scan_id == scan_id && c.filter == filter)
        .map(|c| c.outcome.clone());
    let Some(outcome) = outcome else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || build_duplicate_result(&tree, &outcome))
        .await
        .map(Some)
        .map_err(|err| err.to_string())
}

/// Starts a background duplicate search for `filter` on live scan `scan_id` and returns its
/// `job_id`. Cancels any previous duplicate search first.
#[tauri::command(async)]
pub fn start_duplicates(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    filter: DuplicateFilter,
) -> Result<u64, String> {
    let tree = live_tree(&state, scan_id)?;
    let token = CancelToken::new();
    let job_id = {
        let mut slot = state
            .dupes_job
            .lock()
            .map_err(|_| "internal error: state poisoned")?;
        if let Some(previous) = slot.token.replace(token.clone()) {
            previous.cancel();
        }
        slot.job_id += 1;
        slot.running = true;
        slot.job_id
    };
    tracing::info!("dupes job {job_id} started for scan {scan_id}");
    std::thread::spawn(move || run_duplicates(app, job_id, scan_id, tree, filter, token));
    Ok(job_id)
}

/// Body of the duplicate-hashing background thread.
fn run_duplicates(
    app: AppHandle,
    job_id: u64,
    scan_id: u64,
    tree: Arc<Tree>,
    filter: DuplicateFilter,
    token: CancelToken,
) {
    let progress_app = app.clone();
    let progress_token = token.clone();
    let progress = move |progress| {
        if !progress_token.is_cancelled() {
            let _ = progress_app.emit(
                "dupes://progress",
                DupesProgressEvent {
                    job_id,
                    scan_id,
                    progress,
                },
            );
        }
    };
    let outcome = catch_unwind(AssertUnwindSafe(|| {
        let candidates = tree.duplicate_candidates(&filter);
        let result = bf_scan::find_duplicates(
            &candidates,
            &|id| native_path_of(&tree, id),
            &HashOptions::default(),
            &progress,
            &token,
        );
        finish_duplicates(&app, job_id, scan_id, filter, &token, result);
    }));
    if outcome.is_err() {
        tracing::error!("dupes job {job_id} panicked");
        report_dupes_error(
            &app,
            job_id,
            scan_id,
            "internal error: duplicate search crashed".to_string(),
        );
    }
}

/// Stores the duplicate cache and emits `dupes://done` or `dupes://error` if `job_id` is still
/// current. Acquires locks in strict order: `tree` (released) before `dupes_job` -> `dupes_cache`.
fn finish_duplicates(
    app: &AppHandle,
    job_id: u64,
    scan_id: u64,
    filter: DuplicateFilter,
    token: &CancelToken,
    result: Result<DuplicateOutcome, ScanError>,
) {
    match result {
        Ok(outcome) if !token.is_cancelled() => {
            let state = app.state::<AppState>();
            let Ok(latest_tree) = live_tree(&state, scan_id) else {
                let mut slot = state
                    .dupes_job
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                if slot.job_id == job_id {
                    slot.running = false;
                }
                return;
            };
            let dto = build_duplicate_result(&latest_tree, &outcome);
            let mut slot = state
                .dupes_job
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if slot.job_id != job_id {
                return;
            }
            slot.running = false;
            *state
                .dupes_cache
                .write()
                .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(DupesCache {
                scan_id,
                filter,
                outcome,
            });
            let _ = app.emit(
                "dupes://done",
                DupesDoneEvent {
                    job_id,
                    scan_id,
                    result: dto,
                },
            );
        }
        Ok(_) | Err(ScanError::Cancelled) => {
            report_dupes_error(app, job_id, scan_id, "cancelled".to_string());
        }
        Err(err) => {
            tracing::warn!("dupes job {job_id} failed: {err}");
            report_dupes_error(app, job_id, scan_id, err.to_string());
        }
    }
}

/// Emits `dupes://error` if `job_id` is still the current duplicate search.
fn report_dupes_error(app: &AppHandle, job_id: u64, scan_id: u64, message: String) {
    let state = app.state::<AppState>();
    let mut slot = state
        .dupes_job
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if slot.job_id != job_id {
        return;
    }
    slot.running = false;
    let _ = app.emit(
        "dupes://error",
        DupesErrorEvent {
            job_id,
            scan_id,
            message,
        },
    );
}

/// Cancels the running duplicate search, if any.
#[tauri::command]
pub fn cancel_duplicates(state: State<'_, AppState>) -> Result<(), String> {
    let slot = state
        .dupes_job
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    if let Some(token) = slot.token.as_ref() {
        token.cancel();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use bf_core::{EntryRecord, NodeFlags, TreeBuilder};

    fn tiny_tree() -> Tree {
        let mut b = TreeBuilder::new(5, "C:");
        b.push(EntryRecord {
            key: 6,
            parent_key: 5,
            name: "a.txt".into(),
            flags: NodeFlags::empty(),
            size: 10,
            alloc: 4096,
            mtime: 0,
        });
        b.finish()
    }

    #[test]
    fn user_folders_keep_order_and_skip_missing_or_duplicate_paths() {
        let dir = tempfile::tempdir().unwrap();
        let desktop = dir.path().join("Desktop");
        let documents = dir.path().join("Documents");
        let file = dir.path().join("Downloads");
        std::fs::create_dir(&desktop).unwrap();
        std::fs::create_dir(&documents).unwrap();
        std::fs::write(&file, b"not a folder").unwrap();

        let found = existing_user_folders(vec![
            ("desktop", "Desktop", Some(desktop.clone())),
            ("downloads", "Downloads", Some(file)),
            ("documents", "Documents", Some(documents.clone())),
            ("extra", "Extra", Some(documents)),
            ("missing", "Missing", Some(dir.path().join("nope"))),
            ("none", "None", None),
        ]);
        let kinds: Vec<_> = found.iter().map(|folder| folder.kind).collect();
        assert_eq!(kinds, ["desktop", "documents"]);
        assert_eq!(found[0].path, desktop.to_string_lossy());
    }

    #[test]
    fn trash_target_refuses_root_and_removed_nodes() {
        let mut tree = tiny_tree();
        assert!(trash_target(&tree, 0).is_err());
        assert!(trash_target(&tree, 99).is_err());
        tree.remove_subtree(NodeId(1)).unwrap();
        assert!(trash_target(&tree, 1).is_err());
    }

    /// root -> dir -> { f1, sub -> f2 }, plus a root-level file.
    /// Ids: 1 dir, 2 f1, 3 sub, 4 f2, 5 top.bin.
    fn nested_tree() -> Tree {
        let rec = |key, parent_key, name: &str, size, dir: bool| EntryRecord {
            key,
            parent_key,
            name: name.into(),
            flags: if dir {
                NodeFlags::DIR
            } else {
                NodeFlags::empty()
            },
            size,
            alloc: size,
            mtime: 0,
        };
        let mut b = TreeBuilder::new(1, "C:");
        b.push(rec(2, 1, "dir", 0, true));
        b.push(rec(3, 2, "f1", 10, false));
        b.push(rec(4, 2, "sub", 0, true));
        b.push(rec(5, 4, "f2", 20, false));
        b.push(rec(6, 1, "top.bin", 100, false));
        b.finish()
    }

    #[test]
    fn discard_summary_folds_nested_items_and_drops_stale_ids() {
        let mut tree = nested_tree();
        tree.remove_subtree(NodeId(5)).unwrap();
        let summary = discard_summary_of(&tree, &[4, 3, 1, 5, 0, 999, 1]);
        assert_eq!(summary.count, 1);
        assert_eq!(summary.items[0].id, 1);
        assert_eq!(summary.items[0].name, "dir");
        assert!(summary.items[0].is_dir);
        assert_eq!(summary.bytes, 30);
        assert_eq!(summary.items[0].size, 30);
    }

    #[test]
    fn batch_results_add_up_only_the_moved_items() {
        let item = |id, bytes, files, dirs| MovedItem {
            id,
            bytes,
            files,
            dirs,
            parent: 0,
        };
        let failed = vec![FailedItem {
            id: 9,
            name: "x".into(),
            error: "locked".into(),
        }];
        let result = BatchTrashResult::new(vec![item(1, 30, 2, 2), item(5, 100, 1, 0)], failed);
        assert_eq!((result.bytes, result.files, result.dirs), (130, 3, 2));
        assert_eq!(result.failed.len(), 1);
    }

    #[test]
    fn removing_a_batch_skips_ids_that_are_already_gone() {
        let mut tree = nested_tree();
        let moved = remove_all(&mut tree, &[3, 5, 3, 999]);
        let ids: Vec<u32> = moved.iter().map(|m| m.id).collect();
        assert_eq!(ids, [3, 5]);
        assert_eq!(moved[0].parent, 1);
        assert_eq!((moved[0].bytes, moved[0].files, moved[0].dirs), (20, 1, 1));
        assert_eq!(tree.total(tree.root()).size, 10);
        assert!(remove_all(&mut tree, &[3, 5]).is_empty());
    }

    #[test]
    fn batch_plan_refuses_the_root_and_keeps_only_outermost_nodes() {
        let tree = nested_tree();
        let plan = plan_batch(&tree, &[0, 4, 3, 1, 5]);
        let ids: Vec<u32> = plan.iter().map(|p| p.id).collect();
        assert_eq!(ids, [1, 5]);
        assert_eq!(plan[0].name, "dir");
    }

    #[test]
    fn batches_over_the_limit_are_refused() {
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS]).is_ok());
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS + 1]).is_err());
    }

    #[test]
    #[cfg(windows)]
    fn drive_forms_become_volumes() {
        for arg in ["C:", "c:", "C:\\", "c:\\", "C", "c"] {
            assert!(
                matches!(parse_target(arg), Ok(ScanRoot::Volume('C'))),
                "{arg}"
            );
        }
    }

    #[test]
    fn existing_folder_becomes_absolute_folder() {
        match parse_target(std::env::temp_dir().to_str().unwrap()) {
            Ok(ScanRoot::Folder(p)) => assert!(p.is_absolute()),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn empty_or_missing_target_is_an_error() {
        assert!(parse_target("").is_err());
        assert!(parse_target("   ").is_err());
        assert!(parse_target(r"E:\no\such\folder\here").is_err());
    }

    #[test]
    fn a_file_is_not_a_scan_target() {
        let file = std::env::temp_dir().join(format!("bf-app-test-{}.txt", std::process::id()));
        std::fs::write(&file, b"x").unwrap();
        let err = parse_target(file.to_str().unwrap());
        std::fs::remove_file(&file).unwrap();
        assert!(err.unwrap_err().starts_with("not a folder"));
    }

    #[test]
    fn node_ids_are_range_checked() {
        let tree = tiny_tree();
        assert_eq!(node_id_checked(&tree, 0), Ok(NodeId(0)));
        assert_eq!(node_id_checked(&tree, 1), Ok(NodeId(1)));
        assert_eq!(
            node_id_checked(&tree, 999_999),
            Err("unknown node".to_string())
        );
        assert!(node_id_checked(&tree, u32::MAX).is_err());
    }

    #[test]
    fn header_is_optional_finite_and_bounded() {
        assert_eq!(validate_header(None), Ok(0.0));
        assert_eq!(validate_header(Some(16.0)), Ok(16.0));
        for bad in [-1.0, f32::NAN, f32::INFINITY, MAX_HEADER + 1.0] {
            assert!(validate_header(Some(bad)).is_err(), "{bad}");
        }
    }

    #[test]
    fn treemap_rects_carry_name_size_and_parent() {
        let tree = tiny_tree();
        let opts = TreemapOptions {
            width: 100.0,
            height: 100.0,
            ..Default::default()
        };
        let rects = treemap_rects(&tree, tree.treemap(tree.root(), &opts), None);
        assert_eq!(rects.len(), 2);
        assert_eq!((rects[0].parent, rects[0].size), (None, 10));
        assert_eq!(rects[1].parent, Some(0));
        assert_eq!(rects[1].name, "a.txt");
        assert_eq!(rects[1].size, 10);
        assert!(!rects[1].is_dir);
        assert_eq!(rects[0].category, None);
        assert_eq!(rects[1].category, Some(bf_core::FileCategory::Other));
    }

    #[test]
    fn treemap_rects_carry_the_comparison_result_only_when_given() {
        let tree = tiny_tree();
        let opts = TreemapOptions {
            width: 100.0,
            height: 100.0,
            ..Default::default()
        };
        let empty = TreeBuilder::new(5, "C:").finish();
        let d = bf_core::diff(&empty, &tree, false);
        let rects = treemap_rects(&tree, tree.treemap(tree.root(), &opts), Some(&d));
        assert_eq!(
            rects[1].diff.as_ref().map(|x| x.status),
            Some(crate::dto::DiffKind::Added)
        );
        let plain = treemap_rects(&tree, tree.treemap(tree.root(), &opts), None);
        assert!(plain.iter().all(|r| r.diff.is_none()));
    }

    #[test]
    fn sunburst_arcs_carry_names_sizes_and_the_other_arc_remainder() {
        let mut b = TreeBuilder::new(5, "C:");
        for (key, name, size) in [(6, "big.bin", 100_000u64), (7, "t1", 3), (8, "t2", 4)] {
            b.push(EntryRecord {
                key,
                parent_key: 5,
                name: name.into(),
                flags: NodeFlags::empty(),
                size,
                alloc: size,
                mtime: 0,
            });
        }
        let tree = b.finish();
        let opts = SunburstOptions {
            min_angle: 0.0,
            ..Default::default()
        };
        let arcs = sunburst_arcs(&tree, tree.sunburst(tree.root(), &opts), None);
        assert_eq!(arcs.len(), 3);
        assert_eq!((arcs[0].name.as_str(), arcs[0].size), ("big.bin", 100_000));
        assert!(arcs.iter().all(|a| a.diff.is_none() && a.depth == 1));

        let opts = SunburstOptions {
            min_angle: 0.0003,
            ..Default::default()
        };
        let merged = sunburst_arcs(&tree, tree.sunburst(tree.root(), &opts), None);
        let other = merged.iter().find(|a| a.id == OTHER_ARC_ID).unwrap();
        assert_eq!((other.name.as_str(), other.size, other.parent), ("", 7, 0));
        assert_eq!(other.category, None);
    }

    #[test]
    fn native_actions_are_bound_to_the_scan_and_existing_paths() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("a file.txt");
        std::fs::write(&file, b"x").unwrap();
        let mut builder = TreeBuilder::new(0, folder.path().to_str().unwrap());
        for (key, parent_key, name) in [(1, 0, "a file.txt"), (2, 999, "orphan.txt")] {
            builder.push(EntryRecord {
                key,
                parent_key,
                name: name.to_string(),
                flags: NodeFlags::empty(),
                size: 1,
                alloc: 1,
                mtime: 0,
            });
        }
        let tree = Arc::new(builder.finish());
        let id = tree
            .children_ids(tree.root())
            .find(|&id| tree.name(id) == "a file.txt")
            .unwrap();
        let synthetic = tree
            .children_ids(tree.root())
            .find(|&id| tree.flags(id).contains(NodeFlags::SYNTHETIC))
            .unwrap();
        let state = AppState::default();
        *state.tree.write().unwrap() = Some(CompletedScan {
            id: 7,
            tree,
            target: String::new(),
            source: Source::Live,
        });
        assert_eq!(existing_node_path(&state, 7, id.0), Ok(file.clone()));
        assert!(existing_node_path(&state, 6, id.0).is_err());
        assert!(existing_node_path(&state, 7, synthetic.0).is_err());
        std::fs::remove_file(&file).unwrap();
        assert!(
            existing_node_path(&state, 7, id.0)
                .unwrap_err()
                .contains("no longer exists")
        );
    }

    #[test]
    fn canvas_must_be_finite_and_positive() {
        assert!(validate_canvas(800.0, 600.0).is_ok());
        for (w, h) in [
            (0.0, 10.0),
            (10.0, 0.0),
            (-1.0, 10.0),
            (f32::NAN, 10.0),
            (10.0, f32::INFINITY),
        ] {
            assert!(validate_canvas(w, h).is_err(), "{w} x {h}");
        }
    }

    #[test]
    fn snapshot_names_are_safe_and_stamped() {
        assert_eq!(
            default_snapshot_name("C:", 1_700_000_000_000),
            "byteforest-C-20231114-2213.bfsnap"
        );
        assert_eq!(
            default_snapshot_name(r"C:\Users\a b/..\x", 0),
            "byteforest-C-Users-a-b-x-19700101-0000.bfsnap"
        );
        assert_eq!(
            default_snapshot_name("///", 0),
            "byteforest-scan-19700101-0000.bfsnap"
        );
        let long = default_snapshot_name(&"x".repeat(500), 0);
        assert!(long.len() < 80, "{long}");
    }

    #[test]
    fn report_names_are_safe_and_stamped() {
        assert_eq!(
            default_report_name("my docs", 1_700_000_000_000),
            "byteforest-my-docs-20231114-2213.csv"
        );
        assert_eq!(
            default_report_name("..", 0),
            "byteforest-scan-19700101-0000.csv"
        );
    }

    #[test]
    fn exclusions_are_cut_from_tree_and_stats() {
        let mut tree = tiny_tree();
        let mut stats = ScanStats {
            files: 1,
            dirs: 0,
            bytes: 10,
            elapsed_ms: 0,
            method: bf_scan::ScanMethod::Walk,
            fallback_reason: None,
            skipped_records: 0,
            errors: 0,
        };
        let none = exclude_from_scan(&mut tree, &mut stats, "C:", &[]);
        assert!(none.is_none());
        let pattern = if case_insensitive_names() {
            "*.TXT"
        } else {
            "*.txt"
        };
        let cut = exclude_from_scan(&mut tree, &mut stats, "C:", &[pattern.to_string()]);
        assert_eq!(
            cut,
            Some(ExcludedInfo {
                items: 1,
                bytes: 10
            })
        );
        assert_eq!((stats.files, stats.bytes), (0, 0));
        assert_eq!(tree.total(tree.root()).size, 0);
    }

    #[test]
    fn report_file_is_written_as_csv_or_json_without_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        let tree = tiny_tree();
        let csv = dir.path().join("r.csv");
        write_report_file(&tree, tree.root(), &csv).unwrap();
        let text = std::fs::read_to_string(&csv).unwrap();
        assert!(text.starts_with('\u{FEFF}'));
        assert!(text.contains("a.txt"));
        let json = dir.path().join("r.JSON");
        write_report_file(&tree, tree.root(), &json).unwrap();
        let v: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&json).unwrap()).unwrap();
        assert_eq!(v["rows"][1]["name"], "a.txt");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn snapshot_file_round_trips_and_leaves_no_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.bfsnap");
        let before = tiny_tree();
        write_snapshot_file(&before, "C:", 5, &path).unwrap();
        assert!(!dir.path().join("t.bfsnap.tmp").exists());

        let mut b = TreeBuilder::new(5, "C:");
        for (key, name, size) in [(6, "a.txt", 10), (7, "b.txt", 90)] {
            b.push(EntryRecord {
                key,
                parent_key: 5,
                name: name.into(),
                flags: NodeFlags::empty(),
                size,
                alloc: size,
                mtime: 0,
            });
        }
        let now = b.finish();
        let loaded = load_baseline(&path, &now).unwrap();
        assert_eq!((loaded.label.as_str(), loaded.created_unix_ms), ("C:", 5));
        let summary = loaded.diff.summary();
        assert_eq!(summary.total_delta, 90);
        assert_eq!(summary.added.count, 1);
        let added = now
            .children_ids(now.root())
            .find(|&id| now.name(id) == "b.txt")
            .unwrap();
        let dto = crate::dto::diff_dto(&loaded.diff, &now, added).unwrap();
        assert_eq!(dto.status, crate::dto::DiffKind::Added);
        assert_eq!(dto.delta, 90);
        let unchanged = now
            .children_ids(now.root())
            .find(|&id| now.name(id) == "a.txt")
            .unwrap();
        assert!(crate::dto::diff_dto(&loaded.diff, &now, unchanged).is_none());
    }

    #[test]
    fn corrupt_snapshot_file_is_an_error_not_a_panic() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("bad.bfsnap");
        std::fs::write(&path, b"BFSNAP garbage").unwrap();
        let err = load_baseline(&path, &tiny_tree()).err().unwrap();
        assert!(err.starts_with("Cannot read the snapshot"), "{err}");
        assert!(load_baseline(&dir.path().join("missing"), &tiny_tree()).is_err());
    }

    #[test]
    fn baseline_is_only_visible_for_its_own_scan() {
        let state = AppState::default();
        let base = Arc::new(tiny_tree());
        let diff = Arc::new(bf_core::diff(&base, &base, false));
        *state.baseline.write().unwrap() = Some(Baseline {
            scan_id: 3,
            base,
            diff,
        });
        assert!(baseline_diff(&state, 3).is_some());
        assert!(baseline_diff(&state, 4).is_none());
        drop_baseline(&state);
        assert!(baseline_diff(&state, 3).is_none());
    }

    #[test]
    fn build_duplicate_result_prunes_removed_nodes_and_recalculates_totals() {
        let mut b = TreeBuilder::new(1, "C:");
        for (key, name, size, mtime) in [
            (2, "a1.mp4", 1000, 100),
            (3, "a2.mp4", 1000, 200),
            (4, "a3.mp4", 1000, 300),
            (5, "b1.zip", 500, 400),
            (6, "b2.zip", 500, 500),
        ] {
            b.push(EntryRecord {
                key,
                parent_key: 1,
                name: name.into(),
                flags: NodeFlags::empty(),
                size,
                alloc: size,
                mtime,
            });
        }
        let mut tree = b.finish();
        let id_of = |name: &str| {
            tree.children_ids(tree.root())
                .find(|&id| tree.name(id) == name)
                .unwrap()
        };
        let a1 = id_of("a1.mp4");
        let a2 = id_of("a2.mp4");
        let a3 = id_of("a3.mp4");
        let b1 = id_of("b1.zip");
        let b2 = id_of("b2.zip");

        let outcome = DuplicateOutcome {
            groups: vec![
                bf_core::DuplicateGroup {
                    size: 1000,
                    hash: [0xab; 32],
                    ids: vec![a1, a2, a3],
                },
                bf_core::DuplicateGroup {
                    size: 500,
                    hash: [0x01; 32],
                    ids: vec![b1, b2],
                },
            ],
            skipped: 2,
            bytes_read: 4000,
        };

        let initial = build_duplicate_result(&tree, &outcome);
        assert_eq!(initial.total_groups, 2);
        assert_eq!(initial.total_files, 5);
        assert_eq!(initial.reclaimable_bytes, 2500);
        assert_eq!(initial.skipped, 2);
        assert_eq!(initial.bytes_read, 4000);
        assert_eq!(initial.groups[0].hash, "ab".repeat(32));
        assert_eq!(initial.groups[0].reclaimable, 2000);
        assert_eq!(
            initial.groups[0].copies[0].category,
            bf_core::FileCategory::Video
        );
        assert_eq!(initial.groups[1].hash, "01".repeat(32));
        assert_eq!(
            initial.groups[1].copies[0].category,
            bf_core::FileCategory::Archive
        );

        // Removing one copy from group A leaves 2 copies (reclaimable drops from 2000 to 1000).
        // Removing one copy from group B drops group B completely (< 2 copies remaining).
        tree.remove_subtree(a2).unwrap();
        tree.remove_subtree(b1).unwrap();

        let pruned = build_duplicate_result(&tree, &outcome);
        assert_eq!(pruned.total_groups, 1);
        assert_eq!(pruned.total_files, 2);
        assert_eq!(pruned.reclaimable_bytes, 1000);
        assert_eq!(pruned.groups.len(), 1);
        assert_eq!(pruned.groups[0].reclaimable, 1000);
        let copy_ids: Vec<u32> = pruned.groups[0].copies.iter().map(|c| c.id).collect();
        assert_eq!(copy_ids, [a1.0, a3.0]);
    }

    #[test]
    fn live_tree_rejects_snapshot_sources_with_read_only_error() {
        let state = AppState::default();
        *state.tree.write().unwrap() = Some(CompletedScan {
            id: 5,
            tree: Arc::new(tiny_tree()),
            target: "C:".into(),
            source: Source::Snapshot {
                created_unix_ms: 123,
            },
        });
        assert_eq!(
            live_tree(&state, 5).err().as_deref(),
            Some(SNAPSHOT_READ_ONLY)
        );
        assert_eq!(
            live_tree(&state, 4).err().as_deref(),
            Some("scan results have changed")
        );

        *state.tree.write().unwrap() = Some(CompletedScan {
            id: 5,
            tree: Arc::new(tiny_tree()),
            target: "C:".into(),
            source: Source::Live,
        });
        assert!(live_tree(&state, 5).is_ok());
    }

    #[test]
    fn drop_dupes_cancels_running_job_and_clears_cache() {
        let state = AppState::default();
        let token = CancelToken::new();
        {
            let mut slot = state.dupes_job.lock().unwrap();
            slot.job_id = 2;
            slot.running = true;
            slot.token = Some(token.clone());
        }
        *state.dupes_cache.write().unwrap() = Some(DupesCache {
            scan_id: 1,
            filter: DuplicateFilter::default(),
            outcome: DuplicateOutcome::default(),
        });

        drop_dupes(&state);
        assert!(token.is_cancelled());
        let slot = state.dupes_job.lock().unwrap();
        assert!(!slot.running);
        assert!(slot.token.is_none());
        assert_eq!(slot.job_id, 3);
        assert!(state.dupes_cache.read().unwrap().is_none());
    }

    #[test]
    fn verify_trash_target_accepts_regular_descendant_and_refuses_redirected_parent() {
        let root_dir = tempfile::tempdir().unwrap();
        let outside_dir = tempfile::tempdir().unwrap();
        let sub = root_dir.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let victim = sub.join("file.txt");
        std::fs::write(&victim, b"real").unwrap();
        std::fs::write(outside_dir.path().join("file.txt"), b"outside").unwrap();

        let mut b = TreeBuilder::new(1, root_dir.path().to_str().unwrap());
        b.push(EntryRecord {
            key: 2,
            parent_key: 1,
            name: "sub".into(),
            flags: NodeFlags::DIR,
            size: 0,
            alloc: 0,
            mtime: 0,
        });
        b.push(EntryRecord {
            key: 3,
            parent_key: 2,
            name: "file.txt".into(),
            flags: NodeFlags::empty(),
            size: 4,
            alloc: 4,
            mtime: 0,
        });
        let tree = b.finish();
        let file_id = (0..tree.len() as u32)
            .find(|&i| tree.name(NodeId(i)) == "file.txt")
            .unwrap();
        let target = trash_plan(&tree, file_id).unwrap();

        // Normal nested file passes verification.
        assert!(verify_trash_target(&target).is_ok());

        // Replace `sub` with a junction (Windows) or symlink (Unix) pointing outside the scan root.
        std::fs::remove_dir_all(&sub).unwrap();
        #[cfg(windows)]
        {
            let status = std::process::Command::new("cmd")
                .args([
                    "/C",
                    "mklink",
                    "/J",
                    sub.to_str().unwrap(),
                    outside_dir.path().to_str().unwrap(),
                ])
                .status()
                .expect("cmd mklink /J");
            assert!(status.success(), "mklink /J failed");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside_dir.path(), &sub).unwrap();
        }

        let err = verify_trash_target(&target).unwrap_err();
        assert!(
            err.contains("symbolic link"),
            "expected symlink/junction refusal, got: {err}"
        );
        // Clean up the junction/symlink before tempdir drops.
        #[cfg(windows)]
        let _ = std::fs::remove_dir(&sub);
        #[cfg(unix)]
        let _ = std::fs::remove_file(&sub);
        assert!(outside_dir.path().join("file.txt").exists());
    }

    #[test]
    fn snapshot_and_report_writes_do_not_clobber_predictable_tmp_file() {
        let dir = tempfile::tempdir().unwrap();
        let tree = tiny_tree();

        let snap = dir.path().join("out.bfsnap");
        let snap_bait = dir.path().join("out.bfsnap.tmp");
        std::fs::write(&snap_bait, b"keep snap bait").unwrap();
        write_snapshot_file(&tree, "C:", 5, &snap).unwrap();
        assert_eq!(std::fs::read(&snap_bait).unwrap(), b"keep snap bait");

        let csv = dir.path().join("out.csv");
        let csv_bait = dir.path().join("out.csv.tmp");
        std::fs::write(&csv_bait, b"keep csv bait").unwrap();
        write_report_file(&tree, tree.root(), &csv).unwrap();
        assert_eq!(std::fs::read(&csv_bait).unwrap(), b"keep csv bait");
    }

    #[test]
    fn read_snapshot_file_rejects_directories() {
        let dir = tempfile::tempdir().unwrap();
        let err = read_snapshot_file(dir.path()).unwrap_err();
        assert!(
            err.contains("not a regular file") || err.contains("Cannot open"),
            "{err}"
        );
    }
}
