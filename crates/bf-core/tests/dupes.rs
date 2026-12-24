use std::collections::{HashMap, HashSet};

use bf_core::{
    DEFAULT_DUPLICATE_MIN_SIZE, DuplicateFilter, DuplicateGroup, EntryRecord, FileCategory,
    NodeFlags, NodeId, Tree, TreeBuilder, sort_duplicate_groups,
};

const D: NodeFlags = NodeFlags::DIR;
const F: NodeFlags = NodeFlags::empty();
const MB: u64 = 1 << 20;

fn sample() -> Tree {
    tree_of(&[
        (1, 0, "photos", 0, D),
        (2, 1, "a.jpg", 5 * MB, F),
        (3, 1, "a copy.jpg", 5 * MB, F),
        (4, 0, "backup", 0, D),
        (5, 4, "a.jpg", 5 * MB, F),
        (6, 4, "movie.mp4", 40 * MB, F),
        (7, 0, "movie.mp4", 40 * MB, F),
        (8, 0, "lonely.bin", 7 * MB, F),
        (9, 0, "small1.txt", 10, F),
        (10, 0, "small2.txt", 10, F),
        (11, 0, "empty1", 0, F),
        (12, 0, "empty2", 0, F),
        (13, 0, "link.jpg", 5 * MB, NodeFlags::HARDLINK),
        (14, 0, "sym.jpg", 0, NodeFlags::REPARSE),
        (15, 0, "ghost.jpg", 5 * MB, NodeFlags::SYNTHETIC),
        (16, 0, "hidden.jpg", 5 * MB, NodeFlags::HIDDEN),
        (17, 0, "system.jpg", 5 * MB, NodeFlags::SYSTEM),
        (18, 0, ".dot.jpg", 5 * MB, F),
        (19, 0, "$Secret", 0, D.union(NodeFlags::HIDDEN)),
        (20, 19, "inner.mp4", 40 * MB, F),
        (21, 0, "junction", 0, D.union(NodeFlags::REPARSE)),
        (22, 0, "sym2.jpg", 0, NodeFlags::REPARSE),
        (23, 0, "$RECYCLE.BIN", 0, D.union(NodeFlags::HIDDEN)),
        (24, 23, "S-1-5-21", 0, D),
        (25, 24, "$R1.mp4", 40 * MB, F),
        (26, 24, "$R2.mp4", 40 * MB, F),
    ])
}

/// A tree of `(key, parent key, name, size, flags)`. The keys double as node ids, because nodes
/// are pushed in key order after the root (0).
fn tree_of(entries: &[(u64, u64, &str, u64, NodeFlags)]) -> Tree {
    let mut b = TreeBuilder::new(0, "root");
    for &(key, parent_key, name, size, flags) in entries {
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

fn ids(raw: &[u32]) -> Vec<NodeId> {
    raw.iter().map(|&r| NodeId(r)).collect()
}

/// Files of one size at `paths` below `root`, with the folders on the way to them. Gives the
/// tree and the id of every path.
fn alike(root: &str, paths: &[&str]) -> (Tree, HashMap<String, NodeId>) {
    let mut found = HashMap::from([(String::new(), NodeId(0))]);
    let mut b = TreeBuilder::new(0, root);
    for path in paths {
        let ends = path.match_indices('/').map(|(at, _)| at);
        for end in ends.chain([path.len()]) {
            let entry = &path[..end];
            if found.contains_key(entry) {
                continue;
            }
            let (folder, name) = entry.rsplit_once('/').unwrap_or(("", entry));
            let key = found.len() as u32;
            let size = if end == path.len() { 5 * MB } else { 0 };
            b.push(EntryRecord {
                key: key.into(),
                parent_key: found[folder].0.into(),
                name: name.to_owned(),
                size,
                alloc: size,
                mtime: 0,
                flags: if size == 0 { D } else { F },
            });
            found.insert(entry.to_owned(), NodeId(key));
        }
    }
    (b.finish(), found)
}

fn with_hidden() -> DuplicateFilter {
    DuplicateFilter {
        include_hidden: true,
        ..Default::default()
    }
}

#[test]
fn default_filter_starts_at_one_mebibyte_and_hides_hidden_files() {
    let f = DuplicateFilter::default();
    assert_eq!(f.min_size, DEFAULT_DUPLICATE_MIN_SIZE);
    assert_eq!(f.min_size, MB);
    assert!(!f.include_hidden);
    let parsed: DuplicateFilter = serde_json::from_str("{}").unwrap();
    assert_eq!(parsed, f);
}

#[test]
fn candidates_group_same_size_files_largest_size_first() {
    let t = sample();
    let c = t.duplicate_candidates(&DuplicateFilter::default());
    assert_eq!(c.groups.len(), 2);
    assert_eq!(c.groups[0].size, 40 * MB);
    assert_eq!(c.groups[0].ids, ids(&[6, 7]));
    assert_eq!(c.groups[1].size, 5 * MB);
    assert_eq!(c.groups[1].ids, ids(&[2, 3, 5]));
    assert_eq!(c.files, 5);
    assert_eq!(c.bytes, 2 * 40 * MB + 3 * 5 * MB);
}

#[test]
fn candidates_never_include_links_synthetic_or_unique_sizes() {
    let t = sample();
    let c = t.duplicate_candidates(&DuplicateFilter {
        include_hidden: true,
        ..Default::default()
    });
    let all: Vec<NodeId> = c.groups.iter().flat_map(|g| g.ids.clone()).collect();
    for never in [8, 13, 14, 15, 22] {
        assert!(
            !all.contains(&NodeId(never)),
            "node {never} must not be a candidate"
        );
    }
}

#[test]
fn files_of_a_cloud_service_are_compared_like_any_other() {
    // It marks its files and folders as reparse points, whether they are here or not.
    const HERE: NodeFlags = NodeFlags::REPARSE;
    const AWAY: NodeFlags = NodeFlags::REPARSE.union(NodeFlags::CLOUD);
    let mut t = tree_of(&[
        (1, 0, "a.jpg", 5 * MB, F),
        (2, 0, "OneDrive", 0, D.union(HERE)),
        (3, 2, "Photos", 0, D.union(HERE)),
        (4, 3, "a.jpg", 5 * MB, HERE),
        // What reads the files leaves this one alone and says so.
        (5, 3, "b.jpg", 5 * MB, AWAY),
    ]);
    let everywhere = DuplicateFilter::default();
    assert_eq!(
        t.duplicate_candidates(&everywhere).groups[0].ids,
        ids(&[1, 4, 5])
    );
    let there = DuplicateFilter {
        under: Some(3),
        ..Default::default()
    };
    assert_eq!(t.duplicate_candidates(&there).groups[0].ids, ids(&[4, 5]));
    assert!(t.duplicate_search_covers(&everywhere, &there));
    let found = [group(5 * MB, 1, &[1, 4])];
    assert_eq!(t.narrow_duplicate_groups(&found, &everywhere), found);
    t.remove_subtree(NodeId(3)).unwrap();
    assert_eq!(t.narrow_duplicate_groups(&found, &everywhere), []);
}

#[test]
fn hidden_system_and_dot_files_and_hidden_folders_count_only_on_request() {
    let t = sample();
    let shown = t.duplicate_candidates(&DuplicateFilter {
        include_hidden: true,
        ..Default::default()
    });
    assert_eq!(shown.groups[0].ids, ids(&[6, 7, 20]));
    assert_eq!(shown.groups[1].ids, ids(&[2, 3, 5, 16, 17, 18]));
}

#[test]
fn what_is_in_a_bin_is_no_copy_even_when_hidden_files_count() {
    for (root, bin) in [
        ("C:", "$Recycle.Bin/S-1-5-21/$R1"),
        ("D:", "$RECYCLE.BIN/S-1-5-21/$R1"),
        ("/", "Users/me/.Trash"),
        ("/System/Volumes/Data", ".Trashes/501"),
        ("/run/media/me/USB", ".Trash-1000/files"),
        ("/run/media/me/USB", ".Trash/1000/files"),
        ("/home", "me/.local/share/Trash/files"),
        ("/home/me/.local/share", "Trash/files"),
    ] {
        let deleted = format!("{bin}/movie.mp4");
        let (tree, _) = alike(root, &["movie.mp4", &deleted]);
        let found = tree.duplicate_candidates(&with_hidden());
        assert_eq!(found.groups, [], "{deleted} in {root}");

        let (tree, at) = alike(root, &["movie.mp4", &deleted, "backup/movie.mp4"]);
        let found = tree.duplicate_candidates(&with_hidden());
        let real = vec![at["movie.mp4"], at["backup/movie.mp4"]];
        assert_eq!(found.groups[0].ids, real, "{deleted} in {root}");
    }
}

#[test]
fn a_name_like_that_of_a_bin_does_not_hide_a_copy() {
    let paths = [
        ".Trash",
        "Trash/files/movie.mp4",
        "Recycle.Bin/movie.mp4",
        "share/Trash/movie.mp4",
        "work/.Trashy/movie.mp4",
    ];
    let (tree, _) = alike("/home/me", &paths);
    let found = tree.duplicate_candidates(&with_hidden());
    assert_eq!(found.files, paths.len() as u64);
}

#[test]
fn a_bin_that_was_scanned_on_purpose_is_searched() {
    for root in ["/home/me/.Trash", "/home/me/.local/share/Trash"] {
        let (tree, _) = alike(root, &["a.mp4", "files/b.mp4"]);
        assert_eq!(tree.duplicate_candidates(&Default::default()).files, 2);
    }
}

#[test]
fn empty_files_never_count_even_with_a_zero_minimum() {
    let t = sample();
    let c = t.duplicate_candidates(&DuplicateFilter {
        min_size: 0,
        ..Default::default()
    });
    let sizes: Vec<u64> = c.groups.iter().map(|g| g.size).collect();
    assert_eq!(sizes, vec![40 * MB, 5 * MB, 10]);
}

#[test]
fn candidates_respect_scope_name_and_category() {
    let t = sample();
    let scoped = t.duplicate_candidates(&DuplicateFilter {
        under: Some(1),
        ..Default::default()
    });
    assert_eq!(scoped.groups.len(), 1);
    assert_eq!(scoped.groups[0].ids, ids(&[2, 3]));

    let named = t.duplicate_candidates(&DuplicateFilter {
        name: " A.JPG ".into(),
        ..Default::default()
    });
    assert_eq!(named.groups.len(), 1);
    assert_eq!(named.groups[0].ids, ids(&[2, 5]));

    let video = t.duplicate_candidates(&DuplicateFilter {
        category: Some(FileCategory::Video),
        ..Default::default()
    });
    assert_eq!(video.groups.len(), 1);
    assert_eq!(video.groups[0].ids, ids(&[6, 7]));
}

#[test]
fn typed_letters_match_names_that_have_their_marks_apart() {
    let t = tree_of(&[
        (1, 0, "Отче\u{308}т.pdf", 5 * MB, F),
        (2, 0, "отчёт (1).pdf", 5 * MB, F),
        (3, 0, "отчет.pdf", 5 * MB, F),
    ]);
    let named = |name: &str| DuplicateFilter {
        name: name.to_owned(),
        ..Default::default()
    };
    let found = t.duplicate_candidates(&named("Отчёт"));
    assert_eq!(found.groups[0].ids, ids(&[1, 2]));
    // The same letters, so the same question.
    assert!(t.duplicate_search_covers(&named("отчё"), &named("отче\u{308}т")));
}

#[test]
fn unknown_or_removed_scope_matches_nothing() {
    let mut t = sample();
    assert!(
        t.duplicate_candidates(&DuplicateFilter {
            under: Some(999),
            ..Default::default()
        })
        .groups
        .is_empty()
    );
    t.remove_subtree(NodeId(1)).unwrap();
    assert!(
        t.duplicate_candidates(&DuplicateFilter {
            under: Some(1),
            ..Default::default()
        })
        .groups
        .is_empty()
    );
}

#[test]
fn removed_files_are_not_candidates() {
    let mut t = sample();
    t.remove_subtree(NodeId(3)).unwrap();
    let c = t.duplicate_candidates(&DuplicateFilter::default());
    assert_eq!(c.groups[1].ids, ids(&[2, 5]));
}

fn group(size: u64, hash: u8, raw: &[u32]) -> DuplicateGroup {
    DuplicateGroup {
        size,
        hash: [hash; 32],
        ids: ids(raw),
    }
}

#[test]
fn reclaimable_counts_every_copy_but_one() {
    assert_eq!(group(10, 0, &[1, 2, 3]).reclaimable(), 20);
    assert_eq!(group(u64::MAX, 0, &[1, 2, 3]).reclaimable(), u64::MAX);
}

#[test]
fn groups_sort_by_reclaimable_space_then_size() {
    let mut groups = vec![
        group(10, 1, &[1, 2]),
        group(5, 2, &[3, 4, 5]),
        group(100, 3, &[6, 7]),
    ];
    sort_duplicate_groups(&mut groups);
    let sizes: Vec<u64> = groups.iter().map(|g| g.size).collect();
    assert_eq!(sizes, vec![100, 10, 5]);
}

#[test]
fn pruning_drops_removed_copies_and_groups_with_one_copy_left() {
    let mut t = sample();
    let groups = vec![
        group(5 * MB, 1, &[2, 3, 5]),
        group(40 * MB, 2, &[6, 7]),
        group(1, 3, &[8, 9999]),
    ];
    t.remove_subtree(NodeId(3)).unwrap();
    t.remove_subtree(NodeId(4)).unwrap(); // takes 5 and 6 with it
    let everything = DuplicateFilter {
        min_size: 0,
        ..DuplicateFilter::default()
    };
    let pruned = t.narrow_duplicate_groups(&groups, &everything);
    assert!(pruned.is_empty(), "{pruned:?}");

    let t = sample();
    let pruned = t.narrow_duplicate_groups(&groups[..2], &everything);
    assert_eq!(pruned, groups[..2].to_vec());
}

/// Every file of a size group confirmed as a copy, as if all of them had the same contents.
fn confirmed(tree: &Tree, filter: &DuplicateFilter) -> Vec<DuplicateGroup> {
    let candidates = tree.duplicate_candidates(filter);
    let groups = candidates.groups.into_iter();
    groups
        .map(|g| DuplicateGroup {
            size: g.size,
            hash: [0; 32],
            ids: g.ids,
        })
        .collect()
}

#[test]
fn a_finished_search_answers_every_narrower_question_as_a_new_search_would() {
    let mut tree = sample();
    tree.remove_subtree(NodeId(3)).unwrap();
    let mut filters = Vec::new();
    for min_size in [0, 1, 6 * MB] {
        for under in [
            None,
            Some(0),
            Some(1),
            Some(4),
            Some(19),
            Some(21),
            Some(23),
            Some(24),
            Some(3),
            Some(99),
        ] {
            for category in [None, Some(FileCategory::Video), Some(FileCategory::Media)] {
                for name in ["", "A", "a.J", " movie ", "é"] {
                    for include_hidden in [false, true] {
                        filters.push(DuplicateFilter {
                            min_size,
                            under,
                            category,
                            name: name.into(),
                            include_hidden,
                        });
                    }
                }
            }
        }
    }
    let found: Vec<_> = filters.iter().map(|f| confirmed(&tree, f)).collect();
    let mut answered = 0;
    for (wide, groups) in filters.iter().zip(&found) {
        for (narrow, expected) in filters.iter().zip(&found) {
            if tree.duplicate_search_covers(wide, narrow) {
                let from_wide = tree.narrow_duplicate_groups(groups, narrow);
                assert_eq!(&from_wide, expected, "{narrow:?} from {wide:?}");
                answered += usize::from(wide != narrow && !expected.is_empty());
            }
        }
    }
    assert!(answered > 100, "only {answered} questions had an answer");
}

#[test]
fn a_finished_search_does_not_answer_a_wider_question() {
    let tree = sample();
    let all = DuplicateFilter::default();
    let photos = DuplicateFilter {
        under: Some(1),
        ..all.clone()
    };
    let narrower = [
        photos.clone(),
        DuplicateFilter {
            min_size: 2 * MB,
            ..all.clone()
        },
        DuplicateFilter {
            category: Some(FileCategory::Media),
            ..all.clone()
        },
        DuplicateFilter {
            name: "jpg".into(),
            ..all.clone()
        },
    ];
    for narrow in &narrower {
        assert!(tree.duplicate_search_covers(&all, narrow), "{narrow:?}");
        assert!(!tree.duplicate_search_covers(narrow, &all), "{narrow:?}");
    }
    let hidden = DuplicateFilter {
        include_hidden: true,
        ..all.clone()
    };
    assert!(tree.duplicate_search_covers(&hidden, &all));
    assert!(!tree.duplicate_search_covers(&all, &hidden));
    // The search of everything never looked into the hidden folder, one that starts there does.
    let inside = DuplicateFilter {
        under: Some(19),
        ..all.clone()
    };
    assert!(!tree.duplicate_search_covers(&all, &inside));
    // No search looks into a bin, so none can answer for one.
    let deleted = DuplicateFilter {
        under: Some(24),
        ..hidden.clone()
    };
    assert!(!tree.duplicate_search_covers(&hidden, &deleted));
    // One name has to be a part of the other, whatever the case.
    let named = |name: &str| DuplicateFilter {
        name: name.into(),
        ..all.clone()
    };
    assert!(tree.duplicate_search_covers(&named("OVI"), &named(" movie")));
    assert!(!tree.duplicate_search_covers(&named("movie"), &named("copy")));
    // The search of one type knows more about that type, but nothing about the others.
    let of = |category, name: &str| DuplicateFilter {
        category: Some(category),
        ..named(name)
    };
    let media = of(FileCategory::Media, "");
    assert!(tree.duplicate_search_covers(&media, &of(FileCategory::Media, "copy")));
    assert!(!tree.duplicate_search_covers(&media, &of(FileCategory::Video, "")));
}

#[test]
fn a_finished_search_of_a_hidden_folder_answers_narrower_questions_too() {
    let mut b = TreeBuilder::new(0, ".cache");
    for (key, name) in [(1, "one.bin"), (2, "two.bin"), (3, "three.iso")] {
        b.push(EntryRecord {
            key,
            parent_key: 0,
            name: name.into(),
            size: MB,
            alloc: MB,
            mtime: 0,
            flags: F,
        });
    }
    let tree = b.finish();
    let all = DuplicateFilter::default();
    let bins = DuplicateFilter {
        name: "bin".into(),
        ..all.clone()
    };
    assert!(tree.duplicate_search_covers(&all, &bins));
    let found = tree.narrow_duplicate_groups(&confirmed(&tree, &all), &bins);
    assert_eq!(found, confirmed(&tree, &bins));
    assert_eq!(found[0].ids, ids(&[1, 2]));
}

#[test]
fn a_group_is_lost_only_when_every_copy_goes_directly_or_with_a_folder() {
    let t = sample();
    let photos = group(5 * MB, 1, &[2, 3, 5]);
    let movie = group(40 * MB, 2, &[6, 7]);
    let groups = [photos.clone(), movie];
    let lost = |going: &[u32]| {
        let going: HashSet<NodeId> = ids(going).into_iter().collect();
        t.groups_without_survivor(&groups, &going)
    };
    // The photos folder holds two of the three copies.
    assert_eq!(lost(&[1]), []);
    assert_eq!(lost(&[1, 5]), std::slice::from_ref(&photos));
    assert_eq!(lost(&[1, 4]), [photos]);
    assert_eq!(lost(&[8]), []);
}

#[test]
fn the_last_remaining_copy_counts_as_lost_once_it_goes() {
    let mut t = sample();
    t.remove_subtree(NodeId(2)).unwrap();
    t.remove_subtree(NodeId(3)).unwrap();
    let groups = [group(5 * MB, 1, &[2, 3, 5])];
    let going = HashSet::from([NodeId(4)]);
    assert_eq!(
        t.groups_without_survivor(&groups, &going),
        [group(5 * MB, 1, &[5])]
    );
    // Nothing is lost by an unknown id or when no copy is left to lose.
    t.remove_subtree(NodeId(5)).unwrap();
    let going = HashSet::from([NodeId(4), NodeId(999)]);
    assert_eq!(t.groups_without_survivor(&groups, &going), []);
}
