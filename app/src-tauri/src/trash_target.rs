//! What may be moved to the Recycle Bin / Trash, and the checks on the disk right before it.

use std::path::{Path, PathBuf};

use bf_core::{NodeId, Tree};

use crate::commands::{
    case_insensitive_names, lineage, native_path, node_id_checked, with_live_scan,
};
use crate::places;
use crate::state::AppState;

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
fn trash_target(tree: &Tree, node: u32) -> Result<PathBuf, String> {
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
pub(crate) async fn trash_path(target: TrashTarget) -> Result<(), String> {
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

/// A node of a batch with the target it resolved to (or why it has none).
pub(crate) struct PlannedItem {
    pub(crate) id: u32,
    pub(crate) name: String,
    pub(crate) target: Result<TrashTarget, String>,
}

/// The outermost existing nodes of `nodes`, each with its target derived only from the tree.
pub(crate) fn plan_batch(tree: &Tree, nodes: &[u32]) -> Vec<PlannedItem> {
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

/// Trees shared by the tests of this module and of `trashing`.
#[cfg(test)]
pub(crate) mod fixtures {
    use bf_core::{EntryRecord, NodeFlags, Tree, TreeBuilder};

    /// root -> dir -> { f1, sub -> f2 }, plus a root-level file.
    /// Ids: 1 dir, 2 f1, 3 sub, 4 f2, 5 top.bin.
    pub(crate) fn nested_tree() -> Tree {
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

    /// The system folder of this platform with something inside, next to an ordinary file.
    /// Ids: 1 the system folder, 2 inside it, 3 the ordinary file.
    pub(crate) fn system_tree() -> Tree {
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
}

#[cfg(test)]
mod tests {
    use super::fixtures::{nested_tree, system_tree};
    use super::*;
    use bf_core::{EntryRecord, NodeFlags, TreeBuilder};

    #[test]
    fn trash_target_refuses_root_and_removed_nodes() {
        let mut tree = nested_tree();
        assert!(trash_target(&tree, 0).is_err());
        assert!(trash_target(&tree, 99).is_err());
        tree.remove_subtree(NodeId(1)).unwrap();
        assert!(trash_target(&tree, 1).is_err());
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
    fn batch_plan_refuses_the_root_and_keeps_only_outermost_nodes() {
        let tree = nested_tree();
        let plan = plan_batch(&tree, &[0, 4, 3, 1, 5]);
        let ids: Vec<u32> = plan.iter().map(|p| p.id).collect();
        assert_eq!(ids, [1, 5]);
        assert_eq!(plan[0].name, "dir");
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
