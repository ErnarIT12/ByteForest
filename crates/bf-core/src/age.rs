//! Dates of entries and how they count as age.
//!
//! All dates are Windows FILETIMEs: ticks of 100 ns since 1601. Dates come from the disk, so
//! any number can turn up; one that is not positive counts as unknown.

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

impl Tree {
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
}

#[cfg(test)]
mod tests {
    use super::*;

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
