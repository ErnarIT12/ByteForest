//! What could be cleaned up in the result on screen.
//!
//! Suggestions only name what there is. Whatever the user takes from them goes through the
//! same list, confirmation and checks as everything else that is moved to the trash.

use std::sync::Arc;

use bf_core::{CleanupLevel, CleanupRule, NodeFlags, NodeId, SuggestOptions, Suggestion, Tree};
use serde::Serialize;
use tauri::State;

use crate::commands::display_path;
use crate::state::{AppState, CompletedScan};
use crate::trashing::{MAX_DISCARD_IDS, protection_of_node};

/// Items of one group that can be looked at; the others only count.
const LISTED_ITEMS: usize = 1_000;
/// Smaller items are not worth a line.
const MIN_BYTES: u64 = 1 << 20;

/// A file or folder that could go.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct CleanupItem {
    id: u32,
    name: String,
    path: String,
    /// Space it takes on the disk.
    bytes: u64,
    is_dir: bool,
    /// The latest known change of anything in it, as a FILETIME; 0 when no date is known.
    newest: i64,
}

/// Everything that one rule found.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct CleanupGroup {
    rule: CleanupRule,
    level: CleanupLevel,
    /// Space that all items take together, also those that are not listed.
    bytes: u64,
    count: usize,
    /// The largest items.
    items: Vec<CleanupItem>,
    /// What can be taken all at once: the largest items the list has room for. Empty unless
    /// the group is safe.
    ids: Vec<u32>,
}

/// What could be cleaned up in the result `scan_id`, a scan or a snapshot.
#[tauri::command]
pub async fn cleanup_suggestions(
    state: State<'_, AppState>,
    scan_id: u64,
) -> Result<Vec<CleanupGroup>, String> {
    let (tree, taken_unix_ms) = taken(&state, scan_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        groups_of(&tree, taken_unix_ms, |id| {
            protection_of_node(&tree, id).is_some()
        })
    })
    .await
    .map_err(|err| err.to_string())
}

/// The tree of the result `scan_id` and when it was read from the disk.
fn taken(state: &AppState, scan_id: u64) -> Result<(Arc<Tree>, i64), String> {
    let guard = state
        .tree
        .read()
        .map_err(|_| "internal error: state poisoned")?;
    let result: &CompletedScan = guard
        .as_ref()
        .filter(|result| result.id == scan_id)
        .ok_or("scan results have changed")?;
    Ok((Arc::clone(&result.tree), result.taken_unix_ms))
}

/// The suggestions for `tree` without what `is_protected` keeps on the disk.
fn groups_of(
    tree: &Tree,
    taken_unix_ms: i64,
    is_protected: impl Fn(NodeId) -> bool,
) -> Vec<CleanupGroup> {
    let options = SuggestOptions::at_unix_ms(taken_unix_ms, MIN_BYTES);
    tree.cleanup_suggestions(&options)
        .into_iter()
        .filter_map(|group| {
            let level = group.rule.level();
            let mut found = group.items;
            if level != CleanupLevel::Manual {
                found.retain(|item| !is_protected(item.id));
            }
            let all_at_once = if level == CleanupLevel::Safe {
                MAX_DISCARD_IDS
            } else {
                0
            };
            (!found.is_empty()).then(|| CleanupGroup {
                rule: group.rule,
                level,
                bytes: found
                    .iter()
                    .fold(0, |sum, item| sum.saturating_add(item.bytes)),
                count: found.len(),
                ids: found
                    .iter()
                    .take(all_at_once)
                    .map(|item| item.id.0)
                    .collect(),
                items: found
                    .iter()
                    .take(LISTED_ITEMS)
                    .map(|item| described(tree, item))
                    .collect(),
            })
        })
        .collect()
}

fn described(tree: &Tree, item: &Suggestion) -> CleanupItem {
    CleanupItem {
        id: item.id.0,
        name: tree.name(item.id).to_owned(),
        path: display_path(tree, item.id),
        bytes: item.bytes,
        is_dir: tree.flags(item.id).contains(NodeFlags::DIR),
        newest: item.newest,
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use bf_core::{EntryRecord, ProtectedPlaces, TreeBuilder};

    use super::*;
    use crate::places::{linux_places, mac_places, windows_places};
    use crate::state::Source;

    const MIB: u64 = 1 << 20;
    const DAY_MS: i64 = 86_400_000;
    const TAKEN: i64 = 1_755_648_000_000;

    /// Files of one MiB, `days` old when the tree was read; the folders come by themselves.
    fn tree(root: &str, days: i64, files: &[String]) -> Tree {
        let changed = SuggestOptions::at_unix_ms(TAKEN - days * DAY_MS, 0).as_of;
        let mut keys = std::collections::HashMap::from([(String::new(), 0u64)]);
        let mut b = TreeBuilder::new(0, root);
        for file in files {
            let ends = file
                .match_indices('/')
                .map(|(at, _)| at)
                .chain([file.len()]);
            for end in ends {
                let path = &file[..end];
                let next = keys.len() as u64;
                if keys.contains_key(path) {
                    continue;
                }
                let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
                let is_file = end == file.len();
                b.push(EntryRecord {
                    key: next,
                    parent_key: keys[folder],
                    name: name.to_owned(),
                    size: u64::from(is_file) * MIB,
                    alloc: u64::from(is_file) * MIB,
                    mtime: changed,
                    flags: if is_file {
                        NodeFlags::empty()
                    } else {
                        NodeFlags::DIR
                    },
                });
                keys.insert(path.to_owned(), next);
            }
        }
        b.finish()
    }

    fn files(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|path| (*path).to_owned()).collect()
    }

    #[test]
    fn groups_come_with_paths_and_sizes() {
        let paths = [
            "a/Cargo.toml",
            "a/target/x",
            "a/target/y",
            "w/package.json",
            "w/yarn.lock",
        ];
        let mut all = files(&paths);
        all.push("w/node_modules/z".to_owned());
        let tree = tree("/work", 3, &all);
        let groups = groups_of(&tree, TAKEN, |_| false);
        let rules: Vec<_> = groups
            .iter()
            .map(|group| (group.rule, group.level))
            .collect();
        assert_eq!(
            rules,
            [
                (CleanupRule::BuildOutput, CleanupLevel::Safe),
                (CleanupRule::Dependencies, CleanupLevel::Review),
            ]
        );
        let output = &groups[0];
        assert_eq!((output.bytes, output.count), (2 * MIB, 1));
        let item = &output.items[0];
        assert_eq!(
            (item.name.as_str(), item.bytes, item.is_dir),
            ("target", 2 * MIB, true)
        );
        assert_eq!(Path::new(&item.path), Path::new("/work/a/target"));
        assert_eq!(output.ids, [item.id]);
        // Only what is safe can be taken all at once.
        assert!(groups[1].ids.is_empty());
        assert_eq!(groups[1].items.len(), 1);
    }

    #[test]
    fn protected_places_are_left_out_and_do_not_count() {
        let tree = tree(
            "/w",
            3,
            &files(&["a/Cargo.toml", "a/target/x", "b/Cargo.toml", "b/target/y"]),
        );
        let all = groups_of(&tree, TAKEN, |_| false);
        assert_eq!((all[0].count, all[0].bytes), (2, 2 * MIB));
        let kept = NodeId(all[0].ids[0]);
        let rest = groups_of(&tree, TAKEN, |id| id == kept);
        assert_eq!((rest[0].count, rest[0].bytes), (1, MIB));
        assert_eq!(rest[0].ids, [all[0].ids[1]]);
        assert!(groups_of(&tree, TAKEN, |_| true).is_empty());
        // What the system frees itself is shown with the way to do so.
        let bin = super::tests::tree("C:", 3, &files(&["$Recycle.Bin/x"]));
        let groups = groups_of(&bin, TAKEN, |_| true);
        assert_eq!(groups[0].level, CleanupLevel::Manual);
        assert!(groups[0].ids.is_empty());
    }

    #[test]
    fn a_long_group_lists_the_largest_and_counts_the_rest() {
        let all: Vec<String> = (0..1_200)
            .flat_map(|i| [format!("{i}/Cargo.toml"), format!("{i}/target/x")])
            .collect();
        let groups = groups_of(&tree("/w", 3, &all), TAKEN, |_| false);
        assert_eq!(groups[0].count, 1_200);
        assert_eq!(groups[0].bytes, 1_200 * MIB);
        assert_eq!(groups[0].items.len(), LISTED_ITEMS);
        assert_eq!(groups[0].ids.len(), 1_200);
    }

    #[test]
    fn everything_suggested_may_be_moved() {
        let home = |home: &str, paths: &[&str]| -> Vec<String> {
            paths.iter().map(|path| format!("{home}/{path}")).collect()
        };
        let windows =
            windows_places(|name| (name == "USERPROFILE").then(|| r"C:\Users\me".to_owned()));
        let mut on_windows = home(
            "Users/me",
            &[
                "AppData/Local/Temp/a/x",
                "AppData/Local/CrashDumps/x.dmp",
                "AppData/Local/D3DSCache/x",
                "AppData/Local/npm-cache/_cacache/x",
                "AppData/Local/Microsoft/Windows/WER/ReportQueue/x",
                "AppData/Roaming/Chat/Local Storage/x",
                "AppData/Roaming/Chat/Cache/x",
                ".cache/huggingface/hub/models--a/x",
                "Downloads/setup.exe",
            ],
        );
        on_windows.extend(files(&[
            "Windows/Temp/x",
            "Windows/Minidump/x.dmp",
            "Windows/MEMORY.DMP",
            "ProgramData/Microsoft/Windows/WER/ReportQueue/a/x",
        ]));
        let mac = mac_places(&["/Users/me".to_owned()]);
        let mut on_mac = home(
            "Users/me",
            &[
                "Library/Caches/com.example/x",
                "Library/Developer/Xcode/DerivedData/App/x",
                "Library/Logs/DiagnosticReports/x.ips",
                "Library/Application Support/Chat/Local Storage/x",
                "Library/Application Support/Chat/Cache/x",
                ".npm/_cacache/x",
                "Downloads/a.dmg",
            ],
        );
        on_mac.extend(files(&[
            "private/tmp/a/x",
            "private/var/folders/a/b/T/c/x",
            "cores/core.1",
        ]));
        let linux = linux_places(&["/home/me".to_owned()]);
        let mut on_linux = home(
            "home/me",
            &[".cache/some-app/x", ".cache/pip/x", ".npm/_cacache/x"],
        );
        on_linux.extend(files(&[
            "root/.cache/pip/x",
            "tmp/a/x",
            "var/tmp/a/x",
            "var/crash/x",
        ]));

        let check = |root: &str, all: &[String], places: &ProtectedPlaces, separator| {
            let tree = tree(root, 90, all);
            let groups = groups_of(&tree, TAKEN, |_| false);
            let items = groups.iter().flat_map(|group| &group.items);
            let mut count = 0;
            for item in items {
                let path = tree.path_of(NodeId(item.id), separator);
                assert_eq!(places.check(&path), None, "{path}");
                count += 1;
            }
            count
        };
        // Every file but the two that only prove what the cache beside them is.
        assert_eq!(
            check("C:", &on_windows, &windows, '\\'),
            on_windows.len() - 1
        );
        assert_eq!(check("/", &on_mac, &mac, '/'), on_mac.len() - 1);
        assert_eq!(check("/", &on_linux, &linux, '/'), on_linux.len());
    }

    #[test]
    fn ages_count_up_to_the_scan_and_not_to_today() {
        let state = AppState::default();
        assert!(taken(&state, 1).is_err());
        let temp = tree("/", 1, &files(&["tmp/a/x"]));
        for source in [
            Source::Live,
            Source::Snapshot {
                created_unix_ms: TAKEN,
            },
        ] {
            *state.tree.write().unwrap() = Some(CompletedScan {
                id: 1,
                tree: Arc::new(temp.clone()),
                target: "/".to_owned(),
                source,
                taken_unix_ms: TAKEN,
                real_root: None,
            });
            assert!(taken(&state, 2).is_err());
            let (tree, at) = taken(&state, 1).unwrap();
            assert_eq!(at, TAKEN);
            // One day old when it was seen, although that was long ago.
            assert!(groups_of(&tree, at, |_| false).is_empty());
        }
    }
}
