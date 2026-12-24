//! Which places may never be moved to the trash.

use bf_core::{PathStyle, ProtectedPlaces, Protection};

fn windows() -> ProtectedPlaces {
    ProtectedPlaces::new(PathStyle::Windows)
        .keep_tree("C:\\Windows", Protection::System)
        .allow_inside("C:\\Windows\\Temp")
        .allow_file("C:\\Windows\\MEMORY.DMP")
        .keep("C:\\Program Files", Protection::Programs)
        .keep("C:\\Users", Protection::Profile)
        .keep_children("C:\\Users", Protection::Profile)
        .keep("C:\\Users\\me\\AppData\\Local", Protection::AppData)
}

fn mac() -> ProtectedPlaces {
    ProtectedPlaces::new(PathStyle::Mac)
        .keep_tree("/System", Protection::System)
        .keep_tree("/usr", Protection::System)
        .allow_inside("/usr/local")
        .keep("/Applications", Protection::Programs)
        .keep("/Users/me/Library", Protection::AppData)
}

#[test]
fn a_kept_folder_and_its_ancestors_stay() {
    let places = windows();
    assert_eq!(
        places.check("C:\\Users\\me\\AppData\\Local"),
        Some(Protection::AppData)
    );
    // Removing a parent would take the kept folder with it.
    assert_eq!(
        places.check("C:\\Users\\me\\AppData"),
        Some(Protection::AppData)
    );
    assert_eq!(
        places.check("C:\\Program Files"),
        Some(Protection::Programs)
    );
    assert!(places.check("C:\\").is_some());
}

#[test]
fn contents_of_a_kept_folder_can_go() {
    let places = windows();
    assert_eq!(places.check("C:\\Program Files\\Old Game"), None);
    assert_eq!(
        places.check("C:\\Users\\me\\AppData\\Local\\npm-cache"),
        None
    );
    assert_eq!(places.check("C:\\Users\\me\\Downloads\\setup.exe"), None);
    assert_eq!(places.check("D:\\Projects"), None);
}

#[test]
fn a_kept_tree_stays_except_allowed_places() {
    let places = windows();
    assert_eq!(places.check("C:\\Windows"), Some(Protection::System));
    assert_eq!(
        places.check("C:\\Windows\\System32\\drivers\\disk.sys"),
        Some(Protection::System)
    );
    // The folder itself is needed; only what is inside may go.
    assert_eq!(places.check("C:\\Windows\\Temp"), Some(Protection::System));
    assert_eq!(places.check("C:\\Windows\\Temp\\setup.log"), None);
    assert_eq!(places.check("C:\\Windows\\MEMORY.DMP"), None);
}

#[test]
fn every_profile_folder_is_kept_whoever_it_belongs_to() {
    let places = windows();
    assert_eq!(places.check("C:\\Users\\Public"), Some(Protection::Profile));
    assert_eq!(places.check("C:\\Users\\Public\\Videos"), None);
}

#[test]
fn case_and_separator_do_not_matter_on_windows() {
    let places = windows();
    for path in [
        "c:\\WINDOWS\\system32",
        "C:/Windows/System32",
        "\\\\?\\C:\\Windows\\System32",
        "C:\\\\Windows\\System32\\",
    ] {
        assert_eq!(places.check(path), Some(Protection::System), "{path}");
    }
    // Names are folded beyond ASCII too.
    let cyrillic = ProtectedPlaces::new(PathStyle::Windows).keep("D:\\Данные", Protection::AppData);
    assert_eq!(cyrillic.check("d:\\ДАННЫЕ"), Some(Protection::AppData));
}

#[test]
fn a_longer_name_is_not_protected() {
    let places = windows();
    assert_eq!(places.check("C:\\Windows.old2"), None);
    assert_eq!(places.check("C:\\Program Files Backup"), None);
    assert_eq!(places.check("D:\\Windows"), None);
}

#[test]
fn the_mac_data_volume_is_the_same_place() {
    let places = mac();
    assert_eq!(places.check("/System/Library"), Some(Protection::System));
    // macOS shows the user's own files under the data volume as well.
    assert_eq!(
        places.check("/System/Volumes/Data/Users/me/Movies/clip.mov"),
        None
    );
    assert_eq!(
        places.check("/System/Volumes/Data/Applications"),
        Some(Protection::Programs)
    );
    assert_eq!(
        places.check("/System/Volumes/Data/usr/lib"),
        Some(Protection::System)
    );
    assert!(places.check("/System/Volumes/Data").is_some());
}

#[test]
fn mac_paths_fold_case_and_keep_backslashes_in_names() {
    let places = mac();
    assert_eq!(places.check("/applications"), Some(Protection::Programs));
    assert_eq!(places.check("/usr/local/bin"), None);
    assert_eq!(places.check("/usr/local"), Some(Protection::System));
    // A backslash is an ordinary character in a Unix file name.
    assert_eq!(places.check("/Users/me/usr\\lib"), None);
}

#[test]
fn unix_paths_are_case_sensitive() {
    let places = ProtectedPlaces::new(PathStyle::Unix).keep_tree("/usr", Protection::System);
    assert_eq!(places.check("/usr/lib"), Some(Protection::System));
    assert_eq!(places.check("/USR/lib"), None);
}

#[test]
fn an_empty_place_protects_nothing() {
    // A missing environment variable must not turn into "everything is protected".
    let places = ProtectedPlaces::new(PathStyle::Windows)
        .keep_tree("", Protection::System)
        .keep_children("", Protection::Profile)
        .keep("\\", Protection::System);
    assert_eq!(places.check("D:\\Projects\\old"), None);
}
