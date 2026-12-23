//! What the attributes of a file or folder say about it, in particular whether its contents
//! are on this disk at all.

use std::fs::Metadata;

#[cfg(windows)]
pub(crate) use from_windows::flags_of;

/// Whether reading what `meta` describes would first fetch it from somewhere else. This is how
/// OneDrive, iCloud and others keep the files that were not opened for a while.
pub(crate) fn is_elsewhere(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & from_windows::ELSEWHERE != 0
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        const SF_DATALESS: u32 = 0x4000_0000;
        meta.st_flags() & SF_DATALESS != 0
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = meta;
        false
    }
}

/// Both Windows scanners read the same bits, one from the volume and one through the system.
#[cfg(any(windows, test))]
mod from_windows {
    use bf_core::NodeFlags;

    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    const SPARSE: u32 = 0x200;
    const REPARSE_POINT: u32 = 0x400;
    const COMPRESSED: u32 = 0x800;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x4_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;

    /// Reading a file, or listing a folder, fetches at least a part of it.
    const RECALL: u32 = RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS;
    pub(super) const ELSEWHERE: u32 = OFFLINE | RECALL;

    /// The flags of a file or folder with `attributes`. Whether it is a folder has to be told:
    /// the records of a volume keep that apart.
    pub(crate) fn flags_of(attributes: u32, is_dir: bool) -> NodeFlags {
        let mut flags = NodeFlags::empty();
        flags.set(NodeFlags::DIR, is_dir);
        for (bit, flag) in [
            (HIDDEN, NodeFlags::HIDDEN),
            (SYSTEM, NodeFlags::SYSTEM),
            (REPARSE_POINT, NodeFlags::REPARSE),
            (COMPRESSED, NodeFlags::COMPRESSED),
            (SPARSE, NodeFlags::SPARSE),
        ] {
            flags.set(flag, attributes & bit != 0);
        }
        // Every file and folder of a cloud service is a reparse point, here or not.
        if flags.contains(NodeFlags::REPARSE) {
            if is_dir && attributes & RECALL != 0 {
                flags |= NodeFlags::CLOUD | NodeFlags::INCOMPLETE;
            } else if !is_dir && attributes & ELSEWHERE != 0 {
                flags |= NodeFlags::CLOUD;
            }
        }
        flags
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn every_known_attribute_becomes_a_flag() {
            let all = HIDDEN | SYSTEM | REPARSE_POINT | COMPRESSED | SPARSE | 0x20;
            let flags = NodeFlags::HIDDEN
                | NodeFlags::SYSTEM
                | NodeFlags::REPARSE
                | NodeFlags::COMPRESSED
                | NodeFlags::SPARSE;
            assert_eq!(flags_of(all, false), flags);
            assert_eq!(flags_of(all, true), flags | NodeFlags::DIR);
            assert_eq!(flags_of(0, false), NodeFlags::empty());
        }

        #[test]
        fn a_file_that_would_have_to_be_fetched_is_in_the_cloud() {
            for bit in [OFFLINE, RECALL_ON_OPEN, RECALL_ON_DATA_ACCESS] {
                let cloud = NodeFlags::REPARSE | NodeFlags::CLOUD;
                assert_eq!(flags_of(REPARSE_POINT | bit, false), cloud, "{bit:#x}");
                assert_eq!(flags_of(bit, false), NodeFlags::empty(), "{bit:#x}");
            }
            // It is here: a compressed system file, or a synced file that was opened.
            assert_eq!(flags_of(REPARSE_POINT, false), NodeFlags::REPARSE);
        }

        #[test]
        fn a_folder_that_would_have_to_be_fetched_is_incomplete() {
            let folder = NodeFlags::DIR | NodeFlags::REPARSE;
            for bit in [RECALL_ON_OPEN, RECALL_ON_DATA_ACCESS] {
                assert_eq!(
                    flags_of(REPARSE_POINT | bit, true),
                    folder | NodeFlags::CLOUD | NodeFlags::INCOMPLETE,
                    "{bit:#x}"
                );
            }
            // Its files may be in the cloud, but which ones there are is known here.
            assert_eq!(flags_of(REPARSE_POINT, true), folder);
            assert_eq!(flags_of(REPARSE_POINT | OFFLINE, true), folder);
        }
    }
}
