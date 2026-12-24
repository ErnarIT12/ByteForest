//! Which file a path leads to. More than one can lead to the same: a second name of the file (a
//! hard link), a folder that shows up at two places, or one that was replaced with a link.

use std::fs::File;
use std::io;
use std::path::Path;

/// Tells a file or folder from all others on its disk, for as long as that stays connected.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct FileId {
    volume: u64,
    index: u64,
}

impl FileId {
    /// What is at `path` itself; the target of a link there does not matter. `None` when there
    /// is nothing or when the file system has no number for it.
    #[cfg(unix)]
    pub fn at(path: &Path) -> Option<Self> {
        use std::os::unix::fs::MetadataExt;
        let meta = std::fs::symlink_metadata(path).ok()?;
        Self::new(meta.dev(), meta.ino())
    }

    /// What is at `path` itself; the target of a link there does not matter. `None` when there
    /// is nothing or when the file system has no number for it.
    #[cfg(windows)]
    pub fn at(path: &Path) -> Option<Self> {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        };
        // Asks for no access at all: that is always granted and fetches nothing from a cloud.
        let file = File::options()
            .access_mode(0)
            .custom_flags((FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT).0)
            .open(path)
            .ok()?;
        Identity::of(&file).ok()?.id
    }

    /// Zero, or the largest number there is, means that the file system has none for the file.
    fn new(volume: u64, index: u64) -> Option<Self> {
        (index != 0 && index != u64::MAX).then_some(Self { volume, index })
    }
}

/// Which file is open and how many names lead to it.
pub(crate) struct Identity {
    pub(crate) id: Option<FileId>,
    pub(crate) names: u64,
}

impl Identity {
    #[cfg(unix)]
    pub(crate) fn of(file: &File) -> io::Result<Self> {
        use std::os::unix::fs::MetadataExt;
        let meta = file.metadata()?;
        Ok(Self {
            id: FileId::new(meta.dev(), meta.ino()),
            names: meta.nlink(),
        })
    }

    #[cfg(windows)]
    #[allow(unsafe_code)]
    pub(crate) fn of(file: &File) -> io::Result<Self> {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle,
        };
        let mut info = BY_HANDLE_FILE_INFORMATION::default();
        // SAFETY: the handle belongs to `file`, which outlives the call, and `info` is a valid,
        // writable out-parameter.
        unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }?;
        let index = u64::from(info.nFileIndexHigh) << 32 | u64::from(info.nFileIndexLow);
        Ok(Self {
            id: FileId::new(info.dwVolumeSerialNumber.into(), index),
            names: info.nNumberOfLinks.into(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_names_of_a_file_are_the_same_and_its_copy_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        std::fs::write(at("file"), b"same").unwrap();
        std::fs::write(at("copy"), b"same").unwrap();
        std::fs::hard_link(at("file"), at("name")).unwrap();
        let file = FileId::at(&at("file"));
        assert!(file.is_some());
        assert_eq!(file, FileId::at(&at("name")));
        assert_ne!(file, FileId::at(&at("copy")));
        assert_ne!(file, FileId::at(dir.path()));
        assert_eq!(FileId::at(&at("missing")), None);

        let open = |name: &str| Identity::of(&File::open(at(name)).unwrap()).unwrap();
        assert_eq!((open("name").id, open("name").names), (file, 2));
        assert_eq!(open("copy").names, 1);
    }

    #[test]
    fn a_file_without_a_number_is_like_no_other() {
        assert!(FileId::new(1, 1).is_some());
        assert_eq!(FileId::new(1, 0), None);
        assert_eq!(FileId::new(1, u64::MAX), None);
    }
}
