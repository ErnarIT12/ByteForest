//! What may be moved to the Recycle Bin / Trash, and the checks on the disk right before it.

use std::collections::{HashMap, HashSet};
use std::fs::{self, Metadata};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};

use bf_core::{NodeFlags, NodeId, Removed, Tree};
use bf_scan::{DuplicateOutcome, FileId, FileStamp};

use crate::commands::{
    case_insensitive_names, lineage, native_path, node_id_checked, with_live_scan,
};
use crate::places;
use crate::state::AppState;

/// Most copies of one duplicate group that are looked at to find one that stays.
const MAX_KEPT_CHECKED: usize = 64;

/// What a plan needs to know about the finished scan.
#[derive(Clone, Copy)]
struct Scanned<'a> {
    tree: &'a Tree,
    /// Where the scanned folder led when the scan started.
    real_root: Option<&'a Path>,
    /// The duplicates found in this scan, for requests that rely on a copy staying behind.
    duplicates: Option<&'a DuplicateOutcome>,
}

/// An item of a live scan that may be moved to the trash, with everything needed to tell right
/// before the move that the path still leads to it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct TrashTarget {
    root: PathBuf,
    real_root: Option<PathBuf>,
    rel_parent: Vec<String>,
    path: PathBuf,
    seen: Seen,
}

/// What the scan saw at the path. The path alone does not tell that something else took its
/// place since.
#[derive(Debug, PartialEq, Eq)]
struct Seen {
    is_dir: bool,
    is_link: bool,
    copy: Option<VerifiedCopy>,
}

/// A file whose contents were found to be identical with others.
#[derive(Clone, Debug, PartialEq, Eq)]
struct VerifiedCopy {
    stamp: FileStamp,
    /// Identical files that are to stay; one of them must still be there unchanged. Empty when
    /// the request covers every copy.
    kept: Arc<[(PathBuf, FileStamp)]>,
}

impl Seen {
    /// Refuses when `found`, which is at `path` now, is not what the scan saw.
    fn check(&self, path: &Path, found: &Metadata) -> Result<(), String> {
        if is_directory(found) != self.is_dir || (found.is_symlink() && !self.is_link) {
            return Err("This item changed since the scan. Rescan to refresh.".to_owned());
        }
        let Some(copy) = &self.copy else {
            return Ok(());
        };
        if FileStamp::of(found) != copy.stamp {
            return Err(
                "This copy changed after it was compared. Search for duplicates again.".to_owned(),
            );
        }
        let going = FileId::at(path);
        // Another path may lead to the very file that goes.
        let is_other = |kept: &Path| going.is_none() || FileId::at(kept) != going;
        let stays = |(kept, stamp): &(PathBuf, FileStamp)| {
            fs::symlink_metadata(kept)
                .is_ok_and(|meta| meta.is_file() && FileStamp::of(&meta) == *stamp)
                && is_other(kept)
        };
        if !copy.kept.is_empty() && !copy.kept.iter().any(stays) {
            return Err(
                "The copy that should stay is gone or changed. Search for duplicates again."
                    .to_owned(),
            );
        }
        Ok(())
    }
}

/// Whether `meta` describes a folder or a link to one, as the scanners count them.
fn is_directory(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_DIRECTORY;
        meta.file_attributes() & FILE_ATTRIBUTE_DIRECTORY.0 != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_dir()
    }
}

/// Keeps the folder of an item where it is until the item has been moved. While the handle is
/// open, Windows does not let anyone rename, move or delete that folder or a folder above it,
/// so a path that was checked cannot start to lead elsewhere. Other systems have no such lock.
#[derive(Debug)]
struct Pinned(
    #[cfg(windows)]
    #[allow(dead_code)]
    fs::File,
);

fn pin(folder: &Path) -> io::Result<Pinned> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_SHARE_READ, FILE_SHARE_WRITE,
        };
        fs::OpenOptions::new()
            .access_mode(FILE_LIST_DIRECTORY.0)
            .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
            .open(folder)
            .map(Pinned)
    }
    #[cfg(not(windows))]
    {
        let _ = folder;
        Ok(Pinned())
    }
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

/// Builds the [`TrashTarget`] of `node`.
fn trash_plan(
    scanned: Scanned<'_>,
    node: u32,
    copy: Option<VerifiedCopy>,
) -> Result<TrashTarget, String> {
    let tree = scanned.tree;
    let path = trash_target(tree, node)?;
    let root = native_path(tree, tree.root())?;
    let id = NodeId(node);
    let mut rel_parent: Vec<String> = lineage(tree, id)
        .skip(1)
        .take_while(|&anc| anc != tree.root())
        .map(|anc| tree.name(anc).to_owned())
        .collect();
    rel_parent.reverse();
    let flags = tree.flags(id);
    Ok(TrashTarget {
        root,
        real_root: scanned.real_root.map(Path::to_owned),
        rel_parent,
        path,
        seen: Seen {
            is_dir: flags.contains(NodeFlags::DIR),
            is_link: tree.is_link(id),
            copy,
        },
    })
}

/// The confirmed duplicates among `ids` (the outermost nodes of one request), each with the
/// copies that the request leaves in place.
fn verified_copies(
    tree: &Tree,
    ids: &[NodeId],
    duplicates: &DuplicateOutcome,
) -> HashMap<NodeId, VerifiedCopy> {
    let going: HashSet<NodeId> = ids.iter().copied().collect();
    let mut copies = HashMap::new();
    for group in &duplicates.groups {
        let mut listed = group.ids.iter().filter(|id| going.contains(id)).peekable();
        if listed.peek().is_none() {
            continue;
        }
        let kept: Arc<[_]> = group
            .ids
            .iter()
            .filter(|&&id| !tree.is_removed(id) && !tree.is_within(id, &going))
            .take(MAX_KEPT_CHECKED)
            .filter_map(|id| Some((native_path(tree, *id).ok()?, *duplicates.seen.get(id)?)))
            .collect();
        for id in listed {
            if let Some(&stamp) = duplicates.seen.get(id) {
                let kept = Arc::clone(&kept);
                copies.insert(*id, VerifiedCopy { stamp, kept });
            }
        }
    }
    copies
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

/// Why something about a path could not be read, for the person who asked to move it.
fn access_error(err: io::Error) -> String {
    match err.kind() {
        io::ErrorKind::NotFound => "This entry no longer exists. Rescan to refresh.".to_owned(),
        _ => format!("Unable to access this entry: {err}"),
    }
}

/// Checks on the disk, right before the move, that `target` still names what the scan saw:
/// the scanned folder leads where it led, no folder on the way was replaced with a link or
/// junction, and the item itself is the same. The result keeps the way there fixed and must
/// live until the move is over.
fn verify_trash_target(target: &TrashTarget) -> Result<Pinned, String> {
    let parent = target
        .path
        .parent()
        .ok_or_else(|| "A drive or filesystem root cannot be moved to the trash.".to_owned())?;
    let pinned = pin(parent).map_err(access_error)?;
    let found = fs::symlink_metadata(&target.path).map_err(access_error)?;
    let real_root = fs::canonicalize(&target.root)
        .map_err(|err| format!("Unable to verify the scan root: {err}"))?;
    let real_parent = fs::canonicalize(parent)
        .map_err(|err| format!("Unable to verify the parent folder: {err}"))?;
    if !target
        .real_root
        .as_ref()
        .is_some_and(|scanned| paths_match(scanned, &real_root))
    {
        return Err("The scanned folder leads somewhere else now. Rescan to refresh.".to_owned());
    }
    let mut expected_parent = real_root;
    for part in &target.rel_parent {
        expected_parent.push(part);
    }
    if !paths_match(&real_parent, &expected_parent) {
        return Err(
            "Refused to move item: a parent folder changed or is a symbolic link.".to_owned(),
        );
    }
    // The scanned folder itself may be a link into a protected place.
    if let Some(name) = target.path.file_name()
        && let Some(why) = places::protection_of(&real_parent.join(name))
    {
        return Err(places::refusal(why).to_owned());
    }
    target.seen.check(&target.path, &found)?;
    Ok(pinned)
}

/// Runs `f` on the live result `scan_id`; refused for snapshot results.
fn with_scanned<T>(
    state: &AppState,
    scan_id: u64,
    f: impl FnOnce(Scanned<'_>) -> Result<T, String>,
) -> Result<T, String> {
    with_live_scan(state, scan_id, |tree| {
        let real_root = state
            .tree
            .read()
            .map_err(|_| "internal error: state poisoned")?
            .as_ref()
            .and_then(|scan| scan.real_root.clone());
        f(Scanned {
            tree,
            real_root: real_root.as_deref(),
            duplicates: None,
        })
    })
}

/// The target of `node` for moving it to the trash on its own.
pub(crate) fn trash_target_live(
    state: &AppState,
    scan_id: u64,
    node: u32,
) -> Result<TrashTarget, String> {
    with_scanned(state, scan_id, |scanned| trash_plan(scanned, node, None))
}

/// Moves `target` to the Recycle Bin / Trash on a blocking thread after checking it on disk,
/// then checks it is gone.
pub(crate) async fn trash_path(target: TrashTarget) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _pinned = verify_trash_target(&target)?;
        let moved = FileId::at(&target.path);
        trash::delete(&target.path)
            .map_err(|err| format!("Could not move the item to the trash: {err}"))?;
        check_gone(&target.path, moved)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Refuses when `moved` is still at `path`. Something new there is all right: many programs
/// make the folder of their cache again as soon as it is gone.
fn check_gone(path: &Path, moved: Option<FileId>) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Unable to verify the item was removed: {err}")),
        Ok(_) if moved.is_some() && FileId::at(path) != moved => Ok(()),
        Ok(_) => Err("The item is still on disk after moving it to the trash.".to_owned()),
    }
}

/// A node of a batch with the target it resolved to (or why it has none).
pub(crate) struct PlannedItem {
    pub(crate) id: u32,
    pub(crate) parent: u32,
    pub(crate) name: String,
    /// What goes with it, for a report that must not depend on the tree still being there.
    pub(crate) totals: Removed,
    pub(crate) target: Result<TrashTarget, String>,
}

/// The outermost existing nodes of `nodes`, each with its target derived only from the tree.
fn plan_batch(scanned: Scanned<'_>, nodes: &[u32]) -> Vec<PlannedItem> {
    let ids: Vec<NodeId> = nodes.iter().map(|&n| NodeId(n)).collect();
    let ids = scanned.tree.outermost(&ids);
    let mut copies = scanned.duplicates.map_or_else(HashMap::new, |duplicates| {
        verified_copies(scanned.tree, &ids, duplicates)
    });
    ids.into_iter()
        .map(|id| PlannedItem {
            id: id.0,
            parent: scanned.tree.parent(id).map_or(0, |parent| parent.0),
            name: scanned.tree.name(id).to_owned(),
            totals: scanned.tree.removal_totals(id),
            target: trash_plan(scanned, id.0, copies.remove(&id)),
        })
        .collect()
}

/// Plans the move of `nodes`. A file that was found to be a duplicate only goes when it is
/// still the file that was compared and, unless every copy was asked for, one that stays is
/// still there.
pub(crate) fn plan_batch_live(
    state: &AppState,
    scan_id: u64,
    nodes: &[u32],
) -> Result<Vec<PlannedItem>, String> {
    with_scanned(state, scan_id, |scanned| {
        let cache = state
            .dupes_cache
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        let duplicates = cache
            .as_ref()
            .filter(|found| found.scan_id == scan_id)
            .map(|found| found.confirmed.as_ref());
        Ok(plan_batch(
            Scanned {
                duplicates,
                ..scanned
            },
            nodes,
        ))
    })
}

/// Trees shared by the tests of this module and of `trashing`.
#[cfg(test)]
pub(crate) mod fixtures {
    use bf_core::{EntryRecord, NodeFlags, Tree, TreeBuilder};

    use super::{PlannedItem, Scanned, plan_batch};

    /// The plan of moving `nodes` of `tree` in one batch.
    pub(crate) fn planned(tree: &Tree, nodes: &[u32]) -> Vec<PlannedItem> {
        let scanned = Scanned {
            tree,
            real_root: None,
            duplicates: None,
        };
        plan_batch(scanned, nodes)
    }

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
        let root = if cfg!(windows) {
            r"C:\byteforest-demo"
        } else {
            "/byteforest-demo"
        };
        let mut b = TreeBuilder::new(1, root);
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
    use bf_core::{DuplicateGroup, EntryRecord, TreeBuilder};

    /// The files of `root` as a finished scan. `names` are paths below it with `/`; a name that
    /// ends with `/` is a folder. The node of `names[i]` is `i + 1` in the result's order.
    fn scanned_tree(root: &Path, names: &[&str]) -> (Tree, HashMap<String, u32>) {
        let mut b = TreeBuilder::new(1, root.to_str().unwrap());
        let mut keys = HashMap::from([(String::new(), 1)]);
        for (i, name) in names.iter().enumerate() {
            let key = i as u64 + 2;
            let clean = name.trim_end_matches('/');
            let (parent, own) = clean.rsplit_once('/').unwrap_or(("", clean));
            b.push(EntryRecord {
                key,
                parent_key: keys[parent],
                name: own.into(),
                flags: if name.ends_with('/') {
                    NodeFlags::DIR
                } else {
                    NodeFlags::empty()
                },
                size: 4,
                alloc: 4,
                mtime: 0,
            });
            keys.insert(clean.to_owned(), key);
        }
        let tree = b.finish();
        let path_of = |id: NodeId| {
            let mut parts: Vec<&str> = lineage(&tree, id)
                .take_while(|&item| item != tree.root())
                .map(|item| tree.name(item))
                .collect();
            parts.reverse();
            parts.join("/")
        };
        let ids = (0..tree.len() as u32)
            .map(|id| (path_of(NodeId(id)), id))
            .collect();
        (tree, ids)
    }

    fn scanned<'a>(tree: &'a Tree, real_root: &'a Path) -> Scanned<'a> {
        Scanned {
            tree,
            real_root: Some(real_root),
            duplicates: None,
        }
    }

    /// A confirmed group of `names` as they are on the disk now.
    fn duplicates(root: &Path, ids: &HashMap<String, u32>, names: &[&str]) -> DuplicateOutcome {
        let stamp = |name: &str| FileStamp::of(&fs::symlink_metadata(root.join(name)).unwrap());
        DuplicateOutcome {
            groups: vec![DuplicateGroup {
                size: 4,
                hash: [7; 32],
                ids: names.iter().map(|&name| NodeId(ids[name])).collect(),
            }],
            seen: names
                .iter()
                .map(|&name| (NodeId(ids[name]), stamp(name)))
                .collect(),
            ..DuplicateOutcome::default()
        }
    }

    fn check(item: &PlannedItem) -> Result<(), String> {
        verify_trash_target(item.target.as_ref().unwrap()).map(|_| ())
    }

    #[test]
    fn an_item_that_became_something_else_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        fs::write(real.join("file"), b"real").unwrap();
        fs::create_dir(real.join("folder")).unwrap();
        let (tree, ids) = scanned_tree(&real, &["file", "folder/"]);
        let verify = |name: &str| {
            let target = trash_plan(scanned(&tree, &real), ids[name], None).unwrap();
            verify_trash_target(&target).map(|_| ())
        };
        assert_eq!(verify("file"), Ok(()));
        assert_eq!(verify("folder"), Ok(()));

        fs::remove_file(real.join("file")).unwrap();
        fs::create_dir(real.join("file")).unwrap();
        fs::remove_dir(real.join("folder")).unwrap();
        fs::write(real.join("folder"), b"now a file").unwrap();
        for name in ["file", "folder"] {
            let err = verify(name).unwrap_err();
            assert!(err.contains("changed since the scan"), "{err}");
        }

        fs::remove_file(real.join("folder")).unwrap();
        let err = verify("folder").unwrap_err();
        assert!(err.contains("no longer exists"), "{err}");
    }

    #[test]
    #[cfg(unix)]
    fn a_file_that_became_a_link_is_refused_but_a_scanned_link_can_go() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        fs::write(real.join("other"), b"real").unwrap();
        std::os::unix::fs::symlink(real.join("other"), real.join("link")).unwrap();
        let link = real.join("link");
        let found = fs::symlink_metadata(&link).unwrap();
        let seen = |is_link| Seen {
            is_dir: false,
            is_link,
            copy: None,
        };
        assert_eq!(seen(true).check(&link, &found), Ok(()));
        assert!(seen(false).check(&link, &found).is_err());
    }

    #[test]
    #[cfg(unix)]
    fn a_synced_file_that_became_a_link_is_refused_as_well() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        std::os::unix::fs::symlink(real.join("other"), real.join("file")).unwrap();
        // A cloud service marks its files as reparse points, just like links.
        let of_size = |size| {
            let mut b = TreeBuilder::new(1, real.to_str().unwrap());
            b.push(EntryRecord {
                key: 2,
                parent_key: 1,
                name: "file".into(),
                flags: NodeFlags::REPARSE,
                size,
                alloc: size,
                mtime: 0,
            });
            let tree = b.finish();
            let target = trash_plan(scanned(&tree, &real), 1, None).unwrap();
            verify_trash_target(&target).map(|_| ())
        };
        assert!(of_size(4).unwrap_err().contains("changed since the scan"));
        assert_eq!(of_size(0), Ok(()), "a link when it was scanned");
    }

    #[test]
    fn a_copy_that_changed_after_it_was_compared_stays() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        for name in ["a", "b"] {
            fs::write(real.join(name), b"same").unwrap();
        }
        let (tree, ids) = scanned_tree(&real, &["a", "b"]);
        let found = duplicates(&real, &ids, &["a", "b"]);
        let batch = Scanned {
            duplicates: Some(&found),
            ..scanned(&tree, &real)
        };
        let plan = plan_batch(batch, &[ids["b"]]);
        assert_eq!(check(&plan[0]), Ok(()));

        fs::write(real.join("b"), b"edited since").unwrap();
        let err = check(&plan[0]).unwrap_err();
        assert!(err.contains("changed after it was compared"), "{err}");
        // On its own, without relying on the comparison, the file can still go.
        let target = trash_plan(scanned(&tree, &real), ids["b"], None).unwrap();
        assert!(verify_trash_target(&target).is_ok());
    }

    #[test]
    fn a_copy_stays_when_the_one_to_keep_is_gone() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        fs::create_dir(real.join("sub")).unwrap();
        for name in ["a", "b", "sub/c"] {
            fs::write(real.join(name), b"same").unwrap();
        }
        let (tree, ids) = scanned_tree(&real, &["a", "b", "sub/", "sub/c"]);
        let found = duplicates(&real, &ids, &["a", "b", "sub/c"]);
        let batch = Scanned {
            duplicates: Some(&found),
            ..scanned(&tree, &real)
        };
        // `a` stays, so `b` and the folder with `c` may go while `a` is there.
        let request = [ids["b"], ids["sub"]];
        let plan = plan_batch(batch, &request);
        assert!(plan.iter().all(|item| check(item).is_ok()));

        fs::remove_file(real.join("a")).unwrap();
        let copy = plan.iter().find(|item| item.name == "b").unwrap();
        let err = check(copy).unwrap_err();
        assert!(err.contains("should stay is gone"), "{err}");

        // Asking for every copy is a decision of its own.
        let all = plan_batch(batch, &[ids["a"], ids["b"], ids["sub"]]);
        let copy = all.iter().find(|item| item.name == "b").unwrap();
        assert_eq!(check(copy), Ok(()));
    }

    #[test]
    fn a_copy_stays_when_the_one_to_keep_has_become_the_same_file() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().canonicalize().unwrap();
        for name in ["a", "b"] {
            fs::write(real.join(name), b"same").unwrap();
        }
        let (tree, ids) = scanned_tree(&real, &["a", "b"]);
        fs::remove_file(real.join("a")).unwrap();
        fs::hard_link(real.join("b"), real.join("a")).unwrap();
        let found = duplicates(&real, &ids, &["a", "b"]);
        let batch = Scanned {
            duplicates: Some(&found),
            ..scanned(&tree, &real)
        };
        let err = check(&plan_batch(batch, &[ids["b"]])[0]).unwrap_err();
        assert!(err.contains("should stay is gone"), "{err}");
    }

    #[test]
    #[cfg(unix)]
    fn a_scanned_folder_that_leads_elsewhere_now_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        for side in ["one", "two"] {
            fs::create_dir(base.join(side)).unwrap();
            fs::write(base.join(side).join("file"), b"real").unwrap();
        }
        let link = base.join("link");
        std::os::unix::fs::symlink(base.join("one"), &link).unwrap();
        let real = link.canonicalize().unwrap();
        let (tree, ids) = scanned_tree(&link, &["file"]);
        let target = trash_plan(scanned(&tree, &real), ids["file"], None).unwrap();
        assert!(verify_trash_target(&target).is_ok());

        fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(base.join("two"), &link).unwrap();
        let err = verify_trash_target(&target).unwrap_err();
        assert!(err.contains("leads somewhere else"), "{err}");
    }

    #[test]
    fn an_item_is_gone_also_when_a_new_one_takes_its_place() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache");
        fs::create_dir(&cache).unwrap();
        let moved = FileId::at(&cache);
        assert!(check_gone(&cache, moved).unwrap_err().contains("still on"));

        fs::rename(&cache, dir.path().join("bin")).unwrap();
        assert_eq!(check_gone(&cache, moved), Ok(()));
        fs::create_dir(&cache).unwrap();
        assert_eq!(check_gone(&cache, moved), Ok(()));
        // Where files have no number, anything at the path counts as the item.
        assert!(check_gone(&cache, None).is_err());
    }

    #[test]
    fn trash_target_refuses_root_and_removed_nodes() {
        let mut tree = nested_tree();
        assert!(trash_target(&tree, 1).is_ok());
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
        let tree = b.finish();
        let target = trash_plan(scanned(&tree, Path::new("/usr")), 1, None).unwrap();
        let err = verify_trash_target(&target).unwrap_err();
        assert!(err.contains("operating system"), "{err}");
    }

    #[test]
    fn batch_plan_refuses_the_root_and_keeps_only_outermost_nodes() {
        let tree = nested_tree();
        let plan = plan_batch(scanned(&tree, Path::new("/")), &[0, 4, 3, 1, 5]);
        let ids: Vec<u32> = plan.iter().map(|p| p.id).collect();
        assert_eq!(ids, [1, 5]);
        assert_eq!(plan[0].name, "dir");
    }

    #[test]
    fn verify_trash_target_accepts_regular_descendant_and_refuses_redirected_parent() {
        let root_dir = tempfile::tempdir().unwrap();
        let outside_dir = tempfile::tempdir().unwrap();
        let sub = root_dir.path().join("sub");
        fs::create_dir(&sub).unwrap();
        let victim = sub.join("file.txt");
        fs::write(&victim, b"real").unwrap();
        fs::write(outside_dir.path().join("file.txt"), b"outside").unwrap();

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
        let real = root_dir.path().canonicalize().unwrap();
        let target = trash_plan(scanned(&tree, &real), file_id, None).unwrap();

        // Normal nested file passes verification.
        assert!(verify_trash_target(&target).is_ok());

        // Replace `sub` with a junction (Windows) or symlink (Unix) pointing outside the scan root.
        fs::remove_dir_all(&sub).unwrap();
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
        let _ = fs::remove_dir(&sub);
        #[cfg(unix)]
        let _ = fs::remove_file(&sub);
        assert!(outside_dir.path().join("file.txt").exists());
    }
}
