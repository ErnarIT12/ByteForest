//! Search for files and folders in the whole tree.

use std::cmp::{Ordering, Reverse};
use std::collections::BinaryHeap;
use std::path::Path;

use serde::Deserialize;

use crate::category::{FileCategory, category_of};
use crate::flags::NodeFlags;
use crate::tree::{NodeId, Tree};
use crate::view::cmp_names_ignoring_case;

/// What a search looks for.
#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SearchKind {
    /// Individual files.
    #[default]
    Files,
    /// Outermost folders, sized by their whole subtree.
    Folders,
}

/// Which matches come first. Equal ones follow by size, the largest first, and an unknown
/// date always comes last.
#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SearchSort {
    #[default]
    SizeDesc,
    SizeAsc,
    /// What has not changed for the longest time first.
    ModifiedAsc,
    ModifiedDesc,
    /// Case-insensitive name, A to Z.
    NameAsc,
    NameDesc,
}

/// Search filters over the entire tree.
#[derive(Deserialize, Debug, Default)]
pub struct FileFilter {
    /// Case-insensitive substring of the name.
    pub name: String,
    /// One extension (files only); merged with `extensions`.
    pub extension: String,
    /// Minimum size: a file's size, or a folder's total size.
    pub min_size: u64,
    /// Only files of this category (files only).
    #[serde(default)]
    pub category: Option<FileCategory>,
    /// Only nodes inside the subtree of this node (`NodeId.0`). An unknown or removed node
    /// matches nothing.
    #[serde(default)]
    pub under: Option<u32>,
    #[serde(default)]
    pub kind: SearchKind,
    /// Exact names, ASCII case-insensitive; empty means any.
    #[serde(default)]
    pub names: Vec<String>,
    /// Any-of extensions (files only), with or without a leading dot.
    #[serde(default)]
    pub extensions: Vec<String>,
    /// Only what was last changed before this FILETIME, a folder with everything inside. What
    /// has no known date is left out.
    #[serde(skip)]
    pub changed_before: Option<i64>,
    #[serde(default)]
    pub sort: SearchSort,
}

/// Result of [`Tree::search`].
#[derive(Debug, Default, PartialEq, Eq)]
pub struct SearchOutcome {
    /// Number of matches.
    pub total: usize,
    /// Sum of the sizes of all matches, not only the returned ones.
    pub total_bytes: u64,
    /// The matches that come first in the wanted order.
    pub ids: Vec<NodeId>,
}

/// Where a match stands in the wanted order: what is smaller comes first. All ranks of one
/// search are of the same kind.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Rank<'a> {
    /// The size alone decides, which counts in all orders in the end.
    Largest,
    Smallest(u64),
    /// `true` for an unknown date, which comes last.
    Oldest(bool, i64),
    /// An unknown date is 0 and comes last by itself.
    Newest(Reverse<i64>),
    First(IgnoringCase<'a>),
    Last(Reverse<IgnoringCase<'a>>),
}

struct IgnoringCase<'a>(&'a str);

impl Ord for IgnoringCase<'_> {
    fn cmp(&self, other: &Self) -> Ordering {
        cmp_names_ignoring_case(self.0, other.0)
    }
}

impl PartialOrd for IgnoringCase<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl PartialEq for IgnoringCase<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}

impl Eq for IgnoringCase<'_> {}

/// Keeps the `limit` matches that come first and totals over all of them.
struct Collector<'a> {
    limit: usize,
    total: usize,
    total_bytes: u64,
    /// The last of the kept matches is on top.
    heap: BinaryHeap<(Rank<'a>, Reverse<u64>, u32)>,
}

impl<'a> Collector<'a> {
    fn new(limit: usize) -> Self {
        Self {
            limit,
            total: 0,
            total_bytes: 0,
            heap: BinaryHeap::new(),
        }
    }

    fn push(&mut self, raw: u32, size: u64, rank: Rank<'a>) {
        self.total += 1;
        self.total_bytes = self.total_bytes.saturating_add(size);
        let found = (rank, Reverse(size), raw);
        if self.heap.len() < self.limit {
            self.heap.push(found);
        } else if let Some(mut last) = self.heap.peek_mut()
            && found < *last
        {
            *last = found;
        }
    }

    fn finish(self) -> SearchOutcome {
        SearchOutcome {
            total: self.total,
            total_bytes: self.total_bytes,
            ids: self
                .heap
                .into_sorted_vec()
                .into_iter()
                .map(|(_, _, raw)| NodeId(raw))
                .collect(),
        }
    }
}

/// ASCII-case-insensitive substring test; `needle` must already be lowercase.
fn contains_lowercase(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return true;
    }
    if needle.is_ascii() {
        // ASCII bytes never occur inside multi-byte UTF-8 sequences.
        let n = needle.as_bytes();
        return haystack
            .as_bytes()
            .windows(n.len())
            .any(|w| w.eq_ignore_ascii_case(n));
    }
    haystack.to_lowercase().contains(needle)
}

/// `ext` equals one of the lowercase `wanted` extensions.
fn extension_in(ext: &str, wanted: &[String]) -> bool {
    if ext.is_ascii() {
        wanted.iter().any(|w| ext.eq_ignore_ascii_case(w))
    } else {
        let lower = ext.to_lowercase();
        wanted.contains(&lower)
    }
}

impl Tree {
    /// Finds files (or outermost folders) matching `filter`: the exact count, the summed
    /// size of every match, and the first `limit` of them in the order `filter.sort`.
    pub fn search(&self, filter: &FileFilter, limit: usize) -> SearchOutcome {
        let name = filter.name.trim().to_lowercase();
        let mut extensions: Vec<String> = filter
            .extensions
            .iter()
            .chain(std::iter::once(&filter.extension))
            .map(|e| e.trim().trim_start_matches('.').to_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
        extensions.sort();
        extensions.dedup();
        let names: Vec<&str> = filter
            .names
            .iter()
            .map(|n| n.trim())
            .filter(|n| !n.is_empty())
            .collect();
        let name_ok = |filename: &str| {
            (names.is_empty() || names.iter().any(|n| n.eq_ignore_ascii_case(filename)))
                && contains_lowercase(filename, &name)
        };
        let rank = |id: NodeId, size: u64, changed: i64| match filter.sort {
            SearchSort::SizeDesc => Rank::Largest,
            SearchSort::SizeAsc => Rank::Smallest(size),
            SearchSort::ModifiedAsc => Rank::Oldest(changed == 0, changed),
            SearchSort::ModifiedDesc => Rank::Newest(Reverse(changed)),
            SearchSort::NameAsc => Rank::First(IgnoringCase(self.name(id))),
            SearchSort::NameDesc => Rank::Last(Reverse(IgnoringCase(self.name(id)))),
        };
        let mut out = Collector::new(limit);
        let under = match filter.under {
            None => None,
            Some(under) if (under as usize) < self.len() && !self.is_removed(NodeId(under)) => {
                Some(under)
            }
            Some(_) => return out.finish(),
        };
        if filter.kind == SearchKind::Folders {
            let needs_dates = filter.changed_before.is_some()
                || matches!(
                    filter.sort,
                    SearchSort::ModifiedAsc | SearchSort::ModifiedDesc
                );
            let dates = needs_dates.then(|| self.latest_changes());
            // Explicit stack: trees can be very deep. A match is not descended into, so only
            // the outermost match of a nested chain counts.
            let mut stack: Vec<u32> = match under {
                Some(under) => vec![under],
                None => self.children_raw(0).collect(),
            };
            while let Some(raw) = stack.pop() {
                let id = NodeId(raw);
                let flags = self.flags(id);
                if flags.contains(NodeFlags::REMOVED) || !flags.contains(NodeFlags::DIR) {
                    continue;
                }
                let size = self.total(id).size;
                if size < filter.min_size {
                    // Nothing in it is larger.
                    continue;
                }
                let is_wanted = name_ok(self.name(id));
                let (changed, all_known) = dates.as_ref().map_or((0, true), |all| all[id.idx()]);
                let is_old = filter
                    .changed_before
                    .is_none_or(|before| all_known && changed < before);
                if is_wanted && is_old {
                    out.push(raw, size, rank(id, size, changed));
                } else if !is_wanted || names.is_empty() {
                    stack.extend(self.children_raw(raw));
                }
            }
            return out.finish();
        }
        let mut consider = |raw: u32| {
            let id = NodeId(raw);
            let size = self.size[id.idx()];
            let flags = self.flags(id);
            if flags.intersects(NodeFlags::DIR | NodeFlags::REMOVED) || size < filter.min_size {
                return;
            }
            let changed = self.mtime(id).max(0);
            if filter
                .changed_before
                .is_some_and(|before| changed == 0 || changed >= before)
            {
                return;
            }
            let filename = self.name(id);
            if filter
                .category
                .is_some_and(|c| category_of(filename, flags) != c)
            {
                return;
            }
            if !name_ok(filename) {
                return;
            }
            if !extensions.is_empty()
                && !Path::new(filename)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| extension_in(ext, &extensions))
            {
                return;
            }
            out.push(raw, size, rank(id, size, changed));
        };
        match under {
            None => (1..self.len() as u32).for_each(&mut consider),
            Some(under) => {
                let mut stack = vec![under];
                while let Some(n) = stack.pop() {
                    consider(n);
                    stack.extend(self.children_raw(n));
                }
            }
        }
        out.finish()
    }
}
