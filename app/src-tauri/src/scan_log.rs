//! What earlier scans came to: one short record for each automatic snapshot. The records are a
//! file of their own, because a snapshot says its size only to someone who reads all of it,
//! and because they outlive the snapshots.

use std::borrow::Cow;
use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::{Mutex, PoisonError};

use bf_core::DirAgg;
use bf_scan::ScanMethod;
use serde::{Deserialize, Serialize};

use crate::commands::case_insensitive_names;
use crate::settings::create_unique_temp;

/// Records kept for one location.
const MAX_PER_TARGET: usize = 200;
/// Records kept altogether.
const MAX_RECORDS: usize = 2_000;
/// A longer file is not one that ByteForest wrote.
const MAX_FILE: u64 = 8 * 1024 * 1024;

/// Held while the file is read, changed and written back.
static CHANGING: Mutex<()> = Mutex::new(());

/// A finished scan.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ScanRecord {
    /// File name of the automatic snapshot, which may be deleted by now.
    pub snapshot: String,
    /// What was scanned: `C:` or a folder path.
    pub target: String,
    pub finished_unix_ms: i64,
    #[serde(flatten)]
    pub total: DirAgg,
    /// Files and folders that the scan came across, with those that the settings left out of
    /// `total`. Records of snapshots that are older than the log have none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seen: Option<u64>,
    /// How it was scanned. Reading the MFT finds what a walk may not enter, and counts files
    /// with several names once, so the totals of the two do not compare.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub method: Option<ScanMethod>,
}

impl ScanRecord {
    /// How many files and folders another scan of the same place is likely to come across.
    pub fn items(&self) -> u64 {
        self.seen
            .unwrap_or_else(|| self.total.files.saturating_add(self.total.dirs))
    }
}

/// The newest of `records` that is about `target`.
pub fn latest<'a>(records: &'a [ScanRecord], target: &str) -> Option<&'a ScanRecord> {
    let place = place_of(target);
    records
        .iter()
        .filter(|record| place_of(&record.target) == place)
        .max_by_key(|record| record.finished_unix_ms)
}

/// Whether two scans were of the same place.
pub fn is_same_place(a: &str, b: &str) -> bool {
    place_of(a) == place_of(b)
}

/// `target` in the spelling that all names of the same place share.
fn place_of(target: &str) -> Cow<'_, str> {
    if case_insensitive_names() {
        Cow::Owned(target.to_lowercase())
    } else {
        Cow::Borrowed(target)
    }
}

/// The records in `path`, oldest first. None when there is no such file or it is damaged; an
/// error when it is there but cannot be read, so that nobody writes over it.
pub fn load(path: &Path) -> io::Result<Vec<ScanRecord>> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut text = Vec::new();
    file.take(MAX_FILE + 1).read_to_end(&mut text)?;
    if text.len() as u64 > MAX_FILE {
        return Ok(Vec::new());
    }
    let values: Vec<serde_json::Value> = serde_json::from_slice(&text).unwrap_or_default();
    Ok(values
        .into_iter()
        .filter_map(|value| serde_json::from_value(value).ok())
        .collect())
}

/// Adds `new` to the records in `path`, except those whose snapshot `is_there` denies: it is
/// asked with the file locked, so a snapshot deleted in the meantime does not come back. The
/// oldest records leave when there are too many.
pub fn add(
    path: &Path,
    mut new: Vec<ScanRecord>,
    is_there: impl Fn(&str) -> bool,
) -> io::Result<()> {
    let _guard = CHANGING.lock().unwrap_or_else(PoisonError::into_inner);
    let mut records = load(path)?;
    new.retain(|record| is_there(&record.snapshot));
    records.retain(|old| new.iter().all(|record| record.snapshot != old.snapshot));
    records.extend(new);
    records.sort_by_key(|record| std::cmp::Reverse(record.finished_unix_ms));
    let (mut kept, _) = newest_of_each(
        records,
        |record| &record.target,
        MAX_PER_TARGET,
        MAX_RECORDS,
    );
    kept.reverse();
    store(path, &kept)
}

/// Drops the records of scans that the user has deleted.
pub fn forget(path: &Path, goes: impl Fn(&ScanRecord) -> bool) -> io::Result<()> {
    let _guard = CHANGING.lock().unwrap_or_else(PoisonError::into_inner);
    let mut records = load(path)?;
    let before = records.len();
    records.retain(|record| !goes(record));
    if records.len() == before {
        return Ok(());
    }
    store(path, &records)
}

/// Parts `items`, given newest first, into the newest `per_target` of every location, at most
/// `max` in all, and the rest.
pub fn newest_of_each<T>(
    items: Vec<T>,
    target: impl Fn(&T) -> &str,
    per_target: usize,
    max: usize,
) -> (Vec<T>, Vec<T>) {
    let mut of_place: HashMap<String, usize> = HashMap::new();
    let mut kept = 0;
    items.into_iter().partition(|item| {
        let count = of_place
            .entry(place_of(target(item)).into_owned())
            .or_default();
        *count += 1;
        let keep = *count <= per_target && kept < max;
        kept += usize::from(keep);
        keep
    })
}

fn store(path: &Path, records: &[ScanRecord]) -> io::Result<()> {
    let text = serde_json::to_vec(records).map_err(io::Error::other)?;
    let (tmp, mut file) = create_unique_temp(path)?;
    file.write_all(&text)
        .and_then(|()| file.sync_all())
        .and_then(|()| {
            drop(file);
            std::fs::rename(&tmp, path)
        })
        .inspect_err(|_| {
            let _ = std::fs::remove_file(&tmp);
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(target: &str, time: i64) -> ScanRecord {
        ScanRecord {
            snapshot: format!("{}-{time}.bfsnap", &target[..1]),
            target: target.to_owned(),
            finished_unix_ms: time,
            total: DirAgg {
                size: 1000 + time as u64,
                alloc: 4096,
                files: 3,
                dirs: 1,
            },
            seen: Some(9),
            method: Some(ScanMethod::Mft),
        }
    }

    #[test]
    fn records_are_kept_and_read_back_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("scans.json");
        assert_eq!(load(&path).unwrap(), []);
        add(&path, vec![record("C:", 20)], |_| true).unwrap();
        add(&path, vec![record("D:", 30), record("C:", 10)], |_| true).unwrap();
        assert_eq!(
            load(&path).unwrap(),
            [record("C:", 10), record("C:", 20), record("D:", 30)]
        );
        // The same snapshot again replaces its record.
        add(&path, vec![record("C:", 10)], |_| true).unwrap();
        assert_eq!(load(&path).unwrap().len(), 3);
        // A snapshot that is gone by now gets none.
        add(&path, vec![record("D:", 40)], |id| id != "D-40.bfsnap").unwrap();
        assert_eq!(load(&path).unwrap().len(), 3);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn the_newest_scan_of_a_place_tells_how_much_there_is() {
        let mut before_the_log = record("D:", 5);
        before_the_log.seen = None;
        let records = [
            record("C:", 30),
            record("C:", 10),
            before_the_log,
            record("/data", 40),
        ];
        assert_eq!(latest(&records, "C:"), Some(&records[0]));
        assert_eq!(latest(&records, "C:").map(ScanRecord::items), Some(9));
        assert_eq!(latest(&records, "D:").map(ScanRecord::items), Some(4));
        assert_eq!(latest(&records, "E:"), None);
        assert_eq!(
            latest(&records, "/DATA").is_some(),
            case_insensitive_names()
        );
    }

    #[test]
    fn records_from_before_the_count_are_still_read() {
        let old = r#"{"snapshot":"C-1.bfsnap","target":"C:","finished_unix_ms":1,"size":5,"alloc":8,"files":2,"dirs":1}"#;
        let record: ScanRecord = serde_json::from_str(old).unwrap();
        assert_eq!((record.seen, record.items()), (None, 3));
        assert_eq!(record.method, None);
        assert_eq!(serde_json::to_string(&record).unwrap(), old);
    }

    #[test]
    fn a_damaged_file_costs_only_what_is_damaged() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("scans.json");
        for text in ["", "{", "{}", "[1, null]"] {
            std::fs::write(&path, text).unwrap();
            assert_eq!(load(&path).unwrap(), [], "{text:?}");
        }
        let sound = serde_json::to_string(&record("C:", 1)).unwrap();
        std::fs::write(&path, format!("[{sound}, {{\"target\": 5}}]")).unwrap();
        assert_eq!(load(&path).unwrap(), [record("C:", 1)]);
    }

    #[test]
    fn a_file_that_cannot_be_read_is_not_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("scans.json");
        std::fs::create_dir(&path).unwrap();
        assert!(load(&path).is_err());
        assert!(add(&path, vec![record("C:", 1)], |_| true).is_err());
        assert!(path.is_dir());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn one_busy_location_does_not_push_out_the_others() {
        let mut records: Vec<_> = (0..10).rev().map(|time| record("C:", 100 + time)).collect();
        records.push(record("D:", 1));
        let newest = |per_target, max| {
            newest_of_each(records.clone(), |record| &record.target, per_target, max)
        };
        let (left, gone) = newest(3, 100);
        assert_eq!(
            left,
            [
                record("C:", 109),
                record("C:", 108),
                record("C:", 107),
                record("D:", 1)
            ]
        );
        assert_eq!((gone.len(), &gone[0]), (7, &record("C:", 106)));
        assert_eq!(newest(100, 2).0, left[..2]);
    }

    #[test]
    fn a_deleted_scan_is_forgotten_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("scans.json");
        add(&path, vec![record("C:", 1), record("C:", 2)], |_| true).unwrap();
        forget(&path, |record| record.finished_unix_ms == 1).unwrap();
        forget(&path, |record| record.finished_unix_ms == 7).unwrap();
        assert_eq!(load(&path).unwrap(), [record("C:", 2)]);
        forget(&dir.path().join("none.json"), |_| true).unwrap();
        assert!(!dir.path().join("none.json").exists());
    }
}
