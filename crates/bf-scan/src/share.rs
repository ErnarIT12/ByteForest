//! How much of a scan is done.
//!
//! The MFT scanner knows how much there is to read. A walk does not know what lies ahead, so
//! its end is estimated from an earlier scan of the same place or from the volume itself.

use std::sync::atomic::{AtomicU32, Ordering};

use crate::volumes::used_space;
use crate::{Phase, ScanProgress, ScanRoot};

/// An estimate never claims that a scan which still finds something is done.
const ALMOST_DONE: f32 = 0.99;

/// What a walk is expected to come to.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum Goal {
    /// Nothing tells.
    #[default]
    Unknown,
    /// So many files and folders.
    Items(u64),
    /// Files that take so many bytes on the disk.
    Bytes(u64),
}

impl Goal {
    /// What a walk through `root` comes to when an earlier scan came across `expected` files
    /// and folders there. Without one, the space in use on a whole volume has to do.
    pub fn of(root: &ScanRoot, expected: Option<u64>) -> Self {
        match expected {
            Some(items) if items > 0 => Self::Items(items),
            _ => used_space(root).map_or(Self::Unknown, Self::Bytes),
        }
    }

    fn share(self, progress: &ScanProgress) -> Option<f32> {
        let (done, whole) = match self {
            Self::Unknown | Self::Items(0) | Self::Bytes(0) => return None,
            Self::Items(items) => (progress.files.saturating_add(progress.dirs), items),
            Self::Bytes(bytes) => (progress.alloc, bytes),
        };
        Some(ratio(done, whole).min(ALMOST_DONE))
    }
}

/// `done` of `whole`, from 0 to 1.
pub(crate) fn ratio(done: u64, whole: u64) -> f32 {
    (done as f64 / whole.max(1) as f64).min(1.0) as f32
}

/// Adds to every progress report of a scan the share that is done.
pub(crate) struct Gauge {
    goal: Goal,
    /// The largest share so far. The bits of positive numbers have the order of the numbers.
    told: AtomicU32,
}

impl Gauge {
    pub fn new(goal: Goal) -> Self {
        Self {
            goal,
            told: AtomicU32::new(0),
        }
    }

    /// `progress` with its share. It never goes down, not even when another scanner has to
    /// start over, and a scanner that tells its share itself is believed.
    pub fn complete(&self, progress: ScanProgress) -> ScanProgress {
        let known = progress.share.or_else(|| self.goal.share(&progress));
        let told = f32::from_bits(self.told.load(Ordering::Relaxed));
        let share = match progress.phase {
            // Everything has been read.
            Phase::Building if known.is_some() || told > 0.0 => Some(1.0),
            _ => known,
        };
        ScanProgress {
            share: share.map(|share| {
                let before = self.told.fetch_max(share.to_bits(), Ordering::Relaxed);
                share.max(f32::from_bits(before))
            }),
            ..progress
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn walked(files: u64, dirs: u64, alloc: u64) -> ScanProgress {
        ScanProgress {
            files,
            dirs,
            // Files in a cloud are larger than what they take here.
            bytes: alloc * 1000,
            alloc,
            phase: Phase::Walking,
            share: None,
        }
    }

    fn shares(goal: Goal, reports: &[ScanProgress]) -> Vec<Option<f32>> {
        let gauge = Gauge::new(goal);
        reports.iter().map(|&p| gauge.complete(p).share).collect()
    }

    #[test]
    fn a_walk_is_measured_by_what_it_is_expected_to_find() {
        let reports = [walked(30, 20, 100), walked(100, 50, 700)];
        assert_eq!(shares(Goal::Items(200), &reports), [Some(0.25), Some(0.75)]);
        assert_eq!(shares(Goal::Bytes(1000), &reports), [Some(0.1), Some(0.7)]);
    }

    #[test]
    fn an_earlier_scan_tells_more_than_the_volume() {
        let folder = ScanRoot::Folder("some/folder".into());
        assert_eq!(Goal::of(&folder, Some(7)), Goal::Items(7));
        // A folder is a part of its volume, and nobody knows how large a part.
        assert_eq!(Goal::of(&folder, None), Goal::Unknown);
        assert_eq!(Goal::of(&folder, Some(0)), Goal::Unknown);
    }

    #[test]
    fn nothing_is_told_when_nothing_is_known() {
        let mut end = walked(100, 50, 700);
        end.phase = Phase::Building;
        for goal in [Goal::Unknown, Goal::Items(0), Goal::Bytes(0)] {
            assert_eq!(shares(goal, &[walked(1, 1, 1), end]), [None, None]);
        }
    }

    #[test]
    fn a_walk_that_finds_more_than_expected_is_almost_done_until_it_ends() {
        let mut end = walked(900, 0, 0);
        end.phase = Phase::Building;
        assert_eq!(
            shares(
                Goal::Items(100),
                &[walked(99, 1, 0), walked(900, 0, 0), end]
            ),
            [Some(0.99), Some(0.99), Some(1.0)]
        );
    }

    #[test]
    fn the_share_never_goes_down_when_a_walk_replaces_a_failed_read() {
        let read = |share| ScanProgress {
            phase: Phase::Reading,
            share: Some(share),
            ..ScanProgress::default()
        };
        assert_eq!(
            shares(
                Goal::Bytes(100),
                &[read(0.2), read(0.6), walked(1, 0, 10), walked(9, 0, 80)]
            ),
            [Some(0.2), Some(0.6), Some(0.6), Some(0.8)]
        );
        // Without a goal the walk tells nothing rather than what was true before.
        assert_eq!(
            shares(Goal::Unknown, &[read(0.6), walked(1, 0, 10)]),
            [Some(0.6), None]
        );
    }

    #[test]
    fn a_ratio_stays_between_nothing_and_all() {
        assert_eq!([ratio(0, 0), ratio(5, 0), ratio(9, 3)], [0.0, 1.0, 1.0]);
        assert!(ratio(u64::MAX - 1, u64::MAX) <= 1.0);
    }
}
