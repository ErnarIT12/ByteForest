//! Where this computer keeps its system, programs and profiles.
//!
//! The locations come from the system itself; the usual defaults stand in for a missing
//! variable, so nothing important is left open. The rules for each platform are plain
//! functions, which lets every platform test all of them.

use std::path::Path;
use std::sync::OnceLock;

use bf_core::{PathStyle, ProtectedPlaces, Protection};

/// Why the item at `path` must stay on this computer, or `None` when it may be moved.
pub fn protection_of(path: &Path) -> Option<Protection> {
    static PLACES: OnceLock<ProtectedPlaces> = OnceLock::new();
    PLACES.get_or_init(build).check(&path.to_string_lossy())
}

/// The refusal shown when something tries to move a protected place.
pub fn refusal(why: Protection) -> &'static str {
    match why {
        Protection::System => "This is part of the operating system, so it stays where it is.",
        Protection::Programs => "Installed programs live in this folder, so it stays where it is.",
        Protection::Profile => "This is a user profile folder, so it stays where it is.",
        Protection::AppData => "Programs keep their data in this folder, so it stays where it is.",
    }
}

#[cfg(windows)]
fn build() -> ProtectedPlaces {
    windows_places(|name| std::env::var(name).ok())
}

#[cfg(target_os = "macos")]
fn build() -> ProtectedPlaces {
    mac_places(&home_forms())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn build() -> ProtectedPlaces {
    linux_places(&home_forms())
}

/// The home folder as configured and as the file system spells it (links resolved).
#[cfg(unix)]
fn home_forms() -> Vec<String> {
    let Some(home) = std::env::home_dir() else {
        return Vec::new();
    };
    let mut forms = vec![home.to_string_lossy().into_owned()];
    if let Ok(real) = std::fs::canonicalize(&home) {
        let real = real.to_string_lossy().into_owned();
        if !forms.contains(&real) {
            forms.push(real);
        }
    }
    forms
}

#[cfg(any(windows, test))]
pub(crate) fn windows_places(var: impl Fn(&str) -> Option<String>) -> ProtectedPlaces {
    use Protection::{AppData, Profile, Programs, System};
    let or = |name: &str, default: &str| {
        var(name)
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| default.to_owned())
    };
    let windows = or("SystemRoot", r"C:\Windows");
    let drive = or("SystemDrive", "C:");
    let home = or("USERPROFILE", "");

    let mut places = ProtectedPlaces::new(PathStyle::Windows)
        .keep_tree(&windows, System)
        // Leftovers that are meant to be cleaned up.
        .allow_inside(&format!(r"{windows}\Temp"))
        .allow_inside(&format!(r"{windows}\Minidump"))
        .allow_inside(&format!(r"{windows}\LiveKernelReports"))
        .allow_file(&format!(r"{windows}\MEMORY.DMP"));
    for name in [
        "Boot",
        "EFI",
        "Recovery",
        "bootmgr",
        "BOOTNXT",
        "hiberfil.sys",
        "Documents and Settings",
    ] {
        places = places.keep_tree(&format!(r"{drive}\{name}"), System);
    }
    // Windows keeps these on every volume.
    for letter in 'A'..='Z' {
        for name in [
            "System Volume Information",
            "$Recycle.Bin",
            "pagefile.sys",
            "swapfile.sys",
        ] {
            places = places.keep_tree(&format!(r"{letter}:\{name}"), System);
        }
    }

    for programs in [
        or("ProgramFiles", &format!(r"{drive}\Program Files")),
        or("ProgramW6432", &format!(r"{drive}\Program Files")),
        or(
            "ProgramFiles(x86)",
            &format!(r"{drive}\Program Files (x86)"),
        ),
    ] {
        places = places
            .keep(&programs, Programs)
            .keep(&format!(r"{programs}\Common Files"), Programs)
            .keep_tree(&format!(r"{programs}\WindowsApps"), Programs);
    }
    let shared = or("ProgramData", &format!(r"{drive}\ProgramData"));
    places = places
        .keep(&shared, AppData)
        .keep(&format!(r"{shared}\Microsoft"), AppData)
        // Repairing or removing a program needs its cached installer.
        .keep_tree(&format!(r"{shared}\Package Cache"), Programs);

    // Every profile stays, whoever it belongs to.
    places = places.keep_children(&format!(r"{drive}\Users"), Profile);
    for profile in [home.clone(), or("PUBLIC", "")] {
        places = places.keep(&profile, Profile);
    }
    if !home.is_empty() {
        places = places
            .keep(&format!(r"{home}\AppData"), AppData)
            .keep(&format!(r"{home}\AppData\LocalLow"), AppData);
        let local = or("LOCALAPPDATA", &format!(r"{home}\AppData\Local"));
        let roaming = or("APPDATA", &format!(r"{home}\AppData\Roaming"));
        for data in [&local, &roaming] {
            places = places
                .keep(data, AppData)
                .keep(&format!(r"{data}\Microsoft"), AppData);
        }
        places = places
            .keep(&format!(r"{local}\Temp"), AppData)
            .keep(&format!(r"{local}\Packages"), AppData)
            .keep(&format!(r"{local}\Programs"), Programs);
    }
    places
}

#[cfg(any(target_os = "macos", test))]
pub(crate) fn mac_places(homes: &[String]) -> ProtectedPlaces {
    use Protection::{AppData, Profile, Programs, System};
    let mut places = ProtectedPlaces::new(PathStyle::Mac);
    for path in ["/System", "/usr", "/bin", "/sbin", "/private", "/dev"] {
        places = places.keep_tree(path, System);
    }
    for path in [
        "/usr/local",
        "/private/tmp",
        "/private/var/tmp",
        "/private/var/folders",
    ] {
        places = places.allow_inside(path);
    }
    for path in ["/etc", "/tmp", "/var", "/cores", "/Volumes", "/Library"] {
        places = places.keep(path, System);
    }
    for name in [
        "Application Support",
        "Caches",
        "Extensions",
        "Frameworks",
        "LaunchAgents",
        "LaunchDaemons",
        "Preferences",
    ] {
        places = places.keep(&format!("/Library/{name}"), AppData);
    }
    for path in [
        "/Applications",
        "/Applications/Utilities",
        "/opt",
        "/opt/homebrew",
    ] {
        places = places.keep(path, Programs);
    }
    places = places.keep_children("/Users", Profile);
    for home in homes {
        places = places
            .keep(home, Profile)
            .keep(&format!("{home}/Library"), AppData)
            .keep_tree(&format!("{home}/Library/Keychains"), AppData);
        for name in [
            "Application Support",
            "Caches",
            "Containers",
            "Group Containers",
            "Logs",
            "Mail",
            "Messages",
            "Mobile Documents",
            "Preferences",
        ] {
            places = places.keep(&format!("{home}/Library/{name}"), AppData);
        }
    }
    places
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
pub(crate) fn linux_places(homes: &[String]) -> ProtectedPlaces {
    use Protection::{AppData, Profile, Programs, System};
    let mut places = ProtectedPlaces::new(PathStyle::Unix);
    for path in [
        "/bin", "/boot", "/dev", "/etc", "/lib", "/lib32", "/lib64", "/proc", "/sbin", "/sys",
        "/usr",
    ] {
        places = places.keep_tree(path, System);
    }
    places = places.allow_inside("/usr/local");
    for path in ["/media", "/mnt", "/root", "/run", "/srv", "/tmp", "/var"] {
        places = places.keep(path, System);
    }
    for path in ["/opt", "/snap"] {
        places = places.keep(path, Programs);
    }
    places = places.keep_children("/home", Profile);
    for home in homes {
        places = places.keep(home, Profile);
        for name in [
            ".cache",
            ".config",
            ".local",
            ".local/share",
            ".local/state",
        ] {
            places = places.keep(&format!("{home}/{name}"), AppData);
        }
    }
    places
}

#[cfg(test)]
mod tests {
    use super::*;

    fn windows(vars: &'static [(&'static str, &'static str)]) -> ProtectedPlaces {
        windows_places(|name| {
            vars.iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| (*value).to_owned())
        })
    }

    const USUAL: &[(&str, &str)] = &[
        ("SystemRoot", r"C:\Windows"),
        ("SystemDrive", "C:"),
        ("USERPROFILE", r"C:\Users\me"),
        ("LOCALAPPDATA", r"C:\Users\me\AppData\Local"),
        ("APPDATA", r"C:\Users\me\AppData\Roaming"),
        ("ProgramFiles", r"C:\Program Files"),
        ("ProgramFiles(x86)", r"C:\Program Files (x86)"),
        ("ProgramData", r"C:\ProgramData"),
        ("PUBLIC", r"C:\Users\Public"),
    ];

    #[test]
    fn windows_keeps_the_system_programs_and_profiles() {
        let places = windows(USUAL);
        for (path, why) in [
            (r"C:\Windows", Protection::System),
            (r"C:\Windows\System32", Protection::System),
            (r"C:\Windows\Installer\1a2b.msi", Protection::System),
            (r"C:\hiberfil.sys", Protection::System),
            (r"D:\$Recycle.Bin", Protection::System),
            (r"C:\Program Files", Protection::Programs),
            (r"C:\Program Files (x86)", Protection::Programs),
            (r"C:\Users", Protection::Profile),
            (r"C:\Users\me", Protection::Profile),
            (r"C:\Users\Default", Protection::Profile),
            (r"C:\Users\me\AppData", Protection::AppData),
            (r"C:\Users\me\AppData\Local\Temp", Protection::AppData),
        ] {
            assert_eq!(places.check(path), Some(why), "{path}");
        }
    }

    #[test]
    fn windows_lets_ordinary_and_leftover_files_go() {
        let places = windows(USUAL);
        for path in [
            r"C:\Users\me\Downloads\setup.exe",
            r"C:\Users\me\Documents\report.docx",
            r"C:\Users\me\AppData\Local\Temp\install.tmp",
            r"C:\Users\me\AppData\Local\npm-cache",
            r"C:\Windows\Temp\old.log",
            r"C:\Windows\Minidump\041226-1.dmp",
            r"C:\Windows\MEMORY.DMP",
            r"C:\Program Files\Uninstalled Game",
            r"D:\Games",
            r"D:\Windows",
        ] {
            assert_eq!(places.check(path), None, "{path}");
        }
    }

    #[test]
    fn windows_follows_moved_folders_and_survives_missing_variables() {
        let moved = windows(&[
            ("SystemRoot", r"E:\WinDir"),
            ("SystemDrive", "E:"),
            ("USERPROFILE", r"F:\Profiles\me"),
        ]);
        assert_eq!(moved.check(r"E:\WinDir\System32"), Some(Protection::System));
        assert_eq!(moved.check(r"F:\Profiles"), Some(Protection::Profile));
        assert_eq!(
            moved.check(r"F:\Profiles\me\AppData\Local"),
            Some(Protection::AppData)
        );
        assert_eq!(moved.check(r"F:\Profiles\me\Videos"), None);

        let bare = windows(&[]);
        assert_eq!(bare.check(r"C:\Windows"), Some(Protection::System));
        assert_eq!(bare.check(r"C:\Users\me"), Some(Protection::Profile));
        assert_eq!(bare.check(r"D:\Projects"), None);
    }

    #[test]
    fn mac_keeps_the_system_and_lets_user_files_go() {
        let places = mac_places(&["/Users/me".to_owned()]);
        for (path, why) in [
            ("/System/Library", Protection::System),
            ("/private/etc", Protection::System),
            ("/Applications", Protection::Programs),
            ("/Users/me", Protection::Profile),
            ("/Users/shared", Protection::Profile),
            ("/Users/me/Library", Protection::AppData),
            ("/Users/me/Library/Caches", Protection::AppData),
            (
                "/Users/me/Library/Keychains/login.keychain-db",
                Protection::AppData,
            ),
        ] {
            assert_eq!(places.check(path), Some(why), "{path}");
        }
        for path in [
            "/Applications/Old App.app",
            "/Users/me/Downloads/image.dmg",
            "/System/Volumes/Data/Users/me/Downloads/image.dmg",
            "/Users/me/Library/Caches/Homebrew",
            "/private/var/folders/ab/cd/T/scratch",
            "/Volumes/Backup/old.zip",
        ] {
            assert_eq!(places.check(path), None, "{path}");
        }
    }

    #[test]
    fn linux_keeps_the_system_and_lets_user_files_go() {
        let places = linux_places(&["/home/me".to_owned()]);
        assert_eq!(places.check("/usr/lib"), Some(Protection::System));
        assert_eq!(places.check("/home/me"), Some(Protection::Profile));
        assert_eq!(places.check("/home/me/.config"), Some(Protection::AppData));
        assert_eq!(places.check("/home/me/.cache/thumbnails"), None);
        assert_eq!(places.check("/home/me/Videos/clip.mkv"), None);
    }

    #[test]
    fn this_machine_protects_its_own_home_and_system() {
        let home = std::env::home_dir().expect("a home folder");
        assert!(protection_of(&home).is_some());
        #[cfg(windows)]
        let system = Path::new(r"C:\Windows\System32");
        #[cfg(target_os = "macos")]
        let system = Path::new("/System/Library");
        #[cfg(all(unix, not(target_os = "macos")))]
        let system = Path::new("/usr/lib");
        assert_eq!(protection_of(system), Some(Protection::System));
    }
}
