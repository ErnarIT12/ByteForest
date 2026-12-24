//! Payloads of the events sent to the front end.
//!
//! Every event carries the `scan_id` returned by `start_scan`; the UI must ignore events
//! whose id is not the latest one it started.

use std::io;
use std::path::MAIN_SEPARATOR;

use bf_core::{
    Change, DiffStatus, FileCategory, Gone, NodeFlags, NodeId, NodeView, SnapshotDiff, Tree,
};
use bf_scan::{HashProgress, ScanError, ScanProgress, ScanStats};
use serde::Serialize;

/// Payload of `scan://progress`: the counters plus the scan id.
#[derive(Serialize, Clone, Debug)]
pub struct ScanProgressEvent {
    /// Scan this update belongs to.
    pub scan_id: u64,
    /// The counters, flattened into the same JSON object.
    #[serde(flatten)]
    pub progress: ScanProgress,
}

/// Payload of `scan://done`.
#[derive(Serialize, Clone, Debug)]
pub struct ScanDone {
    /// Scan that finished.
    pub scan_id: u64,
    /// When it did. Its automatic snapshot carries the same time.
    pub finished_unix_ms: i64,
    /// Summary of the finished scan.
    pub stats: ScanStats,
    /// The root node of the new tree.
    pub root: NodeView,
    /// What the exclusion settings cut out of this scan; `None` when nothing was.
    pub excluded: Option<ExcludedInfo>,
}

/// Where an opened result came from (only snapshots are opened this way).
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SourceDto {
    /// Loaded from a snapshot file; read-only.
    Snapshot { created_unix_ms: i64 },
}

/// Summary of what the scan exclusions removed.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct ExcludedInfo {
    /// Outermost files and folders removed.
    pub items: u64,
    /// Logical bytes removed.
    pub bytes: u64,
}

/// Payload of `scan://error` (also used for a cancelled scan).
#[derive(Serialize, Clone, Debug)]
pub struct ScanErrorEvent {
    /// Scan that failed.
    pub scan_id: u64,
    /// Why, flattened into the same JSON object.
    #[serde(flatten)]
    pub problem: ScanProblem,
}

/// Why a scan has no result.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ScanProblem {
    pub cause: ScanCause,
    /// Human-readable reason.
    pub message: String,
}

/// The causes that the UI has its own words for.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScanCause {
    /// Someone stopped the scan, or started another one.
    Cancelled,
    /// The system does not let this user read the location.
    Denied,
    /// Nothing is there: it was moved or deleted, or its drive is not connected.
    Missing,
    /// Anything else. The message says what.
    Other,
}

impl ScanProblem {
    pub fn cancelled() -> Self {
        Self::from(ScanError::Cancelled)
    }
}

impl From<io::Error> for ScanProblem {
    fn from(error: io::Error) -> Self {
        /// Windows about a drive without a disk in it.
        const ERROR_NOT_READY: i32 = 21;
        let cause = match error.kind() {
            io::ErrorKind::PermissionDenied => ScanCause::Denied,
            io::ErrorKind::NotFound => ScanCause::Missing,
            _ if cfg!(windows) && error.raw_os_error() == Some(ERROR_NOT_READY) => {
                ScanCause::Missing
            }
            _ => ScanCause::Other,
        };
        Self {
            cause,
            message: error.to_string(),
        }
    }
}

impl From<ScanError> for ScanProblem {
    fn from(error: ScanError) -> Self {
        let cause = match error {
            ScanError::Io(error) => return error.into(),
            ScanError::Cancelled => ScanCause::Cancelled,
            ScanError::AccessDenied => ScanCause::Denied,
            _ => ScanCause::Other,
        };
        Self {
            cause,
            message: error.to_string(),
        }
    }
}

impl From<String> for ScanProblem {
    fn from(message: String) -> Self {
        Self {
            cause: ScanCause::Other,
            message,
        }
    }
}

impl From<&str> for ScanProblem {
    fn from(message: &str) -> Self {
        message.to_string().into()
    }
}

/// One treemap rectangle as sent to the UI: the layout rectangle plus what the canvas needs
/// to label it, colour it by ancestor and show a tooltip without extra round trips.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct TreemapRect {
    /// Node index.
    pub id: u32,
    /// Node index of the parent (`None` for the tree root).
    pub parent: Option<u32>,
    /// File or folder name.
    pub name: String,
    /// Logical size of the subtree in bytes.
    pub size: u64,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    /// Distance from the requested node (which is depth 0).
    pub depth: u8,
    pub is_dir: bool,
    /// File category; `None` for directories.
    pub category: Option<bf_core::FileCategory>,
    /// Last change of a file as a Windows FILETIME; 0 when it is not known and for directories.
    pub modified: i64,
    /// How the node changed since the snapshot being compared against; `None` when not
    /// comparing or nothing changed.
    pub diff: Option<DiffDto>,
}

/// One sunburst ring segment as sent to the UI. `id` is `u32::MAX` for the merged "other" arc,
/// whose `name` is empty and `size` the sum of the merged children.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct SunburstArcDto {
    pub id: u32,
    /// Node index of the parent arc (the focused node for the first ring).
    pub parent: u32,
    pub name: String,
    /// Logical size of the subtree in bytes.
    pub size: u64,
    /// Ring number; 1 is the innermost ring.
    pub depth: u8,
    /// Start angle in radians, clockwise from 12 o'clock.
    pub start: f32,
    pub end: f32,
    pub is_dir: bool,
    /// File category; `None` for directories and the "other" arc.
    pub category: Option<bf_core::FileCategory>,
    /// Last change of a file as a Windows FILETIME; 0 when it is not known, for directories and
    /// for the "other" arc.
    pub modified: i64,
    pub diff: Option<DiffDto>,
}

/// How a node differs from the snapshot being compared against.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffKind {
    Added,
    Grown,
    Shrunk,
    Unchanged,
    Removed,
}

impl From<DiffStatus> for DiffKind {
    fn from(status: DiffStatus) -> Self {
        match status {
            DiffStatus::Added => DiffKind::Added,
            DiffStatus::Grown => DiffKind::Grown,
            DiffStatus::Shrunk => DiffKind::Shrunk,
            DiffStatus::Unchanged => DiffKind::Unchanged,
            DiffStatus::Removed => DiffKind::Removed,
        }
    }
}

/// What the size of an entry does not tell about moving it.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Unseen {
    /// The folder holds more than the scan shows, and all of it goes along.
    pub incomplete: bool,
    /// The contents, or those of a file in the folder, are in a cloud and not on this disk.
    pub in_cloud: bool,
}

impl Unseen {
    pub fn of(tree: &Tree, id: NodeId) -> Self {
        let flags = tree.flags(id);
        Self {
            incomplete: flags.contains(NodeFlags::INCOMPLETE),
            in_cloud: flags.contains(NodeFlags::CLOUD),
        }
    }
}

/// Bytes and entry count of removed or added entries.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct GoneDto {
    pub bytes: u64,
    pub count: u64,
}

impl From<Gone> for GoneDto {
    fn from(g: Gone) -> Self {
        GoneDto {
            bytes: g.bytes,
            count: g.count,
        }
    }
}

/// Per-node comparison result sent with a node.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct DiffDto {
    pub status: DiffKind,
    /// Size in the snapshot; `None` for added nodes.
    pub base: Option<u64>,
    pub delta: i64,
    /// Things inside this folder that are in the snapshot but gone now.
    pub removed: Option<GoneDto>,
}

/// Builds the diff payload for a node; `None` when nothing differs.
pub fn diff_dto(diff: &SnapshotDiff, tree: &Tree, id: NodeId) -> Option<DiffDto> {
    let entry = diff.entry(tree, id);
    let gone = diff.removed_under(id);
    let removed = (gone.count > 0).then(|| GoneDto::from(gone));
    if entry.status == DiffStatus::Unchanged && removed.is_none() {
        return None;
    }
    Some(DiffDto {
        status: entry.status.into(),
        base: entry.base,
        delta: entry.delta,
        removed,
    })
}

/// A node plus, while comparing with a snapshot, how it changed.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct NodeViewDto {
    #[serde(flatten)]
    pub view: NodeView,
    pub diff: Option<DiffDto>,
}

impl NodeViewDto {
    /// Attaches the comparison result when a diff is active.
    pub fn new(view: NodeView, diff: Option<&SnapshotDiff>, tree: &Tree) -> Self {
        let dto = diff.and_then(|d| diff_dto(d, tree, NodeId(view.id)));
        NodeViewDto { view, diff: dto }
    }
}

/// Summary returned when a comparison starts.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct BaselineInfo {
    pub label: String,
    pub created_unix_ms: i64,
    pub total_delta: i64,
    pub added: GoneDto,
    pub removed: GoneDto,
}

/// The "Changes" list with what its rows do not add up to: they hold the biggest changes only.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ChangesDto {
    pub added: GoneDto,
    pub removed: GoneDto,
    pub changes: Vec<ChangeDto>,
}

impl ChangesDto {
    /// At most `limit` rows of `diff`, which compares `current` with `base`.
    pub fn new(diff: &SnapshotDiff, base: &Tree, current: &Tree, limit: usize) -> Self {
        let summary = diff.summary();
        let row = |change: &Change| ChangeDto {
            id: change.node.0,
            name: change.name(base, current).to_owned(),
            path: change.path(base, current, MAIN_SEPARATOR),
            status: change.entry.status.into(),
            base: change.entry.base,
            current: change.entry.current,
            delta: change.entry.delta,
        };
        ChangesDto {
            added: summary.added.into(),
            removed: summary.removed.into(),
            changes: diff.top_changes(current, limit).iter().map(row).collect(),
        }
    }
}

/// One row of the "Changes" list.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ChangeDto {
    /// The changed item; for something that is gone, the folder it was in.
    pub id: u32,
    pub name: String,
    pub path: String,
    pub status: DiffKind,
    pub base: Option<u64>,
    pub current: u64,
    pub delta: i64,
}

/// Instant size-grouping estimate before reading file contents from disk.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct DuplicateCandidatesDto {
    /// Number of size groups with at least two candidate files.
    pub groups: usize,
    /// Total candidate files that would be checked.
    pub files: u64,
    /// Summed size of all candidate files.
    pub bytes: u64,
}

/// One copy inside a confirmed duplicate group.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct DuplicateCopyDto {
    pub id: u32,
    pub name: String,
    pub path: String,
    /// Windows FILETIME (100-ns ticks since 1601-01-01).
    pub mtime: i64,
    pub category: FileCategory,
}

/// One confirmed group of identical files.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct DuplicateGroupDto {
    /// Logical size of each copy, in bytes.
    pub size: u64,
    /// Bytes freed by keeping one copy and removing the rest.
    pub reclaimable: u64,
    /// 64-character lowercase hex BLAKE3 content hash.
    pub hash: String,
    pub copies: Vec<DuplicateCopyDto>,
}

/// Confirmed duplicate search result sent to the UI.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct DuplicateResultDto {
    /// Up to 500 groups ordered by reclaimable space descending.
    pub groups: Vec<DuplicateGroupDto>,
    /// Total surviving duplicate groups across the whole result.
    pub total_groups: usize,
    /// Total surviving files across all duplicate groups.
    pub total_files: u64,
    /// Total reclaimable bytes across all surviving duplicate groups.
    pub reclaimable_bytes: u64,
    /// Candidate files that were skipped during hashing (unreadable, changed, links, placeholders).
    pub skipped: u64,
    /// Bytes read from disk during hashing.
    pub bytes_read: u64,
}

/// Payload of `dupes://progress`.
#[derive(Serialize, Clone, Debug)]
pub struct DupesProgressEvent {
    pub job_id: u64,
    pub progress: HashProgress,
}

/// Payload of `dupes://done`. The groups themselves come from `get_cached_duplicates`.
#[derive(Serialize, Clone, Debug)]
pub struct DupesDoneEvent {
    pub job_id: u64,
    pub total_groups: usize,
    pub reclaimable_bytes: u64,
}

/// Payload of `dupes://error` (also used for a cancelled duplicate search).
#[derive(Serialize, Clone, Debug)]
pub struct DupesErrorEvent {
    pub job_id: u64,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use bf_core::{EntryRecord, TreeBuilder};

    use super::*;

    #[test]
    fn what_a_size_does_not_tell_is_known_for_every_folder_above() {
        let mut b = TreeBuilder::new(1, "/");
        for (key, parent_key, name, flags) in [
            (2, 1, "synced", NodeFlags::DIR),
            (3, 2, "film.mkv", NodeFlags::CLOUD),
            (4, 1, "locked", NodeFlags::DIR | NodeFlags::INCOMPLETE),
            (5, 1, "notes.txt", NodeFlags::empty()),
        ] {
            b.push(EntryRecord {
                key,
                parent_key,
                name: name.into(),
                size: 1,
                alloc: 1,
                mtime: 0,
                flags,
            });
        }
        let tree = b.finish();
        let marks = [0, 1, 2, 3, 4].map(|id| {
            let unseen = Unseen::of(&tree, NodeId(id));
            (unseen.incomplete, unseen.in_cloud)
        });
        let none = (false, false);
        assert_eq!(
            marks,
            [
                (true, true),
                (false, true),
                (false, true),
                (true, false),
                none
            ]
        );
    }

    #[test]
    fn the_ui_learns_why_a_scan_has_no_result() {
        let io = |kind| ScanError::Io(io::Error::from(kind));
        for (error, cause) in [
            (ScanError::Cancelled, ScanCause::Cancelled),
            (ScanError::AccessDenied, ScanCause::Denied),
            (io(io::ErrorKind::PermissionDenied), ScanCause::Denied),
            (io(io::ErrorKind::NotFound), ScanCause::Missing),
            (io(io::ErrorKind::TimedOut), ScanCause::Other),
            (ScanError::NotNtfs, ScanCause::Other),
        ] {
            let message = error.to_string();
            assert_eq!(ScanProblem::from(error), ScanProblem { cause, message });
        }
    }

    #[test]
    fn a_failed_scan_is_one_flat_object() {
        let event = ScanErrorEvent {
            scan_id: 7,
            problem: ScanError::AccessDenied.into(),
        };
        assert_eq!(
            serde_json::to_value(event).unwrap(),
            serde_json::json!({ "scan_id": 7, "cause": "denied", "message": "access denied" })
        );
    }
}
