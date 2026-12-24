use std::fs::ReadDir;
use std::io;
#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use bf_core::{EntryRecord, NodeFlags, TreeBuilder};
#[cfg(windows)]
use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_DIRECTORY;

#[cfg(windows)]
use crate::attributes::flags_of;
#[cfg(unix)]
use crate::attributes::is_elsewhere;
use crate::progress::{Counts, Phase, ProgressReporter};
#[cfg(windows)]
use crate::volumes::{cluster_size, stored_size};
use crate::{CancelToken, ProgressFn, ScanError, ScanMethod, ScanRoot, ScanStats, Scanner};

/// Records collected per worker before they are moved to the shared list.
const BATCH: usize = 4096;
/// Key of the root node; every other key comes from `Shared::next_key`.
const ROOT_KEY: u64 = 0;

/// Scanner that walks directories with `std::fs`, one rayon task per directory.
///
/// Works on any file system, without elevation, and on plain folders. Links to other folders
/// (junctions, symlinks) are recorded with size 0 and never entered, unlike the folders of a
/// cloud service, which are reparse points as well. File reparse points (WOF-compressed files,
/// cloud files) keep their logical size. Hard links are not de-duplicated. What macOS shows a
/// second time below `/System/Volumes/Data` is left out there if the scan has it already.
///
/// A folder that could not be read to the end, and every folder above it, is marked
/// [`NodeFlags::INCOMPLETE`].
pub struct WalkScanner;

/// State shared by all worker tasks.
struct Shared<'a> {
    #[cfg(windows)]
    cluster: u64,
    #[cfg(target_os = "macos")]
    device: u64,
    #[cfg(target_os = "macos")]
    root: &'a Path,
    next_key: AtomicU64,
    errors: AtomicU64,
    records: Mutex<Vec<EntryRecord>>,
    /// Keys of the folders that hold more than was recorded.
    incomplete: Mutex<Vec<u64>>,
    progress: ProgressReporter<'a>,
    cancel: &'a CancelToken,
}

impl Shared<'_> {
    /// Notes that something in the folder `key` is not recorded.
    fn left_out(&self, key: u64) {
        self.incomplete
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(key);
    }

    /// Counts something in the folder `key` that could not be read.
    fn unreadable(&self, key: u64) {
        self.errors.fetch_add(1, Ordering::Relaxed);
        self.left_out(key);
    }
}

impl Scanner for WalkScanner {
    fn scan(
        &self,
        root: &ScanRoot,
        progress: ProgressFn<'_>,
        cancel: &CancelToken,
    ) -> Result<(bf_core::Tree, ScanStats), ScanError> {
        let start = Instant::now();
        if cancel.is_cancelled() {
            return Err(ScanError::Cancelled);
        }
        let (root_path, root_name) = resolve_root(root)?;

        // Reading the root itself must succeed; failures below it are only counted.
        let root_entries = std::fs::read_dir(&root_path).map_err(root_error)?;

        let shared = Shared {
            #[cfg(windows)]
            cluster: cluster_size(&root_path),
            #[cfg(target_os = "macos")]
            device: std::fs::metadata(&root_path).map_err(root_error)?.dev(),
            #[cfg(target_os = "macos")]
            root: &root_path,
            next_key: AtomicU64::new(ROOT_KEY + 1),
            errors: AtomicU64::new(0),
            records: Mutex::new(Vec::new()),
            incomplete: Mutex::new(Vec::new()),
            progress: ProgressReporter::new(progress),
            cancel,
        };
        rayon::scope(|scope| process_dir(scope, &shared, &root_path, root_entries, ROOT_KEY));

        if cancel.is_cancelled() {
            return Err(ScanError::Cancelled);
        }

        // The counters now hold the final totals, so this one call is both the "Building"
        // notification and the closing progress report.
        shared.progress.finish(Phase::Building);
        let errors = shared.errors.load(Ordering::Relaxed);
        let records = shared
            .records
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        let mut builder = TreeBuilder::new(ROOT_KEY, &root_name);
        for rec in records {
            builder.push(rec);
        }
        let incomplete = shared
            .incomplete
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        for key in incomplete {
            builder.mark_incomplete(key);
        }
        let tree = builder.finish();

        let total = tree.total(tree.root());
        let stats = ScanStats {
            files: total.files,
            dirs: total.dirs,
            bytes: total.size,
            elapsed_ms: start.elapsed().as_millis() as u64,
            method: ScanMethod::Walk,
            fallback_reason: None,
            skipped_records: 0,
            errors,
        };
        Ok((tree, stats))
    }
}

/// Returns the directory to read and the name of the root node.
fn resolve_root(root: &ScanRoot) -> Result<(PathBuf, String), ScanError> {
    match root {
        #[cfg(windows)]
        ScanRoot::Volume(letter) => {
            if !letter.is_ascii_alphabetic() {
                return Err(ScanError::Io(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("invalid drive letter {letter:?}"),
                )));
            }
            let letter = letter.to_ascii_uppercase();
            Ok((PathBuf::from(format!("{letter}:\\")), format!("{letter}:")))
        }
        ScanRoot::Folder(path) => Ok((path.clone(), path.display().to_string())),
    }
}

fn root_error(err: io::Error) -> ScanError {
    if err.kind() == io::ErrorKind::PermissionDenied {
        ScanError::AccessDenied
    } else {
        ScanError::Io(err)
    }
}

/// Opens `path` and processes it; a failure is counted and the directory stays incomplete.
fn walk_dir<'s>(scope: &rayon::Scope<'s>, shared: &'s Shared<'s>, path: PathBuf, key: u64) {
    if shared.cancel.is_cancelled() {
        return;
    }
    match std::fs::read_dir(&path) {
        Ok(entries) => process_dir(scope, shared, &path, entries, key),
        Err(_) => shared.unreadable(key),
    }
}

/// Turns the entries of one directory into records and spawns a task per subdirectory.
fn process_dir<'s>(
    scope: &rayon::Scope<'s>,
    shared: &'s Shared<'s>,
    dir: &Path,
    entries: ReadDir,
    dir_key: u64,
) {
    let mut batch: Vec<EntryRecord> = Vec::new();
    // Counters for this task, reported and reset at every flush.
    let mut counts = Counts::default();

    for entry in entries {
        if shared.cancel.is_cancelled() {
            return;
        }
        let Ok(entry) = entry else {
            shared.unreadable(dir_key);
            continue;
        };
        // On Windows this does not follow reparse points.
        let Ok(meta) = entry.metadata() else {
            shared.unreadable(dir_key);
            continue;
        };

        #[cfg(target_os = "macos")]
        if meta.dev() != shared.device {
            shared.left_out(dir_key);
            continue;
        }
        #[cfg(target_os = "macos")]
        if meta.is_dir() && is_shown_twice(shared.root, &dir.join(entry.file_name())) {
            continue;
        }
        #[cfg(windows)]
        let (flags, size, alloc, mtime) = {
            let attributes = meta.file_attributes();
            let flags = flags_of(attributes, attributes & FILE_ATTRIBUTE_DIRECTORY.0 != 0);
            let stored = || stored_size(&entry.path());
            let (size, alloc) = entry_sizes(flags, meta.len(), shared.cluster, stored);
            (flags, size, alloc, meta.last_write_time() as i64)
        };
        #[cfg(unix)]
        let (flags, size, alloc, mtime) = unix_entry(&meta);

        let is_dir = flags.contains(NodeFlags::DIR);
        let key = shared.next_key.fetch_add(1, Ordering::Relaxed);
        batch.push(EntryRecord {
            key,
            parent_key: dir_key,
            name: entry.file_name().to_string_lossy().into_owned(),
            size,
            alloc,
            mtime,
            flags,
        });

        if is_dir {
            counts.dirs += 1;
            // A link leads somewhere else, and listing what is still in a cloud would fetch it.
            if !meta.is_symlink() && !flags.contains(NodeFlags::INCOMPLETE) {
                let child = dir.join(entry.file_name());
                scope.spawn(move |s| walk_dir(s, shared, child, key));
            }
        } else {
            counts.files += 1;
            counts.bytes += size;
            counts.alloc = counts.alloc.saturating_add(alloc);
        }

        if batch.len() >= BATCH {
            flush(shared, &mut batch, &mut counts);
        }
    }
    flush(shared, &mut batch, &mut counts);
}

/// Whether `path` is a folder of the data volume that a scan of `root` also finds elsewhere.
///
/// macOS keeps the files of its users on a volume apart from the system and joins the two: the
/// folder at `/System/Volumes/Data/Users` is the one at `/Users`, on the same device by all
/// accounts.
#[cfg(target_os = "macos")]
fn is_shown_twice(root: &Path, path: &Path) -> bool {
    use crate::file_id::FileId;
    joined_path(root, path).is_some_and(|joined| {
        let here = FileId::at(path);
        here.is_some() && here == FileId::at(&joined)
    })
}

/// Where the folder `path` of the data volume would show up below `root` a second time.
#[cfg(any(target_os = "macos", all(test, unix)))]
fn joined_path(root: &Path, path: &Path) -> Option<PathBuf> {
    let inside = path.strip_prefix("/System/Volumes/Data").ok()?;
    let joined = Path::new("/").join(inside);
    // Only folders of the volume are joined, never the volume itself.
    (!inside.as_os_str().is_empty() && joined.starts_with(root)).then_some(joined)
}

/// Moves a worker's records to the shared list and reports (then resets) its counters.
fn flush(shared: &Shared<'_>, batch: &mut Vec<EntryRecord>, counts: &mut Counts) {
    if !batch.is_empty() {
        shared
            .records
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .append(batch);
    }
    shared.progress.tick(std::mem::take(counts), Phase::Walking);
}

/// Logical and allocated size of an entry with `flags` and the length `len`.
///
/// Directories (junctions included) count 0. Files, including file reparse points such as
/// WOF-compressed system files, keep their logical size; their alloc is `len` rounded up to
/// clusters. There are two exceptions: cloud placeholders, whose data is not on the disk (alloc
/// 0), and compressed or sparse files. A listing does not tell what those take up, so only for
/// them `stored` is asked. The compression of WOF does not show in the flags.
#[cfg(windows)]
fn entry_sizes(
    flags: NodeFlags,
    len: u64,
    cluster: u64,
    stored: impl FnOnce() -> Option<u64>,
) -> (u64, u64) {
    if flags.contains(NodeFlags::DIR) {
        return (0, 0);
    }
    if flags.contains(NodeFlags::CLOUD) {
        return (len, 0);
    }
    let is_packed = flags.intersects(NodeFlags::COMPRESSED | NodeFlags::SPARSE);
    let alloc = is_packed.then(stored).flatten();
    (len, alloc.unwrap_or_else(|| round_up(len, cluster)))
}

/// Rounds `size` up to a multiple of `cluster` (saturating; `cluster` is never 0).
#[cfg(windows)]
fn round_up(size: u64, cluster: u64) -> u64 {
    size.div_ceil(cluster).saturating_mul(cluster)
}

#[cfg(unix)]
fn unix_entry(meta: &std::fs::Metadata) -> (NodeFlags, u64, u64, i64) {
    let mut flags = if meta.is_dir() {
        NodeFlags::DIR
    } else if meta.is_symlink() {
        NodeFlags::REPARSE
    } else {
        NodeFlags::empty()
    };
    if is_elsewhere(meta) {
        flags.insert(NodeFlags::CLOUD);
        flags.set(NodeFlags::INCOMPLETE, meta.is_dir());
    }
    let (size, alloc) = if meta.is_file() {
        (meta.len(), meta.blocks().saturating_mul(512))
    } else {
        (0, 0)
    };
    // Keep the existing FILETIME representation for the UI and CLI.
    let ticks = (i128::from(meta.mtime()) + 11_644_473_600) * 10_000_000
        + i128::from(meta.mtime_nsec()) / 100;
    let mtime = i64::try_from(ticks)
        .ok()
        .filter(|value| *value > 0)
        .unwrap_or(0);
    (flags, size, alloc, mtime)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn folders_of_the_data_volume_show_up_twice_only_in_a_scan_that_holds_both() {
        let joined = |root: &str, path: &str| {
            let path = joined_path(Path::new(root), Path::new(path))?;
            Some(path.to_str().unwrap().to_owned())
        };
        let users = "/System/Volumes/Data/Users";
        assert_eq!(joined("/", users).as_deref(), Some("/Users"));
        // The tile of the data volume scans just that, and `/Users` is not in it.
        assert_eq!(joined("/System/Volumes/Data", users), None);
        assert_eq!(joined("/System", users), None);
        let caches = "/System/Volumes/Data/System/Library/Caches";
        assert_eq!(
            joined("/System", caches).as_deref(),
            Some("/System/Library/Caches")
        );
        for elsewhere in ["/System/Volumes/Data", "/Users", "/System/Volumes/Database"] {
            assert_eq!(joined("/", elsewhere), None, "{elsewhere}");
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// The sizes of an entry about which Windows needs no further question.
    fn plain_sizes(flags: NodeFlags, len: u64) -> (u64, u64) {
        entry_sizes(flags, len, 4096, || panic!("asked about {flags:?}"))
    }

    #[test]
    fn directories_have_no_size() {
        let folder = NodeFlags::DIR;
        for flags in [folder, folder | NodeFlags::REPARSE | NodeFlags::COMPRESSED] {
            assert_eq!(plain_sizes(flags, 4096), (0, 0));
        }
    }

    #[test]
    fn files_take_whole_clusters() {
        assert_eq!(plain_sizes(NodeFlags::empty(), 10), (10, 4096));
        assert_eq!(plain_sizes(NodeFlags::empty(), 0), (0, 0));
        // WOF-compressed system files and cloud files that are here.
        assert_eq!(plain_sizes(NodeFlags::REPARSE, 5000), (5000, 8192));
    }

    #[test]
    fn cloud_placeholders_take_no_space() {
        let placeholder = NodeFlags::REPARSE | NodeFlags::CLOUD;
        for flags in [placeholder, placeholder | NodeFlags::SPARSE] {
            assert_eq!(plain_sizes(flags, 5000), (5000, 0));
        }
    }

    #[test]
    fn compressed_and_sparse_files_take_what_is_stored_of_them() {
        for flags in [NodeFlags::COMPRESSED, NodeFlags::SPARSE] {
            let sizes = |stored| entry_sizes(flags, 500_000, 4096, || stored);
            assert_eq!(sizes(Some(8192)), (500_000, 8192));
            assert_eq!(sizes(Some(0)), (500_000, 0));
            // As if it was a plain file when Windows does not tell.
            assert_eq!(sizes(None), (500_000, 503_808));
        }
    }
}
