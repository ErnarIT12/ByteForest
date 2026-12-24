//! Moving items to the Recycle Bin / Trash.
//!
//! The front end names nodes of the shown scan; every path is derived here from the tree,
//! checked against the disk right before the move, and never taken from the front end.

use std::collections::HashSet;
use std::sync::{Arc, PoisonError};
use std::time::{Duration, Instant};

use bf_core::{NodeFlags, NodeId, Protection, Removed, SortKey, Tree, diff, sort_duplicate_groups};
use bf_scan::{CancelToken, DuplicateOutcome};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Window, WindowEvent};

use crate::commands::{
    case_insensitive_names, current_tree, display_path, native_path, node_id_checked,
    with_live_scan,
};
use crate::dto::Unseen;
use crate::duplicates::MAX_DUPLICATE_GROUPS;
use crate::places;
use crate::state::{AppState, Source};
use crate::trash_target::{
    PlannedItem, TrashTarget, plan_batch_live, trash_path, trash_target_live,
};

/// What `move_node_to_trash` removed from the tree.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct TrashResult {
    bytes: u64,
    files: u64,
    dirs: u64,
    /// Parent of the removed node.
    parent: u32,
    /// The neighbour in the parent's size order, which the UI selects afterwards. `None` when
    /// the folder is empty now: selecting the folder would make it the next target.
    next: Option<u32>,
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

impl MovedItem {
    fn new(id: u32, parent: u32, removed: Removed) -> Self {
        Self {
            id,
            bytes: removed.bytes,
            files: removed.files,
            dirs: removed.dirs,
            parent,
        }
    }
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
    /// The batch ended early; what is in neither list was left alone.
    stopped: bool,
    bytes: u64,
    files: u64,
    dirs: u64,
}

impl BatchTrashResult {
    fn new(moved: Vec<MovedItem>, failed: Vec<FailedItem>, stopped: bool) -> Self {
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
            stopped,
        }
    }
}

/// Payload of `trash://progress`.
#[derive(Serialize, Clone, Debug)]
pub struct TrashProgressEvent {
    scan_id: u64,
    /// Items that had their turn, moved or not.
    done: usize,
    total: usize,
}

/// Shortest time between two progress events of a batch.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);

/// Most node ids a Discard Pile command accepts at once.
pub(crate) const MAX_DISCARD_IDS: usize = 10_000;

/// One row of the Discard Pile.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct DiscardItem {
    id: u32,
    name: String,
    path: String,
    size: u64,
    is_dir: bool,
    /// The duplicate finder compared this file, which only holds for the scan it is part of.
    verified_copy: bool,
    #[serde(flatten)]
    unseen: Unseen,
}

/// A node that was asked for but must stay on the disk.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct RefusedItem {
    id: u32,
    name: String,
    protection: Protection,
}

/// Identical files that would all go.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct LastCopies {
    /// One of the files.
    id: u32,
    name: String,
    copies: usize,
}

/// The queued items that still exist, nested ones folded into their ancestor.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct DiscardSummary {
    items: Vec<DiscardItem>,
    count: usize,
    bytes: u64,
    /// The room that the items take up on the disk, which is what emptying the bin frees.
    alloc: u64,
    /// Protected places among the queued nodes; they are never part of `items`.
    refused: Vec<RefusedItem>,
    /// Confirmed duplicates of which no copy would stay, in the order of the duplicate search
    /// and at most as many as it lists.
    last_copies: Vec<LastCopies>,
    last_copies_total: usize,
}

fn checked_batch(nodes: &[u32]) -> Result<(), String> {
    if nodes.len() > MAX_DISCARD_IDS {
        Err(format!("Too many items (at most {MAX_DISCARD_IDS})."))
    } else {
        Ok(())
    }
}

/// Why `id` must stay on the disk, or `None`.
pub(crate) fn protection_of_node(tree: &Tree, id: NodeId) -> Option<Protection> {
    native_path(tree, id)
        .ok()
        .and_then(|path| places::protection_of(&path))
}

/// Builds the summary of the outermost existing nodes among `nodes`. Protected places are
/// left out first, so one of them cannot swallow an allowed item inside it.
fn discard_summary_of(
    tree: &Tree,
    nodes: &[u32],
    duplicates: Option<&DuplicateOutcome>,
) -> DiscardSummary {
    let mut ids = Vec::with_capacity(nodes.len());
    let mut refused = Vec::new();
    for &node in nodes {
        let Ok(id) = node_id_checked(tree, node) else {
            continue;
        };
        match protection_of_node(tree, id) {
            Some(protection) => refused.push(RefusedItem {
                id: node,
                name: tree.name(id).to_owned(),
                protection,
            }),
            None => ids.push(id),
        }
    }
    let outermost = tree.outermost(&ids);
    let (bytes, alloc) = outermost.iter().fold((0u64, 0u64), |(bytes, alloc), &id| {
        let total = tree.total(id);
        (
            bytes.saturating_add(total.size),
            alloc.saturating_add(total.alloc),
        )
    });
    let going: HashSet<NodeId> = outermost.iter().copied().collect();
    let groups = duplicates.map_or(&[][..], |found| &found.groups);
    let mut lost = tree.groups_without_survivor(groups, &going);
    sort_duplicate_groups(&mut lost);
    let compared: HashSet<NodeId> = groups
        .iter()
        .flat_map(|group| group.ids.iter().copied())
        .filter(|id| going.contains(id))
        .collect();
    let items: Vec<DiscardItem> = outermost
        .into_iter()
        .map(|id| DiscardItem {
            id: id.0,
            name: tree.name(id).to_owned(),
            path: display_path(tree, id),
            size: tree.total(id).size,
            is_dir: tree.flags(id).contains(NodeFlags::DIR),
            verified_copy: compared.contains(&id),
            unseen: Unseen::of(tree, id),
        })
        .collect();
    DiscardSummary {
        count: items.len(),
        bytes,
        alloc,
        items,
        refused,
        last_copies_total: lost.len(),
        last_copies: lost
            .into_iter()
            .take(MAX_DUPLICATE_GROUPS)
            .map(|group| LastCopies {
                id: group.ids[0].0,
                name: tree.name(group.ids[0]).to_owned(),
                copies: group.ids.len(),
            })
            .collect(),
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
    let duplicates = state
        .dupes_cache
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()
        .filter(|found| found.scan_id == scan_id)
        .map(|found| Arc::clone(&found.confirmed));
    tauri::async_runtime::spawn_blocking(move || {
        discard_summary_of(&tree, &nodes, duplicates.as_deref())
    })
    .await
    .map_err(|err| err.to_string())
}

/// Removes every node of `ids` that still exists from `tree`; ids that are already gone or
/// refuse removal are skipped.
fn remove_all(tree: &mut Tree, ids: &[u32]) -> Vec<MovedItem> {
    let nodes: Vec<NodeId> = ids.iter().copied().map(NodeId).collect();
    let removed = tree.remove_subtrees(&nodes);
    if removed.len() < ids.len() {
        let missing = ids.len() - removed.len();
        tracing::warn!("{missing} moved items could not be removed from the tree");
    }
    removed
        .into_iter()
        .map(|(id, removed)| {
            let parent = tree.parent(id).map_or(0, |parent| parent.0);
            MovedItem::new(id.0, parent, removed)
        })
        .collect()
}

/// The child of `parent` that took the place of a removed one: what followed it by size, or
/// what came before if it was the last.
fn neighbour(tree: &Tree, parent: u32, position: Option<usize>) -> Option<u32> {
    let position = position?;
    let at = |offset: usize| {
        tree.children(NodeId(parent), SortKey::SizeDesc, offset, 1)
            .first()
            .map(|child| child.id)
    };
    at(position).or_else(|| at(position.checked_sub(1)?))
}

/// What the baseline needs after a removal: the snapshot tree and the changed live tree.
type BaselineRecompute = Option<(Arc<Tree>, Arc<Tree>)>;

/// What a removal changed in memory.
struct Applied {
    moved: Vec<MovedItem>,
    /// See [`TrashResult::next`]; only looked up for a single item.
    next: Option<u32>,
    recompute: BaselineRecompute,
}

/// Removes `ids` (already moved to the trash) from the shown tree, under one lock for the whole
/// batch. `None` when `scan_id` is no longer the shown live result, whether or not something is
/// being scanned: until that scan is done, its tree stays on screen.
fn apply_removals(state: &AppState, scan_id: u64, ids: &[u32]) -> Option<Applied> {
    let mut guard = state.tree.write().ok()?;
    let scan = guard
        .as_mut()
        .filter(|scan| scan.id == scan_id && scan.source == Source::Live)?;
    // Copy-on-write: clones the tree only if a reader still holds the previous `Arc`.
    let tree = Arc::make_mut(&mut scan.tree);
    let position = match ids {
        [only] => node_id_checked(tree, *only)
            .ok()
            .and_then(|id| tree.child_position(id, SortKey::SizeDesc)),
        _ => None,
    };
    let moved = remove_all(tree, ids);
    let next = moved
        .first()
        .and_then(|item| neighbour(tree, item.parent, position));
    // The comparison must reflect the removal; it is recomputed off the locks.
    let recompute = if moved.is_empty() {
        None
    } else {
        state
            .baseline
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .as_ref()
            .filter(|b| b.scan_id == scan_id)
            .map(|b| (Arc::clone(&b.base), Arc::clone(&scan.tree)))
    };
    Some(Applied {
        moved,
        next,
        recompute,
    })
}

/// Whether anything is on its way to the trash.
fn is_moving(state: &AppState) -> bool {
    Arc::strong_count(&state.moves) > 1
}

/// Keeps the window open while something is being moved. The front end asks whether that is to
/// be stopped, and quits then.
pub fn hold_window(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event
        && is_moving(&window.state::<AppState>())
        && window.emit("close-held", ()).is_ok()
    {
        api.prevent_close();
    }
}

/// Moves a node to the Recycle Bin / Trash and removes it from the in-memory tree.
#[tauri::command]
pub async fn move_node_to_trash(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
) -> Result<TrashResult, String> {
    let _moving = Arc::clone(&state.moves);
    let path = trash_target_live(&state, scan_id, node)?;
    trash_path(path).await?;

    let applied = apply_removals(&state, scan_id, &[node])
        .ok_or("The item was moved to the trash, but the scan results changed.")?;
    let item = applied.moved.into_iter().next().ok_or("unknown node")?;
    if let Some((base, current)) = applied.recompute {
        refresh_baseline(&state, scan_id, base, current).await;
    }
    Ok(TrashResult {
        bytes: item.bytes,
        files: item.files,
        dirs: item.dirs,
        parent: item.parent,
        next: applied.next,
    })
}

/// Marks a batch as running for as long as it lives: `cancel_trash` finds its token, and a
/// second batch is refused.
struct RunningBatch<'a> {
    state: &'a AppState,
    token: CancelToken,
}

impl<'a> RunningBatch<'a> {
    fn begin(state: &'a AppState) -> Result<Self, String> {
        let mut job = state
            .trash_job
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if job.is_some() {
            return Err("Items are already being moved.".to_owned());
        }
        let token = CancelToken::new();
        *job = Some(token.clone());
        Ok(Self { state, token })
    }
}

impl Drop for RunningBatch<'_> {
    fn drop(&mut self) {
        *self
            .state
            .trash_job
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = None;
    }
}

/// What a batch did on the disk.
struct BatchRun {
    moved: Vec<MovedItem>,
    failed: Vec<FailedItem>,
    /// It ended before every item had its turn.
    stopped: bool,
}

/// Hands the planned items to `move_one`, one at a time, while `go_on` allows the next one. A
/// failure does not stop the others. `progress` gets the number of items that had their turn.
async fn run_batch(
    plan: Vec<PlannedItem>,
    go_on: impl Fn() -> bool,
    mut progress: impl FnMut(usize),
    move_one: impl AsyncFn(TrashTarget) -> Result<(), String>,
) -> BatchRun {
    let mut run = BatchRun {
        moved: Vec::new(),
        failed: Vec::new(),
        stopped: false,
    };
    for (turn, item) in plan.into_iter().enumerate() {
        if !go_on() {
            run.stopped = true;
            break;
        }
        let outcome = match item.target {
            Ok(target) => move_one(target).await,
            Err(error) => Err(error),
        };
        match outcome {
            Ok(()) => run
                .moved
                .push(MovedItem::new(item.id, item.parent, item.totals)),
            Err(error) => run.failed.push(FailedItem {
                id: item.id,
                name: item.name,
                error,
            }),
        }
        progress(turn + 1);
    }
    run
}

/// Takes what a batch moved out of the shown tree. The report covers it in any case, also when
/// another result has taken the place of that tree.
fn settle_batch(
    state: &AppState,
    scan_id: u64,
    run: BatchRun,
) -> (BatchTrashResult, BaselineRecompute) {
    let ids: Vec<u32> = run.moved.iter().map(|item| item.id).collect();
    let applied = (!ids.is_empty())
        .then(|| apply_removals(state, scan_id, &ids))
        .flatten();
    let (moved, recompute) = match applied {
        Some(applied) => (applied.moved, applied.recompute),
        None => (run.moved, None),
    };
    let report = BatchTrashResult::new(moved, run.failed, run.stopped);
    (report, recompute)
}

/// Moves several nodes to the Recycle Bin / Trash, one at a time so a failure does not stop
/// the others, then removes the ones that moved from the in-memory tree in a single step.
/// `cancel_trash` and a new scan end the batch before its next item. Emits `trash://progress`.
#[tauri::command]
pub async fn move_nodes_to_trash(
    app: AppHandle,
    state: State<'_, AppState>,
    scan_id: u64,
    nodes: Vec<u32>,
) -> Result<BatchTrashResult, String> {
    checked_batch(&nodes)?;
    let _moving = Arc::clone(&state.moves);
    let batch = RunningBatch::begin(&state)?;
    let plan = plan_batch_live(&state, scan_id, &nodes)?;
    let total = plan.len();
    let mut reported: Option<Instant> = None;
    let progress = |done| {
        let due = reported.is_none_or(|at| at.elapsed() >= PROGRESS_INTERVAL);
        if due || done == total {
            reported = Some(Instant::now());
            let event = TrashProgressEvent {
                scan_id,
                done,
                total,
            };
            let _ = app.emit("trash://progress", event);
        }
    };
    let go_on =
        || !batch.token.is_cancelled() && with_live_scan(&state, scan_id, |_| Ok(())).is_ok();
    let run = run_batch(plan, go_on, progress, trash_path).await;
    let (report, recompute) = settle_batch(&state, scan_id, run);
    drop(batch);
    if let Some((base, current)) = recompute {
        refresh_baseline(&state, scan_id, base, current).await;
    }
    Ok(report)
}

/// Ends the running batch before its next item, if there is one.
#[tauri::command]
pub fn cancel_trash(state: State<'_, AppState>) {
    let job = state
        .trash_job
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    if let Some(token) = job.as_ref() {
        token.cancel();
    }
}

/// Recomputes the comparison for `current` and swaps it in, unless the tree or the baseline
/// changed in the meantime. A failure leaves the old diff, whose per-node sizes still follow
/// the live tree; only the summary and the "removed" counts lag until the next compare.
async fn refresh_baseline(state: &AppState, scan_id: u64, base: Arc<Tree>, current: Arc<Tree>) {
    let (base_for_diff, compared) = (Arc::clone(&base), Arc::clone(&current));
    let fresh = tauri::async_runtime::spawn_blocking(move || {
        diff(&base_for_diff, &compared, case_insensitive_names())
    })
    .await;
    let Ok(fresh) = fresh else {
        tracing::warn!("recomputing the snapshot comparison failed");
        return;
    };
    // Lock order: tree, baseline.
    let shown = state.tree.read().unwrap_or_else(PoisonError::into_inner);
    let unchanged = shown
        .as_ref()
        .is_some_and(|scan| scan.id == scan_id && Arc::ptr_eq(&scan.tree, &current));
    if !unchanged {
        return;
    }
    let mut guard = state
        .baseline
        .write()
        .unwrap_or_else(PoisonError::into_inner);
    if let Some(b) = guard
        .as_mut()
        .filter(|b| b.scan_id == scan_id && Arc::ptr_eq(&b.base, &base))
    {
        b.diff = Arc::new(fresh);
    }
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};

    use bf_core::{DuplicateGroup, EntryRecord, ExclusionSet, TreeBuilder};
    use tauri::async_runtime::block_on;

    use super::*;
    use crate::state::CompletedScan;
    use crate::trash_target::fixtures::{nested_tree, planned, system_tree};

    /// The app with `tree` as the live result `scan_id`.
    fn showing(scan_id: u64, tree: Tree) -> AppState {
        let state = AppState::default();
        state.scan.lock().unwrap().id = scan_id;
        *state.tree.write().unwrap() = Some(CompletedScan {
            id: scan_id,
            tree: Arc::new(tree),
            target: "C:".into(),
            source: Source::Live,
            taken_unix_ms: 0,
            real_root: None,
        });
        state
    }

    fn ids(moved: &[MovedItem]) -> Vec<u32> {
        moved.iter().map(|item| item.id).collect()
    }

    #[test]
    fn discard_summary_names_protected_places_instead_of_queuing_them() {
        let tree = system_tree();
        let summary = discard_summary_of(&tree, &[1, 3], None);
        assert_eq!(summary.items.len(), 1);
        assert_eq!(summary.items[0].id, 3);
        assert_eq!(summary.refused.len(), 1);
        assert_eq!(summary.refused[0].id, 1);
        assert_eq!(summary.refused[0].protection, Protection::System);
    }

    #[test]
    fn discard_summary_folds_nested_items_and_drops_stale_ids() {
        let mut tree = nested_tree();
        tree.remove_subtree(NodeId(5)).unwrap();
        let summary = discard_summary_of(&tree, &[4, 3, 1, 5, 0, 999, 1], None);
        assert_eq!(summary.count, 1);
        assert_eq!(summary.items[0].id, 1);
        assert_eq!(summary.items[0].name, "dir");
        assert!(summary.items[0].is_dir);
        assert_eq!(summary.bytes, 30);
        assert_eq!(summary.items[0].size, 30);
    }

    #[test]
    fn the_summary_tells_how_much_room_the_items_take_up_on_the_disk() {
        // As large as it looks, compressed, and only in the cloud.
        let sizes = [(100, 104), (50, 10), (70, 0)];
        let mut builder = TreeBuilder::new(1, "C:");
        for (key, (size, alloc)) in (2..).zip(sizes) {
            builder.push(EntryRecord {
                key,
                parent_key: 1,
                name: format!("file {key}"),
                flags: NodeFlags::empty(),
                size,
                alloc,
                mtime: 0,
            });
        }
        let tree = builder.finish();
        let summary = discard_summary_of(&tree, &[1, 2, 3], None);
        assert_eq!((summary.bytes, summary.alloc), (220, 114));
    }

    #[test]
    fn the_summary_tells_what_the_list_does_not_show() {
        let marks = |tree: &Tree| -> Vec<(u32, Unseen)> {
            let items = discard_summary_of(tree, &[1, 5], None).items;
            items.iter().map(|item| (item.id, item.unseen)).collect()
        };
        let plain = Unseen {
            incomplete: false,
            in_cloud: false,
        };
        let mut tree = nested_tree();
        assert_eq!(marks(&tree), [(1, plain), (5, plain)]);
        let hidden = ExclusionSet::from_patterns(&["f2"], "", true);
        tree.apply_exclusions(&hidden, true);
        let partly_seen = Unseen {
            incomplete: true,
            ..plain
        };
        assert_eq!(marks(&tree), [(1, partly_seen), (5, plain)]);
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
        let result =
            BatchTrashResult::new(vec![item(1, 30, 2, 2), item(5, 100, 1, 0)], failed, false);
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
    fn the_neighbour_by_size_is_offered_after_a_removal() {
        // Largest first: 5 top.bin (100), 1 dir (30).
        let mut tree = nested_tree();
        let position = tree.child_position(NodeId(5), SortKey::SizeDesc);
        remove_all(&mut tree, &[5]);
        assert_eq!(neighbour(&tree, 0, position), Some(1));

        // Nothing follows the smallest item, so the one before it is offered.
        let mut tree = nested_tree();
        let position = tree.child_position(NodeId(1), SortKey::SizeDesc);
        remove_all(&mut tree, &[1]);
        assert_eq!(neighbour(&tree, 0, position), Some(5));

        // An emptied folder has no neighbour; its parent is never offered instead.
        let mut tree = nested_tree();
        let position = tree.child_position(NodeId(4), SortKey::SizeDesc);
        remove_all(&mut tree, &[4]);
        assert_eq!(neighbour(&tree, 3, position), None);
    }

    #[test]
    fn the_summary_names_files_of_which_no_copy_would_stay() {
        let tree = nested_tree();
        let group = |hash, raw: &[u32]| DuplicateGroup {
            size: 10,
            hash: [hash; 32],
            ids: raw.iter().copied().map(NodeId).collect(),
        };
        let found = DuplicateOutcome {
            groups: vec![group(1, &[2, 5]), group(2, &[2, 4])],
            ..DuplicateOutcome::default()
        };
        // One copy of the first group lies in the queued folder, the other beside it.
        let summary = discard_summary_of(&tree, &[1], Some(&found));
        assert_eq!(summary.last_copies_total, 1);
        assert_eq!(summary.last_copies[0].name, "f1");
        assert_eq!(summary.last_copies[0].copies, 2);
        let summary = discard_summary_of(&tree, &[1, 5], Some(&found));
        assert_eq!(summary.last_copies_total, 2);
        assert_eq!(
            discard_summary_of(&tree, &[2], Some(&found)).last_copies,
            []
        );
        assert_eq!(discard_summary_of(&tree, &[1, 5], None).last_copies, []);
        let copies = |nodes: &[u32], found| -> Vec<bool> {
            let items = discard_summary_of(&tree, nodes, found).items;
            items.iter().map(|item| item.verified_copy).collect()
        };
        // A folder with a copy inside was chosen for itself.
        assert_eq!(copies(&[1, 5], Some(&found)), [false, true]);
        assert_eq!(copies(&[1, 5], None), [false, false]);
    }

    #[test]
    fn a_failure_does_not_stop_a_batch_and_every_turn_is_reported() {
        let plan = planned(&nested_tree(), &[2, 3, 5]);
        let turns = RefCell::new(Vec::new());
        let calls = Cell::new(0);
        let run = block_on(run_batch(
            plan,
            || true,
            |done| turns.borrow_mut().push(done),
            async |_| {
                calls.set(calls.get() + 1);
                if calls.get() == 2 {
                    Err("locked".to_owned())
                } else {
                    Ok(())
                }
            },
        ));
        assert!(!run.stopped);
        assert_eq!(ids(&run.moved), [2, 5]);
        assert_eq!(run.failed.len(), 1);
        assert_eq!((run.failed[0].id, run.failed[0].name.as_str()), (3, "sub"));
        assert_eq!(*turns.borrow(), [1, 2, 3]);
    }

    #[test]
    fn a_stopped_batch_leaves_the_rest_alone_and_says_what_it_moved() {
        let state = showing(1, nested_tree());
        let batch = RunningBatch::begin(&state).unwrap();
        let plan = planned(&nested_tree(), &[2, 3, 5]);
        let run = block_on(run_batch(
            plan,
            || !batch.token.is_cancelled(),
            |_| (),
            async |_| {
                // Asked to stop while the first item is on its way.
                batch.token.cancel();
                Ok(())
            },
        ));
        assert!(run.stopped);
        let (report, _) = settle_batch(&state, 1, run);
        assert!(report.stopped);
        assert_eq!(ids(&report.moved), [2]);
        assert_eq!(report.failed, []);
        assert_eq!((report.bytes, report.files), (10, 1));
        let shown = state.tree.read().unwrap();
        let tree = &shown.as_ref().unwrap().tree;
        assert!(tree.is_removed(NodeId(2)));
        assert!(!tree.is_removed(NodeId(3)));
    }

    #[test]
    fn a_batch_is_reported_even_when_its_result_was_replaced() {
        let moved = || {
            let plan = planned(&nested_tree(), &[1, 5]);
            block_on(run_batch(plan, || true, |_| (), async |_| Ok(())))
        };
        // Another result is on screen by now: it stays as it is.
        let state = showing(2, nested_tree());
        let (report, _) = settle_batch(&state, 1, moved());
        assert_eq!(ids(&report.moved), [1, 5]);
        assert_eq!((report.bytes, report.files, report.dirs), (130, 3, 2));
        let shown = state.tree.read().unwrap();
        assert!(!shown.as_ref().unwrap().tree.is_removed(NodeId(1)));
        drop(shown);

        // A scan that is merely running has not replaced anything yet.
        let state = showing(1, nested_tree());
        state.scan.lock().unwrap().id = 2;
        let (report, _) = settle_batch(&state, 1, moved());
        assert_eq!((report.bytes, report.files, report.dirs), (130, 3, 2));
        let shown = state.tree.read().unwrap();
        assert!(shown.as_ref().unwrap().tree.is_removed(NodeId(1)));
    }

    #[test]
    fn only_one_batch_runs_at_a_time() {
        let state = AppState::default();
        let first = RunningBatch::begin(&state).unwrap();
        assert!(RunningBatch::begin(&state).is_err());
        drop(first);
        assert!(RunningBatch::begin(&state).is_ok());
    }

    #[test]
    fn moves_count_until_the_last_one_has_ended() {
        let state = AppState::default();
        assert!(!is_moving(&state));
        let (first, second) = (Arc::clone(&state.moves), Arc::clone(&state.moves));
        drop(first);
        assert!(is_moving(&state));
        drop(second);
        assert!(!is_moving(&state));
    }

    #[test]
    fn batches_over_the_limit_are_refused() {
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS]).is_ok());
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS + 1]).is_err());
    }
}
