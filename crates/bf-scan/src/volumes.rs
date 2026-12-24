//! Volume listing and cluster-size lookup through the Win32 API.
#![allow(unsafe_code)]

use std::borrow::Cow;
use std::ffi::OsString;
use std::os::windows::ffi::OsStrExt;
use std::path::{Component, Path, PathBuf, Prefix};

use serde::Serialize;
use windows::Win32::Storage::FileSystem::{
    GetCompressedFileSizeW, GetDiskFreeSpaceExW, GetDiskFreeSpaceW, GetLogicalDrives,
    GetVolumeInformationW, GetVolumePathNameW, INVALID_FILE_SIZE,
};
use windows::core::PCWSTR;

use crate::ScanRoot;

/// Cluster size assumed when the real one cannot be queried.
const DEFAULT_CLUSTER: u64 = 4096;
/// Buffer length (in UTF-16 units) for volume labels, file-system names and paths.
const BUF_LEN: usize = 261;

/// One mounted volume, as shown in the volume picker.
#[derive(Serialize, Clone, Debug)]
pub struct VolumeSummary {
    /// Drive letter, upper case.
    pub letter: char,
    /// Volume label; may be empty.
    pub label: String,
    /// File-system name, e.g. `NTFS`.
    pub fs: String,
    /// Capacity in bytes.
    pub total: u64,
    /// Free space in bytes.
    pub free: u64,
}

/// Lists mounted drive letters. Drives that cannot be queried (empty card readers,
/// disconnected network drives) are skipped.
pub fn list_volumes() -> Vec<VolumeSummary> {
    // SAFETY: takes no arguments and only reads the process's drive bitmask.
    let mask = unsafe { GetLogicalDrives() };
    (0..26u32)
        .filter(|bit| mask & (1 << bit) != 0)
        .filter_map(|bit| query_volume(char::from(b'A' + bit as u8)))
        .collect()
}

fn query_volume(letter: char) -> Option<VolumeSummary> {
    let root: Vec<u16> = format!("{letter}:\\").encode_utf16().chain([0]).collect();
    let mut label = [0u16; BUF_LEN];
    let mut fs = [0u16; BUF_LEN];
    // SAFETY: `root` is NUL-terminated and outlives the call; the buffers are valid for
    // writes of their slice lengths; the other out-parameters are `None`.
    unsafe {
        GetVolumeInformationW(
            PCWSTR(root.as_ptr()),
            Some(&mut label),
            None,
            None,
            None,
            Some(&mut fs),
        )
    }
    .ok()?;

    let mut total = 0u64;
    let mut free = 0u64;
    // SAFETY: `root` is NUL-terminated; `total` and `free` are valid out-pointers.
    unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(root.as_ptr()),
            None,
            Some(&mut total),
            Some(&mut free),
        )
    }
    .ok()?;

    Some(VolumeSummary {
        letter,
        label: from_wide(&label),
        fs: from_wide(&fs),
        total,
        free,
    })
}

/// Bytes in use on the volume that `root` is; `None` for a folder.
pub(crate) fn used_space(root: &ScanRoot) -> Option<u64> {
    match root {
        ScanRoot::Volume(letter) => {
            query_volume(*letter).map(|volume| volume.total.saturating_sub(volume.free))
        }
        ScanRoot::Folder(_) => None,
    }
}

/// File-system name of drive `letter` (e.g. `NTFS`), or `None` if it cannot be queried.
pub(crate) fn filesystem_name(letter: char) -> Option<String> {
    if !letter.is_ascii_alphabetic() {
        return None;
    }
    let root: Vec<u16> = format!("{letter}:\\").encode_utf16().chain([0]).collect();
    let mut fs = [0u16; BUF_LEN];
    // SAFETY: `root` is NUL-terminated and outlives the call; `fs` is valid for writes of its
    // slice length; the other out-parameters are `None`.
    unsafe { GetVolumeInformationW(PCWSTR(root.as_ptr()), None, None, None, None, Some(&mut fs)) }
        .ok()?;
    Some(from_wide(&fs))
}

/// Cluster size in bytes of the volume that contains `path` (4096 if it cannot be queried).
pub(crate) fn cluster_size(path: &Path) -> u64 {
    query_cluster_size(path).unwrap_or(DEFAULT_CLUSTER)
}

fn query_cluster_size(path: &Path) -> Option<u64> {
    let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut volume = [0u16; BUF_LEN];
    // SAFETY: `wide_path` is NUL-terminated and outlives the call; `volume` is a valid
    // writable buffer of the given length.
    unsafe { GetVolumePathNameW(PCWSTR(wide_path.as_ptr()), &mut volume) }.ok()?;

    let mut sectors_per_cluster = 0u32;
    let mut bytes_per_sector = 0u32;
    // SAFETY: `volume` is NUL-terminated by the previous call; both out-pointers are valid
    // and the remaining out-parameters are `None`.
    unsafe {
        GetDiskFreeSpaceW(
            PCWSTR(volume.as_ptr()),
            Some(&mut sectors_per_cluster),
            Some(&mut bytes_per_sector),
            None,
            None,
        )
    }
    .ok()?;

    let cluster = u64::from(sectors_per_cluster) * u64::from(bytes_per_sector);
    (cluster > 0).then_some(cluster)
}

/// The bytes that the compressed or sparse file at `path` takes up on its volume; of any other
/// file the length. `None` when Windows does not tell.
pub(crate) fn stored_size(path: &Path) -> Option<u64> {
    let path = beyond_260(path);
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut high = 0u32;
    // SAFETY: `wide` is NUL-terminated and outlives the call; `high` is a valid out-parameter.
    let low = unsafe { GetCompressedFileSizeW(PCWSTR(wide.as_ptr()), Some(&mut high)) };
    // Whole clusters never add up to a number that ends like this one.
    (low != INVALID_FILE_SIZE).then(|| u64::from(high) << 32 | u64::from(low))
}

/// `path` in the form that has no limit of 260 characters, if it is a long one on a drive.
/// `std::fs` does the same with the paths that it is given.
fn beyond_260(path: &Path) -> Cow<'_, Path> {
    let on_a_drive = path.components().next().is_some_and(
        |first| matches!(first, Component::Prefix(p) if matches!(p.kind(), Prefix::Disk(_))),
    );
    if !on_a_drive || path.as_os_str().len() < 240 {
        return Cow::Borrowed(path);
    }
    // Windows takes this form as it is, so it must not hold a `/`, which the components do not.
    let mut long = OsString::from(r"\\?\");
    long.push(path.components().collect::<PathBuf>());
    Cow::Owned(long.into())
}

/// Converts a NUL-terminated UTF-16 buffer to a `String`.
fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stored_size_is_found_at_any_depth() {
        let dir = tempfile::tempdir().unwrap();
        // Far beyond the 260 characters that a plain path may have.
        let mut deep = dir.path().to_path_buf();
        for _ in 0..6 {
            deep.push("a folder with a rather long name that adds up");
        }
        std::fs::create_dir_all(&deep).unwrap();
        for folder in [dir.path(), &deep] {
            let file = folder.join("file.bin");
            std::fs::write(&file, [1u8; 5000]).unwrap();
            // What is stored of a plain file is all of it.
            assert_eq!(stored_size(&file), Some(5000), "{}", file.display());
            assert_eq!(stored_size(&folder.join("missing")), None);
        }
    }
}
