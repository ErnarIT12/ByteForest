//! Moving items to the Recycle Bin / Trash.
//!
//! The front end names nodes of the shown scan; every path is derived here from the tree,
//! checked against the disk right before the move, and never taken from the front end.

use std::sync::Arc;

use bf_core::{NodeFlags, NodeId, Protection, SortKey, Tree, diff};
use serde::Serialize;
use tauri::State;

use crate::commands::{
    SNAPSHOT_READ_ONLY, case_insensitive_names, current_tree, display_path, native_path,
    node_id_checked, with_live_scan,
};
use crate::places;
use crate::state::{AppState, Source};
use crate::trash_target::{plan_batch, trash_path, trash_target_live};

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

/// A node that was asked for but must stay on the disk.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct RefusedItem {
    id: u32,
    name: String,
    protection: Protection,
}

/// The queued items that still exist, nested ones folded into their ancestor.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct DiscardSummary {
    items: Vec<DiscardItem>,
    count: usize,
    bytes: u64,
    /// Protected places among the queued nodes; they are never part of `items`.
    refused: Vec<RefusedItem>,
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
fn discard_summary_of(tree: &Tree, nodes: &[u32]) -> DiscardSummary {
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
        refused,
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

/// Removes `ids` (already moved to the trash) from the shared tree under the scan, tree and
/// baseline locks, taken once for the whole batch.
fn apply_removals(state: &AppState, scan_id: u64, ids: &[u32]) -> Result<Applied, String> {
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
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .as_ref()
            .filter(|b| b.scan_id == scan_id)
            .map(|b| (Arc::clone(&b.base), Arc::clone(&scan.tree)))
    };
    drop(slot);
    Ok(Applied {
        moved,
        next,
        recompute,
    })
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

    let applied = apply_removals(&state, scan_id, &[node])?;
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
        let applied = apply_removals(&state, scan_id, &moved_ids)?;
        (applied.moved, applied.recompute)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::trash_target::fixtures::{nested_tree, system_tree};

    #[test]
    fn discard_summary_names_protected_places_instead_of_queuing_them() {
        let tree = system_tree();
        let summary = discard_summary_of(&tree, &[1, 3]);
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
    fn batches_over_the_limit_are_refused() {
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS]).is_ok());
        assert!(checked_batch(&vec![1; MAX_DISCARD_IDS + 1]).is_err());
    }
}
