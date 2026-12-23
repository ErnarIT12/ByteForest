//! The duplicate finder: estimates from the tree, a background search that hashes the
//! candidates, and the last confirmed result.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;

use bf_core::{DuplicateFilter, Tree, category_of, sort_duplicate_groups};
use bf_scan::{CancelToken, DuplicateOutcome, HashOptions, ScanError, native_path_of};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::{current_tree, display_path, live_tree};
use crate::dto::{
    DupesDoneEvent, DupesErrorEvent, DupesProgressEvent, DuplicateCandidatesDto, DuplicateCopyDto,
    DuplicateGroupDto, DuplicateResultDto,
};
use crate::state::{AppState, DupesCache};

/// Most duplicate groups returned in one IPC payload.
pub(crate) const MAX_DUPLICATE_GROUPS: usize = 500;

/// Lowercase 64-character hex encoding of a 32-byte hash.
fn hex_hash(hash: &[u8; 32]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(64);
    for byte in hash {
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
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
        .map(|c| Arc::clone(&c.outcome));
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
                outcome: Arc::new(outcome),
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
    use bf_core::{EntryRecord, NodeFlags, TreeBuilder};

    use super::*;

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
            ..DuplicateOutcome::default()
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
            outcome: Arc::default(),
        });

        drop_dupes(&state);
        assert!(token.is_cancelled());
        let slot = state.dupes_job.lock().unwrap();
        assert!(!slot.running);
        assert!(slot.token.is_none());
        assert_eq!(slot.job_id, 3);
        assert!(state.dupes_cache.read().unwrap().is_none());
    }
}
