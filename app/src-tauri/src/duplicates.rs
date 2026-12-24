//! The duplicate finder: estimates from the tree, a background search that hashes the
//! candidates, and the last confirmed result.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, MutexGuard, PoisonError};

use bf_core::{DuplicateFilter, Tree, category_of, sort_duplicate_groups};
use bf_scan::{CancelToken, DuplicateOutcome, HashOptions, native_path_of};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::{current_tree, display_path, live_tree};
use crate::dto::{
    DupesDoneEvent, DupesErrorEvent, DupesProgressEvent, DuplicateCandidatesDto, DuplicateCopyDto,
    DuplicateGroupDto, DuplicateResultDto,
};
use crate::state::{AppState, DupesCache, DupesSlot};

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

/// What a search tells the UI in the end: what it found, or why there is nothing.
type End = Result<DuplicateResultDto, String>;

/// The end of a search that was stopped or whose result has left the screen.
const CANCELLED: &str = "cancelled";

/// A search of the live result `scan_id`.
struct Job {
    id: u64,
    scan_id: u64,
    tree: Arc<Tree>,
    filter: DuplicateFilter,
    token: CancelToken,
}

fn current_job(state: &AppState) -> MutexGuard<'_, DupesSlot> {
    state
        .dupes_job
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

/// Registers search `id`. One that still runs is cancelled and will not report anything.
/// Refused while a scan runs: both would read the whole disk at the same time.
fn begin_search(
    state: &AppState,
    scan_id: u64,
    id: u64,
    filter: DuplicateFilter,
) -> Result<Job, String> {
    let scan = state.scan.lock().unwrap_or_else(PoisonError::into_inner);
    scan.refuse_while_running()?;
    let tree = live_tree(state, scan_id)?;
    let token = CancelToken::new();
    let mut slot = current_job(state);
    if let Some(previous) = slot.token.replace(token.clone()) {
        previous.cancel();
    }
    slot.job_id = id;
    Ok(Job {
        id,
        scan_id,
        tree,
        filter,
        token,
    })
}

/// Ends `job`: keeps what it found and hands the end to `report`, unless a newer search has
/// taken its place.
fn settle(
    state: &AppState,
    job: &Job,
    result: Result<DuplicateOutcome, String>,
    report: impl FnOnce(End),
) {
    // Locked before `dupes_job` and released again. Whoever replaces the tree after that
    // cancels the job under the lock below, so its token tells.
    let found = result.and_then(|outcome| {
        let tree = live_tree(state, job.scan_id).map_err(|_| CANCELLED.to_owned())?;
        Ok((
            build_duplicate_result(&tree, &outcome, &job.filter),
            outcome,
        ))
    });
    let mut slot = current_job(state);
    if slot.job_id != job.id {
        return;
    }
    slot.token = None;
    let end = if job.token.is_cancelled() {
        Err(CANCELLED.to_owned())
    } else {
        found.map(|(result, outcome)| {
            let mut cache = state
                .dupes_cache
                .write()
                .unwrap_or_else(PoisonError::into_inner);
            let outcome = Arc::new(outcome);
            let confirmed = match cache.take() {
                Some(earlier) if earlier.scan_id == job.scan_id => {
                    Arc::new(outcome.with_earlier(&earlier.confirmed))
                }
                _ => Arc::clone(&outcome),
            };
            *cache = Some(DupesCache {
                scan_id: job.scan_id,
                filter: job.filter.clone(),
                outcome,
                confirmed,
            });
            result
        })
    };
    report(end);
}

/// Stops the running search, if any; it reports that itself.
pub(crate) fn stop_search(state: &AppState) {
    if let Some(token) = current_job(state).token.as_ref() {
        token.cancel();
    }
}

/// Stops search `id` if that is the one that runs.
fn cancel_search(state: &AppState, id: u64) {
    let slot = current_job(state);
    if slot.job_id == id
        && let Some(token) = slot.token.as_ref()
    {
        token.cancel();
    }
}

/// Stops the running search and forgets the last result: what they are about leaves the screen.
/// Callers hold at most the `scan` and `tree` locks.
pub(crate) fn drop_dupes(state: &AppState) {
    let slot = current_job(state);
    if let Some(token) = slot.token.as_ref() {
        token.cancel();
    }
    *state
        .dupes_cache
        .write()
        .unwrap_or_else(PoisonError::into_inner) = None;
}

/// The last result if it is about the scan `scan_id`, which `tree` is of, and has the answer
/// for `filter` in it.
fn known_outcome(
    state: &AppState,
    tree: &Tree,
    scan_id: u64,
    filter: &DuplicateFilter,
) -> Option<Arc<DuplicateOutcome>> {
    state
        .dupes_cache
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()
        .filter(|c| c.scan_id == scan_id && tree.duplicate_search_covers(&c.filter, filter))
        .map(|c| Arc::clone(&c.outcome))
}

/// What `outcome` says about the files that `filter` lets through, for the front end. Copies
/// removed from `tree` and groups left with fewer than two do not count. The totals are those of
/// all groups, of which at most [`MAX_DUPLICATE_GROUPS`] are listed.
fn build_duplicate_result(
    tree: &Tree,
    outcome: &DuplicateOutcome,
    filter: &DuplicateFilter,
) -> DuplicateResultDto {
    let mut found = tree.narrow_duplicate_groups(&outcome.groups, filter);
    sort_duplicate_groups(&mut found);
    let total_groups = found.len();
    let total_files = found.iter().fold(0u64, |acc, group| {
        acc.saturating_add(group.ids.len() as u64)
    });
    let reclaimable_bytes = found
        .iter()
        .fold(0u64, |acc, group| acc.saturating_add(group.reclaimable()));
    let groups = found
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
    let candidates =
        tauri::async_runtime::spawn_blocking(move || tree.duplicate_candidates(&filter))
            .await
            .map_err(|err| err.to_string())?;
    Ok(DuplicateCandidatesDto {
        groups: candidates.groups.len(),
        files: candidates.files,
        bytes: candidates.bytes,
    })
}

/// What the last search of the scan `scan_id` found, as far as `filter` lets it through. It has
/// no answer when that asks about files the search did not look at. Files moved to the trash are
/// gone from the answer without another search.
#[tauri::command]
pub async fn get_cached_duplicates(
    state: State<'_, AppState>,
    scan_id: u64,
    filter: DuplicateFilter,
) -> Result<Option<DuplicateResultDto>, String> {
    let tree = current_tree(&state, Some(scan_id))?;
    let Some(outcome) = known_outcome(&state, &tree, scan_id, &filter) else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || build_duplicate_result(&tree, &outcome, &filter))
        .await
        .map(Some)
        .map_err(|err| err.to_string())
}

/// Starts a background duplicate search for `filter` on live scan `scan_id`. The caller names
/// it with a `job_id` it has not used before, which all its events carry. Exactly one
/// `dupes://done` or `dupes://error` ends it, unless the next search replaces it.
#[tauri::command(async)]
pub fn start_duplicates(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    job_id: u64,
    filter: DuplicateFilter,
) -> Result<(), String> {
    let job = begin_search(&state, scan_id, job_id, filter)?;
    tracing::info!("dupes job {job_id} started for scan {scan_id}");
    std::thread::spawn(move || run_search(&app, &job));
    Ok(())
}

/// Body of the duplicate-hashing background thread.
fn run_search(app: &AppHandle, job: &Job) {
    let job_id = job.id;
    let progress = |progress| {
        if !job.token.is_cancelled() {
            let event = DupesProgressEvent { job_id, progress };
            let _ = app.emit("dupes://progress", event);
        }
    };
    let report = |end: End| {
        let _ = match end {
            Ok(result) => app.emit(
                "dupes://done",
                DupesDoneEvent {
                    job_id,
                    total_groups: result.total_groups,
                    reclaimable_bytes: result.reclaimable_bytes,
                },
            ),
            Err(message) => app.emit("dupes://error", DupesErrorEvent { job_id, message }),
        };
    };
    let state = app.state::<AppState>();
    let ended = catch_unwind(AssertUnwindSafe(|| {
        let candidates = job.tree.duplicate_candidates(&job.filter);
        let result = bf_scan::find_duplicates(
            &candidates,
            &|id| native_path_of(&job.tree, id),
            &HashOptions::default(),
            &progress,
            &job.token,
        );
        settle(&state, job, result.map_err(|err| err.to_string()), report);
    }));
    if ended.is_err() {
        tracing::error!("dupes job {job_id} panicked");
        let crash = "internal error: duplicate search crashed".to_owned();
        settle(&state, job, Err(crash), report);
    }
}

/// Cancels the duplicate search `job_id` if it still runs; it reports that itself.
#[tauri::command]
pub fn cancel_duplicates(state: State<'_, AppState>, job_id: u64) {
    cancel_search(&state, job_id);
}

#[cfg(test)]
mod tests {
    use bf_core::{EntryRecord, NodeFlags, TreeBuilder};

    use super::*;
    use crate::state::{CompletedScan, SCAN_RUNNING, Source};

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

        let everything = DuplicateFilter {
            min_size: 1,
            ..DuplicateFilter::default()
        };
        let initial = build_duplicate_result(&tree, &outcome, &everything);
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

        let pruned = build_duplicate_result(&tree, &outcome, &everything);
        assert_eq!(pruned.total_groups, 1);
        assert_eq!(pruned.total_files, 2);
        assert_eq!(pruned.reclaimable_bytes, 1000);
        assert_eq!(pruned.groups.len(), 1);
        assert_eq!(pruned.groups[0].reclaimable, 1000);
        let copy_ids: Vec<u32> = pruned.groups[0].copies.iter().map(|c| c.id).collect();
        assert_eq!(copy_ids, [a1.0, a3.0]);

        // The same search also has the answer for the archives alone: none are left.
        let archives = DuplicateFilter {
            category: Some(bf_core::FileCategory::Archive),
            ..everything
        };
        let narrowed = build_duplicate_result(&tree, &outcome, &archives);
        assert_eq!((narrowed.total_groups, narrowed.reclaimable_bytes), (0, 0));
    }

    /// The app showing the live result `1`, with search `7` running on it.
    fn searching() -> (AppState, Job) {
        let state = AppState::default();
        *state.tree.write().unwrap() = Some(CompletedScan {
            id: 1,
            tree: Arc::new(TreeBuilder::new(1, "C:").finish()),
            target: "C:".into(),
            source: Source::Live,
            taken_unix_ms: 0,
            real_root: None,
        });
        let job = begin_search(&state, 1, 7, DuplicateFilter::default()).unwrap();
        (state, job)
    }

    /// What `settle` reports about the end of `job`.
    fn end_of(state: &AppState, job: &Job, result: Result<DuplicateOutcome, String>) -> Vec<End> {
        let mut ends = Vec::new();
        settle(state, job, result, |end| ends.push(end));
        ends
    }

    #[test]
    fn a_finished_search_is_kept_and_reported() {
        let (state, job) = searching();
        let ends = end_of(&state, &job, Ok(DuplicateOutcome::default()));
        assert!(matches!(ends[..], [Ok(_)]));
        assert!(state.dupes_cache.read().unwrap().is_some());
        assert!(state.dupes_job.lock().unwrap().token.is_none());
    }

    #[test]
    fn copies_found_by_an_earlier_search_of_the_scan_are_still_known() {
        let found = |byte: u8, ids: [u32; 2]| DuplicateOutcome {
            groups: vec![bf_core::DuplicateGroup {
                size: 1000,
                hash: [byte; 32],
                ids: ids.map(bf_core::NodeId).to_vec(),
            }],
            ..DuplicateOutcome::default()
        };
        let known = |state: &AppState| -> Option<(usize, usize)> {
            let cache = state.dupes_cache.read().unwrap();
            let cache = cache.as_ref()?;
            Some((cache.outcome.groups.len(), cache.confirmed.groups.len()))
        };
        let (state, job) = searching();
        end_of(&state, &job, Ok(found(1, [1, 2])));
        assert_eq!(known(&state), Some((1, 1)));
        let next = begin_search(&state, 1, 8, DuplicateFilter::default()).unwrap();
        end_of(&state, &next, Ok(found(2, [3, 4])));
        assert_eq!(known(&state), Some((1, 2)));

        // They say nothing about another scan.
        state.tree.write().unwrap().as_mut().unwrap().id = 2;
        let other = begin_search(&state, 2, 9, DuplicateFilter::default()).unwrap();
        end_of(&state, &other, Ok(found(3, [5, 6])));
        assert_eq!(known(&state), Some((1, 1)));
    }

    #[test]
    fn a_finished_search_answers_narrower_filters_of_its_own_scan() {
        let (state, job) = searching();
        let tree = Arc::clone(&job.tree);
        let known = |scan_id, filter: &DuplicateFilter| {
            known_outcome(&state, &tree, scan_id, filter).is_some()
        };
        assert!(!known(1, &job.filter), "nothing was found yet");
        end_of(&state, &job, Ok(DuplicateOutcome::default()));

        let named = DuplicateFilter {
            name: "movie".into(),
            ..job.filter.clone()
        };
        let smaller = DuplicateFilter {
            min_size: job.filter.min_size - 1,
            ..job.filter.clone()
        };
        assert!(known(1, &job.filter));
        assert!(known(1, &named));
        assert!(!known(1, &smaller));
        assert!(!known(2, &job.filter));
    }

    #[test]
    fn every_search_reports_how_it_ended() {
        let cancelled = || vec![Err(CANCELLED.to_owned())];
        // Stopped by the user.
        let (state, job) = searching();
        job.token.cancel();
        assert_eq!(
            end_of(&state, &job, Ok(DuplicateOutcome::default())),
            cancelled()
        );
        assert!(state.dupes_cache.read().unwrap().is_none());

        // Its result left the screen, right before or while the search ended.
        let (state, job) = searching();
        drop_dupes(&state);
        assert_eq!(
            end_of(&state, &job, Ok(DuplicateOutcome::default())),
            cancelled()
        );
        let (state, job) = searching();
        *state.tree.write().unwrap() = None;
        assert_eq!(
            end_of(&state, &job, Ok(DuplicateOutcome::default())),
            cancelled()
        );
        assert!(state.dupes_cache.read().unwrap().is_none());

        let (state, job) = searching();
        assert_eq!(
            end_of(&state, &job, Err("disk gone".into())),
            [Err("disk gone".into())]
        );
    }

    #[test]
    fn a_search_that_was_replaced_stays_quiet() {
        let (state, first) = searching();
        let second = begin_search(&state, 1, 8, DuplicateFilter::default()).unwrap();
        assert!(first.token.is_cancelled());
        assert_eq!(end_of(&state, &first, Err(CANCELLED.into())), []);
        assert_eq!(
            end_of(&state, &second, Ok(DuplicateOutcome::default())).len(),
            1
        );
    }

    #[test]
    fn a_search_waits_for_the_end_of_a_scan() {
        let (state, job) = searching();
        let again = || begin_search(&state, 1, 8, DuplicateFilter::default());
        state.scan.lock().unwrap().running = true;
        assert_eq!(again().err().as_deref(), Some(SCAN_RUNNING));
        assert!(!job.token.is_cancelled());
        state.scan.lock().unwrap().running = false;
        assert!(again().is_ok());
    }

    #[test]
    fn only_the_search_that_is_named_is_cancelled() {
        let (state, job) = searching();
        cancel_search(&state, 6);
        assert!(!job.token.is_cancelled());
        cancel_search(&state, 7);
        assert!(job.token.is_cancelled());
    }

    #[test]
    fn a_result_that_leaves_the_screen_takes_its_duplicates_along() {
        let (state, job) = searching();
        end_of(&state, &job, Ok(DuplicateOutcome::default()));
        drop_dupes(&state);
        assert!(state.dupes_cache.read().unwrap().is_none());
    }
}
