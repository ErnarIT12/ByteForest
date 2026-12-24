//! Removing a subtree from a finished tree (e.g. after the user moved it to the trash).

use std::collections::HashSet;
use std::fmt;
use std::sync::OnceLock;

use crate::flags::NodeFlags;
use crate::tree::{NONE, NodeId, Tree};

/// Totals of a removed subtree; a directory counts itself in `dirs`, a file in `files`.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Removed {
    /// Logical bytes.
    pub bytes: u64,
    /// Allocated bytes.
    pub alloc: u64,
    /// Files removed.
    pub files: u64,
    /// Directories removed, including the node itself when it is a directory.
    pub dirs: u64,
}

/// Why [`Tree::remove_subtree`] refused.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum RemoveError {
    /// The id does not belong to this tree.
    OutOfRange,
    /// The root cannot be removed.
    Root,
    /// The node was removed before.
    AlreadyRemoved,
    /// The parent links do not lead to the root.
    BrokenParentChain,
}

impl fmt::Display for RemoveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            RemoveError::OutOfRange => "node is out of range",
            RemoveError::Root => "the root cannot be removed",
            RemoveError::AlreadyRemoved => "node was already removed",
            RemoveError::BrokenParentChain => "node has a broken parent chain",
        })
    }
}

impl std::error::Error for RemoveError {}

/// A removal that was checked against the tree and can no longer fail.
struct Checked {
    /// From the parent up to the root.
    ancestors: Vec<u32>,
    /// The node and everything below it.
    subtree: Vec<u32>,
}

impl Tree {
    /// Whether the node was removed with [`Tree::remove_subtree`]. `false` for unknown ids.
    pub fn is_removed(&self, id: NodeId) -> bool {
        self.flags
            .get(id.idx())
            .is_some_and(|f| f.contains(NodeFlags::REMOVED))
    }

    /// Unlinks the node from its parent, flags it and all descendants as removed and
    /// subtracts its totals from every ancestor. Sort caches of the ancestors are reset, and
    /// those that held no other file from the cloud are no longer marked for it.
    ///
    /// The tree is not modified when an error is returned.
    pub fn remove_subtree(&mut self, id: NodeId) -> Result<Removed, RemoveError> {
        let checked = self.check_removal(id)?;
        let parent = checked.ancestors[0];
        let mut listed = false;
        self.each_child(parent, |child| listed |= child == id.0)?;
        if !listed {
            return Err(RemoveError::BrokenParentChain);
        }
        let removed = self.retire(id, &checked);
        self.unlink_removed(parent);
        self.review_cloud_mark(parent);
        Ok(removed)
    }

    /// Removes several subtrees with the result of calling [`Tree::remove_subtree`] for each of
    /// `ids` in turn, but walks the children of an affected folder once instead of once per
    /// item. Nodes that cannot be removed are left out of the result.
    pub fn remove_subtrees(&mut self, ids: &[NodeId]) -> Vec<(NodeId, Removed)> {
        let wanted: HashSet<u32> = ids
            .iter()
            .filter(|id| id.idx() < self.len())
            .map(|id| id.0)
            .collect();
        let parents: HashSet<u32> = wanted
            .iter()
            .map(|&id| self.parent[id as usize])
            .filter(|&parent| (parent as usize) < self.len())
            .collect();
        // Only what a folder really lists can be taken out of its list.
        let mut listed = HashSet::with_capacity(wanted.len());
        let mut walked = Vec::with_capacity(parents.len());
        for parent in parents {
            let mut own = Vec::new();
            let visit = |child| {
                if wanted.contains(&child) {
                    own.push(child);
                }
            };
            if self.each_child(parent, visit).is_ok() {
                listed.extend(own);
                walked.push(parent);
            }
        }
        let mut done = Vec::with_capacity(listed.len());
        for &id in ids {
            if !listed.contains(&id.0) {
                continue;
            }
            if let Ok(checked) = self.check_removal(id) {
                done.push((id, self.retire(id, &checked)));
            }
        }
        for &parent in &walked {
            self.unlink_removed(parent);
        }
        for parent in walked {
            self.review_cloud_mark(parent);
        }
        done
    }

    /// What [`Tree::remove_subtree`] would report for the node, without removing it.
    pub fn removal_totals(&self, id: NodeId) -> Removed {
        // As the ancestors counted them.
        let total = self.total(id);
        Removed {
            bytes: total.size,
            alloc: total.alloc,
            files: total.files,
            dirs: if self.dir_index[id.idx()] == NONE {
                0
            } else {
                total.dirs.saturating_add(1)
            },
        }
    }

    /// Checks that the node can be removed and collects what the removal touches.
    fn check_removal(&self, id: NodeId) -> Result<Checked, RemoveError> {
        let idx = id.idx();
        if idx >= self.len() {
            return Err(RemoveError::OutOfRange);
        }
        if idx == 0 {
            return Err(RemoveError::Root);
        }
        if self.is_removed(id) {
            return Err(RemoveError::AlreadyRemoved);
        }
        let mut ancestors = Vec::new();
        let mut cur = self.parent[idx];
        while cur != NONE {
            if ancestors.len() >= self.len() || cur as usize >= self.len() {
                return Err(RemoveError::BrokenParentChain);
            }
            if self.dir_index[cur as usize] == NONE || self.is_removed(NodeId(cur)) {
                return Err(RemoveError::BrokenParentChain);
            }
            ancestors.push(cur);
            cur = self.parent[cur as usize];
        }
        if ancestors.last() != Some(&0) {
            return Err(RemoveError::BrokenParentChain);
        }
        // The walk is bounded by the node count so cyclic or out-of-range child links in a
        // corrupt tree end in an error.
        let subtree = self.collect_subtree(id.0)?;
        Ok(Checked { ancestors, subtree })
    }

    /// Flags the subtree and subtracts it from the ancestors. The node is still in the child
    /// list of its parent afterwards; see [`Tree::unlink_removed`].
    fn retire(&mut self, id: NodeId, checked: &Checked) -> Removed {
        let removed = self.removal_totals(id);
        for &n in &checked.subtree {
            self.flags[n as usize].insert(NodeFlags::REMOVED);
        }
        for &a in &checked.ancestors {
            let slot = self.dir_index[a as usize] as usize;
            let agg = &mut self.aggs[slot];
            agg.size = agg.size.saturating_sub(removed.bytes);
            agg.alloc = agg.alloc.saturating_sub(removed.alloc);
            agg.files = agg.files.saturating_sub(removed.files);
            agg.dirs = agg.dirs.saturating_sub(removed.dirs);
            self.sorted[slot] = [OnceLock::new(), OnceLock::new(), OnceLock::new()];
        }
        removed
    }

    /// Visits the children of `parent` as they are linked. Fails when the links do not end.
    fn each_child(&self, parent: u32, mut visit: impl FnMut(u32)) -> Result<(), RemoveError> {
        let mut child = self.first_child[parent as usize];
        let mut steps = 0usize;
        while child != NONE {
            if child as usize >= self.len() || steps >= self.len() {
                return Err(RemoveError::BrokenParentChain);
            }
            visit(child);
            steps += 1;
            child = self.next_sibling[child as usize];
        }
        Ok(())
    }

    /// Takes the children of `parent` that are flagged as removed out of its child list, which
    /// [`Tree::each_child`] has walked to its end before.
    fn unlink_removed(&mut self, parent: u32) {
        let mut last_kept = NONE;
        let mut child = self.first_child[parent as usize];
        while child != NONE {
            let next = self.next_sibling[child as usize];
            if self.is_removed(NodeId(child)) {
                if last_kept == NONE {
                    self.first_child[parent as usize] = next;
                } else {
                    self.next_sibling[last_kept as usize] = next;
                }
                self.next_sibling[child as usize] = NONE;
            } else {
                last_kept = child;
            }
            child = next;
        }
    }

    /// Takes [`NodeFlags::CLOUD`] from `folder` and the folders above it, as far up as nothing
    /// that is left in them has it. An incomplete folder keeps it: that may be about something
    /// the tree does not show, or about the folder itself.
    fn review_cloud_mark(&mut self, folder: u32) {
        let mut cur = folder;
        while cur != NONE {
            let flags = self.flags[cur as usize];
            if !flags.contains(NodeFlags::CLOUD) || flags.contains(NodeFlags::INCOMPLETE) {
                return;
            }
            let mut has_more = false;
            let walked = self.each_child(cur, |child| {
                has_more |= self.flags[child as usize].contains(NodeFlags::CLOUD);
            });
            if walked.is_err() || has_more {
                return;
            }
            self.flags[cur as usize].remove(NodeFlags::CLOUD);
            cur = self.parent[cur as usize];
        }
    }

    /// The outermost of `ids`: drops ids that are out of range, removed, the root or repeated,
    /// and every id with an ancestor that is also kept. The order of the survivors follows
    /// `ids`. Each ancestor walk is bounded by the node count, so corrupt parent links end
    /// the walk instead of looping.
    pub fn outermost(&self, ids: &[NodeId]) -> Vec<NodeId> {
        let mut candidates = HashSet::with_capacity(ids.len());
        let valid: Vec<NodeId> = ids
            .iter()
            .copied()
            .filter(|&id| id.idx() != 0 && id.idx() < self.len() && !self.is_removed(id))
            .filter(|&id| candidates.insert(id))
            .collect();
        valid
            .into_iter()
            .filter(|&id| !self.is_within(NodeId(self.parent[id.idx()]), &candidates))
            .collect()
    }

    /// Whether the node or a folder above it is one of `roots`. `false` for unknown ids. The
    /// walk is bounded by the node count.
    pub fn is_within(&self, id: NodeId, roots: &HashSet<NodeId>) -> bool {
        let mut cur = id;
        for _ in 0..=self.len() {
            if cur.0 == NONE || cur.idx() >= self.len() {
                return false;
            }
            if roots.contains(&cur) {
                return true;
            }
            cur = NodeId(self.parent[cur.idx()]);
        }
        false
    }

    /// Ids of `root` and all its descendants, using an explicit stack and at most
    /// `self.len()` steps. Fails when a link is out of range or the walk does not end.
    fn collect_subtree(&self, root: u32) -> Result<Vec<u32>, RemoveError> {
        let mut out = Vec::new();
        let mut stack = vec![root];
        while let Some(n) = stack.pop() {
            if out.len() >= self.len() || n as usize >= self.len() {
                return Err(RemoveError::BrokenParentChain);
            }
            out.push(n);
            self.each_child(n, |child| stack.push(child))?;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::builder::TreeBuilder;
    use crate::record::EntryRecord;

    fn rec(key: u64, parent: u64, name: &str, size: u64, dir: bool) -> EntryRecord {
        EntryRecord {
            key,
            parent_key: parent,
            name: name.to_string(),
            size,
            alloc: size,
            mtime: 0,
            flags: if dir {
                NodeFlags::DIR
            } else {
                NodeFlags::empty()
            },
        }
    }

    /// root -> d -> { f1, sub -> f2 }
    fn tree() -> Tree {
        let mut b = TreeBuilder::new(1, "root");
        b.push(rec(2, 1, "d", 0, true));
        b.push(rec(3, 2, "f1", 10, false));
        b.push(rec(4, 2, "sub", 0, true));
        b.push(rec(5, 4, "f2", 20, false));
        b.finish()
    }

    fn snapshot(t: &Tree) -> (Vec<NodeFlags>, Vec<u32>, Vec<u32>, Vec<crate::tree::DirAgg>) {
        (
            t.flags.clone(),
            t.first_child.clone(),
            t.next_sibling.clone(),
            t.aggs.clone(),
        )
    }

    #[test]
    fn cyclic_child_links_fail_without_modifying_the_tree() {
        let mut t = tree();
        // Make `sub` (id 3) list `d` (id 1) as a child: a cycle below the removed node.
        let sub = t
            .children_ids(NodeId(1))
            .find(|&c| t.name(c) == "sub")
            .unwrap();
        t.first_child[sub.idx()] = 1;
        let before = snapshot(&t);
        assert_eq!(
            t.remove_subtree(NodeId(1)),
            Err(RemoveError::BrokenParentChain)
        );
        assert_eq!(snapshot(&t), before);
    }

    #[test]
    fn out_of_range_child_link_fails_without_modifying_the_tree() {
        let mut t = tree();
        t.first_child[1] = 9999;
        let before = snapshot(&t);
        assert_eq!(
            t.remove_subtree(NodeId(1)),
            Err(RemoveError::BrokenParentChain)
        );
        assert_eq!(snapshot(&t), before);
    }

    #[test]
    fn valid_subtree_is_collected_completely() {
        let t = tree();
        let mut ids = t.collect_subtree(1).unwrap();
        ids.sort_unstable();
        assert_eq!(ids, [1, 2, 3, 4]);
    }
}
