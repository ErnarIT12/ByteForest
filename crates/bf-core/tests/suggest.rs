//! What cleanup suggests, and above all what it must leave alone.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use bf_core::CleanupRule::{self, *};
use bf_core::{
    CleanupLevel, EntryRecord, ExclusionSet, NodeFlags, NodeId, SuggestOptions, Tree, TreeBuilder,
};

const DAY: i64 = 864_000_000_000;
const NOW: i64 = 134_000_000_000_000_000;
const MIB: u64 = 1 << 20;
const OPTIONS: SuggestOptions = SuggestOptions {
    as_of: NOW,
    min_bytes: MIB,
};

/// A disk described by paths below its root. A path that ends in `/` is a folder; the folders
/// on the way to a file appear by themselves.
struct Disk {
    tree: TreeBuilder,
    ids: HashMap<String, u64>,
}

impl Disk {
    fn new(root: &str) -> Self {
        let ids = HashMap::from([(String::new(), 0)]);
        let tree = TreeBuilder::new(0, root);
        Self { tree, ids }
    }

    fn of(root: &str, files: &[&str]) -> Self {
        files
            .iter()
            .fold(Self::new(root), |disk, path| disk.file(path))
    }

    /// Three MiB that have not changed for a year.
    fn file(self, path: &str) -> Self {
        self.aged(path, 365)
    }

    /// Three MiB that have not changed for `days`.
    fn aged(self, path: &str, days: i64) -> Self {
        self.put(path, 3 * MIB, NOW - days * DAY, NodeFlags::empty())
    }

    fn put(mut self, path: &str, alloc: u64, mtime: i64, flags: NodeFlags) -> Self {
        let (folder, name) = path
            .trim_end_matches('/')
            .rsplit_once('/')
            .unwrap_or(("", path.trim_end_matches('/')));
        if !self.ids.contains_key(folder) {
            self = self.put(&format!("{folder}/"), 0, NOW - 365 * DAY, NodeFlags::DIR);
        }
        let key = self.ids.len() as u64;
        self.tree.push(EntryRecord {
            key,
            parent_key: self.ids[folder],
            name: name.to_owned(),
            size: alloc,
            alloc,
            mtime,
            flags: if path.ends_with('/') {
                flags | NodeFlags::DIR
            } else {
                flags
            },
        });
        self.ids.insert(path.trim_end_matches('/').to_owned(), key);
        self
    }

    fn suggested(self) -> Vec<(CleanupRule, String)> {
        suggested(&self.tree.finish())
    }
}

/// Every suggestion with its path below the root.
fn suggested(tree: &Tree) -> Vec<(CleanupRule, String)> {
    let mut all = Vec::new();
    for group in tree.cleanup_suggestions(&OPTIONS) {
        assert_eq!(
            group.bytes,
            group.items.iter().map(|item| item.bytes).sum::<u64>()
        );
        for item in group.items {
            assert_eq!(item.bytes, tree.total(item.id).alloc);
            let mut path = Vec::new();
            let mut at = item.id;
            while let Some(parent) = tree.parent(at) {
                path.push(tree.name(at));
                at = parent;
            }
            path.reverse();
            all.push((group.rule, path.join("/")));
        }
    }
    all.sort_by(|a, b| a.1.cmp(&b.1));
    all
}

fn expect(root: &str, files: &[&str], expected: &[(CleanupRule, &str)]) {
    let found = Disk::of(root, files).suggested();
    let found: Vec<(CleanupRule, &str)> = found
        .iter()
        .map(|(rule, path)| (*rule, path.as_str()))
        .collect();
    assert_eq!(found, expected, "{root}: {files:?}");
}

/// Checks places of one kind each. `>` ends the path of what is to be suggested; the rest of
/// the path is a file in it. `~` is the folder of a user.
fn expect_places(roots: &[(&str, &str)], places: &[(CleanupRule, &[&str])]) {
    for (rule, paths) in places {
        for path in *paths {
            for (root, home) in roots {
                let path = path.replacen("~/", home, 1);
                let (item, inside) = path.split_once('>').unwrap_or((&path, ""));
                expect(root, &[&format!("{item}{inside}")], &[(*rule, item)]);
            }
        }
    }
}

#[test]
fn known_places_on_windows() {
    // Also on another disk, for example one from an old computer.
    let roots = [
        ("C:", "Users/me/"),
        (r"E:\", "Users/me/"),
        (r"C:\Users", "me/"),
    ];
    expect_places(
        &roots,
        &[
            (
                TempFiles,
                &[
                    "~/AppData/Local/Temp/setup>/data.bin",
                    "~/AppData/Local/Temp/log.txt",
                ],
            ),
            (
                BrowserCache,
                &[
                    "~/AppData/Local/Mozilla/Firefox/Profiles/x.default/cache2>/entries/1",
                    "~/AppData/Local/Opera Software/Opera Stable/Cache>/Cache_Data/f_1",
                    "~/AppData/Local/Opera Software/Opera Stable/Default/Cache>/data_0",
                ],
            ),
            (
                AppCache,
                &[
                    "~/AppData/Local/D3DSCache>/1/x",
                    "~/AppData/Local/nvidia/dxcache>/x",
                    "~/AppData/Local/JetBrains/Rider2026.1/index>/stubs/x",
                    "~/AppData/Local/Google/AndroidStudio2026.1/index>/stubs/x",
                    "~/AppData/Roaming/Adobe/Common/Media Cache Files>/a.pek",
                ],
            ),
            (
                PackageCache,
                &[
                    "~/AppData/Local/npm-cache/_cacache>/content/1",
                    "~/AppData/Local/pip/cache>/http/1",
                    "~/AppData/Local/deno/npm>/registry/x",
                    "~/.ivy2/cache>/org/x.jar",
                    "~/.nuget/packages>/a/1.0/a.nupkg",
                    "~/.cargo/registry>/src/a.rs",
                    "~/.gradle/caches>/8/x.jar",
                    "~/go/pkg/mod>/a@v1/a.go",
                ],
            ),
            (CrashDumps, &["~/AppData/Local/CrashDumps>/app.dmp"]),
            (
                Dependencies,
                &[
                    "~/AppData/Local/pnpm/store>/v3/files/00",
                    "~/AppData/Local/ms-playwright>/chromium-1/chrome.exe",
                ],
            ),
            (
                AiModels,
                &[
                    "~/.cache/huggingface/hub/models--a--b>/blobs/1",
                    "~/.ollama/models>/blobs/sha256-1",
                    "~/.lmstudio/models/a/b>/c.gguf",
                ],
            ),
            (
                VirtualDisks,
                &[
                    "~/AppData/Local/Docker/wsl/disk/docker_data.vhdx",
                    "~/AppData/Local/Packages/Ubuntu_1/LocalState/ext4.vhdx",
                    "~/AppData/Local/wsl/{1-2}/ext4.vhdx",
                ],
            ),
            (
                DeviceBackups,
                &[
                    "~/AppData/Roaming/Apple Computer/MobileSync/Backup/00>/x",
                    "~/Apple/MobileSync/Backup/00>/x",
                ],
            ),
        ],
    );
    let service = "Windows/ServiceProfiles/NetworkService/AppData/Local/Microsoft/Windows";
    expect_places(
        &roots[..2],
        &[
            (TempFiles, &["Windows/Temp/a.tmp"]),
            (
                CrashDumps,
                &[
                    "Windows/MEMORY.DMP",
                    "Windows/Minidump/1.dmp",
                    "ProgramData/Microsoft/Windows/WER/ReportQueue/a>/memory.dmp",
                ],
            ),
            (
                PreviousWindows,
                &["Windows.old>/Windows/a", "Windows.old.000>/Users/a"],
            ),
            (
                RecycleBin,
                &["$Recycle.Bin>/S-1-5/$R1.iso", ".Trash-1000>/files/a.iso"],
            ),
            (
                UpdateDownloads,
                &[
                    "Windows/SoftwareDistribution/Download>/1/a.cab",
                    &format!("{service}/DeliveryOptimization/Cache>/1"),
                ],
            ),
        ],
    );
}

#[test]
fn known_places_on_mac_and_linux() {
    expect_places(
        &[
            ("/", "Users/me/"),
            ("/Users/me/", ""),
            ("/Volumes/Old", "Users/me/"),
        ],
        &[
            (
                AppCache,
                &[
                    "~/Library/Caches/com.example.app>/x",
                    "~/Library/Caches/JetBrains/GoLand2026.1/index>/stubs/x",
                    "~/Library/Caches/Google/AndroidStudio2026.1/index>/stubs/x",
                ],
            ),
            (
                BrowserCache,
                &[
                    "~/Library/Caches/Google/Chrome>/Default/Cache/x",
                    "~/Library/Caches/Firefox>/Profiles/x/cache2/1",
                ],
            ),
            (
                PackageCache,
                &[
                    "~/Library/Caches/Homebrew>/downloads/a.tar.gz",
                    "~/.npm/_cacache>/content/1",
                ],
            ),
            (
                BuildOutput,
                &["~/Library/Developer/Xcode/DerivedData/App-x>/Build/a.o"],
            ),
            (CrashDumps, &["~/Library/Logs/DiagnosticReports>/a.ips"]),
            (
                Dependencies,
                &[
                    "~/Library/Caches/ms-playwright>/chromium/a",
                    "~/Library/Developer/Xcode/iOS DeviceSupport/26.1>/Symbols/x",
                ],
            ),
            (RecycleBin, &["~/.Trash>/old.iso"]),
            (
                VirtualDisks,
                &["~/Library/Containers/com.docker.docker/Data/vms/0/data/Docker.raw"],
            ),
            (
                DeviceBackups,
                &["~/Library/Application Support/MobileSync/Backup/00>/x"],
            ),
        ],
    );
    expect_places(
        &[("/", "home/me/"), ("/", "root/"), ("/home/me", "")],
        &[
            (AppCache, &["~/.cache/some-app>/x"]),
            (
                PackageCache,
                &["~/.cache/pip>/http/1", "~/.cache/go-build>/00/x"],
            ),
            (BrowserCache, &["~/.cache/mozilla>/firefox/x/cache2/1"]),
            (AiModels, &["~/.cache/whisper>/large-v3.pt"]),
            (RecycleBin, &["~/.local/share/Trash>/files/a.iso"]),
        ],
    );
    expect_places(
        &[("/", "")],
        &[
            (
                TempFiles,
                &["tmp/build>/x", "private/var/folders/ab/cd/T/session>/x"],
            ),
            (Hibernation, &["private/var/vm/sleepimage"]),
            (
                RecycleBin,
                &[
                    "Volumes/Backup/.Trashes>/501/a.iso",
                    "run/media/me/USB/.Trash-1000>/files/a",
                ],
            ),
        ],
    );
}

#[test]
fn what_programs_keep_beside_their_caches_stays() {
    for file in [
        // The sign-in for Hugging Face, virtual environments, the local history of editors,
        // files that were not uploaded yet, and the system's own.
        ".cache/huggingface/token",
        "Library/Caches/pypoetry/virtualenvs.toml",
        "Library/Caches/JetBrains/IntelliJIdea2026.1/LocalHistory/changes.storageData",
        "Library/Caches/JetBrains/IntelliJIdea2026.1/caches/content.dat",
        ".cache/JetBrains/IntelliJIdea2026.1/LocalHistory/changes.storageData",
        "Library/Caches/Google/AndroidStudio2026.1/LocalHistory/changes.storageData",
        ".cache/rclone/vfs/remote/report.docx",
        // Work that was not saved when the program ended.
        "Library/Caches/Adobe InDesign/Version 21.0/en_US/InDesign Recovery/dbTmp",
        ".cache/inkscape/autosave.svg",
        ".cache/audacity/SessionData/new.aup3",
        ".cache/deno/location_data/1/kv.sqlite3",
        "Library/Caches/com.apple.bird/session/x",
        "Library/Caches/CloudKit/x",
        // Attachments opened from Outlook and changed there.
        "AppData/Local/Microsoft/Windows/INetCache/Content.Outlook/A/offer.docx",
        // Packages of the Microsoft Store keep their data in folders with cache in the name.
        "AppData/Local/Packages/Python_1/LocalCache/local-packages/x.py",
        // Settings, chats and tools beside the caches of the same program.
        ".gradle/gradle.properties",
        ".cargo/bin/cargo.exe",
        ".pub-cache/global_packages/tool/x",
        ".ollama/id_ed25519",
        "AppData/Local/nomic.ai/GPT4All/chat.chat",
        "AppData/Local/dev.byteforest.app/EBWebView/Default/Cache/x",
        ".cache/dev.byteforest.app/x",
        "Library/Caches/dev.byteforest.app/x",
    ] {
        for (root, home) in [("C:", "Users/me"), ("/", "Users/me"), ("/", "home/me")] {
            expect(root, &[&format!("{home}/{file}")], &[]);
        }
    }
}

#[test]
fn caches_of_chromium_programs_are_known_by_their_profile() {
    let profile = "Users/me/AppData/Local/Google/Chrome/User Data/Default";
    let app = "Users/me/AppData/Roaming/Chatter";
    expect(
        "C:",
        &[
            &format!("{profile}/Local Storage/leveldb/1"),
            &format!("{profile}/Cache/data_0"),
            &format!("{profile}/Code Cache/js/1"),
            &format!("{profile}/History"),
            &format!("{app}/Local Storage/leveldb/1"),
            &format!("{app}/Cache/data_0"),
            &format!("{app}/GPUCache/data_0"),
            &format!("{app}/databases/messages.db"),
            // A folder named Cache alone says nothing.
            "Users/me/AppData/Roaming/Notes/Cache/unsaved.txt",
            "Users/me/Documents/Cache/letter.docx",
        ],
        &[
            (BrowserCache, &format!("{profile}/Cache")),
            (BrowserCache, &format!("{profile}/Code Cache")),
            (AppCache, &format!("{app}/Cache")),
            (AppCache, &format!("{app}/GPUCache")),
        ],
    );
}

#[test]
fn build_output_needs_its_project_file_beside_it() {
    let cases = [
        ("target", "Cargo.toml", BuildOutput),
        ("target", "pom.xml", BuildOutput),
        ("build", "build.gradle.kts", BuildOutput),
        (".gradle", "settings.gradle", BuildOutput),
        ("build", "pubspec.yaml", BuildOutput),
        ("obj", "App.csproj", BuildOutput),
        (".next", "package.json", BuildOutput),
        ("__pycache__", "main.py", BuildOutput),
        (".mypy_cache", "pyproject.toml", BuildOutput),
        ("DerivedData", "App.xcodeproj/", BuildOutput),
        ("Intermediate", "Game.uproject", GameEngineCache),
        ("DerivedDataCache", "Game.uproject", GameEngineCache),
    ];
    for (folder, project_file, rule) in cases {
        let output = format!("work/app/{folder}");
        let inside = format!("{output}/a/b.bin");
        let beside = format!("work/app/{project_file}");
        expect("D:", &[&inside, &beside], &[(rule, &output)]);
        expect("/home/me", &[&beside, &inside], &[(rule, &output)]);
        // Without the file, or with it somewhere else, it is a folder like any other.
        expect("D:", &[&inside], &[]);
        expect("D:", &[&inside, &format!("work/{project_file}")], &[]);
        expect("D:", &[&inside, &format!("{output}/a/{project_file}")], &[]);
    }
}

#[test]
fn some_output_is_known_by_what_is_inside() {
    expect(
        "D:",
        &[
            "app/cmake-build-debug/CMakeCache.txt",
            "app/cmake-build-debug/a.o",
        ],
        &[(BuildOutput, "app/cmake-build-debug")],
    );
    expect(
        "D:",
        &["app/build/CMakeCache.txt", "app/build/a.o"],
        &[(BuildOutput, "app/build")],
    );
    // Built in place: the sources are in the same folder.
    expect(
        "D:",
        &[
            "app/build/CMakeCache.txt",
            "app/build/CMakeLists.txt",
            "app/build/a.cpp",
        ],
        &[],
    );
}

#[test]
fn a_unity_library_needs_the_whole_project() {
    let files = [
        "Game/Library/ArtifactDB",
        "Game/Assets/a.png",
        "Game/ProjectSettings/x",
    ];
    expect("D:", &files, &[(GameEngineCache, "Game/Library")]);
    expect("D:", &files[..2], &[]);
    // The library of a Mac user is none.
    let home: Vec<String> = files.iter().map(|file| file.replace("Game/", "")).collect();
    let home: Vec<&str> = home.iter().map(String::as_str).collect();
    expect("/Users/me", &home, &[]);
}

#[test]
fn a_project_in_the_home_folder_does_not_claim_what_programs_keep_there() {
    // Gradle keeps passwords beside its cache, and the settings of a project are in the way.
    expect(
        r"C:\Users\me",
        &[
            "settings.gradle",
            "build/a.class",
            ".gradle/gradle.properties",
            ".gradle/caches/8/x.jar",
        ],
        &[(PackageCache, ".gradle/caches"), (BuildOutput, "build")],
    );
}

#[test]
fn folders_that_people_name_themselves_are_never_output() {
    expect(
        "D:",
        &[
            "app/Cargo.toml",
            "app/package.json",
            "app/build.gradle",
            "app/dist/app.js",
            "app/out/app.js",
            "app/bin/tool.exe",
            "app/vendor/lib.c",
            "app/packages/a.js",
            "app/.git/objects/pack/1.pack",
            "app/.vscode/x",
        ],
        &[],
    );
    // Models of a game written in C++, whose tools do not use this name.
    expect("D:", &["game/Game.vcxproj", "game/obj/ship.obj"], &[]);
}

#[test]
fn dependencies_must_be_possible_to_install_again() {
    let modules = "web/node_modules/react/index.js";
    let found: &[(CleanupRule, &str)] = &[(Dependencies, "web/node_modules")];
    expect(
        "D:",
        &[modules, "web/package.json", "web/package-lock.json"],
        found,
    );
    expect(
        "D:",
        &[modules, "web/package.json", "web/pnpm-lock.yaml"],
        found,
    );
    // The lock file of a workspace lies above its packages.
    expect(
        "D:",
        &["package.json", "yarn.lock", "web/package.json", modules],
        found,
    );
    expect("D:", &[modules], &[]);
    expect("D:", &[modules, "web/package.json"], &[]);
    expect("D:", &[modules, "web/package-lock.json"], &[]);
    expect(
        "D:",
        &[
            modules,
            "web/package.json",
            "other/package.json",
            "other/yarn.lock",
        ],
        &[],
    );

    let env = "ml/.venv/Lib/site-packages/torch/a.dll";
    let config = "ml/.venv/pyvenv.cfg";
    let found: &[(CleanupRule, &str)] = &[(Dependencies, "ml/.venv")];
    expect("D:", &[env, config, "ml/requirements.txt"], found);
    expect("D:", &[env, config, "ml/pyproject.toml"], found);
    expect("D:", &[env, config], &[]);
    expect("D:", &[env, "ml/requirements.txt"], &[]);
}

#[test]
fn nothing_is_taken_out_of_installed_programs() {
    let project = [
        "package.json",
        "package-lock.json",
        "node_modules/a/index.js",
        "Cargo.toml",
        "target/a.o",
    ];
    for (root, home) in [
        ("C:", "Program Files/nodejs"),
        ("D:", "Program Files (x86)/App/resources/app"),
        ("C:", "ProgramData/App"),
        ("C:", "Windows/App"),
        ("C:", "Users/me/AppData/Local/Programs/App/resources/app"),
        ("C:", "Users/me/AppData/Roaming/npm"),
        ("C:", "Users/me/.vscode/extensions/a"),
        ("C:", "Users/me/scoop/apps/a/current"),
        ("D:", "SteamLibrary/steamapps/common/Game"),
        ("/", "Applications/App.app/Contents/Resources/app"),
        ("/", "Users/me/Applications/App.app/Contents/Resources/app"),
        ("/", "Users/me/Desktop/App.app/Contents/Resources/app"),
        ("/", "Users/me/Library/Application Support/App"),
        ("/", "home/me/.nvm/versions/node/v24/lib"),
        ("/", "opt/app"),
        ("/", "usr/lib/app"),
        ("/", "srv/www/app"),
        ("/", "var/www/app"),
        ("D:", "miniconda3/envs/ml"),
        ("D:", "work/.git/modules/x"),
        ("D:", "work/app/node_modules/left-over"),
        // Programs that somebody put into a folder of their own.
        ("D:", "Tools/Editor/resources/app"),
        ("D:", "Games/Launcher"),
        ("D:", "Python312/Lib/site-packages/web"),
        ("C:", "inetpub/wwwroot/shop"),
    ] {
        let mut files: Vec<String> = project
            .iter()
            .map(|file| format!("{home}/{file}"))
            .collect();
        for sign in [
            "miniconda3/envs/ml/conda-meta/history",
            "Tools/Editor/resources.pak",
            "Games/Launcher/unins000.exe",
            "Python312/python.exe",
        ] {
            files.push(sign.to_owned());
        }
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        expect(root, &files, &[]);
    }
}

#[test]
fn a_stray_program_does_not_close_the_whole_disk() {
    for (root, folder) in [
        ("D:", ""),
        ("C:", "Users/me/"),
        ("C:", "Users/me/Downloads/"),
    ] {
        let files = ["uninstall.exe", "app/Cargo.toml", "app/target/a.o"];
        let files = files.map(|file| format!("{folder}{file}"));
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        let found = Disk::of(root, &files).suggested();
        let output = (BuildOutput, format!("{folder}app/target"));
        assert!(found.contains(&output), "{root}/{folder}: {found:?}");
    }
}

#[test]
fn temporary_files_stay_until_they_rest_for_a_week() {
    let temp = "Users/me/AppData/Local/Temp";
    let in_temp = |days: i64| {
        Disk::new("C:")
            .aged(&format!("{temp}/a/old.bin"), 300)
            .aged(&format!("{temp}/a/new.bin"), days)
            .suggested()
    };
    assert_eq!(in_temp(7), [(TempFiles, format!("{temp}/a"))]);
    assert_eq!(in_temp(6), []);
    // From a clock that is wrong.
    assert_eq!(in_temp(-1), []);

    // Files unpacked just now keep the dates they were packed with, their folder does not.
    let unpacked = Disk::new("C:")
        .put(&format!("{temp}/a/"), 0, NOW, NodeFlags::DIR)
        .file(&format!("{temp}/a/old.bin"))
        .suggested();
    assert_eq!(unpacked, []);

    // A date nobody knows is not an old one.
    for unknown in [0, -5, i64::MIN] {
        let disk = Disk::new("C:").file(&format!("{temp}/a/old.bin")).put(
            &format!("{temp}/a/x"),
            0,
            unknown,
            NodeFlags::empty(),
        );
        assert_eq!(disk.suggested(), [], "{unknown}");
    }
}

#[test]
fn downloads_are_installers_left_for_a_month_and_what_broke_off() {
    let disk = |downloads: &str| {
        Disk::new("C:")
            .aged(&format!("{downloads}/setup.exe"), 30)
            .aged(&format!("{downloads}/Ubuntu.ISO"), 31)
            .aged(&format!("{downloads}/fresh.msi"), 29)
            .aged(&format!("{downloads}/film.mp4.crdownload"), 7)
            .aged(&format!("{downloads}/running.zip.part"), 6)
            .aged(&format!("{downloads}/photos.zip"), 900)
            .aged(&format!("{downloads}/letter.pdf"), 900)
            // A program that was unpacked there, not an installer.
            .aged(&format!("{downloads}/blender/blender.exe"), 900)
            .suggested()
    };
    for downloads in ["Users/me/Downloads", "Downloads"] {
        assert_eq!(
            disk(downloads),
            [
                (OldInstallers, format!("{downloads}/Ubuntu.ISO")),
                (PartialDownloads, format!("{downloads}/film.mp4.crdownload")),
                (OldInstallers, format!("{downloads}/setup.exe")),
            ]
        );
    }
    assert_eq!(disk("Users/me/Documents"), []);
    // Projects in the same folder are found like anywhere else.
    expect(
        "C:",
        &[
            "Users/me/Downloads/demo/Cargo.toml",
            "Users/me/Downloads/demo/target/a.o",
        ],
        &[(BuildOutput, "Users/me/Downloads/demo/target")],
    );
}

#[test]
fn places_are_known_when_only_a_part_of_the_disk_was_scanned() {
    for root in [
        r"C:\Users\me\AppData\Local",
        r"C:\Users\me\AppData\Local\",
        "c:/users/ME/appdata/local",
    ] {
        expect(
            root,
            &["Temp/a.bin", "CrashDumps/a.dmp"],
            &[(CrashDumps, "CrashDumps"), (TempFiles, "Temp/a.bin")],
        );
    }
    expect(
        r"C:\Users\me\Downloads",
        &["setup.exe"],
        &[(OldInstallers, "setup.exe")],
    );
    expect(
        "/Users/me/Library/Caches",
        &["com.example.app/x"],
        &[(AppCache, "com.example.app")],
    );
    expect(
        "/Volumes/Old/Users/me",
        &["Downloads/a.dmg"],
        &[(OldInstallers, "Downloads/a.dmg")],
    );
    // Inside a program, or inside something that would go as a whole.
    expect(
        "/Applications/App.app",
        &["app/package.json", "app/yarn.lock", "app/node_modules/x"],
        &[],
    );
    expect(
        r"C:\Users\me\AppData\Local\npm-cache\_cacache",
        &["index/a", "tmp/b"],
        &[],
    );
    // The scanned folder itself is never one of the suggestions.
    expect(r"D:\web\node_modules", &["react/index.js"], &[]);
    expect("/home/me/.cache/pip", &["http/1"], &[]);
}

#[test]
fn links_and_what_is_not_on_the_disk_are_never_suggested() {
    let modules = "web/node_modules";
    let disk = |flags: NodeFlags| {
        Disk::of("D:", &["web/package.json", "web/yarn.lock"])
            .put(&format!("{modules}/"), 0, NOW - DAY, flags)
            .file(&format!("{modules}/a.js"))
    };
    assert_eq!(disk(NodeFlags::empty()).suggested().len(), 1);
    for flags in [NodeFlags::SYNTHETIC, NodeFlags::SYSTEM] {
        assert_eq!(disk(flags).suggested(), [], "{flags:?}");
    }
    // Links have no size, but a search may ask for everything, whatever its size.
    let everything = SuggestOptions {
        min_bytes: 0,
        ..OPTIONS
    };
    let modules_of = |flags| {
        let disk = Disk::of("D:", &["web/package.json", "web/yarn.lock"]);
        let tree = disk.put("web/node_modules/", 0, NOW - DAY, flags).tree;
        tree.finish().cleanup_suggestions(&everything).len()
    };
    assert_eq!(modules_of(NodeFlags::empty()), 1);
    assert_eq!(modules_of(NodeFlags::REPARSE), 0);
    // Another name of the same file: nothing would become free.
    let linked = |flags| {
        Disk::new("C:")
            .put("Downloads/setup.exe", 5 * MIB, NOW - 90 * DAY, flags)
            .suggested()
            .len()
    };
    assert_eq!(linked(NodeFlags::empty()), 1);
    assert_eq!(linked(NodeFlags::HARDLINK), 0);

    let mut tree = disk(NodeFlags::empty()).tree.finish();
    let node = tree.cleanup_suggestions(&OPTIONS)[0].items[0].id;
    tree.remove_subtree(node).unwrap();
    assert_eq!(suggested(&tree), []);
}

#[test]
fn what_holds_more_than_the_scan_saw_is_not_suggested() {
    let without_plans = |disk: Disk| {
        let mut tree = disk.tree.finish();
        tree.apply_exclusions(&ExclusionSet::from_patterns(&["*.psd"], "D:", true), true);
        suggested(&tree)
    };
    let projects = Disk::of("D:", &["a/Cargo.toml", "a/target/x", "b/Cargo.toml"]);
    let found = without_plans(projects.file("b/target/x").file("b/target/plan.psd"));
    assert_eq!(found, [(BuildOutput, "a/target".to_owned())]);
    // What the system frees by itself is only pointed at.
    let bin = Disk::of("D:", &["$Recycle.Bin/x", "$Recycle.Bin/plan.psd"]);
    let found = without_plans(bin);
    assert_eq!(found, [(RecycleBin, "$Recycle.Bin".to_owned())]);
}

#[test]
fn folders_that_a_cloud_service_keeps_in_step_are_searched_like_any_other() {
    // It marks its files and folders as reparse points, whether they are here or not.
    let here = NodeFlags::REPARSE;
    let found = Disk::new("C:/Users/me")
        .put("OneDrive/", 0, NOW - DAY, here)
        .put("OneDrive/web/", 0, NOW - DAY, here)
        .put("OneDrive/web/package.json", 1, NOW - DAY, here)
        .put("OneDrive/web/yarn.lock", 1, NOW - DAY, here)
        .put("OneDrive/web/node_modules/", 0, NOW - DAY, here)
        .put("OneDrive/web/node_modules/a.js", 3 * MIB, NOW - DAY, here)
        .suggested();
    assert_eq!(
        found,
        [(Dependencies, "OneDrive/web/node_modules".to_owned())]
    );
}

#[test]
fn what_holds_files_from_the_cloud_is_not_suggested() {
    let found = Disk::of("D:", &["a/Cargo.toml", "a/target/x"])
        .put("a/target/y", 0, NOW - 90 * DAY, NodeFlags::CLOUD)
        .suggested();
    assert_eq!(found, []);
}

#[test]
fn files_of_the_system_are_shown_with_a_way_to_free_them() {
    let hiberfil = Disk::new("C:").put("hiberfil.sys", 9 * MIB, NOW, NodeFlags::SYSTEM);
    assert_eq!(
        hiberfil.suggested(),
        [(Hibernation, "hiberfil.sys".to_owned())]
    );
    assert_eq!(Hibernation.level(), CleanupLevel::Manual);
}

#[test]
fn a_unix_time_becomes_the_time_files_are_dated_with() {
    // 2025-08-20T00:00:00Z
    let options = SuggestOptions::at_unix_ms(1_755_648_000_000, 5);
    assert_eq!(options.as_of, 134_001_216_000_000_000);
    assert_eq!(options.min_bytes, 5);
    assert_eq!(SuggestOptions::at_unix_ms(i64::MAX, 0).as_of, i64::MAX);
    assert!(SuggestOptions::at_unix_ms(i64::MIN, 0).as_of < 0);
}

#[test]
fn small_things_are_left_out() {
    let disk = |alloc| {
        Disk::new("D:")
            .file("app/Cargo.toml")
            .put("app/target/a.o", alloc, NOW, NodeFlags::empty())
            .suggested()
            .len()
    };
    assert_eq!(disk(MIB), 1);
    assert_eq!(disk(MIB - 1), 0);
}

#[test]
fn every_byte_is_suggested_once() {
    let tree = Disk::of(
        "/",
        &[
            "home/me/app/Cargo.toml",
            "home/me/app/target/debug/x",
            "home/me/app/target/package/x/Cargo.toml",
            "home/me/app/target/package/x/target/y",
            "home/me/app/package.json",
            "home/me/app/yarn.lock",
            "home/me/app/node_modules/a/package.json",
            "home/me/app/node_modules/a/yarn.lock",
            "home/me/app/node_modules/a/node_modules/b/x",
            "home/me/app/node_modules/a/__pycache__/x",
            "home/me/app/node_modules/a/x.py",
            "home/me/.cache/pip/x",
            "home/me/.cache/huggingface/hub/models--a/x",
            "home/me/.cache/chromium/Default/Local Storage/x",
            "home/me/.cache/chromium/Default/Cache/x",
            "tmp/x/Cargo.toml",
            "tmp/x/target/y",
        ],
    )
    .tree
    .finish();
    let items: Vec<NodeId> = tree
        .cleanup_suggestions(&OPTIONS)
        .into_iter()
        .flat_map(|group| group.items)
        .map(|item| item.id)
        .collect();
    assert_eq!(items.len(), 6);
    for &item in &items {
        let mut above = tree.parent(item);
        while let Some(id) = above {
            assert!(!items.contains(&id), "{} twice", tree.name(item));
            above = tree.parent(id);
        }
    }
}

#[test]
fn groups_come_in_a_fixed_order_with_the_largest_first() {
    let groups = Disk::new("C:")
        .put("Windows.old/x", 50 * MIB, NOW, NodeFlags::empty())
        .file("a/package.json")
        .file("a/yarn.lock")
        .put(
            "a/node_modules/x",
            2 * MIB,
            NOW - 40 * DAY,
            NodeFlags::empty(),
        )
        .file("b/package.json")
        .file("b/yarn.lock")
        .put(
            "b/node_modules/x",
            9 * MIB,
            NOW - 3 * DAY,
            NodeFlags::empty(),
        )
        .file("c/Cargo.toml")
        .put("c/target/x", 5 * MIB, 0, NodeFlags::empty())
        .tree
        .finish()
        .cleanup_suggestions(&OPTIONS);
    let rules: Vec<CleanupRule> = groups.iter().map(|group| group.rule).collect();
    assert_eq!(rules, [BuildOutput, Dependencies, PreviousWindows]);
    let sizes: Vec<u64> = groups[1]
        .items
        .iter()
        .map(|item| item.bytes / MIB)
        .collect();
    assert_eq!(sizes, [9, 2]);
    // The latest change of anything inside; the folder is older than its file here.
    assert_eq!(groups[1].items[0].newest, NOW - 3 * DAY);
    assert_eq!(groups[0].items[0].newest, NOW - 365 * DAY);
}

#[test]
fn every_rule_has_a_level_and_a_name() {
    let names: Vec<String> = CleanupRule::ALL
        .iter()
        .map(|rule| {
            serde_json::to_value(rule)
                .unwrap()
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect();
    assert_eq!(names.len(), 17);
    assert!(names.contains(&"temp_files".to_owned()));
    assert!(names.contains(&"ai_models".to_owned()));
    let mut unique = names.clone();
    unique.sort();
    unique.dedup();
    assert_eq!(unique.len(), names.len());
    let levels: Vec<CleanupLevel> = CleanupRule::ALL.iter().map(|rule| rule.level()).collect();
    assert!(levels.is_sorted(), "{levels:?}");
    assert_eq!(
        serde_json::to_value(CleanupLevel::Review).unwrap(),
        "review"
    );
}

#[test]
fn deep_and_wide_trees_are_no_problem() {
    let entry = |key: u64, parent_key: u64, name: &str, flags: NodeFlags| EntryRecord {
        key,
        parent_key,
        name: name.to_owned(),
        size: MIB,
        alloc: MIB,
        mtime: NOW - 90 * DAY,
        flags,
    };
    let mut deep = TreeBuilder::new(0, "D:");
    for i in 1..=100_000 {
        deep.push(entry(i, i - 1, "build", NodeFlags::DIR));
    }
    deep.push(entry(200_000, 100_000, "Cargo.toml", NodeFlags::empty()));
    deep.push(entry(200_001, 100_000, "target", NodeFlags::DIR));
    let mut wide = TreeBuilder::new(0, r"C:\Users\me\Downloads");
    for i in 1..=200_000 {
        wide.push(entry(i, 0, &format!("setup-{i}.exe"), NodeFlags::empty()));
    }
    let (deep, wide) = (deep.finish(), wide.finish());
    let start = Instant::now();
    assert_eq!(deep.cleanup_suggestions(&OPTIONS)[0].items.len(), 1);
    assert_eq!(wide.cleanup_suggestions(&OPTIONS)[0].items.len(), 200_000);
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
}
