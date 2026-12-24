use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

use serde::Serialize;

use crate::ProgressFn;
use crate::share::ratio;

/// Minimum time between two throttled progress callbacks (10 calls per second).
const MIN_INTERVAL_MS: u64 = 100;

/// Stage of a scan, shown by the UI next to the counters.
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Phase {
    /// Reading raw data from the volume (MFT scanner).
    #[default]
    Reading,
    /// Parsing the raw data into records (MFT scanner).
    Parsing,
    /// Walking directories (walk scanner).
    Walking,
    /// Linking records into the final tree.
    Building,
}

/// Counters reported while a scan runs.
#[derive(Serialize, Clone, Copy, Debug, Default)]
pub struct ScanProgress {
    /// Files seen so far.
    pub files: u64,
    /// Directories seen so far.
    pub dirs: u64,
    /// Total logical size of the files seen so far.
    pub bytes: u64,
    /// Space that those files take on the disk. The front end is told the share instead.
    #[serde(skip)]
    pub alloc: u64,
    /// Current stage.
    pub phase: Phase,
    /// How much of the scan is done, from 0 to 1. `None` when nothing tells.
    pub share: Option<f32>,
}

/// What was seen since the last report.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Counts {
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub alloc: u64,
}

/// Shared counters plus a time gate, so many worker threads can report progress cheaply.
///
/// [`ProgressReporter::tick`] calls back at most 10 times per second; [`ProgressReporter::finish`]
/// always calls back once.
pub struct ProgressReporter<'a> {
    callback: ProgressFn<'a>,
    start: Instant,
    /// Milliseconds since `start` of the last callback; `u64::MAX` before the first one.
    last_emit_ms: AtomicU64,
    files: AtomicU64,
    dirs: AtomicU64,
    bytes: AtomicU64,
    alloc: AtomicU64,
    /// Bytes that the current reading comes to; 0 while that is not known.
    whole: AtomicU64,
    /// Value of `bytes` when it began.
    before: AtomicU64,
}

impl<'a> ProgressReporter<'a> {
    /// Creates a reporter with zeroed counters.
    pub fn new(callback: ProgressFn<'a>) -> Self {
        Self {
            callback,
            start: Instant::now(),
            last_emit_ms: AtomicU64::new(u64::MAX),
            files: AtomicU64::new(0),
            dirs: AtomicU64::new(0),
            bytes: AtomicU64::new(0),
            alloc: AtomicU64::new(0),
            whole: AtomicU64::new(0),
            before: AtomicU64::new(0),
        }
    }

    /// Says that the bytes counted from now on will come to `whole`, so that the share that is
    /// done is known.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn begin(&self, whole: u64) {
        self.before
            .store(self.bytes.load(Ordering::Relaxed), Ordering::Relaxed);
        self.whole.store(whole, Ordering::Relaxed);
    }

    /// Adds to the counters and calls back if enough time has passed since the last call.
    pub fn tick(&self, new: Counts, phase: Phase) {
        self.files.fetch_add(new.files, Ordering::Relaxed);
        self.dirs.fetch_add(new.dirs, Ordering::Relaxed);
        self.bytes.fetch_add(new.bytes, Ordering::Relaxed);
        self.alloc.fetch_add(new.alloc, Ordering::Relaxed);

        let now_ms = self.start.elapsed().as_millis() as u64;
        let last = self.last_emit_ms.load(Ordering::Relaxed);
        let due = last == u64::MAX || now_ms.saturating_sub(last) >= MIN_INTERVAL_MS;
        // Only the thread that wins the exchange reports; the others skip this round.
        if due
            && self
                .last_emit_ms
                .compare_exchange(last, now_ms, Ordering::Relaxed, Ordering::Relaxed)
                .is_ok()
        {
            (self.callback)(self.snapshot(phase));
        }
    }

    /// Calls back once with the current totals, ignoring the time gate.
    pub fn finish(&self, phase: Phase) {
        (self.callback)(self.snapshot(phase));
    }

    fn snapshot(&self, phase: Phase) -> ScanProgress {
        let bytes = self.bytes.load(Ordering::Relaxed);
        let whole = self.whole.load(Ordering::Relaxed);
        let read = bytes.saturating_sub(self.before.load(Ordering::Relaxed));
        ScanProgress {
            files: self.files.load(Ordering::Relaxed),
            dirs: self.dirs.load(Ordering::Relaxed),
            bytes,
            alloc: self.alloc.load(Ordering::Relaxed),
            phase,
            share: (whole > 0).then(|| ratio(read, whole)),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicUsize;

    use super::*;

    fn counts(files: u64, dirs: u64, bytes: u64) -> Counts {
        Counts {
            files,
            dirs,
            bytes,
            alloc: bytes * 2,
        }
    }

    #[test]
    fn tick_is_throttled_and_finish_always_reports() {
        let calls = AtomicUsize::new(0);
        let cb = |_: ScanProgress| {
            calls.fetch_add(1, Ordering::Relaxed);
        };
        let reporter = ProgressReporter::new(&cb);
        for _ in 0..1000 {
            reporter.tick(counts(1, 0, 10), Phase::Walking);
        }
        // The first tick reports; the rest fall inside the 100 ms window (the loop is fast).
        let after_ticks = calls.load(Ordering::Relaxed);
        assert!((1..=3).contains(&after_ticks), "got {after_ticks}");

        reporter.finish(Phase::Building);
        assert_eq!(calls.load(Ordering::Relaxed), after_ticks + 1);
    }

    #[test]
    fn finish_reports_totals() {
        let last = std::sync::Mutex::new(ScanProgress::default());
        let cb = |p: ScanProgress| *last.lock().unwrap() = p;
        let reporter = ProgressReporter::new(&cb);
        reporter.tick(counts(2, 1, 30), Phase::Walking);
        reporter.tick(counts(1, 0, 5), Phase::Walking);
        reporter.finish(Phase::Building);
        let p = *last.lock().unwrap();
        assert_eq!((p.files, p.dirs, p.bytes, p.alloc), (3, 1, 35, 70));
        assert_eq!((p.phase, p.share), (Phase::Building, None));
    }

    #[test]
    fn a_reading_of_known_length_tells_its_share_and_can_start_over() {
        let last = std::sync::Mutex::new(ScanProgress::default());
        let cb = |p: ScanProgress| *last.lock().unwrap() = p;
        let reporter = ProgressReporter::new(&cb);
        let share_after = |bytes| {
            reporter.tick(counts(0, 0, bytes), Phase::Reading);
            reporter.finish(Phase::Reading);
            last.lock().unwrap().share
        };
        assert_eq!(share_after(50), None);
        reporter.begin(200);
        assert_eq!(share_after(50), Some(0.25));
        assert_eq!(share_after(150), Some(1.0));
        reporter.begin(1000);
        assert_eq!(share_after(100), Some(0.1));
    }
}
