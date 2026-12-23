//! Finds entries of an earlier scan again in the shown one, so that a new scan of a location
//! can keep what belongs to it. Node ids only mean something within one scan; paths last.

use std::path::MAIN_SEPARATOR;

use bf_core::{NodeFlags, Tree};
use serde::Deserialize;
use tauri::State;

use crate::commands::current_tree;
use crate::state::AppState;
use crate::trashing::MAX_DISCARD_IDS;

/// An entry as an earlier scan described it.
#[derive(Deserialize, Debug)]
pub struct KnownEntry {
    /// Its full path, as `display_path` writes it.
    path: String,
    is_dir: bool,
}

/// The names that lead from the root called `root` to `path`; `None` unless it is below.
fn names_below<'a>(root: &str, path: &'a str) -> Option<Vec<&'a str>> {
    let below = path.strip_prefix(root)?;
    let below = if root.ends_with(MAIN_SEPARATOR) {
        below
    } else {
        below.strip_prefix(MAIN_SEPARATOR)?
    };
    let names: Vec<&str> = below.split(MAIN_SEPARATOR).collect();
    (!names.contains(&"")).then_some(names)
}

fn find_entries(tree: &Tree, entries: &[KnownEntry]) -> Vec<Option<u32>> {
    let root = tree.name(tree.root());
    let (at, paths): (Vec<usize>, Vec<Vec<&str>>) = entries
        .iter()
        .enumerate()
        .filter_map(|(at, entry)| Some((at, names_below(root, &entry.path)?)))
        .unzip();
    let mut found = vec![None; entries.len()];
    for (at, node) in at.into_iter().zip(tree.find_paths(&paths)) {
        found[at] = node
            .filter(|&id| tree.flags(id).contains(NodeFlags::DIR) == entries[at].is_dir)
            .map(|id| id.0);
    }
    found
}

/// The node of each of `entries` in the result `scan_id`; `None` for one that is gone, or that
/// turned from a file into a folder or the other way round.
#[tauri::command]
pub async fn find_nodes(
    state: State<'_, AppState>,
    scan_id: u64,
    entries: Vec<KnownEntry>,
) -> Result<Vec<Option<u32>>, String> {
    if entries.len() > MAX_DISCARD_IDS {
        return Err(format!("Too many items (at most {MAX_DISCARD_IDS})."));
    }
    let tree = current_tree(&state, Some(scan_id))?;
    tauri::async_runtime::spawn_blocking(move || find_entries(&tree, &entries))
        .await
        .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use bf_core::{EntryRecord, NodeId, TreeBuilder};

    use super::*;
    use crate::commands::display_path;

    /// Ids: 1 dir, 2 dir/a file, 3 a file.
    fn tree_at(root: &str) -> Tree {
        let mut b = TreeBuilder::new(1, root);
        for (key, parent_key, name, flags) in [
            (2, 1, "dir", NodeFlags::DIR),
            (3, 2, "a file", NodeFlags::empty()),
            (4, 1, "a file", NodeFlags::empty()),
        ] {
            b.push(EntryRecord {
                key,
                parent_key,
                name: name.into(),
                flags,
                size: 1,
                alloc: 1,
                mtime: 0,
            });
        }
        b.finish()
    }

    /// The nodes of `paths`, all of them files unless they end in "dir".
    fn find(tree: &Tree, paths: &[String]) -> Vec<Option<u32>> {
        let entries: Vec<KnownEntry> = paths
            .iter()
            .map(|path| KnownEntry {
                path: path.clone(),
                is_dir: path.ends_with("dir"),
            })
            .collect();
        find_entries(tree, &entries)
    }

    #[test]
    fn every_entry_is_found_by_the_path_it_is_shown_with() {
        let sep = MAIN_SEPARATOR;
        for root in [
            "C:".to_owned(),
            format!("{sep}home{sep}me"),
            sep.to_string(),
        ] {
            let tree = tree_at(&root);
            let paths: Vec<String> = (1..4).map(|id| display_path(&tree, NodeId(id))).collect();
            assert_eq!(find(&tree, &paths), [Some(1), Some(2), Some(3)], "{root}");
        }
    }

    #[test]
    fn only_paths_below_the_root_lead_somewhere() {
        let sep = MAIN_SEPARATOR;
        let root = format!("{sep}data");
        let paths = [
            root.clone(),
            format!("{root}{sep}"),
            format!("{root}{sep}{sep}a file"),
            format!("{root}{sep}a file{sep}"),
            format!("{root} two{sep}a file"),
            format!("{sep}elsewhere{sep}a file"),
            format!("{root}{sep}..{sep}data{sep}a file"),
            "a file".to_owned(),
            String::new(),
        ];
        assert_eq!(find(&tree_at(&root), &paths), [None; 9]);
    }

    #[test]
    fn a_file_that_became_a_folder_is_another_entry() {
        let tree = tree_at("C:");
        let shown = |id| KnownEntry {
            path: display_path(&tree, NodeId(id)),
            is_dir: id != 1,
        };
        assert_eq!(find_entries(&tree, &[shown(1), shown(3)]), [None, None]);
    }
}
