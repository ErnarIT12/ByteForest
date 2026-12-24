use bf_core::{DiffStatus, EntryRecord, Gone, NodeFlags, NodeId, Tree, TreeBuilder, diff};

/// `(path, size)`; paths use `/`, a trailing `/` marks a directory. Parents must come first.
fn build(items: &[(&str, u64)]) -> Tree {
    let mut b = TreeBuilder::new(0, "root");
    let mut keys: std::collections::HashMap<String, u64> = std::collections::HashMap::new();
    keys.insert(String::new(), 0);
    for (i, (path, size)) in items.iter().enumerate() {
        let is_dir = path.ends_with('/');
        let trimmed = path.trim_end_matches('/');
        let (parent, name) = match trimmed.rsplit_once('/') {
            Some((p, n)) => (p.to_string(), n),
            None => (String::new(), trimmed),
        };
        let key = i as u64 + 1;
        keys.insert(trimmed.to_string(), key);
        b.push(EntryRecord {
            key,
            parent_key: keys[&parent],
            name: name.to_string(),
            size: *size,
            alloc: *size,
            mtime: 0,
            flags: if is_dir {
                NodeFlags::DIR
            } else {
                NodeFlags::empty()
            },
        });
    }
    b.finish()
}

fn find(t: &Tree, path: &str) -> NodeId {
    let mut cur = t.root();
    for part in path.split('/').filter(|p| !p.is_empty()) {
        cur = t
            .children_ids(cur)
            .find(|&c| t.name(c) == part)
            .unwrap_or_else(|| panic!("no {part} in {path}"));
    }
    cur
}

fn base() -> Tree {
    build(&[
        ("a/", 0),
        ("a/same.bin", 100),
        ("a/grow.bin", 100),
        ("a/shrink.bin", 500),
        ("a/old.bin", 40),
        ("b/", 0),
        ("b/deep/", 0),
        ("b/deep/gone1", 10),
        ("b/deep/gone2", 20),
        ("c.txt", 7),
    ])
}

fn current() -> Tree {
    build(&[
        ("a/", 0),
        ("a/same.bin", 100),
        ("a/grow.bin", 1100),
        ("a/shrink.bin", 100),
        ("a/new.bin", 3000),
        ("b/", 0),
        ("c.txt", 7),
        ("n/", 0),
        ("n/x", 50),
    ])
}

#[test]
fn diff_classifies_added_grown_shrunk_and_unchanged() {
    let (b, c) = (base(), current());
    let d = diff(&b, &c, false);
    let st = |p: &str| d.entry(&c, find(&c, p)).status;
    assert_eq!(st("a/same.bin"), DiffStatus::Unchanged);
    assert_eq!(st("a/grow.bin"), DiffStatus::Grown);
    assert_eq!(st("a/shrink.bin"), DiffStatus::Shrunk);
    assert_eq!(st("a/new.bin"), DiffStatus::Added);
    assert_eq!(st("n"), DiffStatus::Added);
    assert_eq!(st("n/x"), DiffStatus::Added);
    assert_eq!(st("c.txt"), DiffStatus::Unchanged);

    let grow = d.entry(&c, find(&c, "a/grow.bin"));
    assert_eq!(
        (grow.base, grow.current, grow.delta),
        (Some(100), 1100, 1000)
    );
    let shrink = d.entry(&c, find(&c, "a/shrink.bin"));
    assert_eq!(shrink.delta, -400);
    let added = d.entry(&c, find(&c, "a/new.bin"));
    assert_eq!((added.base, added.delta), (None, 3000));
}

#[test]
fn directory_delta_is_net_of_all_changes_below() {
    let (b, c) = (base(), current());
    let d = diff(&b, &c, false);
    // +1000 -400 +3000 -40
    assert_eq!(d.entry(&c, find(&c, "a")).delta, 3560);
    assert_eq!(d.entry(&c, find(&c, "b")).delta, -30);
    let s = d.summary();
    assert_eq!(s.base_total, 100 + 100 + 500 + 40 + 30 + 7);
    assert_eq!(s.total_delta, 3560 - 30 + 50);
    assert_eq!(d.entry(&c, c.root()).delta, s.total_delta);
}

#[test]
fn removed_under_aggregates_nested_removals() {
    let (b, c) = (base(), current());
    let d = diff(&b, &c, false);
    // b/deep (dir + 2 files) is gone from b.
    assert_eq!(
        d.removed_under(find(&c, "b")),
        Gone {
            bytes: 30,
            count: 3
        }
    );
    // old.bin is gone from a.
    assert_eq!(
        d.removed_under(find(&c, "a")),
        Gone {
            bytes: 40,
            count: 1
        }
    );
    // The root sees both.
    assert_eq!(
        d.removed_under(c.root()),
        Gone {
            bytes: 70,
            count: 4
        }
    );
    assert_eq!(d.summary().removed, d.removed_under(c.root()));
    assert_eq!(d.removed_under(find(&c, "c.txt")), Gone::default());
}

#[test]
fn summary_counts_top_level_added_entries() {
    let (b, c) = (base(), current());
    let s = diff(&b, &c, false).summary();
    // a/new.bin plus the folder n with its file.
    assert_eq!(
        s.added,
        Gone {
            bytes: 3050,
            count: 3
        }
    );
}

#[test]
fn case_sensitive_matching_treats_different_case_as_added_and_removed() {
    let b = build(&[("Docs/", 0), ("Docs/A.TXT", 10)]);
    let c = build(&[("docs/", 0), ("docs/a.txt", 25)]);
    let d = diff(&b, &c, false);
    assert_eq!(d.entry(&c, find(&c, "docs")).status, DiffStatus::Added);
    assert_eq!(d.removed_under(c.root()).bytes, 10);
}

#[test]
fn case_insensitive_matching_pairs_names_that_differ_in_case() {
    let b = build(&[("Docs/", 0), ("Docs/A.TXT", 10)]);
    let c = build(&[("docs/", 0), ("docs/a.txt", 25)]);
    let d = diff(&b, &c, true);
    let e = d.entry(&c, find(&c, "docs/a.txt"));
    assert_eq!(
        (e.status, e.base, e.delta),
        (DiffStatus::Grown, Some(10), 15)
    );
    assert_eq!(d.removed_under(c.root()), Gone::default());
}

#[test]
fn file_and_directory_with_the_same_name_do_not_match() {
    let b = build(&[("x", 10)]);
    let c = build(&[("x/", 0), ("x/inner", 5)]);
    let d = diff(&b, &c, false);
    assert_eq!(d.entry(&c, find(&c, "x")).status, DiffStatus::Added);
    assert_eq!(d.removed_under(c.root()).bytes, 10);
}

#[test]
fn roots_match_even_when_named_differently() {
    let b = TreeBuilder::new(0, "C:").finish();
    let c = TreeBuilder::new(0, "D:").finish();
    let d = diff(&b, &c, false);
    assert_eq!(d.entry(&c, c.root()).status, DiffStatus::Unchanged);
}

#[test]
fn removed_current_nodes_are_not_compared() {
    let b = build(&[("a/", 0), ("a/f", 100)]);
    let mut c = build(&[("a/", 0), ("a/f", 100), ("a/g", 9)]);
    let g = find(&c, "a/g");
    c.remove_subtree(g).unwrap();
    let d = diff(&b, &c, false);
    assert_eq!(d.summary().total_delta, 0);
    assert_eq!(d.summary().added, Gone::default());
    assert!(d.top_changes(&c, 10).is_empty());
}

#[test]
fn unknown_node_id_gives_unchanged_entry() {
    let (b, c) = (base(), current());
    let d = diff(&b, &c, false);
    assert_eq!(d.entry(&c, NodeId(9999)).status, DiffStatus::Unchanged);
}

/// Names and signed sizes of the listed changes; `(gone)` marks what is only in the base tree.
fn listed(b: &Tree, c: &Tree, limit: usize) -> Vec<(String, i64)> {
    diff(b, c, false)
        .top_changes(c, limit)
        .iter()
        .map(|change| {
            let name = match change.gone {
                Some(gone) => format!("{} (gone)", b.name(gone)),
                None => c.name(change.node).to_string(),
            };
            (name, change.entry.delta)
        })
        .collect()
}

fn names(b: &Tree, c: &Tree) -> Vec<String> {
    listed(b, c, 100)
        .into_iter()
        .map(|(name, _)| name)
        .collect()
}

#[test]
fn top_changes_list_what_grew_and_what_shrank_by_size() {
    // Not listed: what did not change, the root, n/x (inside the new folder n) and b, whose
    // whole loss is the folder that is gone from it.
    let expected = [
        ("a", 3560),
        ("new.bin", 3000),
        ("grow.bin", 1000),
        ("shrink.bin", -400),
        ("n", 50),
        ("old.bin (gone)", -40),
        ("deep (gone)", -30),
    ];
    let found = listed(&base(), &current(), 100);
    assert_eq!(
        found,
        expected.map(|(name, delta)| (name.to_string(), delta))
    );
}

#[test]
fn something_gone_leads_to_the_folder_it_was_in() {
    let (b, c) = (base(), current());
    let changes = diff(&b, &c, false).top_changes(&c, 100);
    let deep = changes
        .iter()
        .find(|change| change.gone == Some(find(&b, "b/deep")))
        .unwrap();
    assert_eq!(deep.node, find(&c, "b"));
    assert_eq!(deep.entry.status, DiffStatus::Removed);
    assert_eq!((deep.entry.base, deep.entry.current), (Some(30), 0));
    assert_eq!(deep.name(&b, &c), "deep");
    assert_eq!(deep.path(&b, &c, '/'), "root/b/deep");

    let new = changes
        .iter()
        .find(|change| change.node == find(&c, "a/new.bin"))
        .unwrap();
    assert_eq!(new.name(&b, &c), "new.bin");
    assert_eq!(new.path(&b, &c, '/'), "root/a/new.bin");
}

#[test]
fn top_changes_respect_the_limit() {
    let (b, c) = (base(), current());
    assert_eq!(listed(&b, &c, 2), listed(&b, &c, 100)[..2]);
    assert!(listed(&b, &c, 0).is_empty());
}

#[test]
fn top_changes_hide_folders_explained_by_one_item_below() {
    let b = build(&[("a/", 0), ("a/b/", 0), ("a/b/old", 10), ("z", 1)]);
    let c = build(&[
        ("a/", 0),
        ("a/b/", 0),
        ("a/b/old", 10),
        ("a/b/big", 5000),
        ("z", 1),
    ]);
    assert_eq!(names(&b, &c), ["big"]);
    assert_eq!(names(&c, &b), ["big (gone)"]);
}

#[test]
fn top_changes_keep_a_folder_when_no_single_item_reaches_99_percent() {
    let small = build(&[("a/", 0), ("a/f", 1)]);
    // The folder changes by 1000; the larger file explains 98.9%.
    let big = build(&[("a/", 0), ("a/f", 1), ("a/g", 989), ("a/h", 11)]);
    assert_eq!(names(&small, &big), ["a", "g", "h"]);
    assert_eq!(names(&big, &small), ["a", "g (gone)", "h (gone)"]);

    // At exactly 99% the folder is hidden.
    let big = build(&[("a/", 0), ("a/f", 1), ("a/g", 990), ("a/h", 10)]);
    assert_eq!(names(&small, &big), ["g", "h"]);
    assert_eq!(names(&big, &small), ["g (gone)", "h (gone)"]);
}

#[test]
fn top_changes_hide_folders_above_a_new_or_missing_folder() {
    let without = build(&[("a/", 0), ("a/f", 1)]);
    let with = build(&[("a/", 0), ("a/f", 1), ("a/n/", 0), ("a/n/x", 700)]);
    assert_eq!(names(&without, &with), ["n"]);
    assert_eq!(names(&with, &without), ["n (gone)"]);
}

#[test]
fn only_a_change_in_the_same_direction_explains_a_folder() {
    // The folder grew by 100: twenty new files of 50, and one of 900 that is gone.
    let new: Vec<String> = (0..20).map(|i| format!("a/{i}")).collect();
    let items: Vec<(&str, u64)> = std::iter::once(("a/", 0))
        .chain(new.iter().map(|path| (path.as_str(), 50)))
        .collect();
    let found = listed(&build(&[("a/", 0), ("a/f", 900)]), &build(&items), 100);
    assert_eq!(found[0], ("f (gone)".to_string(), -900));
    assert_eq!(found[1], ("a".to_string(), 100));
    assert_eq!(found.len(), 22);
}

#[test]
fn a_folder_that_only_exchanged_its_content_is_not_listed_itself() {
    let b = build(&[("a/", 0), ("a/f", 500)]);
    let c = build(&[("a/", 0), ("a/g", 500)]);
    assert_eq!(names(&b, &c), ["f (gone)", "g"]);
}
