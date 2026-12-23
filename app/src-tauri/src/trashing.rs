//! Moving items to the Recycle Bin / Trash.
//!
//! The front end names nodes of the shown scan; every path is derived here from the tree,
//! checked against the disk right before the move, and never taken from the front end.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use bf_core::{NodeFlags, NodeId, Protection, SortKey, Tree, diff};
use serde::Serialize;
use tauri::State;

use crate::commands::{
    SNAPSHOT_READ_ONLY, case_insensitive_names, current_tree, display_path, lineage, native_path,
    node_id_checked, with_live_scan,
};
use crate::places;
use crate::state::{AppState, Source};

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
/// Refuses the scanned root, filesystem roots, protected places and entries without a usable
/// native path.
pub fn trash_target(tree: &Tree, node: u32) -> Result<PathBuf, String> {
    let id = node_id_checked(tree, node)?;
    if id == tree.root() {
        return Err("The scanned root cannot be moved to the trash.".to_owned());
    }
    let path = native_path(tree, id)?;
    if path.parent().is_none() || path.file_name().is_none() {
        return Err("A drive or filesystem root cannot be moved to the trash.".to_owned());
    }
    if let Some(why) = places::protection_of(&path) {
        return Err(places::refusal(why).to_owned());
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
    // The scanned folder itself may be a link into a protected place.
    if let Some(name) = target.path.file_name()
        && let Some(why) = places::protection_of(&canonical_parent.join(name))
    {
        return Err(places::refusal(why).to_owned());
    }
    Ok(())
}

/// The target of `node` for moving it to the trash; refused for snapshot results.
pub(crate) fn trash_target_live(
    state: &AppState,
    scan_id: u64,
    node: u32,
) -> Result<TrashTarget, String> {
    with_live_scan(state, scan_id, |tree| trash_plan(tree, node))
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
    use bf_core::{EntryRecord, TreeBuilder};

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
    fn trash_target_refuses_root_and_removed_nodes() {
        let mut tree = nested_tree();
        assert!(trash_target(&tree, 0).is_err());
        assert!(trash_target(&tree, 99).is_err());
        tree.remove_subtree(NodeId(1)).unwrap();
        assert!(trash_target(&tree, 1).is_err());
    }

    /// The system folder of this platform with something inside, next to an ordinary file.
    /// Ids: 1 the system folder, 2 inside it, 3 the ordinary file.
    fn system_tree() -> Tree {
        let (root, system) = if cfg!(windows) {
            ("C:", "Windows")
        } else {
            ("/", "usr")
        };
        let rec = |key, parent_key, name: &str, flags| EntryRecord {
            key,
            parent_key,
            name: name.into(),
            flags,
            size: 0,
            alloc: 0,
            mtime: 0,
        };
        let mut b = TreeBuilder::new(1, root);
        b.push(rec(2, 1, system, NodeFlags::DIR));
        b.push(rec(3, 2, "inside", NodeFlags::empty()));
        b.push(rec(4, 1, "byteforest-scratch.bin", NodeFlags::empty()));
        b.finish()
    }

    #[test]
    fn trash_target_refuses_protected_places() {
        let tree = system_tree();
        for node in [1, 2] {
            let err = trash_target(&tree, node).unwrap_err();
            assert!(err.contains("operating system"), "{err}");
        }
        assert!(trash_target(&tree, 3).is_ok());
    }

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
    #[cfg(unix)]
    fn a_link_into_a_protected_place_is_refused_before_the_move() {
        let dir = tempfile::tempdir().unwrap();
        let link = dir.path().join("link");
        std::os::unix::fs::symlink("/usr", &link).unwrap();
        let mut b = TreeBuilder::new(1, link.to_str().unwrap());
        b.push(EntryRecord {
            key: 2,
            parent_key: 1,
            name: "bin".into(),
            flags: NodeFlags::DIR,
            size: 0,
            alloc: 0,
            mtime: 0,
        });
        let target = trash_plan(&b.finish(), 1).unwrap();
        let err = verify_trash_target(&target).unwrap_err();
        assert!(err.contains("operating system"), "{err}");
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
}
