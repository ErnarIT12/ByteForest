use bf_core::{
    EntryRecord, FileFilter, NodeFlags, NodeId, SearchKind, SearchSort, Tree, TreeBuilder,
};

const D: NodeFlags = NodeFlags::DIR;
const F: NodeFlags = NodeFlags::empty();

/// Keys double as node ids because nodes are pushed in key order after the root (0).
fn sample() -> Tree {
    let mut b = TreeBuilder::new(0, "root");
    for (key, parent_key, name, size, flags) in [
        (1, 0, "proj", 0, D),
        (2, 1, "node_modules", 0, D),
        (3, 2, "a.js", 100, F),
        (4, 2, "node_modules", 0, D),
        (5, 4, "b.js", 50, F),
        (6, 1, "src", 0, D),
        (7, 6, "main.rs", 10, F),
        (8, 0, "other", 0, D),
        (9, 8, "Node_Modules", 0, D),
        (10, 9, "c.js", 30, F),
        (11, 0, "disk.iso", 500, F),
        (12, 8, "x.ISO", 300, F),
        (13, 8, "y.vhd", 200, F),
        (14, 8, "z.zip", 5, F),
    ] {
        b.push(EntryRecord {
            key,
            parent_key,
            name: name.to_owned(),
            size,
            alloc: size,
            mtime: 0,
            flags,
        });
    }
    b.finish()
}

fn folders(names: &[&str]) -> FileFilter {
    FileFilter {
        kind: SearchKind::Folders,
        names: names.iter().map(|n| (*n).to_owned()).collect(),
        ..Default::default()
    }
}

#[test]
fn folder_search_counts_only_outermost_matches_and_sums_subtree_totals() {
    let t = sample();
    let found = t.search(&folders(&["node_modules"]), 10);
    assert_eq!(found.total, 2);
    assert_eq!(found.total_bytes, 180);
    let sizes: Vec<u64> = found.ids.iter().map(|&i| t.total(i).size).collect();
    assert_eq!(sizes, vec![150, 30]);
}

#[test]
fn folder_search_excludes_nested_match_inside_a_match() {
    let t = sample();
    let found = t.search(&folders(&["node_modules"]), 10);
    assert!(!found.ids.contains(&NodeId(4)));
    assert!(found.ids.contains(&NodeId(2)));
}

#[test]
fn folder_names_match_case_insensitively_and_exactly() {
    let t = sample();
    assert_eq!(t.search(&folders(&["NODE_MODULES"]), 10).total, 2);
    assert_eq!(t.search(&folders(&["node_module"]), 10).total, 0);
}

#[test]
fn folder_search_ignores_removed_folders() {
    let mut t = sample();
    t.remove_subtree(NodeId(2)).unwrap();
    let found = t.search(&folders(&["node_modules"]), 10);
    assert_eq!(found.total, 1);
    assert_eq!(found.total_bytes, 30);
}

#[test]
fn folder_search_respects_the_under_scope() {
    let t = sample();
    let mut f = folders(&["node_modules"]);
    f.under = Some(8);
    let found = t.search(&f, 10);
    assert_eq!((found.total, found.total_bytes), (1, 30));
    f.under = Some(1);
    assert_eq!(t.search(&f, 10).total_bytes, 150);
}

#[test]
fn a_folder_that_is_searched_is_not_found_in_itself() {
    let t = sample();
    let under = |under, names| {
        let mut wanted = folders(names);
        wanted.under = Some(under);
        t.search(&wanted, 10).ids
    };
    // "proj" and "other" hold these, however the folders are looked for.
    assert_eq!(under(1, &[]), [NodeId(2), NodeId(6)]);
    assert_eq!(under(8, &[]), [NodeId(9)]);
    assert_eq!(under(2, &["node_modules"]), [NodeId(4)]);
    assert_eq!(under(6, &[]), []);
}

#[test]
fn folder_search_min_size_uses_the_total_size() {
    let t = sample();
    let mut f = folders(&["node_modules"]);
    f.min_size = 100;
    let found = t.search(&f, 10);
    assert_eq!((found.total, found.total_bytes), (1, 150));
}

#[test]
fn folder_search_ignores_file_only_filters() {
    let t = sample();
    let mut f = folders(&["node_modules"]);
    f.extensions = vec!["iso".into()];
    f.extension = "zip".into();
    assert_eq!(t.search(&f, 10).total, 2);
}

#[test]
fn extensions_list_matches_any_and_merges_the_legacy_field() {
    let t = sample();
    let mut f = FileFilter {
        extensions: vec![".ISO".into(), "vhd".into()],
        ..Default::default()
    };
    let found = t.search(&f, 10);
    assert_eq!((found.total, found.total_bytes), (3, 1000));
    f.extension = "zip".into();
    let found = t.search(&f, 10);
    assert_eq!((found.total, found.total_bytes), (4, 1005));
}

#[test]
fn file_names_match_exactly_and_ignore_ascii_case() {
    let t = sample();
    let f = FileFilter {
        names: vec!["A.JS".into()],
        ..Default::default()
    };
    let found = t.search(&f, 10);
    assert_eq!(found.total, 1);
    assert_eq!(t.name(found.ids[0]), "a.js");
}

#[test]
fn total_bytes_counts_every_match_beyond_the_limit() {
    let t = sample();
    let f = FileFilter {
        extensions: vec!["iso".into(), "vhd".into()],
        ..Default::default()
    };
    let found = t.search(&f, 1);
    assert_eq!(found.ids.len(), 1);
    assert_eq!((found.total, found.total_bytes), (3, 1000));
}

#[test]
fn name_substring_search_is_case_insensitive() {
    let t = sample();
    let f = FileFilter {
        name: "  DISK".into(),
        ..Default::default()
    };
    assert_eq!(t.search(&f, 10).total, 1);
}

/// Files and folders with dates: `(key, parent, name, size, date, flags)`.
/// A Mac stores many names with the marks of a letter apart from it, a keyboard types one
/// character: "й" and "и" with a breve look the same.
#[test]
fn typed_letters_find_names_that_have_their_marks_apart() {
    let mut b = TreeBuilder::new(0, "root");
    let names = [
        "Отче\u{308}т за маи\u{306}.pdf",
        "Отчёт за июль.pdf",
        "Rene\u{301}.txt",
    ];
    for (key, name) in (1..).zip(names) {
        b.push(EntryRecord {
            key,
            parent_key: 0,
            name: name.to_owned(),
            size: 1,
            alloc: 1,
            mtime: 0,
            flags: F,
        });
    }
    let t = b.finish();
    let found = |typed: &str| {
        let filter = FileFilter {
            name: typed.to_owned(),
            ..Default::default()
        };
        let mut ids: Vec<u32> = t.search(&filter, 10).ids.iter().map(|id| id.0).collect();
        ids.sort_unstable();
        ids
    };
    assert_eq!(found("отчёт"), [1, 2]);
    assert_eq!(found("ЗА МАЙ"), [1]);
    assert_eq!(found("rené"), [3]);
    // Typed or pasted with the marks apart as well.
    assert_eq!(found("отче\u{308}т"), [1, 2]);
    // Without its mark it is another letter.
    assert_eq!(found("маи"), [0; 0]);
}

fn dated(entries: &[(u64, u64, &str, u64, i64, NodeFlags)]) -> Tree {
    let mut b = TreeBuilder::new(0, "root");
    for &(key, parent_key, name, size, mtime, flags) in entries {
        b.push(EntryRecord {
            key,
            parent_key,
            name: name.to_owned(),
            size,
            alloc: size,
            mtime,
            flags,
        });
    }
    b.finish()
}

fn some_files() -> Tree {
    dated(&[
        (1, 0, "b.txt", 10, 300, F),
        (2, 0, "C.txt", 40, 100, F),
        (3, 0, "a.txt", 20, 0, F),
        (4, 0, "d.txt", 30, 100, F),
        (5, 0, "B.TXT", 50, 200, F),
        // Nothing keeps a disk from holding such a date.
        (6, 0, "e.txt", 15, -5, F),
    ])
}

fn names_in(t: &Tree, sort: SearchSort, limit: usize) -> Vec<&str> {
    let filter = FileFilter {
        sort,
        ..Default::default()
    };
    let found = t.search(&filter, limit);
    found.ids.iter().map(|&id| t.name(id)).collect()
}

#[test]
fn matches_come_in_the_wanted_order_and_the_larger_of_two_equal_ones_first() {
    let t = some_files();
    let order = |sort| names_in(&t, sort, 10);
    assert_eq!(
        order(SearchSort::SizeDesc),
        ["B.TXT", "C.txt", "d.txt", "a.txt", "e.txt", "b.txt"]
    );
    assert_eq!(
        order(SearchSort::SizeAsc),
        ["b.txt", "e.txt", "a.txt", "d.txt", "C.txt", "B.TXT"]
    );
    assert_eq!(
        order(SearchSort::NameAsc),
        ["a.txt", "B.TXT", "b.txt", "C.txt", "d.txt", "e.txt"]
    );
    assert_eq!(
        order(SearchSort::NameDesc),
        ["e.txt", "d.txt", "C.txt", "B.TXT", "b.txt", "a.txt"]
    );
    assert_eq!(
        order(SearchSort::ModifiedAsc),
        ["C.txt", "d.txt", "B.TXT", "b.txt", "a.txt", "e.txt"]
    );
    assert_eq!(
        order(SearchSort::ModifiedDesc),
        ["b.txt", "B.TXT", "C.txt", "d.txt", "a.txt", "e.txt"]
    );
}

#[test]
fn the_order_decides_which_matches_fit_into_the_limit() {
    let t = some_files();
    assert_eq!(names_in(&t, SearchSort::ModifiedAsc, 1), ["C.txt"]);
    assert_eq!(names_in(&t, SearchSort::ModifiedDesc, 1), ["b.txt"]);
    assert_eq!(names_in(&t, SearchSort::NameAsc, 1), ["a.txt"]);
    assert_eq!(names_in(&t, SearchSort::NameDesc, 1), ["e.txt"]);
    assert_eq!(names_in(&t, SearchSort::SizeAsc, 1), ["b.txt"]);
    let found = t.search(
        &FileFilter {
            sort: SearchSort::NameAsc,
            ..Default::default()
        },
        1,
    );
    assert_eq!((found.total, found.total_bytes), (6, 165));
}

#[test]
fn an_age_filter_leaves_out_what_is_newer_or_has_no_date() {
    let t = some_files();
    let old = |before| {
        t.search(
            &FileFilter {
                changed_before: Some(before),
                sort: SearchSort::NameAsc,
                ..Default::default()
            },
            10,
        )
        .ids
        .iter()
        .map(|&id| t.name(id))
        .collect::<Vec<_>>()
    };
    assert_eq!(old(200), ["C.txt", "d.txt"]);
    assert_eq!(old(i64::MAX), ["B.TXT", "b.txt", "C.txt", "d.txt"]);
    assert_eq!(old(i64::MIN), [""; 0]);
}

#[test]
fn a_folder_is_as_old_as_the_latest_change_inside() {
    let t = dated(&[
        (1, 0, "old", 0, 50, D),
        (2, 1, "target", 0, 60, D),
        (3, 2, "x", 10, 70, F),
        (4, 0, "fresh", 0, 50, D),
        (5, 4, "target", 0, 60, D),
        (6, 5, "deep", 0, 60, D),
        (7, 6, "x", 20, 500, F),
        (8, 0, "unknown", 0, 50, D),
        (9, 8, "target", 0, 60, D),
        (10, 9, "x", 5, 0, F),
    ]);
    let mut filter = FileFilter {
        sort: SearchSort::ModifiedDesc,
        ..folders(&["target"])
    };
    let dates: Vec<i64> = t
        .search(&filter, 10)
        .ids
        .iter()
        .map(|&id| t.latest_change(id).0)
        .collect();
    assert_eq!(dates, [500, 70, 60]);
    filter.changed_before = Some(100);
    let found = t.search(&filter, 10);
    // One has changed since, and in another one there is a file without a date.
    assert_eq!(found.ids, [NodeId(2)]);
}

#[test]
fn folders_that_nothing_has_changed_in_are_found_at_any_depth() {
    let t = dated(&[
        (1, 0, "projects", 0, 900, D),
        (2, 1, "current", 0, 900, D),
        (3, 2, "main.rs", 10, 900, F),
        (4, 2, "vendor", 0, 50, D),
        (5, 4, "lib.rs", 20, 40, F),
        (6, 1, "abandoned", 0, 60, D),
        (7, 6, "src", 0, 60, D),
        (8, 7, "main.rs", 70, 50, F),
        (9, 1, "undated", 0, 60, D),
        (10, 9, "x", 5, 0, F),
    ]);
    let mut filter = FileFilter {
        changed_before: Some(100),
        ..folders(&[])
    };
    let names = |filter: &FileFilter| -> Vec<&str> {
        let found = t.search(filter, 10);
        found.ids.iter().map(|&id| t.name(id)).collect()
    };
    // Not `src`: it goes with the folder it is in.
    assert_eq!(names(&filter), ["abandoned", "vendor"]);
    filter.min_size = 30;
    assert_eq!(names(&filter), ["abandoned"]);
    filter.min_size = 0;
    filter.name = "vend".to_owned();
    assert_eq!(names(&filter), ["vendor"]);
}

#[test]
fn what_lies_in_a_folder_of_the_wanted_name_belongs_to_it() {
    // An old `node_modules` in a fresh one is no find of its own.
    let t = dated(&[
        (1, 0, "node_modules", 0, 900, D),
        (2, 1, "node_modules", 0, 50, D),
        (3, 2, "x", 10, 50, F),
    ]);
    let filter = FileFilter {
        changed_before: Some(100),
        ..folders(&["node_modules"])
    };
    assert_eq!(t.search(&filter, 10).total, 0);
}

#[test]
fn a_very_deep_tree_is_searched_by_age() {
    let mut entries = vec![(1, 0, "deep", 0, 500, D)];
    entries.extend((2..=100_000).map(|key| (key, key - 1, "deep", 0, 500, D)));
    entries.push((100_001, 100_000, "old", 0, 50, D));
    let t = dated(&entries);
    let filter = FileFilter {
        changed_before: Some(100),
        ..folders(&[])
    };
    assert_eq!(t.search(&filter, 10).ids, [NodeId(100_001)]);
}

#[test]
fn a_request_without_an_order_or_a_date_works() {
    let filter: FileFilter =
        serde_json::from_str(r#"{"name":"","extension":"","min_size":0}"#).unwrap();
    assert_eq!(filter.sort, SearchSort::SizeDesc);
    assert_eq!(filter.changed_before, None);
    let sorted: FileFilter =
        serde_json::from_str(r#"{"name":"","extension":"","min_size":0,"sort":"modified_asc"}"#)
            .unwrap();
    assert_eq!(sorted.sort, SearchSort::ModifiedAsc);
}
