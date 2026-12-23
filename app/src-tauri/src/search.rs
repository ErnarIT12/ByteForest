//! Search for files and folders in the result on screen, and how old they are.

use bf_core::{AgeTotals, FileFilter, NodeFlags, NodeId, Tree, days_before, filetime_of_unix_ms};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::{display_path, node_id_checked};
use crate::state::AppState;

/// Rows of one answer at most; whatever else matches only counts.
const MAX_MATCHES: usize = 1_000;

/// Limits between ages in one question at most.
const MAX_AGES: usize = 32;

/// What the UI looks for.
#[derive(Deserialize)]
pub struct SearchRequest {
    #[serde(flatten)]
    filter: FileFilter,
    /// Only what had not changed for this many days when the tree was read.
    unchanged_days: Option<u32>,
    /// Rows wanted; with 0 only the totals are of interest.
    limit: Option<usize>,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct FileMatch {
    id: u32,
    name: String,
    path: String,
    size: u64,
    is_dir: bool,
    /// The last change, for a folder of anything inside, as a FILETIME; 0 when no date is
    /// known.
    modified: i64,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct SearchResults {
    total: usize,
    total_bytes: u64,
    files: Vec<FileMatch>,
}

/// Looks for files or folders in the result `scan_id`, a scan or a snapshot.
#[tauri::command]
pub async fn search_files(
    state: State<'_, AppState>,
    scan_id: u64,
    filter: SearchRequest,
) -> Result<SearchResults, String> {
    let (tree, taken_unix_ms) = state.taken(scan_id)?;
    tauri::async_runtime::spawn_blocking(move || matches_in(&tree, taken_unix_ms, filter))
        .await
        .map_err(|err| err.to_string())
}

fn matches_in(tree: &Tree, taken_unix_ms: i64, request: SearchRequest) -> SearchResults {
    let SearchRequest {
        mut filter,
        unchanged_days,
        limit,
    } = request;
    filter.changed_before =
        unchanged_days.map(|days| days_before(filetime_of_unix_ms(taken_unix_ms), days));
    let found = tree.search(&filter, limit.unwrap_or(MAX_MATCHES).min(MAX_MATCHES));
    SearchResults {
        total: found.total,
        total_bytes: found.total_bytes,
        files: found
            .ids
            .into_iter()
            .map(|id| described(tree, id))
            .collect(),
    }
}

/// How much in the folder `node` of the result `scan_id` had not changed for how long when the
/// tree was read. `days` are the limits between the ages, the shortest first.
#[tauri::command]
pub async fn folder_ages(
    state: State<'_, AppState>,
    scan_id: u64,
    node: u32,
    days: Vec<u32>,
) -> Result<AgeTotals, String> {
    let (tree, taken_unix_ms) = state.taken(scan_id)?;
    tauri::async_runtime::spawn_blocking(move || ages_in(&tree, taken_unix_ms, node, &days))
        .await
        .map_err(|err| err.to_string())?
}

fn ages_in(tree: &Tree, taken_unix_ms: i64, node: u32, days: &[u32]) -> Result<AgeTotals, String> {
    if days.len() > MAX_AGES {
        return Err("too many ages".to_owned());
    }
    let taken = filetime_of_unix_ms(taken_unix_ms);
    let dates: Vec<i64> = days.iter().map(|&days| days_before(taken, days)).collect();
    tree.bytes_by_age(node_id_checked(tree, node)?, &dates)
        .ok_or_else(|| "unknown node".to_owned())
}

fn described(tree: &Tree, id: NodeId) -> FileMatch {
    let is_dir = tree.flags(id).contains(NodeFlags::DIR);
    FileMatch {
        id: id.0,
        name: tree.name(id).to_owned(),
        path: display_path(tree, id),
        size: tree.total(id).size,
        is_dir,
        modified: tree.latest_change(id).0,
    }
}

#[cfg(test)]
mod tests {
    use bf_core::{EntryRecord, TreeBuilder};
    use serde_json::json;

    use super::*;

    const TAKEN: i64 = 1_755_648_000_000;

    /// `(key, parent, name, size, days without a change, is a folder)`; `None` is an unknown
    /// date.
    type Entry<'a> = (u64, u64, &'a str, u64, Option<u32>, bool);

    fn tree(entries: &[Entry]) -> Tree {
        let mut b = TreeBuilder::new(0, "/work");
        for &(key, parent_key, name, size, days, is_dir) in entries {
            b.push(EntryRecord {
                key,
                parent_key,
                name: name.to_owned(),
                size,
                alloc: size,
                mtime: days.map_or(0, |days| days_before(filetime_of_unix_ms(TAKEN), days)),
                flags: if is_dir {
                    NodeFlags::DIR
                } else {
                    NodeFlags::empty()
                },
            });
        }
        b.finish()
    }

    fn sample() -> Tree {
        tree(&[
            (1, 0, "build", 0, Some(400), true),
            (2, 1, "old.iso", 50, Some(400), false),
            (3, 1, "new.iso", 70, Some(3), false),
            (4, 0, "undated.iso", 90, None, false),
        ])
    }

    fn search(tree: &Tree, request: serde_json::Value) -> SearchResults {
        let mut full = json!({ "name": "", "extension": "", "min_size": 0 });
        full.as_object_mut()
            .unwrap()
            .extend(request.as_object().unwrap().clone());
        matches_in(tree, TAKEN, serde_json::from_value(full).unwrap())
    }

    fn names(found: &SearchResults) -> Vec<&str> {
        found.files.iter().map(|file| file.name.as_str()).collect()
    }

    #[test]
    fn age_counts_back_from_when_the_tree_was_read() {
        let tree = sample();
        let old = search(&tree, json!({ "unchanged_days": 365 }));
        assert_eq!(names(&old), ["old.iso"]);
        assert_eq!((old.total, old.total_bytes), (1, 50));
        assert_eq!(
            names(&search(&tree, json!({ "unchanged_days": 2 }))),
            ["new.iso", "old.iso"]
        );
        // A number no calendar knows finds nothing instead of everything.
        assert_eq!(
            search(&tree, json!({ "unchanged_days": u32::MAX })).total,
            0
        );
    }

    #[test]
    fn sizes_by_age_are_those_of_a_search_for_the_same_days() {
        let tree = sample();
        let ages = ages_in(&tree, TAKEN, 0, &[2, 365]).unwrap();
        assert_eq!((ages.steps, ages.unknown), (vec![0, 70, 50], 90));
        let older_than = |days: u32| search(&tree, json!({ "unchanged_days": days })).total_bytes;
        assert_eq!((older_than(2), older_than(365)), (70 + 50, 50));
        // Exactly as old as a limit is not older, in both.
        let ages = ages_in(&tree, TAKEN, 0, &[3, 400]).unwrap();
        assert_eq!((ages.steps, older_than(3)), (vec![70, 50, 0], 50));
    }

    #[test]
    fn sizes_by_age_are_refused_for_what_is_not_there_and_for_endless_lists() {
        let tree = sample();
        assert!(ages_in(&tree, TAKEN, 77, &[1]).is_err());
        assert!(ages_in(&tree, TAKEN, 0, &[1; MAX_AGES]).is_ok());
        assert!(ages_in(&tree, TAKEN, 0, &[1; MAX_AGES + 1]).is_err());
    }

    #[test]
    fn rows_come_in_the_wanted_order_and_tell_the_last_change() {
        let tree = sample();
        let found = search(&tree, json!({ "sort": "modified_asc" }));
        assert_eq!(names(&found), ["old.iso", "new.iso", "undated.iso"]);
        assert_eq!(found.files[2].modified, 0);
        let folder = search(&tree, json!({ "kind": "folders" }));
        assert_eq!(names(&folder), ["build"]);
        assert_eq!(folder.files[0].modified, found.files[1].modified);
    }

    #[test]
    fn a_request_can_ask_for_fewer_rows_or_only_for_the_totals_but_not_for_more() {
        let tree = sample();
        let totals = search(&tree, json!({ "limit": 0 }));
        assert_eq!((totals.total, totals.total_bytes), (3, 210));
        assert_eq!(names(&totals), [""; 0]);
        assert_eq!(
            names(&search(&tree, json!({ "limit": 1 }))),
            ["undated.iso"]
        );
        let many: Vec<_> = (1..=MAX_MATCHES as u64 + 5)
            .map(|key| (key, 0, "x", 1, None, false))
            .collect();
        let found = search(&self::tree(&many), json!({ "limit": 1_000_000 }));
        assert_eq!((found.total, found.files.len()), (1_005, 1_000));
    }
}
