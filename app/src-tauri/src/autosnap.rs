//! Automatic snapshots: every finished live scan is saved in the background to
//! `<app local data>/snapshots/auto/`, the newest N are kept, and a saved snapshot can be
//! reopened instantly, compared with the current scan or deleted.
//!
//! The front end only ever names a snapshot by its bare file name (`id`). Ids are validated
//! by [`is_valid_snapshot_id`] and resolved inside the auto folder by [`resolve_id`], so a
//! crafted id can neither leave that folder nor reach a file that is not a `.bfsnap`.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use bf_core::{NodeView, Tree, read_snapshot_header};
use bf_scan::ScanMethod;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::{
    current_source, current_tree, file_name_part_ascii, install_baseline, load_baseline,
    read_snapshot_file, read_snapshot_file_total, replace_result, utc_stamp, write_snapshot_file,
};
use crate::dto::{BaselineInfo, SourceDto};
use crate::scan_log::{self, ScanRecord, newest_of_each};
use crate::state::{AppState, CompletedScan, Source};

/// Event sent after the list of automatic snapshots changed.
pub const SNAPSHOTS_CHANGED: &str = "snapshots-changed";

const EXTENSION: &str = ".bfsnap";
/// Longest id stem (the file name without `.bfsnap`).
const MAX_STEM_LEN: usize = 200;
/// All snapshots together are no more than this many locations with a full set would have.
const MAX_FULL_LOCATIONS: usize = 10;

/// Serialises automatic saves so two finishing scans cannot prune each other's file.
static AUTO_LOCK: Mutex<()> = Mutex::new(());

/// A snapshot file in the auto folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AutoSnapshot {
    /// File name inside the auto folder; the handle every command takes.
    pub id: String,
    /// What was scanned (`C:` or a folder path).
    pub label: String,
    pub created_unix_ms: i64,
}

/// A finished scan as the Scan history screen lists it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct PastScan {
    /// What was scanned (`C:` or a folder path).
    pub target: String,
    pub finished_unix_ms: i64,
    /// Total size; `None` until the snapshot was read for it.
    pub bytes: Option<u64>,
    pub method: Option<ScanMethod>,
    /// The id of its snapshot, as long as there is one.
    pub snapshot: Option<String>,
}

/// Result of `open_snapshot`: like `scan://done`, for a result loaded from a file.
#[derive(Serialize, Clone, Debug)]
pub struct OpenedSnapshot {
    pub scan_id: u64,
    /// What was scanned when the snapshot was taken.
    pub target: String,
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub root: NodeView,
    pub source: SourceDto,
}

// ---------------------------------------------------------------- pure pieces

/// Whether `id` is a bare snapshot file name: `^[A-Za-z0-9._-]{1,200}\.bfsnap$` with no `..`,
/// no leading dot and no Windows device name (`CON.bfsnap`) as its stem.
pub fn is_valid_snapshot_id(id: &str) -> bool {
    let Some(stem) = id.strip_suffix(EXTENSION) else {
        return false;
    };
    if stem.is_empty() || stem.len() > MAX_STEM_LEN || id.contains("..") {
        return false;
    }
    if !stem
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return false;
    }
    if stem.starts_with('.') {
        return false;
    }
    !is_reserved_device_name(stem.split('.').next().unwrap_or(stem))
}

/// Windows treats these names as devices whatever the extension.
fn is_reserved_device_name(base: &str) -> bool {
    let upper = base.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    ["COM", "LPT"].iter().any(|prefix| {
        upper
            .strip_prefix(prefix)
            .is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit())
    })
}

/// `<target>-<YYYYMMDD-HHMMSS>.bfsnap`, always a valid id.
pub fn auto_snapshot_name(target: &str, unix_ms: i64) -> String {
    let secs = unix_ms.div_euclid(1000).rem_euclid(60);
    format!(
        "{}-{}{secs:02}.bfsnap",
        file_name_part_ascii(target),
        utc_stamp(unix_ms)
    )
}

// ---------------------------------------------------------------- files

/// `<app local data>/snapshots/auto`.
pub(crate) fn auto_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("snapshots").join("auto"))
        .map_err(|e| format!("The app data folder is not available: {e}"))
}

/// The file of snapshot `id` inside `dir`, after checking that it is a plain file whose
/// canonical parent is `dir` itself (symbolic links and traversal tricks are refused).
pub fn resolve_id(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !is_valid_snapshot_id(id) {
        return Err("Invalid snapshot.".to_owned());
    }
    let missing = || "This snapshot no longer exists.".to_owned();
    let dir = dir.canonicalize().map_err(|_| missing())?;
    let path = dir.join(id);
    let meta = std::fs::symlink_metadata(&path).map_err(|_| missing())?;
    if !meta.is_file() {
        return Err(missing());
    }
    let canonical = path.canonicalize().map_err(|_| missing())?;
    if canonical.parent() != Some(dir.as_path()) {
        return Err("Invalid snapshot.".to_owned());
    }
    Ok(canonical)
}

/// The readable snapshots in `dir`, newest first. Files with other names, folders, links and
/// files whose header cannot be read are skipped.
pub fn list_dir(dir: &Path) -> Vec<AutoSnapshot> {
    let Ok(read) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in read.flatten() {
        let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if !is_valid_snapshot_id(&id) {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(file) = std::fs::File::open(&path) else {
            continue;
        };
        let Ok(header) = read_snapshot_header(file) else {
            continue;
        };
        found.push(AutoSnapshot {
            id,
            label: header.label,
            created_unix_ms: header.created_unix_ms,
        });
    }
    found.sort_by(|a, b| (b.created_unix_ms, &b.id).cmp(&(a.created_unix_ms, &a.id)));
    found
}

/// The log of the scans saved in `dir`; it lies beside that folder.
fn log_path(dir: &Path) -> PathBuf {
    dir.with_file_name("scans.json")
}

/// Every scan of which there is a snapshot in `dir` or a record in the log, newest first.
fn past_scans(dir: &Path) -> Vec<PastScan> {
    let records = scan_log::load(&log_path(dir)).unwrap_or_else(|e| {
        tracing::warn!("cannot read the log of scans: {e}");
        Vec::new()
    });
    let mut unlogged: HashMap<String, AutoSnapshot> = list_dir(dir)
        .into_iter()
        .map(|snapshot| (snapshot.id.clone(), snapshot))
        .collect();
    let mut scans: Vec<PastScan> = records
        .into_iter()
        .map(|record| PastScan {
            bytes: Some(record.total.size),
            method: record.method,
            snapshot: unlogged.remove(&record.snapshot).map(|found| found.id),
            target: record.target,
            finished_unix_ms: record.finished_unix_ms,
        })
        .collect();
    scans.extend(unlogged.into_values().map(|snapshot| PastScan {
        target: snapshot.label,
        finished_unix_ms: snapshot.created_unix_ms,
        bytes: None,
        method: None,
        snapshot: Some(snapshot.id),
    }));
    scans.sort_by(|a, b| (b.finished_unix_ms, &b.snapshot).cmp(&(a.finished_unix_ms, &a.snapshot)));
    scans
}

/// Reads the snapshots whose size the log does not know: they were saved before there was
/// one. Returns whether it knows more now.
fn add_missing_sizes(dir: &Path) -> bool {
    let mut found = Vec::new();
    let unknown = past_scans(dir).into_iter().filter(|s| s.bytes.is_none());
    for id in unknown.filter_map(|scan| scan.snapshot) {
        match resolve_id(dir, &id).and_then(|path| read_snapshot_file_total(&path)) {
            Ok((header, total)) => found.push(ScanRecord {
                snapshot: id,
                target: header.label,
                finished_unix_ms: header.created_unix_ms,
                total,
                seen: None,
                method: None,
            }),
            Err(e) => tracing::warn!("cannot add up snapshot {id}: {e}"),
        }
    }
    !found.is_empty() && log_scans(dir, found)
}

/// Records what the scans saved in `dir` came to. A failure is only logged.
fn log_scans(dir: &Path, records: Vec<ScanRecord>) -> bool {
    scan_log::add(&log_path(dir), records, |id| dir.join(id).is_file())
        .inspect_err(|e| tracing::warn!("cannot write the log of scans: {e}"))
        .is_ok()
}

/// How many files and folders the last scan of `target` came across, if the log knows.
pub fn items_of_last_scan(app: &AppHandle, target: &str) -> Option<u64> {
    let records = scan_log::load(&log_path(&auto_dir(app).ok()?)).ok()?;
    scan_log::latest(&records, target).map(ScanRecord::items)
}

/// Deletes all but the newest `keep` snapshots of every location in `dir` and returns the ids
/// removed. Only files [`list_dir`] accepts are ever touched.
pub fn apply_retention(dir: &Path, keep: usize) -> Vec<String> {
    let all = keep.saturating_mul(MAX_FULL_LOCATIONS);
    let (_, old) = newest_of_each(list_dir(dir), |s| &s.label, keep, all);
    old.into_iter()
        .map(|snapshot| snapshot.id)
        .filter(|id| {
            std::fs::remove_file(dir.join(id))
                .inspect_err(|e| tracing::warn!("cannot remove old snapshot {id}: {e}"))
                .is_ok()
        })
        .collect()
}

/// A finished scan that is to be saved.
pub struct FinishedScan {
    pub tree: Arc<Tree>,
    /// What was scanned: `C:` or a folder path.
    pub target: String,
    pub finished_unix_ms: i64,
    /// Files and folders that the scan came across, with those that the settings leave out.
    pub seen: u64,
    pub method: ScanMethod,
}

/// Writes the snapshot of `scan` into `dir` and prunes `dir`.
fn save_into(dir: &Path, scan: FinishedScan, keep: usize) -> Result<(), String> {
    let FinishedScan {
        tree,
        target,
        finished_unix_ms,
        seen,
        method,
    } = scan;
    std::fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let id = auto_snapshot_name(&target, finished_unix_ms);
    write_snapshot_file(&tree, &target, finished_unix_ms, &dir.join(&id))?;
    let record = ScanRecord {
        snapshot: id,
        target,
        finished_unix_ms,
        total: tree.total(tree.root()),
        seen: Some(seen),
        method: Some(method),
    };
    log_scans(dir, vec![record]);
    apply_retention(dir, keep);
    Ok(())
}

/// Deletes what `dir` and the log hold of the scans of `target`, or of the one that finished at
/// `finished`. `target` is only compared: nothing but files that [`list_dir`] accepts goes.
fn forget_scans(dir: &Path, target: &str, finished: Option<i64>) -> Result<(), String> {
    let _guard = AUTO_LOCK
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let goes = |place: &str, time: i64| {
        scan_log::is_same_place(place, target) && finished.is_none_or(|wanted| wanted == time)
    };
    let mut result = Ok(());
    for snapshot in list_dir(dir) {
        if goes(&snapshot.label, snapshot.created_unix_ms)
            && let Err(e) = std::fs::remove_file(dir.join(&snapshot.id))
        {
            result = Err(format!(
                "Could not delete the snapshot {}: {e}",
                snapshot.id
            ));
        }
    }
    scan_log::forget(&log_path(dir), |r| goes(&r.target, r.finished_unix_ms))
        .map_err(|e| format!("Could not write the list of scans: {e}"))?;
    result
}

/// Saves `scan` in the background and tells the front end when done. Never blocks the caller
/// and never reports a failure to the user; it is only logged.
pub fn spawn_auto_save(app: AppHandle, scan: FinishedScan, keep: usize) {
    std::thread::spawn(move || {
        let _guard = AUTO_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let result = auto_dir(&app).and_then(|dir| save_into(&dir, scan, keep));
        match result {
            Ok(()) => {
                let _ = app.emit(SNAPSHOTS_CHANGED, ());
            }
            Err(e) => tracing::warn!("automatic snapshot failed: {e}"),
        }
    });
}

// ---------------------------------------------------------------- commands

/// Set once this run of the app went through the snapshots without a known size.
static SIZES_READ: AtomicBool = AtomicBool::new(false);

/// The scans that are remembered, newest first. Sizes that are not known yet are read in the
/// background, after which the list is announced as changed.
#[tauri::command]
pub async fn list_past_scans(app: AppHandle) -> Result<Vec<PastScan>, String> {
    let dir = auto_dir(&app)?;
    let listed = dir.clone();
    let list = tauri::async_runtime::spawn_blocking(move || past_scans(&listed))
        .await
        .map_err(|e| e.to_string())?;
    let unknown = list.iter().any(|scan| scan.bytes.is_none());
    if unknown && !SIZES_READ.swap(true, Ordering::Relaxed) {
        std::thread::spawn(move || {
            if add_missing_sizes(&dir) {
                let _ = app.emit(SNAPSHOTS_CHANGED, ());
            }
        });
    }
    Ok(list)
}

/// Replaces the current result with the snapshot `id`, read-only. Refused while a scan runs.
#[tauri::command]
pub async fn open_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<OpenedSnapshot, String> {
    let started_at = {
        let slot = state
            .scan
            .lock()
            .map_err(|_| "internal error: state poisoned")?;
        slot.refuse_while_running()?;
        slot.id
    };
    let dir = auto_dir(&app)?;
    let snap =
        tauri::async_runtime::spawn_blocking(move || read_snapshot_file(&resolve_id(&dir, &id)?))
            .await
            .map_err(|e| e.to_string())??;

    let created_unix_ms = snap.created_unix_ms;
    let target = snap.label;
    let tree = Arc::new(snap.tree);
    let root = tree.view(tree.root());

    let mut slot = state
        .scan
        .lock()
        .map_err(|_| "internal error: state poisoned")?;
    slot.refuse_while_running()?;
    if slot.id != started_at {
        return Err("A scan ran while the snapshot was loading.".to_owned());
    }
    if let Some(token) = slot.token.take() {
        token.cancel();
    }
    slot.id += 1;
    slot.running = false;
    let scan_id = slot.id;
    let result = CompletedScan {
        id: scan_id,
        tree,
        target: target.clone(),
        source: Source::Snapshot { created_unix_ms },
        taken_unix_ms: created_unix_ms,
        real_root: None,
    };
    replace_result(&state, result)?;
    drop(slot);
    Ok(OpenedSnapshot {
        scan_id,
        target,
        files: root.files,
        dirs: root.dirs,
        bytes: root.size,
        root,
        source: SourceDto::Snapshot { created_unix_ms },
    })
}

/// Compares the live result `scan_id` with the saved snapshot `id`.
#[tauri::command]
pub async fn compare_with_auto_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    id: String,
) -> Result<BaselineInfo, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    if current_source(&state)? != Source::Live {
        return Err("Comparing needs a live scan; rescan first.".to_owned());
    }
    let dir = auto_dir(&app)?;
    let compared = Arc::clone(&tree);
    let loaded = tauri::async_runtime::spawn_blocking(move || {
        load_baseline(&resolve_id(&dir, &id)?, &compared)
    })
    .await
    .map_err(|e| e.to_string())??;
    install_baseline(&state, scan_id, &tree, loaded)
}

/// Deletes the scans of `target` that are remembered, or only the one that finished at
/// `finished_unix_ms`.
#[tauri::command]
pub async fn forget_past_scans(
    app: AppHandle,
    target: String,
    finished_unix_ms: Option<i64>,
) -> Result<(), String> {
    let dir = auto_dir(&app)?;
    let result =
        tauri::async_runtime::spawn_blocking(move || forget_scans(&dir, &target, finished_unix_ms))
            .await
            .map_err(|e| e.to_string())?;
    // Some may be gone even if another one could not be deleted.
    let _ = app.emit(SNAPSHOTS_CHANGED, ());
    result
}

#[cfg(test)]
mod tests {
    use bf_core::{EntryRecord, NodeFlags, TreeBuilder};

    use super::*;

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

    fn temp_dir() -> tempfile::TempDir {
        match std::env::var_os("BF_TEST_TMP") {
            Some(base) => tempfile::tempdir_in(base).unwrap(),
            None => tempfile::tempdir().unwrap(),
        }
    }

    fn write_at(dir: &Path, name: &str, created: i64) {
        write_of(dir, name, "C:", created);
    }

    fn write_of(dir: &Path, name: &str, target: &str, created: i64) {
        write_snapshot_file(&tiny_tree(), target, created, &dir.join(name)).unwrap();
    }

    fn finished(time: i64) -> FinishedScan {
        FinishedScan {
            tree: Arc::new(tiny_tree()),
            target: "C:".into(),
            finished_unix_ms: time,
            seen: 50,
            method: ScanMethod::Walk,
        }
    }

    fn ids_in(dir: &Path) -> Vec<String> {
        list_dir(dir).into_iter().map(|s| s.id).collect()
    }

    #[test]
    fn plain_bfsnap_names_are_valid_ids() {
        for id in [
            "C-20260102-030405.bfsnap",
            "a.bfsnap",
            "my_folder-1.2.bfsnap",
            "Z.BFSNAP.bfsnap",
        ] {
            assert!(is_valid_snapshot_id(id), "{id}");
        }
        assert!(is_valid_snapshot_id(&format!("{}.bfsnap", "a".repeat(200))));
    }

    #[test]
    fn ids_with_separators_traversal_or_wrong_shape_are_refused() {
        for id in [
            "",
            ".bfsnap",
            "a.txt",
            "a.bfsnap.tmp",
            "a.bfsnap ",
            "..\\a.bfsnap",
            "../a.bfsnap",
            "sub/a.bfsnap",
            "sub\\a.bfsnap",
            "C:a.bfsnap",
            "C:\\a.bfsnap",
            "a..b.bfsnap",
            "..bfsnap",
            "...bfsnap",
            ".hidden.bfsnap",
            "a\0.bfsnap",
            "\u{e9}.bfsnap",
            "a b.bfsnap",
            "CON.bfsnap",
            "nul.bfsnap",
            "com1.bfsnap",
            "LPT9.x.bfsnap",
        ] {
            assert!(!is_valid_snapshot_id(id), "{id:?}");
        }
        assert!(!is_valid_snapshot_id(&format!(
            "{}.bfsnap",
            "a".repeat(201)
        )));
    }

    #[test]
    fn generated_names_are_valid_ids_whatever_the_target() {
        let ms = 1_700_000_000_123;
        for target in [
            "C:",
            r"C:\Users\me\My Documents",
            "/Users/me/\u{43f}\u{440}\u{438}\u{432}\u{435}\u{442}",
            "",
            "CON",
            "....",
            &"x".repeat(500),
        ] {
            let name = auto_snapshot_name(target, ms);
            assert!(is_valid_snapshot_id(&name), "{target:?} -> {name}");
        }
        assert_eq!(auto_snapshot_name("C:", ms), "C-20231114-221320.bfsnap");
    }

    #[test]
    fn listing_is_newest_first_and_skips_foreign_and_broken_files() {
        let dir = temp_dir();
        write_at(dir.path(), "old-1.bfsnap", 100);
        write_at(dir.path(), "new-1.bfsnap", 300);
        write_at(dir.path(), "mid-1.bfsnap", 200);
        std::fs::write(dir.path().join("broken.bfsnap"), b"not a snapshot").unwrap();
        std::fs::write(dir.path().join("notes.txt"), b"hello").unwrap();
        std::fs::write(dir.path().join("half.bfsnap.tmp"), b"BFSNAP").unwrap();
        std::fs::create_dir(dir.path().join("folder.bfsnap")).unwrap();
        let listed = list_dir(dir.path());
        let ids: Vec<&str> = listed.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["new-1.bfsnap", "mid-1.bfsnap", "old-1.bfsnap"]);
        assert_eq!(listed[0].label, "C:");
        assert_eq!(listed[0].created_unix_ms, 300);
        assert!(list_dir(&dir.path().join("missing")).is_empty());
    }

    #[test]
    fn retention_removes_old_snapshots_and_leaves_other_files_alone() {
        let dir = temp_dir();
        for (i, name) in ["a-1", "b-2", "c-3", "d-4"].iter().enumerate() {
            write_at(dir.path(), &format!("{name}.bfsnap"), i as i64 * 10);
        }
        std::fs::write(dir.path().join("broken.bfsnap"), b"x").unwrap();
        std::fs::write(dir.path().join("keep.txt"), b"x").unwrap();
        assert_eq!(apply_retention(dir.path(), 4), [""; 0]);
        let removed = apply_retention(dir.path(), 2);
        assert_eq!(removed.len(), 2);
        assert_eq!(ids_in(dir.path()), ["d-4.bfsnap", "c-3.bfsnap"]);
        assert!(dir.path().join("broken.bfsnap").exists());
        assert!(dir.path().join("keep.txt").exists());
    }

    #[test]
    fn of_two_snapshots_from_the_same_moment_the_greater_name_stays() {
        let dir = temp_dir();
        write_at(dir.path(), "y.bfsnap", 5);
        write_at(dir.path(), "x.bfsnap", 5);
        assert_eq!(apply_retention(dir.path(), 1), ["x.bfsnap"]);
    }

    #[test]
    fn many_scans_of_one_location_leave_the_snapshots_of_another() {
        let dir = temp_dir();
        write_of(dir.path(), "d-1.bfsnap", "D:", 1);
        write_of(dir.path(), "d-2.bfsnap", "D:", 2);
        for time in 3..8 {
            write_at(dir.path(), &format!("c-{time}.bfsnap"), time);
        }
        let removed = apply_retention(dir.path(), 2);
        assert_eq!(removed, ["c-5.bfsnap", "c-4.bfsnap", "c-3.bfsnap"]);
        assert_eq!(
            ids_in(dir.path()),
            ["c-7.bfsnap", "c-6.bfsnap", "d-2.bfsnap", "d-1.bfsnap"]
        );
    }

    #[test]
    fn a_great_many_locations_do_not_fill_the_disk() {
        let dir = temp_dir();
        let places = MAX_FULL_LOCATIONS as i64 + 3;
        for time in 0..places {
            let name = format!("f-{time}.bfsnap");
            write_of(dir.path(), &name, &format!("/folder {time}"), time);
        }
        let removed = apply_retention(dir.path(), 1);
        assert_eq!(removed, ["f-2.bfsnap", "f-1.bfsnap", "f-0.bfsnap"]);
        assert_eq!(ids_in(dir.path()).len(), MAX_FULL_LOCATIONS);
    }

    #[test]
    fn save_writes_a_readable_snapshot_without_temp_file_and_prunes() {
        let dir = temp_dir();
        let auto = dir.path().join("snapshots").join("auto");
        write_snapshot_file(&tiny_tree(), "C:", 1, &{
            std::fs::create_dir_all(&auto).unwrap();
            auto.join("ancient-1.bfsnap")
        })
        .unwrap();
        save_into(&auto, finished(1_700_000_000_123), 1).unwrap();
        let log = scan_log::load(&log_path(&auto)).unwrap();
        assert_eq!(
            scan_log::latest(&log, "C:").map(ScanRecord::items),
            Some(50)
        );
        assert_eq!(ids_in(&auto), ["C-20231114-221320.bfsnap"]);
        assert_eq!(list_dir(&auto)[0].label, "C:");
        let names: Vec<String> = std::fs::read_dir(&auto)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(names.iter().all(|n| !n.ends_with(".tmp")), "{names:?}");
    }

    #[test]
    fn a_scan_is_remembered_longer_than_its_snapshot() {
        let dir = temp_dir();
        let auto = dir.path().join("auto");
        for time in [1_000, 2_000, 3_000] {
            save_into(&auto, finished(time), 2).unwrap();
        }
        let known = |time, snapshot: Option<&str>| PastScan {
            target: "C:".into(),
            finished_unix_ms: time,
            bytes: Some(10),
            method: Some(ScanMethod::Walk),
            snapshot: snapshot.map(str::to_owned),
        };
        assert_eq!(
            past_scans(&auto),
            [
                known(3_000, Some("C-19700101-000003.bfsnap")),
                known(2_000, Some("C-19700101-000002.bfsnap")),
                known(1_000, None),
            ]
        );
    }

    #[test]
    fn a_single_scan_or_the_whole_history_of_a_place_can_be_forgotten() {
        let dir = temp_dir();
        let auto = dir.path().join("auto");
        for time in [1_000, 2_000, 3_000] {
            save_into(&auto, finished(time), 2).unwrap();
        }
        let other = FinishedScan {
            target: "D:".into(),
            ..finished(4_000)
        };
        save_into(&auto, other, 2).unwrap();
        std::fs::write(auto.join("notes.txt"), "not a snapshot").unwrap();
        let known = || -> Vec<_> {
            let scans = past_scans(&auto).into_iter();
            scans.map(|s| (s.target, s.finished_unix_ms)).collect()
        };

        forget_scans(&auto, "C:", Some(3_000)).unwrap();
        assert_eq!(
            known(),
            [
                ("D:".to_owned(), 4_000),
                ("C:".to_owned(), 2_000),
                ("C:".to_owned(), 1_000)
            ]
        );
        // One that has no snapshot any more
        forget_scans(&auto, "C:", Some(1_000)).unwrap();
        assert_eq!(known().len(), 2);
        forget_scans(&auto, "C:", None).unwrap();
        assert_eq!(known(), [("D:".to_owned(), 4_000)]);
        assert_eq!(ids_in(&auto), ["D-19700101-000004.bfsnap"]);
        assert!(auto.join("notes.txt").exists());
        // A place that nobody has scanned, or whose history is gone
        forget_scans(&auto, "C:", None).unwrap();
        forget_scans(&dir.path().join("none"), "C:", None).unwrap();
    }

    #[test]
    fn sizes_of_older_snapshots_are_read_once() {
        let dir = temp_dir();
        let auto = dir.path().join("auto");
        std::fs::create_dir_all(&auto).unwrap();
        write_at(&auto, "old-1.bfsnap", 100);
        write_at(&auto, "old-2.bfsnap", 200);
        // The header is sound, what follows is not.
        let bytes = std::fs::read(auto.join("old-1.bfsnap")).unwrap();
        std::fs::write(auto.join("cut-3.bfsnap"), &bytes[..bytes.len() - 1]).unwrap();
        let sizes = || -> Vec<_> { past_scans(&auto).iter().map(|s| s.bytes).collect() };
        assert_eq!(sizes(), [None, None, None]);
        assert!(add_missing_sizes(&auto));
        assert_eq!(sizes(), [Some(10), Some(10), None]);
        // Nothing new to learn.
        assert!(!add_missing_sizes(&auto));
        assert_eq!(list_dir(&auto).len(), 3);
    }

    #[test]
    fn resolving_finds_plain_files_and_refuses_everything_else() {
        let dir = temp_dir();
        let auto = dir.path().join("auto");
        std::fs::create_dir_all(&auto).unwrap();
        write_at(&auto, "ok-1.bfsnap", 1);
        // A snapshot next to the folder must stay out of reach.
        write_at(dir.path(), "outside.bfsnap", 1);
        std::fs::create_dir(auto.join("dir.bfsnap")).unwrap();

        let path = resolve_id(&auto, "ok-1.bfsnap").unwrap();
        assert_eq!(path.file_name().unwrap(), "ok-1.bfsnap");
        for id in [
            "../outside.bfsnap",
            "..\\outside.bfsnap",
            "outside.bfsnap",
            "missing.bfsnap",
            "dir.bfsnap",
            "ok-1.txt",
            "",
        ] {
            assert!(resolve_id(&auto, id).is_err(), "{id:?}");
        }
        assert!(resolve_id(&dir.path().join("nope"), "ok-1.bfsnap").is_err());
    }

    #[test]
    fn snapshot_results_refuse_trashing_but_live_results_do_not() {
        use crate::commands::SNAPSHOT_READ_ONLY;
        let state = AppState::default();
        let set = |source| {
            *state.tree.write().unwrap() = Some(CompletedScan {
                id: 3,
                tree: Arc::new(tiny_tree()),
                target: "C:".into(),
                source,
                taken_unix_ms: 0,
                real_root: None,
            });
            state.scan.lock().unwrap().id = 3;
        };
        set(Source::Snapshot { created_unix_ms: 9 });
        assert_eq!(
            current_source(&state),
            Ok(Source::Snapshot { created_unix_ms: 9 })
        );
        let denied = crate::trash_target::trash_target_live(&state, 3, 1);
        assert_eq!(denied, Err(SNAPSHOT_READ_ONLY.to_owned()));
        set(Source::Live);
        // Live results get past the guard (the path itself may still be refused).
        assert_ne!(
            crate::trash_target::trash_target_live(&state, 3, 1),
            Err(SNAPSHOT_READ_ONLY.to_owned())
        );
    }
}
