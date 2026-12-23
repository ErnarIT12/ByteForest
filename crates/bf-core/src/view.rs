//! Paged, sorted child lists and per-node details for the UI.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

use crate::flags::NodeFlags;
use crate::tree::{NONE, NodeId, Tree};

/// Largest page `Tree::children` returns, whatever `limit` the caller asks for.
const MAX_PAGE: usize = 1000;

/// Order of a directory's children.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum SortKey {
    /// Largest subtree first.
    SizeDesc,
    /// Case-insensitive name, A to Z.
    NameAsc,
    /// Most recently modified first.
    ModifiedDesc,
}

impl SortKey {
    /// Position of this key in the per-directory cache array.
    fn slot(self) -> usize {
        match self {
            SortKey::SizeDesc => 0,
            SortKey::NameAsc => 1,
            SortKey::ModifiedDesc => 2,
        }
    }
}

/// What the UI needs to know about one node.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct NodeView {
    /// `NodeId.0` of the node.
    pub id: u32,
    pub name: String,
    /// Logical size of the subtree in bytes (a file's own size).
    pub size: u64,
    /// Allocated size of the subtree in bytes.
    pub alloc: u64,
    /// Files in the subtree (`1` for a file).
    pub files: u64,
    /// Directories in the subtree, not counting the node itself.
    pub dirs: u64,
    pub is_dir: bool,
    pub has_children: bool,
    /// Modification time as a Windows FILETIME.
    pub mtime: i64,
    /// Share of the parent's size in percent; `0.0` for the root or an empty parent.
    pub percent_of_parent: f32,
}

impl Tree {
    /// Raw ids of a node's children.
    pub(crate) fn children_raw(&self, raw: u32) -> impl Iterator<Item = u32> + '_ {
        let mut c = self.first_child[raw as usize];
        std::iter::from_fn(move || {
            if c == NONE {
                return None;
            }
            let current = c;
            c = self.next_sibling[current as usize];
            Some(current)
        })
    }

    /// Zero-based position of a node in its parent's sorted child list.
    pub fn child_position(&self, id: NodeId, sort: SortKey) -> Option<usize> {
        let parent = self.parent(id)?;
        self.child_order(parent, sort)
            .binary_search_by(|&child| self.compare_children(NodeId(child), id, sort))
            .ok()
    }

    pub(crate) fn child_order(&self, dir: NodeId, sort: SortKey) -> &[u32] {
        let slot = self.dir_index[dir.idx()];
        self.sorted[slot as usize][sort.slot()].get_or_init(|| self.sort_children(dir, sort))
    }

    /// Details of one node.
    ///
    /// # Panics
    /// If `id` does not belong to this tree.
    pub fn view(&self, id: NodeId) -> NodeView {
        self.assert_in_range(id);
        let total = self.total(id);
        let percent_of_parent = match self.parent(id) {
            Some(p) => match self.total(p).size {
                0 => 0.0,
                parent_size => (100.0 * total.size as f64 / parent_size as f64) as f32,
            },
            None => 0.0,
        };
        NodeView {
            id: id.0,
            name: self.name(id).to_string(),
            size: total.size,
            alloc: total.alloc,
            files: total.files,
            dirs: total.dirs,
            is_dir: self.flags(id).contains(NodeFlags::DIR),
            has_children: self.first_child[id.idx()] != NONE,
            mtime: self.mtime(id),
            percent_of_parent,
        }
    }

    /// One page of the node's children in the given order.
    ///
    /// `limit` is capped at 1000. An `offset` past the end gives an empty vector. The sorted
    /// order of a directory is computed on first use and then kept for later calls.
    ///
    /// # Panics
    /// If `id` does not belong to this tree.
    pub fn children(
        &self,
        id: NodeId,
        sort: SortKey,
        offset: usize,
        limit: usize,
    ) -> Vec<NodeView> {
        self.assert_in_range(id);
        let slot = self.dir_index[id.idx()];
        if slot == NONE {
            return Vec::new(); // a file has no children
        }
        let order = self.child_order(id, sort);
        let start = offset.min(order.len());
        let end = start.saturating_add(limit.min(MAX_PAGE)).min(order.len());
        order[start..end]
            .iter()
            .map(|&c| self.view(NodeId(c)))
            .collect()
    }

    /// Number of direct children (`0` for files and empty directories).
    ///
    /// # Panics
    /// If `id` does not belong to this tree.
    pub fn child_count(&self, id: NodeId) -> usize {
        self.assert_in_range(id);
        self.children_ids(id).count()
    }

    fn assert_in_range(&self, id: NodeId) {
        assert!(
            id.idx() < self.len(),
            "NodeId({}) is out of range for a tree of {} nodes",
            id.0,
            self.len()
        );
    }

    /// Sorts the children of `id`. The order is total (ties fall back to name, then id), so
    /// the result does not depend on the sort algorithm.
    fn sort_children(&self, id: NodeId, sort: SortKey) -> Box<[u32]> {
        let mut ids: Vec<NodeId> = self.children_ids(id).collect();
        ids.sort_unstable_by(|&a, &b| self.compare_children(a, b, sort));
        ids.into_iter().map(|n| n.0).collect()
    }

    fn compare_children(&self, a: NodeId, b: NodeId, sort: SortKey) -> Ordering {
        let primary = match sort {
            SortKey::SizeDesc => self.total(b).size.cmp(&self.total(a).size),
            SortKey::NameAsc => Ordering::Equal,
            SortKey::ModifiedDesc => self.mtime(b).cmp(&self.mtime(a)),
        };
        primary
            .then_with(|| cmp_names_ignoring_case(self.name(a), self.name(b)))
            .then_with(|| a.0.cmp(&b.0))
    }
}

/// Compares two names character by character after lowercasing, without allocating.
pub(crate) fn cmp_names_ignoring_case(a: &str, b: &str) -> Ordering {
    // The same order several times faster, for most names there are.
    if a.is_ascii() && b.is_ascii() {
        let lower = |byte: u8| byte.to_ascii_lowercase();
        return a.bytes().map(lower).cmp(b.bytes().map(lower));
    }
    a.chars()
        .flat_map(char::to_lowercase)
        .cmp(b.chars().flat_map(char::to_lowercase))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_ordered_the_same_way_with_and_without_other_letters() {
        let mut names = [
            "b", "Ä", "a1", "_x", "B2", "z", "A", "a_1", "Z9", "aé", "ab",
        ];
        names.sort_by(|a, b| cmp_names_ignoring_case(a, b));
        assert_eq!(
            names,
            [
                "_x", "A", "a1", "a_1", "ab", "aé", "b", "B2", "z", "Z9", "Ä"
            ]
        );
        assert_eq!(cmp_names_ignoring_case("README", "readme"), Ordering::Equal);
        assert_eq!(cmp_names_ignoring_case("ÄB", "äb"), Ordering::Equal);
    }
}
