<p align="center">
  <img src="assets/logo.png" alt="ByteForest logo" width="112">
</p>

<h1 align="center">ByteForest</h1>

<p align="center">Offline disk space analyzer for Windows and macOS, built in Rust with a desktop UI and CLI.</p>

<p align="center">
  <a href="https://github.com/ErnarIT12/ByteForest/actions/workflows/ci.yml"><img alt="CI status" src="https://img.shields.io/github/actions/workflow/status/ErnarIT12/ByteForest/ci.yml?branch=main&style=flat-square&label=CI"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/ErnarIT12/ByteForest?include_prereleases&style=flat-square&label=release"></a>
  <a href="https://github.com/ErnarIT12/ByteForest/releases"><img alt="Total downloads" src="https://img.shields.io/github/downloads/ErnarIT12/ByteForest/total?style=flat-square&label=downloads"></a>
  <a href="#license"><img alt="License: MIT OR Apache-2.0" src="https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue?style=flat-square"></a>
  <img alt="Platforms: Windows and macOS" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-555555?style=flat-square">
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#cli">CLI</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.kk.md">Қазақша</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.ja.md">日本語</a>
</p>

![ByteForest disk map showing a treemap, folder tree, and selection details in the Graphite theme](docs/screenshots/disk-map-treemap-graphite.png)

*Screenshots use fictional demo data.*

## Why ByteForest

Finding what fills a drive is slow when an analyzer walks directories one by one across hundreds of thousands of files. On Windows NTFS volumes with administrator rights, ByteForest reads the Master File Table (MFT) directly, falling back to record-by-record MFT reads or a parallel directory walk when needed.

Interactive treemap and sunburst views stay in sync with the folder tree, and **Cleanup** suggests caches, build output, and other things that can go. What you select moves to the Recycle Bin or Trash only after you confirm. Automatic `.bfsnap` snapshots track changes over time, and everything runs offline on your machine.

### Performance

| Scan | Mode | Entries | Time |
| --- | --- | --- | --- |
| `C:` on a Windows 11 PC | MFT (record-by-record), with admin rights | ~1.25 million | ~2.2 s |
| GitHub Actions runner | MFT | ~1.2 million files | 11.6 s |
| GitHub Actions runner | Directory walk | ~1.2 million files | 541 s |

Single-machine numbers, not a formal benchmark. Measure your own volumes with `byteforest bench C: --runs 3`.

## Features

### Scan

- **Drives and folders**: Scan a drive from **Overview** or the sidebar, pick a folder with **Choose folder…**, or drop one on the window (on Windows, unless ByteForest runs as administrator). A running scan shows how far it is, and a location that cannot be read is named with the reason.
- **NTFS MFT scanning (Windows)**: Reads the MFT directly in raw blocks when elevated, falling back to record-by-record reads if raw volume access is blocked.
- **Parallel directory walk**: Used automatically without administrator rights, on non-NTFS drives, and on macOS.
- **Elevation controls (Windows)**: **Fast scan (admin)** restarts elevated and resumes the scan; **Always run as administrator** is available in Settings.
- **Scan exclusions**: Ignore names, wildcards (`*`, `?`, such as `node_modules` or `*.tmp`), or specific absolute paths, with excluded totals shown in the status bar.

### Visualize

- **Treemap and Sunburst**: Switch between a squarified treemap and a 6-ring sunburst chart. Zoom in and out with the mouse wheel, open folders with a double-click, go **Back** and **Forward**, and use breadcrumbs, tooltips, or the keyboard.
- **Synchronized tree and inspector**: Selection stays synced across the folder tree, map, and details panel (size, allocated estimate, share, file and folder counts, modified date, and file-type breakdown).
- **Color modes and reports**: Color both maps by **Folders**, **File types**, or **Age** (how long files have not changed), and click entries of the legend to single out types or ages. Export any folder to CSV or JSON via **Export report…**.

| Files by age in Graphite | Sunburst in Silver |
| --- | --- |
| ![ByteForest treemap colored by the age of files, with its legend, in Graphite](docs/screenshots/disk-map-age-graphite.png) | ![ByteForest sunburst chart, folder tree, and selection details in Silver](docs/screenshots/disk-map-sunburst-silver.png) |

### Find and clean

- **Search**: Press `Ctrl+K` (`⌘K` on a Mac) to find views, actions, locations, and the files and folders of the scan from one field. `F1` lists all keyboard shortcuts.
- **Largest files and folders**: Filter the scan by name, extension, type, size, or age (unchanged for six months up to five years), and sort everything that matches by name, date, or size. **Folders** also finds `Cache folders`, `node_modules`, `target`, and `.venv`.
- **Exact duplicate finder**: Open **Duplicates** or **Find duplicates here** on any folder to verify exact matches with BLAKE3 hashing; the search goes on while you use other views. Choose **Keep oldest**, **Keep newest**, or **Keep shortest path** for one group or for all. The copy that stays is marked **Kept**.
- **Cleanup suggestions**: **Cleanup** lists caches, build output, unfinished downloads, old installers, AI models, and more, sorted by how much thought they need. Nothing is selected in advance.
- **Staged Cleanup**: Queue items from any view (`Delete` or right-click), review paths, total size, and the space they will free in **Cleanup**, and move them to the Recycle Bin or Trash together, with confirmation enabled by default. Right before the move, ByteForest checks that every path still leads to the item that was scanned.

![ByteForest Cleanup with suggestions, selected items, and the space they will free in Graphite](docs/screenshots/cleanup-graphite.png)

| Largest files with filters | Verified BLAKE3 duplicates |
| --- | --- |
| ![Largest files table with filters and file types in Graphite](docs/screenshots/largest-files-graphite.png) | ![Duplicate finder with verified BLAKE3 groups in Graphite](docs/screenshots/duplicates-graphite.png) |

### Compare over time

- **Snapshots and Changes**: Save any scan to a `.bfsnap` file and compare a later scan to see the net change and what grew, shrank, is new, or is gone, biggest changes first (**Changes**).
- **Map diff highlights**: Treemap and sunburst views outline grown (solid), new (dotted), and shrunk (dashed) items with size-change labels.
- **Scan history**: Lists the scans of every location with their size, what changed since the one before, and a chart over time.
- **Automatic snapshots**: Completed live scans save in the background (last 10 of each location by default; 0 to 50 or **Off** in Settings) and reopen read-only from **Scan history** without rescanning.

![ByteForest Scan history with a chart of the size of a folder and its scans in Silver](docs/screenshots/scan-history-silver.png)

### System overview

- **Live resources**: **Overview** shows CPU usage and memory alongside a capacity ring and a **Scan** button for each drive. The used arc of a ring turns amber at 90% capacity.
- **Load chart**: Follow the solid CPU line and dashed memory line over the last 60 seconds. The legend shows both current readings.
- **Grouped Top apps**: Groups processes sharing an executable with a process count (such as `×24`), summed memory, and CPU %; click to inspect up to 10 processes and toggle **Memory** / **CPU** sorting.
- **Samples only while visible**: Polls a reusable `sysinfo` sampler in Rust every 2 seconds only while **Overview** is mounted and the window is visible.

| Overview in Graphite (memory sort) | Overview in Silver (CPU sort, expanded group) |
| --- | --- |
| ![ByteForest Overview dashboard in Graphite with Load chart and grouped Top apps](docs/screenshots/overview-graphite.png) | ![ByteForest Overview dashboard in Silver sorted by CPU with expanded process group](docs/screenshots/overview-cpu-silver.png) |

### Command-line interface

- **Scriptable operations**: List drives, scan with exclusions, export CSV or JSON reports, save and diff `.bfsnap` snapshots, find BLAKE3 duplicates, list what could be cleaned up with `byteforest suggest`, and time scans with `byteforest bench`. See [CLI](#cli).

### Themes and offline privacy

- **Graphite and Silver themes**: Ships with **Graphite** (dark, default), **Silver** (light), and system theme support, WCAG AA contrast, Windows contrast themes, tabular numbers, and reduced-motion support.
- **Settings** brings appearance, scan defaults, snapshot retention, Overview refresh and cleanup confirmations together in one page.
- **Fully offline**: No telemetry, accounts, or update checks; the window's Content Security Policy allows local Rust IPC only.
- **Local storage paths**:
  - Settings: `%APPDATA%\ByteForest\settings.json` (Windows) · `~/Library/Application Support/ByteForest/settings.json` (macOS)
  - Logs: `%LOCALAPPDATA%\ByteForest\logs` (Windows) · `~/Library/Logs/ByteForest/logs` (macOS)
  - Automatic snapshots and scan history: `%LOCALAPPDATA%\dev.byteforest.app\snapshots` (Windows) · `~/Library/Application Support/dev.byteforest.app/snapshots` (macOS)

## Download

Download the latest release assets from [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases).

| Platform | Architecture | File | Package |
| --- | --- | --- | --- |
| Windows 10/11 | x64 | `ByteForest_<version>_x64-setup.exe` | NSIS installer (Program Files, all users) |
| Windows 10/11 | x64 | `ByteForest_<version>_x64_en-US.msi` | MSI installer (Program Files, all users) |
| Windows 10/11 | x64 | `byteforest-cli-v<version>-x64.zip` | Portable `byteforest.exe` CLI |
| macOS 15+ (beta) | Apple Silicon & Intel | `ByteForest_<version>_universal.dmg` | Universal disk image (`ByteForest.app`) |

Every release includes a `SHA256SUMS.txt` file for verifying downloads:

```powershell
# Windows (PowerShell)
Get-FileHash <file> -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 <file>
```

### Windows notes

- Requires Windows 10/11 x64 and WebView2 (preinstalled on Windows 11; the installer downloads it on Windows 10 if missing).
- Releases are not code-signed yet, so Windows SmartScreen may show a warning. After verifying the checksum, choose **More info**, then **Run anyway**.
- Installers install per-machine into Program Files.
- Direct NTFS MFT scanning requires administrator rights; non-admin sessions and non-NTFS volumes fall back to the directory walker.

### macOS notes (beta)

- Requires macOS 15 or later on Apple Silicon or Intel. Open the DMG and drag `ByteForest.app` to **Applications**.
- Builds are ad hoc signed and not notarized by Apple, so Gatekeeper may ask you to approve the first launch in **Privacy & Security** ([Apple's instructions](https://support.apple.com/en-us/102445)).
- ByteForest scans your home folder, the Mac data volume, locally mounted disks, or any folder picked in the system dialog using a directory walk with the current user's permissions. Skipped entries are reported in the status bar, and APFS clones, shared blocks, and snapshots can cause scan totals to differ from reported volume usage.

## Quick start

1. Install ByteForest from [GitHub Releases](https://github.com/ErnarIT12/ByteForest/releases) and launch the app.
2. Start on **Overview** to check live CPU, memory, and drive usage, then click **Scan** on a drive, choose a location in the sidebar (**Choose folder…** for any other folder), or drop a folder on the window.
3. On Windows NTFS drives, click **Fast scan (admin)** if you want to restart elevated for direct MFT scanning.
4. Explore results in the **Treemap** or **Sunburst** (turn the mouse wheel up or double-click to zoom in, turn it down or use the breadcrumbs to zoom out), check **Largest files** or **Duplicates**, and look at the suggestions in **Cleanup**, where you also review what is selected before it moves to the Recycle Bin or Trash.

## CLI

Run `byteforest` from an elevated terminal on Windows to enable the NTFS MFT scanner.

```text
byteforest drives                                                     # list mounted drives (--json supported)
byteforest scan C: --top 20                                           # scan and print the 20 largest children
byteforest scan C: --top 20 --json                                    # same output as JSON
byteforest scan C: --save-snapshot before.bfsnap                      # save a .bfsnap snapshot
byteforest scan C: --diff before.bfsnap                               # compare scan against a snapshot (--json supported)
byteforest scan C: --exclude node_modules --exclude "C:\Windows\WinSxS"
byteforest scan D:\Projects --export report.csv --export-depth 3 --export-rows 10000
byteforest dupes D:\Photos --min-size 10M --top 20                    # exact BLAKE3 duplicates (--include-hidden, --exclude, --json)
byteforest suggest C: --top 5                                         # list caches, build output, and old installers that could go; reads only (--min-size, --exclude, --json)
byteforest bench C: --runs 3                                          # run multiple scans and report timing and memory use
```

`--export` writes JSON when the output path ends in `.json` and CSV otherwise (`--export-depth` accepts `0..=16`, default `2`; `--export-rows` accepts `1..=1000000`, default `10000`).

## Build from source

Prerequisites:

- Rust stable toolchain (pinned in `rust-toolchain.toml`)
- Node.js 24 or newer
- Windows: Visual Studio Build Tools (MSVC x64 toolchain and Windows SDK)
- macOS: Xcode Command Line Tools (and both `aarch64-apple-darwin` and `x86_64-apple-darwin` Rust targets for universal builds)

```powershell
git clone https://github.com/ErnarIT12/ByteForest.git
cd ByteForest
npm --prefix app ci
npm --prefix app run build         # build the frontend before workspace Cargo commands
cargo test --workspace             # run Rust tests
npm --prefix app test              # run frontend tests
npm --prefix app run tauri build   # build desktop installers
```

To run the desktop app in development mode:

```powershell
npm --prefix app run tauri dev
```

To build a universal macOS DMG:

```bash
npm --prefix app run tauri build -- --target universal-apple-darwin --bundles dmg
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for code style checks (`cargo fmt`, `cargo clippy`, `cargo deny check`, `typecheck`, `lint`) and elevated Windows MFT integration tests (`BF_ADMIN_TESTS=1`).

## Project layout

```text
ByteForest/
├── crates/
│   ├── bf-ntfs/        # Pure NTFS volume and MFT record parser (no Windows APIs)
│   ├── bf-core/        # File tree, aggregates, treemap/sunburst layout, snapshots, cleanup suggestions, reports (no Windows APIs)
│   ├── bf-scan/        # NTFS MFT scanner (raw + record fallback), parallel directory walker, BLAKE3 duplicate verification
│   └── bf-cli/         # `byteforest` command-line binary (drives, scan, dupes, suggest, bench)
└── app/
    ├── src/            # React 19 + TypeScript UI, Zustand stores, Vitest tests
    └── src-tauri/      # Tauri 2 desktop shell, IPC commands, sysinfo overview sampler, Trash integration
```

The scanned tree remains in Rust memory; the UI requests bounded slices (up to 1,000 folder children or 20,000 treemap/sunburst items per view).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.

## Security

Report vulnerabilities privately through GitHub security advisories as described in [SECURITY.md](SECURITY.md). Do not open public issues for security problems.

## License

Dual-licensed under either of:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE))
- MIT License ([LICENSE-MIT](LICENSE-MIT))

at your option. Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in this repository is dual-licensed as above, without any additional terms or conditions.

## Acknowledgements

Built with [Tauri](https://v2.tauri.app), [React](https://react.dev), [Zustand](https://zustand-demo.pmnd.rs), [TanStack Virtual](https://tanstack.com/virtual), [sysinfo](https://github.com/GuillaumeGomez/sysinfo), [BLAKE3](https://github.com/BLAKE3-team/BLAKE3), [Rayon](https://github.com/rayon-rs/rayon), [clap](https://github.com/clap-rs/clap), and [trash](https://github.com/Byron/trash-rs). Icons are from [Lucide](https://lucide.dev) (ISC). Inspired by WinDirStat and WizTree; the minimalist interface takes UX inspiration from [Radix](https://github.com/colinvkim/Radix) (MIT), with no Radix code used.

The interface bundles [Geist and Geist Mono](https://github.com/vercel/geist-font) by the Geist Project Authors under the [SIL Open Font License 1.1](app/public/Geist-OFL.txt).
