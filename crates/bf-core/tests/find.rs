use bf_core::{EntryRecord, NodeFlags, NodeId, Tree, TreeBuilder};

fn rec(key: u64, parent: u64, name: &str, dir: bool) -> EntryRecord {
    EntryRecord {
        key,
        parent_key: parent,
        name: name.to_string(),
        size: 1,
        alloc: 1,
        mtime: 0,
        flags: if dir {
            NodeFlags::DIR
        } else {
            NodeFlags::empty()
        },
    }
}

/// Node ids follow push order: 1 Users, 2 alice, 3 notes.txt, 4 Users (a file), 5 notes.txt,
/// 6 twin, 7 twin, 8 inside the second twin.
fn sample() -> Tree {
    let mut b = TreeBuilder::new(1, "C:");
    b.push(rec(10, 1, "Users", true));
    b.push(rec(20, 10, "alice", true));
    b.push(rec(21, 10, "notes.txt", false));
    b.push(rec(30, 20, "Users", false));
    b.push(rec(31, 20, "notes.txt", false));
    b.push(rec(40, 1, "twin", true));
    b.push(rec(41, 1, "twin", true));
    b.push(rec(42, 41, "inside", false));
    b.finish()
}

fn found(tree: &Tree, paths: &[&[&str]]) -> Vec<Option<u32>> {
    let paths: Vec<Vec<&str>> = paths.iter().map(|path| path.to_vec()).collect();
    let nodes = tree.find_paths(&paths);
    nodes.into_iter().map(|id| id.map(|id| id.0)).collect()
}

#[test]
fn paths_lead_to_their_nodes_in_the_order_asked() {
    let tree = sample();
    let paths: [&[&str]; 6] = [
        &["Users", "alice", "notes.txt"],
        &["Users"],
        &["Users", "notes.txt"],
        &["Users", "alice", "Users"],
        &["Users"],
        &[],
    ];
    let expected = [Some(5), Some(1), Some(3), Some(4), Some(1), Some(0)];
    assert_eq!(found(&tree, &paths), expected);
    assert_eq!(found(&tree, &[]), []);
}

#[test]
fn what_is_not_there_is_not_found() {
    let tree = sample();
    let paths: [&[&str]; 5] = [
        &["Users", "bob"],
        &["users"],
        &["Users", "notes.txt", "below a file"],
        &["Users", "bob", "alice"],
        &[""],
    ];
    assert_eq!(found(&tree, &paths), [None; 5]);
}

#[test]
fn a_name_that_siblings_share_leads_nowhere() {
    let tree = sample();
    assert_eq!(
        found(&tree, &[&["twin"], &["twin", "inside"]]),
        [None, None]
    );
}

#[test]
fn removed_nodes_are_not_found() {
    let mut tree = sample();
    tree.remove_subtree(NodeId(2)).unwrap();
    let paths: [&[&str]; 3] = [
        &["Users", "alice"],
        &["Users", "alice", "notes.txt"],
        &["Users", "notes.txt"],
    ];
    assert_eq!(found(&tree, &paths), [None, None, Some(3)]);
}
