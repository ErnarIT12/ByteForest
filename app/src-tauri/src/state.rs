//! Application state shared by all commands.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use bf_core::{DuplicateFilter, SnapshotDiff, Tree};
use bf_scan::{CancelToken, DuplicateOutcome};

use crate::system_overview::SystemOverviewSampler;

/// Which scan is current. Guarded by one mutex so that "is my scan still current?",
/// storing the tree and emitting the result happen atomically with respect to `start_scan`.
#[derive(Default)]
pub struct ScanSlot {
    /// Id of the most recently started scan (`0` before the first).
    pub id: u64,
    /// Cancel token of that scan, if it has started.
    pub token: Option<CancelToken>,
    /// A scan was started and has not reported its outcome yet.
    pub running: bool,
}

/// Why something has to wait for the end of a scan.
pub const SCAN_RUNNING: &str = "A scan is running. Stop it or wait for it to finish first.";

impl ScanSlot {
    /// Fails while a scan runs that nobody has cancelled yet.
    pub fn refuse_while_running(&self) -> Result<(), String> {
        let cancelled = self.token.as_ref().is_some_and(CancelToken::is_cancelled);
        if self.running && !cancelled {
            return Err(SCAN_RUNNING.to_owned());
        }
        Ok(())
    }
}

/// Which duplicate search is current.
#[derive(Default)]
pub struct DupesSlot {
    /// Id of the most recently started duplicate search, chosen by the UI.
    pub job_id: u64,
    /// Cancel token of that search until it has reported how it ended.
    pub token: Option<CancelToken>,
}

/// What is known about the duplicates of the scan `scan_id`. The results are shared, so that
/// readers can leave the lock at once.
pub struct DupesCache {
    pub scan_id: u64,
    /// What the last search asked for.
    pub filter: DuplicateFilter,
    /// What it found.
    pub outcome: Arc<DuplicateOutcome>,
    /// What all searches of the scan found. A copy that was selected after an earlier one must
    /// not lose its protection because the next one looked at something else.
    pub confirmed: Arc<DuplicateOutcome>,
}

/// Where the tree of a [`CompletedScan`] came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    /// Scanned from the disk just now; paths match the disk.
    Live,
    /// Loaded from a snapshot file; paths may no longer match the disk, so nothing in it may
    /// be changed on disk through the app.
    Snapshot { created_unix_ms: i64 },
}

pub struct CompletedScan {
    pub id: u64,
    pub tree: Arc<Tree>,
    /// What was scanned (`C:` or a folder path); used to label snapshots.
    pub target: String,
    pub source: Source,
    /// When the tree was read from the disk; for a snapshot, the time it was made.
    pub taken_unix_ms: i64,
    /// Where the scanned folder led when the scan started, with links resolved.
    pub real_root: Option<PathBuf>,
}

/// A loaded snapshot the current scan is compared against.
pub struct Baseline {
    /// Result this baseline belongs to; it is dropped when another one takes its place.
    pub scan_id: u64,
    /// The snapshot's tree, kept so the diff can be recomputed after a node is trashed.
    pub base: Arc<Tree>,
    /// The comparison, aligned to the node ids of the scan's tree.
    pub diff: Arc<SnapshotDiff>,
}

/// The last finished scan and the current scan slot.
#[derive(Default)]
pub struct AppState {
    /// Tree of the last finished scan. Readers clone the `Arc` and drop the lock at once.
    /// Lock order: `scan` first, then `tree`.
    pub tree: RwLock<Option<CompletedScan>>,
    /// Snapshot comparison for the result in `tree`, if the user started one.
    /// Lock order: `scan`, then `tree`, then `baseline`; never hold `baseline` while
    /// acquiring either of the others.
    pub baseline: RwLock<Option<Baseline>>,
    /// Current scan id and cancel token.
    pub scan: Mutex<ScanSlot>,
    /// Current duplicate search job id and cancel token.
    /// Lock order: `scan`, then `tree`, then `dupes_job`, then `dupes_cache`; never hold
    /// `dupes_job` or `dupes_cache` while acquiring `scan` or `tree`.
    pub dupes_job: Mutex<DupesSlot>,
    /// Last confirmed duplicate search outcome for the current scan.
    /// Lock order: `scan`, then `tree`, then `dupes_job`, then `dupes_cache`; never hold
    /// `dupes_cache` while acquiring any of the others.
    pub dupes_cache: RwLock<Option<DupesCache>>,
    /// Cancel token of the batch that is being moved to the trash. No other lock is taken
    /// while this one is held.
    pub trash_job: Mutex<Option<CancelToken>>,
    /// Every command that moves something to the trash holds a clone while it runs.
    pub moves: Arc<()>,
    /// Folder or drive from the `--scan` startup argument, until the front end takes it.
    pub startup_scan: Mutex<Option<String>>,
    /// Reusable `sysinfo::System` sampler for the on-demand Overview dashboard.
    pub system: Arc<Mutex<SystemOverviewSampler>>,
}

impl AppState {
    /// The tree of the result `scan_id` and when it was read from the disk. The lock is
    /// released before this returns.
    pub fn taken(&self, scan_id: u64) -> Result<(Arc<Tree>, i64), String> {
        let guard = self
            .tree
            .read()
            .map_err(|_| "internal error: state poisoned")?;
        let result = guard
            .as_ref()
            .filter(|result| result.id == scan_id)
            .ok_or("scan results have changed")?;
        Ok((Arc::clone(&result.tree), result.taken_unix_ms))
    }
}

#[cfg(test)]
mod tests {
    use bf_core::TreeBuilder;

    use super::*;

    #[test]
    fn only_the_result_on_screen_can_be_asked_for() {
        let state = AppState::default();
        assert!(state.taken(1).is_err());
        for source in [
            Source::Live,
            Source::Snapshot {
                created_unix_ms: 500,
            },
        ] {
            *state.tree.write().unwrap() = Some(CompletedScan {
                id: 1,
                tree: Arc::new(TreeBuilder::new(0, "/").finish()),
                target: "/".to_owned(),
                source,
                taken_unix_ms: 500,
                real_root: None,
            });
            assert!(state.taken(2).is_err());
            // Not today: ages in a snapshot count up to when it was made.
            assert_eq!(state.taken(1).unwrap().1, 500);
        }
    }

    #[test]
    fn a_running_scan_blocks_until_it_is_cancelled_or_over() {
        let token = CancelToken::new();
        let mut slot = ScanSlot::default();
        assert!(slot.refuse_while_running().is_ok());
        slot.running = true;
        slot.token = Some(token.clone());
        assert_eq!(slot.refuse_while_running().unwrap_err(), SCAN_RUNNING);
        token.cancel();
        assert!(slot.refuse_while_running().is_ok());
        slot.token = Some(CancelToken::new());
        slot.running = false;
        assert!(slot.refuse_while_running().is_ok());
    }
}
