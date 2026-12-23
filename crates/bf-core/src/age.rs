//! Dates of entries and how they count as age.
//!
//! All dates are Windows FILETIMEs: ticks of 100 ns since 1601. Dates come from the disk, so
//! any number can turn up; one that is not positive counts as unknown.

use serde::Serialize;

use crate::builder::bfs_order;
use crate::flags::NodeFlags;
use crate::tree::{NodeId, Tree};

const TICKS_PER_DAY: i64 = 864_000_000_000;
/// Ticks between the starts of the Windows and the Unix time, 1601 and 1970.
const UNIX_EPOCH: i64 = 116_444_736_000_000_000;

/// The FILETIME of a time in milliseconds since 1970.
pub fn filetime_of_unix_ms(unix_ms: i64) -> i64 {
    unix_ms.saturating_mul(10_000).saturating_add(UNIX_EPOCH)
}

/// The time `days` before `filetime`.
pub fn days_before(filetime: i64, days: u32) -> i64 {
    filetime.saturating_sub(i64::from(days).saturating_mul(TICKS_PER_DAY))
}

/// How much of a folder is how old; see [`Tree::bytes_by_age`].
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct AgeTotals {
    /// Bytes from one date to the next, the latest first: one entry more than there are dates.
    pub steps: Vec<u64>,
    /// Bytes of files without a known date.
    pub unknown: u64,
}

impl Tree {
    /// The sizes of all files in the subtree of `id`, told apart by the FILETIMEs in `dates`, the
    /// latest first: what changed at the first one or later, before that but at the second one or
    /// later, and so on. `None` when `id` is out of range or removed.
    pub fn bytes_by_age(&self, id: NodeId, dates: &[i64]) -> Option<AgeTotals> {
        if id.idx() >= self.len() || self.is_removed(id) {
            return None;
        }
        let mut totals = AgeTotals {
            steps: vec![0; dates.len() + 1],
            unknown: 0,
        };
        let mut stack = vec![id];
        while let Some(id) = stack.pop() {
            if self.flags(id).contains(NodeFlags::DIR) {
                stack.extend(self.children_ids(id));
                continue;
            }
            let changed = self.mtime(id);
            let total = if changed > 0 {
                let step = dates.iter().take_while(|&&date| changed < date).count();
                &mut totals.steps[step]
            } else {
                &mut totals.unknown
            };
            *total = total.saturating_add(self.size[id.idx()]);
        }
        Some(totals)
    }

    /// The latest change in the subtree of `id`, 0 when no date is known, and whether every
    /// date in it is known. Folders count too: they change when something is put into them,
    /// even if that keeps an old date.
    pub fn latest_change(&self, id: NodeId) -> (i64, bool) {
        let mut newest = 0;
        let mut all_known = true;
        let mut stack = vec![id];
        while let Some(id) = stack.pop() {
            let changed = self.mtime(id);
            newest = newest.max(changed);
            all_known &= changed > 0;
            stack.extend(self.children_ids(id));
        }
        (newest, all_known)
    }

    /// [`Tree::latest_change`] of all nodes at once, by node id.
    pub(crate) fn latest_changes(&self) -> Vec<(i64, bool)> {
        let mut latest: Vec<_> = self
            .mtime
            .iter()
            .map(|&changed| (changed.max(0), changed > 0))
            .collect();
        // Backwards every folder comes after what is in it.
        let order = bfs_order(&self.first_child, &self.next_sibling);
        for id in order.into_iter().rev().map(NodeId) {
            if let Some(folder) = self.parent(id) {
                let (newest, all_known) = latest[id.idx()];
                let above = &mut latest[folder.idx()];
                *above = (above.0.max(newest), above.1 && all_known);
            }
        }
        latest
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{EntryRecord, NodeFlags, TreeBuilder};

    #[test]
    fn looking_at_all_nodes_at_once_finds_the_same_dates_as_one_by_one() {
        let mut b = TreeBuilder::new(0, "root");
        for key in 1..=300u64 {
            let is_dir = key % 3 != 0;
            // Now and then a folder comes after what is in it, as on a real disk.
            let parent_key = match key {
                1..=9 => 0,
                _ if key % 7 == 0 => key + 1 + u64::from((key + 1).is_multiple_of(3)),
                _ => key / 3 * 3 - 2,
            };
            b.push(EntryRecord {
                key,
                parent_key,
                name: key.to_string(),
                flags: if is_dir {
                    NodeFlags::DIR
                } else {
                    NodeFlags::empty()
                },
                size: 1,
                alloc: 1,
                mtime: match key % 41 {
                    0 => 0,
                    1 => -3,
                    _ => (key * 7919 % 1009) as i64,
                },
            });
        }
        let mut tree = b.finish();
        tree.remove_subtree(NodeId(5)).unwrap();
        let all = tree.latest_changes();
        for raw in (0..tree.len() as u32).filter(|&raw| !tree.is_removed(NodeId(raw))) {
            assert_eq!(all[raw as usize], tree.latest_change(NodeId(raw)), "{raw}");
        }
    }

    #[test]
    fn sizes_by_age_tell_files_apart_at_the_given_dates_and_leave_folders_out() {
        let mut b = TreeBuilder::new(0, "root");
        // (key, parent, bytes, date, is a folder)
        for (key, parent_key, size, mtime, is_dir) in [
            (1, 0, 4096, 5, true),
            (2, 1, 1, 100, false),
            (3, 1, 2, 80, false), // the first date itself is still the first step
            (4, 1, 4, 79, false),
            (5, 0, 8, 50, false),
            (6, 1, 16, 49, false),
            (7, 1, 32, 0, false),
            (8, 1, 64, -7, false),
        ] {
            b.push(EntryRecord {
                key,
                parent_key,
                name: key.to_string(),
                flags: if is_dir {
                    NodeFlags::DIR
                } else {
                    NodeFlags::empty()
                },
                size,
                alloc: size,
                mtime,
            });
        }
        let mut tree = b.finish();
        let named = |tree: &Tree, name: &str| {
            (0..tree.len() as u32)
                .map(NodeId)
                .find(|&id| tree.name(id) == name)
                .unwrap()
        };
        let all = tree.bytes_by_age(tree.root(), &[80, 50]).unwrap();
        assert_eq!((all.steps, all.unknown), (vec![1 + 2, 4 + 8, 16], 32 + 64));
        let folder = named(&tree, "1");
        let part = tree.bytes_by_age(folder, &[80, 50]).unwrap();
        assert_eq!((part.steps, part.unknown), (vec![1 + 2, 4, 16], 32 + 64));
        // Without a date to tell them apart there is one step.
        let one = tree.bytes_by_age(tree.root(), &[]).unwrap();
        assert_eq!((one.steps, one.unknown), (vec![31], 96));

        tree.remove_subtree(folder).unwrap();
        let rest = tree.bytes_by_age(tree.root(), &[80, 50]).unwrap();
        assert_eq!((rest.steps, rest.unknown), (vec![0, 8, 0], 0));
        assert_eq!(tree.bytes_by_age(folder, &[80, 50]), None);
        assert_eq!(tree.bytes_by_age(NodeId(999), &[]), None);
    }

    #[test]
    fn a_unix_time_becomes_a_filetime() {
        assert_eq!(filetime_of_unix_ms(0), UNIX_EPOCH);
        // 2020-01-01T00:00:00Z
        assert_eq!(
            filetime_of_unix_ms(1_577_836_800_000),
            132_223_104_000_000_000
        );
    }

    #[test]
    fn days_count_back_and_absurd_numbers_do_not_wrap_around() {
        assert_eq!(days_before(UNIX_EPOCH, 1), UNIX_EPOCH - TICKS_PER_DAY);
        assert_eq!(days_before(UNIX_EPOCH, 0), UNIX_EPOCH);
        assert!(days_before(UNIX_EPOCH, u32::MAX) < 0);
        assert_eq!(days_before(i64::MIN, 1), i64::MIN);
        assert_eq!(filetime_of_unix_ms(i64::MAX), i64::MAX);
        assert!(filetime_of_unix_ms(i64::MIN) < 0);
    }
}
