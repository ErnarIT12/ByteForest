//! Folders dropped on the window.

use std::path::{Component, Path, Prefix};

/// Whether `path` leads to a disk of this computer in a plain way: a drive on Windows, the root
/// folder elsewhere. Network shares, devices and `..` do not.
fn on_local_disk(path: &Path) -> bool {
    let mut parts = path.components();
    let rooted = match parts.next() {
        Some(Component::Prefix(prefix)) => {
            matches!(prefix.kind(), Prefix::Disk(_)) && parts.next() == Some(Component::RootDir)
        }
        Some(Component::RootDir) => !cfg!(windows),
        _ => false,
    };
    rooted && !parts.any(|part| part == Component::ParentDir)
}

/// Whether `path` is a folder on a disk of this computer. Others are refused without looking:
/// asking for a network path would already contact the other side.
#[tauri::command(async)]
pub fn is_local_folder(path: String) -> bool {
    let path = Path::new(&path);
    on_local_disk(path) && path.is_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_folders_are_taken() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("file.txt");
        std::fs::write(&file, "x").unwrap();
        let text = |path: &Path| path.to_str().unwrap().to_owned();
        assert!(is_local_folder(text(dir.path())));
        assert!(!is_local_folder(text(&file)));
        assert!(!is_local_folder(text(&dir.path().join("gone"))));
        assert!(!is_local_folder(text(&dir.path().join("..").join("x"))));
    }

    #[test]
    fn relative_and_empty_paths_are_refused() {
        for path in ["", ".", "folder", "..", "C:", "C:folder"] {
            assert!(!on_local_disk(Path::new(path)), "{path}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn network_and_device_paths_are_refused() {
        for path in [
            r"\\server\share\folder",
            r"\\?\UNC\server\share",
            r"\\?\C:\Users",
            r"\\.\C:\Users",
            r"\\.\PhysicalDrive0",
            r"\Users",
            "/Users",
            r"C:\Users\..\Windows",
        ] {
            assert!(!on_local_disk(Path::new(path)), "{path}");
        }
        for path in [r"C:\", r"C:\Users", "D:/Data"] {
            assert!(on_local_disk(Path::new(path)), "{path}");
        }
    }
}
