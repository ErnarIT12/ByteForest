//! Duplicate files, the part that needs no disk access: which files could be copies of each
//! other (same exact size), and how confirmed groups follow later changes of the tree.
//!
//! Reading and hashing file contents happens in `bf-scan`; this module only works on the
//! in-memory [`Tree`], so it stays free of platform APIs.

use std::collections::HashSet;

use serde::Deserialize;

use crate::category::{FileCategory, category_of};
use crate::flags::NodeFlags;
use crate::tree::{NONE, NodeId, Tree};

/// Smallest file size checked by default (1 MiB).
pub const DEFAULT_DUPLICATE_MIN_SIZE: u64 = 1 << 20;

/// Which files take part in a duplicate search.
#[derive(Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(default)]
pub struct DuplicateFilter {
    /// Smallest file size in bytes. Empty files never count, whatever this says.
    pub min_size: u64,
    /// Only files inside the subtree of this node (`NodeId.0`). An unknown or removed node
    /// matches nothing.
    pub under: Option<u32>,
    /// Only files of this category.
    pub category: Option<FileCategory>,
    /// Case-insensitive substring of the file name; empty means any.
    pub name: String,
    /// Also check hidden and system files, dot-files, and everything inside hidden or system
    /// folders. A bin is left out all the same.
    pub include_hidden: bool,
}

impl Default for DuplicateFilter {
    fn default() -> Self {
        Self {
            min_size: DEFAULT_DUPLICATE_MIN_SIZE,
            under: None,
            category: None,
            name: String::new(),
            include_hidden: false,
        }
    }
}

/// Files that share one exact size: possible copies of each other.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SizeGroup {
    /// Size of every file in the group, in bytes.
    pub size: u64,
    /// At least two files, in ascending id order.
    pub ids: Vec<NodeId>,
}

/// Result of [`Tree::duplicate_candidates`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DuplicateCandidates {
    /// Groups of two or more files with the same size, largest size first.
    pub groups: Vec<SizeGroup>,
    /// Number of files in all groups: what a content check has to read.
    pub files: u64,
    /// Summed size of all those files.
    pub bytes: u64,
}

/// Files with identical contents, confirmed by hashing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DuplicateGroup {
    /// Size of every copy, in bytes.
    pub size: u64,
    /// Content hash shared by every copy.
    pub hash: [u8; 32],
    /// At least two copies, in ascending id order.
    pub ids: Vec<NodeId>,
}

impl DuplicateGroup {
    /// Bytes freed by keeping one copy and removing the others.
    pub fn reclaimable(&self) -> u64 {
        self.size
            .saturating_mul(self.ids.len().saturating_sub(1) as u64)
    }
}

/// Sorts groups by reclaimable space (largest first), then by size and hash, so the order is
/// the same on every run.
pub fn sort_duplicate_groups(groups: &mut [DuplicateGroup]) {
    groups.sort_unstable_by(|a, b| {
        b.reclaimable()
            .cmp(&a.reclaimable())
            .then_with(|| b.size.cmp(&a.size))
            .then_with(|| a.hash.cmp(&b.hash))
            .then_with(|| a.ids.iter().map(|n| n.0).cmp(b.ids.iter().map(|n| n.0)))
    });
}

/// Hidden for a duplicate search: hidden or system attribute, or a dot-file such as `.git`.
fn looks_hidden(name: &str, flags: NodeFlags) -> bool {
    flags.intersects(NodeFlags::HIDDEN | NodeFlags::SYSTEM) || name.starts_with('.')
}

/// What a [`DuplicateFilter`] asks of a file whatever folder it is in.
struct FileCheck {
    min_size: u64,
    /// Lower case; empty lets any name through.
    needle: String,
    category: Option<FileCategory>,
}

impl FileCheck {
    fn new(filter: &DuplicateFilter) -> Self {
        Self {
            min_size: filter.min_size.max(1),
            needle: filter.name.trim().to_lowercase(),
            category: filter.category,
        }
    }

    fn passes(&self, name: &str, size: u64, flags: NodeFlags) -> bool {
        size >= self.min_size
            && self.passes_name(name)
            && self
                .category
                .is_none_or(|category| category_of(name, flags) == category)
    }

    fn passes_name(&self, name: &str) -> bool {
        let needle = self.needle.as_str();
        needle.is_empty()
            || if needle.is_ascii() {
                name.as_bytes()
                    .windows(needle.len())
                    .any(|w| w.eq_ignore_ascii_case(needle.as_bytes()))
            } else {
                name.to_lowercase().contains(needle)
            }
    }
}

/// Flags that never make a file worth comparing: links share their data with another entry
/// and synthetic or removed nodes are not on the disk.
const NEVER: NodeFlags = NodeFlags::DIR
    .union(NodeFlags::HARDLINK)
    .union(NodeFlags::REPARSE)
    .union(NodeFlags::SYNTHETIC)
    .union(NodeFlags::REMOVED);

impl Tree {
    /// Groups the files matching `filter` by exact size, without reading the disk.
    ///
    /// Hard links, reparse points (symlinks, junctions), synthetic and removed nodes, empty
    /// files and whatever is in a bin are always left out. Unless `filter.include_hidden` is
    /// set, so are hidden and system files, dot-files and the contents of hidden or system
    /// folders. Folder reparse points are never entered.
    pub fn duplicate_candidates(&self, filter: &DuplicateFilter) -> DuplicateCandidates {
        let start = filter.under.map_or(self.root(), NodeId);
        // A folder that was picked by hand may lie in a hidden one, but not in a bin.
        if !self.search_enters(start, self.root(), true) {
            return DuplicateCandidates::default();
        }
        let check = FileCheck::new(filter);

        let mut found: Vec<(u64, NodeId)> = Vec::new();
        // Explicit stack: trees can be very deep.
        let mut stack = vec![start];
        while let Some(id) = stack.pop() {
            if self.passes_over(id, filter.include_hidden) {
                continue;
            }
            let flags = self.flags(id);
            if flags.contains(NodeFlags::DIR) {
                stack.extend(self.children_ids(id));
                continue;
            }
            if flags.intersects(NEVER) {
                continue;
            }
            let size = self.total(id).size;
            if check.passes(self.name(id), size, flags) {
                found.push((size, id));
            }
        }

        // Largest size first; ids ascending inside a size.
        found.sort_unstable_by(|a, b| b.0.cmp(&a.0).then(a.1.0.cmp(&b.1.0)));
        let mut out = DuplicateCandidates::default();
        for run in found.chunk_by(|a, b| a.0 == b.0) {
            if run.len() < 2 {
                continue;
            }
            let size = run[0].0;
            out.files += run.len() as u64;
            out.bytes = out
                .bytes
                .saturating_add(size.saturating_mul(run.len() as u64));
            out.groups.push(SizeGroup {
                size,
                ids: run.iter().map(|&(_, id)| id).collect(),
            });
        }
        out
    }

    /// Whether a search with `wide` looks at every file that one with `narrow` would, so that
    /// its groups answer both ([`Tree::narrow_duplicate_groups`]).
    pub fn duplicate_search_covers(
        &self,
        wide: &DuplicateFilter,
        narrow: &DuplicateFilter,
    ) -> bool {
        let (outer, inner) = (FileCheck::new(wide), FileCheck::new(narrow));
        let start = |filter: &DuplicateFilter| filter.under.map_or(self.root(), NodeId);
        inner.min_size >= outer.min_size
            && inner.needle.contains(&outer.needle)
            && (outer.category.is_none() || outer.category == inner.category)
            && (wide.include_hidden || !narrow.include_hidden)
            && self.search_enters(start(narrow), start(wide), wide.include_hidden)
    }

    /// The part of `groups` that a search with `filter` would confirm, without another look at
    /// the disk. The search that found them has to cover the filter
    /// ([`Tree::duplicate_search_covers`]). Copies that are no longer in the tree, for example
    /// because they were moved to the trash, drop out, and with them every group that is left
    /// with fewer than two. The order of `groups` is kept.
    pub fn narrow_duplicate_groups(
        &self,
        groups: &[DuplicateGroup],
        filter: &DuplicateFilter,
    ) -> Vec<DuplicateGroup> {
        let check = FileCheck::new(filter);
        let start = filter.under.map_or(self.root(), NodeId);
        let stays = |id: NodeId, size: u64| {
            self.search_enters(id, start, filter.include_hidden)
                && check.passes(self.name(id), size, self.flags(id))
        };
        groups
            .iter()
            .filter_map(|group| {
                let ids: Vec<NodeId> = group
                    .ids
                    .iter()
                    .copied()
                    .filter(|&id| stays(id, group.size))
                    .collect();
                (ids.len() >= 2).then_some(DuplicateGroup {
                    size: group.size,
                    hash: group.hash,
                    ids,
                })
            })
            .collect()
    }

    /// Whether the folder `id` is where the system keeps what was deleted: the Recycle Bin of
    /// Windows, the Trash of macOS or that of a Linux desktop.
    fn is_bin(&self, id: NodeId) -> bool {
        if !self.flags(id).contains(NodeFlags::DIR) {
            return false;
        }
        let name = self.name(id);
        ["$Recycle.Bin", ".Trash", ".Trashes"]
            .iter()
            .any(|bin| name.eq_ignore_ascii_case(bin))
            || name.starts_with(".Trash-")
            || (name == "Trash" && self.path_of(id, '/').ends_with("/.local/share/Trash"))
    }

    /// Whether a search takes no notice of `id` and of everything in it.
    ///
    /// That is always so for a bin. A copy in it may be gone at any time, so it is not one that
    /// could stay while the others go. The scanned root is never passed over for its name or
    /// attributes.
    fn passes_over(&self, id: NodeId, include_hidden: bool) -> bool {
        let flags = self.flags(id);
        let hidden = || !include_hidden && looks_hidden(self.name(id), flags);
        flags.intersects(NodeFlags::REMOVED | NodeFlags::REPARSE)
            || (id != self.root() && (hidden() || self.is_bin(id)))
    }

    /// Whether a search that begins at `start` comes to `id`: the node lies there, is still in
    /// the tree and nothing on the way is passed over.
    fn search_enters(&self, id: NodeId, start: NodeId, include_hidden: bool) -> bool {
        let mut cur = id;
        // No way is longer than there are nodes, whatever the links say.
        for _ in 0..=self.len() {
            if cur.0 == NONE || cur.idx() >= self.len() || self.passes_over(cur, include_hidden) {
                return false;
            }
            if cur == start {
                return true;
            }
            cur = NodeId(self.parent[cur.idx()]);
        }
        false
    }

    /// The groups that would be left without a single copy if every node of `going` were
    /// deleted with everything inside it, each with the copies that are still there. A copy
    /// whose twins were all removed before counts as well: it is the last one.
    pub fn groups_without_survivor(
        &self,
        groups: &[DuplicateGroup],
        going: &HashSet<NodeId>,
    ) -> Vec<DuplicateGroup> {
        groups
            .iter()
            .filter_map(|group| {
                let ids: Vec<NodeId> = group
                    .ids
                    .iter()
                    .copied()
                    .filter(|&id| id.idx() < self.len() && !self.is_removed(id))
                    .collect();
                let lost = !ids.is_empty() && ids.iter().all(|&id| self.is_within(id, going));
                lost.then_some(DuplicateGroup {
                    size: group.size,
                    hash: group.hash,
                    ids,
                })
            })
            .collect()
    }
}
