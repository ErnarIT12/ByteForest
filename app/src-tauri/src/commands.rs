//! IPC commands called by the front end, plus the pure helpers they rely on.
//!
//! A command that is neither an `async fn` nor marked `(async)` runs on the main thread, and
//! the window stands still until it returns. Only commands that touch no disk and wait for no
//! lock of a large result may do that.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use bf_core::{
    DirAgg, ExclusionSet, MAX_SUNBURST_DEPTH, NodeId, OTHER_ARC_ID, Protection, Rect,
    ReportOptions, Snapshot, SnapshotDiff, SnapshotHeader, SnapshotLimits, SortKey, SunburstArc,
    SunburstOptions, Tree, TreemapOptions, diff, read_snapshot_total, read_snapshot_with_limits,
    write_csv, write_snapshot,
};
use bf_scan::{CancelToken, ScanError, ScanRoot, ScanStats, VolumeSummary, native_path_of};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::autosnap::{self, FinishedScan};
use crate::dialogs::file_dialog;
use crate::dto::{
    BaselineInfo, ChangesDto, ExcludedInfo, NodeViewDto, ScanDone, ScanErrorEvent,
    ScanProgressEvent, SunburstArcDto, TreemapRect, Unseen, diff_dto,
};
use crate::duplicates::{drop_dupes, stop_search};
#[cfg(windows)]
use crate::elevation::{self, ElevateError};
use crate::settings::{self as store, LoadedSettings, Settings};
use crate::state::{AppState, Baseline, CompletedScan, Source};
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
                modified: last_change(tree, id, r.is_dir),
                diff: diff.and_then(|d| diff_dto(d, tree, id)),
            }
        })
        .collect()
}

/// When a file on the map was last changed. A folder has no age of its own: its date tells when
/// something was put into it.
fn last_change(tree: &Tree, id: NodeId, is_dir: bool) -> i64 {
    if is_dir { 0 } else { tree.mtime(id) }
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
                    modified: 0,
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
                modified: last_change(tree, id, a.is_dir),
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

/// The comparison for scan `scan_id` with the tree of the snapshot, if one is active. Takes
/// only the `baseline` lock.
fn baseline(state: &AppState, scan_id: u64) -> Option<(Arc<Tree>, Arc<SnapshotDiff>)> {
    let guard = state
        .baseline
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    guard
        .as_ref()
        .filter(|b| b.scan_id == scan_id)
        .map(|b| (Arc::clone(&b.base), Arc::clone(&b.diff)))
}

/// Like [`baseline`], without the tree.
fn baseline_diff(state: &AppState, scan_id: u64) -> Option<Arc<SnapshotDiff>> {
    baseline(state, scan_id).map(|(_, diff)| diff)
}

/// Drops any comparison. Callers hold at most the `scan` and `tree` locks.
pub(crate) fn drop_baseline(state: &AppState) {
    *state
        .baseline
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

/// Where the scan root leads before the scan starts; a later move to the trash is refused when
/// it leads elsewhere by then.
fn real_root(root: &ScanRoot) -> Option<PathBuf> {
    match root {
        #[cfg(windows)]
        ScanRoot::Volume(letter) => std::fs::canonicalize(format!("{letter}:\\")).ok(),
        ScanRoot::Folder(path) => std::fs::canonicalize(path).ok(),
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
#[tauri::command(async)]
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

/// Current user settings. Fails when the file is there but cannot be read.
#[tauri::command(async)]
pub fn get_settings() -> Result<LoadedSettings, String> {
    store::load_default_path().map_err(|e| e.to_string())
}

/// Saves user settings. Fails when the file that is there cannot be read.
#[tauri::command(async)]
pub fn set_settings(settings: Settings) -> Result<(), String> {
    store::save_default_path(&settings.sanitized()).map_err(|e| e.to_string())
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
    // Without them the scan would show what the user wants left out.
    let settings = store::load_default_path()
        .map_err(|e| {
            format!("Your settings, and with them the folders to leave out, cannot be read: {e}")
        })?
        .settings;
    let token = CancelToken::new();
    let scan_id = begin_scan(&state, &token)?;
    tracing::info!("scan {scan_id} started: {root:?}");
    std::thread::spawn(move || run_scan(app, scan_id, root, token, settings));
    Ok(scan_id)
}

/// Makes a new scan the current one and returns its id. The shown result stays usable, with
/// its comparison and its duplicates, until the new one takes its place.
fn begin_scan(state: &AppState, token: &CancelToken) -> Result<u64, String> {
    let mut slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    if let Some(previous) = slot.token.replace(token.clone()) {
        previous.cancel();
    }
    slot.id += 1;
    slot.running = true;
    // The disk belongs to the scan now.
    stop_search(state);
    Ok(slot.id)
}

/// Body of the scan thread: scans, stores the tree and reports the outcome. `settings` are
/// those the scan started with.
fn run_scan(app: AppHandle, scan_id: u64, root: ScanRoot, token: CancelToken, settings: Settings) {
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
        let real_root = real_root(&root);
        let expected = autosnap::items_of_last_scan(&app, &label);
        let result = bf_scan::scan_auto(&root, expected, &progress, &token);
        // What changed during the scan counts too.
        let settings = match store::load_default_path() {
            Ok(now) if !now.damaged => now.settings,
            _ => settings,
        };
        finish_scan(&app, scan_id, &token, label, real_root, &settings, result)
    }));
    if outcome.is_err() {
        tracing::error!("scan {scan_id} panicked");
        report(&app, scan_id, |_| {
            Err("internal error: scan crashed".to_string())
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
    real_root: Option<PathBuf>,
    settings: &Settings,
    result: Result<(Tree, bf_scan::ScanStats), ScanError>,
) {
    match result {
        Ok((mut tree, mut stats)) if !token.is_cancelled() => {
            let seen = stats.files.saturating_add(stats.dirs);
            let excluded = exclude_from_scan(&mut tree, &mut stats, &label, &settings.exclusions);
            let tree = Arc::new(tree);
            let finished_unix_ms = unix_ms_now();
            let to_save = FinishedScan {
                tree: Arc::clone(&tree),
                target: label.clone(),
                finished_unix_ms,
                seen,
                method: stats.method,
            };
            let mut stored = false;
            let root = tree.view(tree.root());
            tracing::info!(
                "scan {scan_id} done: {} files, {} dirs",
                stats.files,
                stats.dirs
            );
            report(app, scan_id, |state| {
                let scan = CompletedScan {
                    id: scan_id,
                    tree,
                    target: label,
                    source: Source::Live,
                    taken_unix_ms: finished_unix_ms,
                    real_root,
                };
                show_scan(state, token, scan)?;
                stored = true;
                Ok(ScanDone {
                    scan_id,
                    finished_unix_ms,
                    stats,
                    root,
                    excluded,
                })
            });
            // A superseded or cancelled scan stores nothing and is not saved either.
            if stored && settings.auto_snapshot_keep > 0 {
                let keep = usize::from(settings.auto_snapshot_keep);
                autosnap::spawn_auto_save(app.clone(), to_save, keep);
            }
        }
        Ok(_) | Err(ScanError::Cancelled) => {
            report(app, scan_id, |_| Err(SCAN_CANCELLED.to_string()));
        }
        Err(e) => {
            tracing::warn!("scan {scan_id} failed: {e}");
            report(app, scan_id, |_| Err(e.to_string()));
        }
    }
}

/// The end of a scan that someone stopped.
const SCAN_CANCELLED: &str = "cancelled";

/// Puts a finished scan on screen, unless it was cancelled in the meantime. That happens under
/// the scan lock, which the caller holds.
fn show_scan(state: &AppState, token: &CancelToken, scan: CompletedScan) -> Result<(), String> {
    if token.is_cancelled() {
        return Err(SCAN_CANCELLED.to_string());
    }
    replace_result(state, scan)
}

/// Puts `result` on screen. The comparison and the duplicates of the previous one leave with
/// it. The caller holds the scan lock.
pub(crate) fn replace_result(state: &AppState, result: CompletedScan) -> Result<(), String> {
    *state
        .tree
        .write()
        .map_err(|_| "internal error: state poisoned")? = Some(result);
    drop_baseline(state);
    drop_dupes(state);
    Ok(())
}

/// Runs `end` and emits what it returns while holding the scan lock, so a newer `start_scan`
/// cannot interleave. Does nothing if `scan_id` is no longer the current scan.
fn report(app: &AppHandle, scan_id: u64, end: impl FnOnce(&AppState) -> Result<ScanDone, String>) {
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
    let _ = match end(&state) {
        Ok(done) => app.emit("scan://done", done),
        Err(message) => app.emit("scan://error", ScanErrorEvent { scan_id, message }),
    };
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
#[tauri::command(async)]
pub fn get_node(state: State<'_, AppState>, node: u32) -> Result<NodeViewDto, String> {
    let (scan_id, tree) = current_scan(&state, None)?;
    let id = node_id_checked(&tree, node)?;
    let diff = baseline_diff(&state, scan_id);
    Ok(NodeViewDto::new(tree.view(id), diff.as_deref(), &tree))
}

/// Full path of a node.
#[tauri::command(async)]
pub fn get_path(state: State<'_, AppState>, node: u32) -> Result<String, String> {
    let tree = current_tree(&state, None)?;
    let id = node_id_checked(&tree, node)?;
    Ok(display_path(&tree, id))
}

/// Walks toward the root without recursion, even for extremely deep trees.
pub(crate) fn lineage(tree: &Tree, id: NodeId) -> impl Iterator<Item = NodeId> + '_ {
    std::iter::successors(Some(id), |&item| tree.parent(item))
}

pub(crate) fn display_path(tree: &Tree, id: NodeId) -> String {
    tree.path_of(id, std::path::MAIN_SEPARATOR)
}

pub(crate) fn native_path(tree: &Tree, id: NodeId) -> Result<PathBuf, String> {
    native_path_of(tree, id).ok_or_else(|| "This entry has no usable filesystem path.".to_owned())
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
    /// Set when the item must stay on the disk.
    protected: Option<Protection>,
    #[serde(flatten)]
    unseen: Unseen,
}

#[tauri::command(async)]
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
        protected: path.as_deref().ok().and_then(crate::places::protection_of),
        unseen: Unseen::of(&tree, id),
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

        let tree = live_tree(&state, scan_id)?;
        let path = native_path(&tree, node_id_checked(&tree, node)?)?;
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

/// Runs `f` on the tree of the shown result `scan_id` while holding the scan lock. Refused
/// while a scan runs, and for a result loaded from a snapshot: its paths may not match the
/// disk, so nothing may be changed there through it.
pub(crate) fn with_live_scan<T>(
    state: &AppState,
    scan_id: u64,
    f: impl FnOnce(&Tree) -> Result<T, String>,
) -> Result<T, String> {
    let slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    slot.refuse_while_running()?;
    if current_source(state)? != Source::Live {
        return Err(SNAPSHOT_READ_ONLY.to_owned());
    }
    let tree = current_tree(state, Some(scan_id))?;
    let result = f(&tree);
    drop(slot);
    result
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
pub(crate) fn read_snapshot_file(path: &Path) -> Result<Snapshot, String> {
    let (file, limits) = open_snapshot_file(path)?;
    read_snapshot_with_limits(file, limits).map_err(|e| format!("Cannot read the snapshot: {e}"))
}

/// What the scan in a snapshot file came to. Checks the file like [`read_snapshot_file`].
pub(crate) fn read_snapshot_file_total(path: &Path) -> Result<(SnapshotHeader, DirAgg), String> {
    let (file, limits) = open_snapshot_file(path)?;
    read_snapshot_total(file, limits).map_err(|e| format!("Cannot read the snapshot: {e}"))
}

fn open_snapshot_file(path: &Path) -> Result<(impl std::io::Read, SnapshotLimits), String> {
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
    Ok((
        file.take(len.saturating_add(1)),
        SnapshotLimits::for_compressed_len(len),
    ))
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
        let mut dialog = file_dialog(&dialog_app)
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
        let mut dialog = file_dialog(&dialog_app)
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
    let tree = current_tree(&state, Some(scan_id))?;

    let dialog_app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        file_dialog(&dialog_app)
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
    // Lock order: tree, baseline. The diff is only valid for the exact tree it was computed
    // from.
    let current = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    let unchanged = current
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
#[tauri::command(async)]
pub fn clear_baseline(state: State<'_, AppState>) {
    drop_baseline(&state);
}

/// What grew, shrank, is new or is gone since the snapshot, biggest change first (`limit` is
/// clamped to 1..=200).
#[tauri::command]
pub async fn top_changes(
    state: State<'_, AppState>,
    scan_id: u64,
    limit: u32,
) -> Result<ChangesDto, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let (base, diff) = baseline(&state, scan_id).ok_or("Not comparing with a snapshot.")?;
    let limit = limit.clamp(1, MAX_CHANGES) as usize;
    tauri::async_runtime::spawn_blocking(move || ChangesDto::new(&diff, &base, &tree, limit))
        .await
        .map_err(|err| err.to_string())
}

/// Returns the live scan tree for `scan_id`, refusing snapshot sources.
pub(crate) fn live_tree(state: &AppState, scan_id: u64) -> Result<Arc<Tree>, String> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{DupesCache, SCAN_RUNNING};
    use bf_core::{DuplicateFilter, EntryRecord, NodeFlags, TreeBuilder};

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
    fn files_on_the_map_carry_their_last_change_and_folders_none() {
        let mut b = TreeBuilder::new(5, "C:");
        for (key, parent_key, name, flags, size, mtime) in [
            (6, 5, "folder", NodeFlags::DIR, 0, 300),
            (7, 6, "old.bin", NodeFlags::empty(), 100_000, 200),
            (8, 6, "undated.bin", NodeFlags::empty(), 90_000, 0),
            (9, 6, "tiny", NodeFlags::empty(), 1, 100),
            (10, 6, "tiny too", NodeFlags::empty(), 1, 100),
        ] {
            b.push(EntryRecord {
                key,
                parent_key,
                name: name.into(),
                flags,
                size,
                alloc: size,
                mtime,
            });
        }
        let tree = b.finish();
        let opts = TreemapOptions {
            width: 100.0,
            height: 100.0,
            ..Default::default()
        };
        let rects = treemap_rects(&tree, tree.treemap(tree.root(), &opts), None);
        let dates: Vec<_> = rects
            .iter()
            .map(|r| (r.name.as_str(), r.modified))
            .collect();
        let expected = [
            ("C:", 0),
            ("folder", 0),
            ("old.bin", 200),
            ("undated.bin", 0),
        ];
        assert_eq!(dates, expected);

        let opts = SunburstOptions {
            // More than one of the tiny files takes, less than both.
            min_angle: 4e-5,
            ..Default::default()
        };
        let arcs = sunburst_arcs(&tree, tree.sunburst(tree.root(), &opts), None);
        let dates: Vec<_> = arcs.iter().map(|a| (a.name.as_str(), a.modified)).collect();
        // The last one stands for the tiny files.
        let expected = [("folder", 0), ("old.bin", 200), ("undated.bin", 0), ("", 0)];
        assert_eq!(dates, expected);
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
            taken_unix_ms: 0,
            real_root: None,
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
    fn the_list_of_changes_names_what_is_gone_and_leads_to_its_folder() {
        let tree = |files: &[(&str, u64)]| {
            let mut b = TreeBuilder::new(5, "C:");
            for (key, (name, size)) in (6..).zip(files) {
                b.push(EntryRecord {
                    key,
                    parent_key: 5,
                    name: (*name).into(),
                    flags: NodeFlags::empty(),
                    size: *size,
                    alloc: *size,
                    mtime: 0,
                });
            }
            b.finish()
        };
        let (base, now) = (
            tree(&[("kept.txt", 10), ("old.iso", 90)]),
            tree(&[("kept.txt", 10), ("new.txt", 40)]),
        );
        let list = ChangesDto::new(&diff(&base, &now, true), &base, &now, 200);
        assert_eq!((list.added.bytes, list.added.count), (40, 1));
        assert_eq!((list.removed.bytes, list.removed.count), (90, 1));
        let gone = &list.changes[0];
        assert_eq!((gone.id, gone.name.as_str()), (now.root().0, "old.iso"));
        assert_eq!(gone.path, format!("C:{}old.iso", std::path::MAIN_SEPARATOR));
        assert_eq!(
            serde_json::to_value(gone).unwrap()["status"],
            serde_json::json!("removed")
        );
        assert_eq!((gone.base, gone.current, gone.delta), (Some(90), 0, -90));
        assert_eq!(list.changes[1].name, "new.txt");
        assert_eq!(list.changes.len(), 2);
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

    /// The app showing a live result `id`, compared with a snapshot and checked for duplicates.
    fn showing(id: u64) -> AppState {
        let state = AppState::default();
        let tree = Arc::new(tiny_tree());
        let diff = Arc::new(bf_core::diff(&tree, &tree, false));
        state.scan.lock().unwrap().id = id;
        *state.baseline.write().unwrap() = Some(Baseline {
            scan_id: id,
            base: Arc::clone(&tree),
            diff,
        });
        *state.dupes_cache.write().unwrap() = Some(DupesCache {
            scan_id: id,
            filter: DuplicateFilter::default(),
            outcome: Arc::default(),
        });
        *state.tree.write().unwrap() = Some(CompletedScan {
            id,
            tree,
            target: "C:".into(),
            source: Source::Live,
            taken_unix_ms: 0,
            real_root: None,
        });
        state
    }

    #[test]
    fn a_shown_result_can_be_changed_again_once_an_interrupted_scan_is_over() {
        let state = showing(1);
        assert!(with_live_scan(&state, 1, |_| Ok(())).is_ok());

        let scan = begin_scan(&state, &CancelToken::new()).unwrap();
        assert_eq!(scan, 2);
        let refused = with_live_scan(&state, 1, |_| Ok(())).unwrap_err();
        assert_eq!(refused, SCAN_RUNNING);

        // Cancelled or failed: nothing took the place of the shown result.
        state.scan.lock().unwrap().running = false;
        assert!(with_live_scan(&state, 1, |_| Ok(())).is_ok());
        assert!(with_live_scan(&state, scan, |_| Ok(())).is_err());
    }

    #[test]
    fn a_scan_that_starts_leaves_what_is_known_about_the_shown_result() {
        let state = showing(1);
        let search = CancelToken::new();
        state.dupes_job.lock().unwrap().token = Some(search.clone());

        begin_scan(&state, &CancelToken::new()).unwrap();
        assert!(baseline_diff(&state, 1).is_some());
        assert!(state.dupes_cache.read().unwrap().is_some());
        // The disk belongs to the scan now.
        assert!(search.is_cancelled());
    }

    #[test]
    fn a_scan_cancelled_at_the_last_moment_replaces_nothing() {
        let state = showing(1);
        let token = CancelToken::new();
        let scan = begin_scan(&state, &token).unwrap();
        let finished = || CompletedScan {
            id: scan,
            tree: Arc::new(tiny_tree()),
            target: "D:".into(),
            source: Source::Live,
            taken_unix_ms: 0,
            real_root: None,
        };
        let shown = || state.tree.read().unwrap().as_ref().unwrap().id;
        token.cancel();
        assert_eq!(
            show_scan(&state, &token, finished()).unwrap_err(),
            SCAN_CANCELLED
        );
        assert_eq!(shown(), 1);
        assert!(baseline_diff(&state, 1).is_some());

        assert!(show_scan(&state, &CancelToken::new(), finished()).is_ok());
        assert_eq!(shown(), scan);
        // What was known about the previous result left with it.
        assert!(state.baseline.read().unwrap().is_none());
        assert!(state.dupes_cache.read().unwrap().is_none());
    }

    #[test]
    fn a_comparison_can_start_after_an_interrupted_scan() {
        let state = showing(1);
        begin_scan(&state, &CancelToken::new()).unwrap();
        state.scan.lock().unwrap().running = false;
        let tree = current_tree(&state, Some(1)).unwrap();
        let loaded = || LoadedBaseline {
            diff: bf_core::diff(&tree, &tree, false),
            base: Arc::clone(&tree),
            label: "C:".into(),
            created_unix_ms: 5,
        };
        assert!(install_baseline(&state, 1, &tree, loaded()).is_ok());
        // Another result took the place of the compared one.
        assert!(install_baseline(&state, 1, &Arc::new(tiny_tree()), loaded()).is_err());
        assert!(install_baseline(&state, 2, &tree, loaded()).is_err());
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
            taken_unix_ms: 0,
            real_root: None,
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
            taken_unix_ms: 0,
            real_root: None,
        });
        assert!(live_tree(&state, 5).is_ok());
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
