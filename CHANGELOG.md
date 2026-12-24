# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Cleanup** suggests what could go: caches, build output, unfinished downloads, old installers, AI models and more, with sizes and paths, sorted by how much thought it needs. What is safe can be selected all at once, the rest one by one. For what only the system or its own program can remove, such as a hibernation file or a virtual disk, it says how. Nothing is selected in advance, and a selection with suggestions always asks before it moves.
- The lists in Cleanup can be used with the arrow keys, Page Up and Page Down, Home and End, and the focus stays in the list when an item is taken out.
- **Largest files** can show only what has not changed for six months, one, two or five years, and sorts by name, last change or size, over everything that matches and not only the rows on screen. For folders the newest change of anything inside counts, so an old project is found wherever it lies.
- The map can color files by **Age**: the longer a file has not changed, the more it stands out, in five steps from under six months to over five years. A legend explains them, and the steps are those of the filter in Largest files, where the same files can be listed. In a saved scan the age counts from the day of the scan.
- While comparing with a snapshot, the map offers a **Changes** color mode (and **Map colors: Changes** in the command palette) that colors **Grown**, **New**, and **Shrunk** tiles while leaving unchanged ones neutral, with a clickable legend to single out each kind on both maps. Leaving the comparison returns to the previous color mode without changing the saved setting.
- Click a type or an age in the legend of the map to single it out: only those files keep their colors and names, on both maps, and several can be chosen. The legend also says how much of the open folder each type or age takes.
- Pointing at a file on the map also shows when it last changed.
- The map shows which folder is opened: on the treemap its rectangle grows to the whole map, on the sunburst its arc opens like a fan to the full circle. When you go up, it returns to its place. There is no need to wait for the end of it.
- Select a range in Largest files and in the suggestions of Cleanup: tick one row, then another with Shift held. A checkbox above the files selects all rows that are shown.
- **Scan history** lists every scan by location: when it was, how large everything was and what changed since the one before. The size stays when the snapshot of a scan had to make room. **Scan again** stays on the screen and shows what is new. Any scan can be deleted from the list, and **Delete history…** forgets everything about a location.
- A chart in Scan history shows the size of a location over time, once it was scanned three times and something changed. Pointing at it, or the arrow keys, tell the size and date of every scan.
- **Back** and **Forward** above every view lead through the views and folders that were shown, also with Alt+← and Alt+→ (⌘[ and ⌘]) and, on Windows, with the side buttons of the mouse. Folders that are gone by then are left out, and nothing is selected on arrival.
- Shortcuts for every view (Ctrl+1 to Ctrl+6, ⌘1 to ⌘6 on a Mac), for Settings (Ctrl+,), **Choose folder…** (Ctrl+O) and the search in Largest files (Ctrl+F). Tooltips name them.
- F1 lists all keyboard shortcuts; the list is in Settings › About as well.
- **Search** in the top bar, or Ctrl+K (⌘K), finds views, settings, actions, locations and the files and folders of the scan from one field. A file that is found opens in the folder tree. For the item that is selected on the map it offers what its menu does; moving it from there always asks first.
- ⌘⌫ asks to move the selected item to the Trash, as in the Finder. Many Macs have no Delete key.
- In the folder tree Page Up and Page Down move ten items, End goes to the very last item, loading what is missing on the way, and typing how a name begins leads to it.
- A running scan says how far it is, in percent. It goes by the last scan of the same place or, for a whole drive, by the space in use. The first scan of a folder has nothing to go by and shows only how much it has found.
- `byteforest suggest` lists what could go in a folder or on a drive: caches, build output, crash dumps, old installers and more, with sizes and paths, also as JSON. It only reads.
- `byteforest scan` and `byteforest suggest` say how far they are, in percent, while they read a whole drive.
- Drop a folder anywhere on the window to scan it. While it hovers, ByteForest says what will happen; files, several items and network folders are refused with a reason. (Windows does not let anything be dropped while ByteForest runs as administrator.)
- Cleanup shows how much of the drive is free now, and up to how much will be once the Recycle Bin / Trash is emptied. It counts the space on the disk: compressed files free less than their size, and files that are only in the cloud nothing. What shares its data with files elsewhere, such as hard links, may free less.
- After a move ByteForest says that the space is free once the Recycle Bin / Trash is emptied, and Cleanup has a button that opens it.
- Moving many items to the Recycle Bin / Trash shows how far it is and can be stopped between two items. The rest stays selected.
- Cleanup in the sidebar shows how many items are selected, and the bar below Largest files and Duplicates also says how large they are.
- A duplicate search goes on while you use another view. The status bar shows how far it is and leads back to it, and a notice says what it found. Filters and results are still there when you return, and the filters also after a new scan.

### Changed

- Updated Tauri to 2.13 (Rust crates and npm packages together).
- Overview, Scan history and Settings can be opened while the first scan runs. Its progress and **Cancel** are at the top of every view, the status bar says what is being scanned and what was found so far instead of "Ready", and a message tells when it is done.
- A location that cannot be scanned is named, with the reason and what helps: a restart as administrator, Full Disk Access on a Mac, or a look at whether it is still there. Such messages have a bar of their own at the top of the window and no longer lie across the buttons.
- When something else goes wrong, such as moving, showing or exporting an item, the reason stays in the same bar until it is dismissed. It used to go after six seconds.
- On a small screen the window opens wide enough for the names in the sidebar. It used to start with only icons there.
- In the narrow sidebar every drive has its letter beside the icon and **Choose folder…** an icon of its own, and a thin scroll bar tells when there is more below. The location that is shown no longer looks like a second open view.
- Duplicates has one button per group that says which copy stays and lets you choose another: the oldest, the newest, the one with the shortest path, or all of them. The copy that stays is marked **Kept**. The list has room for three times as many copies in a small window, shows where their paths differ and can be used with the arrow keys; of a large group it lists ten copies at first.
- A finished duplicate search has the answer for everything within it: another name, type, larger size or a folder shows its copies at once. Every change of a filter used to ask for a new search, which read the files from the disk again.
- Every drive on the Overview has a **Scan** button. Before, a click anywhere on its tile started a scan without a word. No tile stands alone beside an empty space.
- The inspector keeps what can be done with the selected item in sight, however low the window is: **Add to cleanup**, **Move to Recycle Bin…** and a menu with everything else at the bottom, name, size, path and share at the top. It also says how many files and folders a folder contains, lists its file types by size and does not go blank while the next item loads.
- Below the expanded map a bar shows the selected item with the same actions.
- The folder tree has more room: the switch above it is there only while two scans are compared, in one row with what changed and the button that ends the comparison. The note about a snapshot takes one line, too. Messages about what was done appear at the lower edge of the window, where they cover no buttons.
- However deep a folder is and however narrow the panel, its name has room in the folder tree. The other columns step back for it one after the other; while comparing, the change stays the longest. The arrows that open a folder are larger and so easier to hit, and so are the buttons that empty a field.
- A long path above the map no longer shrinks to unreadable stubs: it shows the scanned location, a menu with the folders in between, and the last two. The button that expands the map stands beside it, so the controls take one row less in a small window.
- The scanned location goes by its short name, such as `C: System` or `Downloads`, in the heading, above the map and in the folder tree. The full path is in the tooltip.
- The menu of a folder has **Export report…** as well.
- After moving the selected item to the Recycle Bin / Trash, its neighbour in the list is selected, so several items can be removed in a row from the keyboard. Moving something else leaves the selection as it is.
- The treemap also shows the sizes of folders, at the end of their name strips, and never cuts a size: it leaves it out where it does not fit. In the middle of the sunburst the scanned location has its short name. The hatching of items chosen for cleanup leaves their names readable.
- The box beside the pointer on the map tells everything at once and keeps its size. The path used to arrive a moment later and made it jump, and the edge of the map could cut it off. In the sunburst it leaves the middle in sight, and the small items that are drawn as one have a name.
- Turn the mouse wheel up over the map, or double-click a file, to come one folder closer to what is under the pointer. Only the narrow name strips of folders used to open them.
- On the treemap an arrow key goes on beside a folder where nothing is left in it. It used to stop there.
- On the map a folder keeps its color: it goes by the name, not by the place among the others, so it is the same in both maps, after something was removed and in the next scan. Files that lie in the open folder itself are gray instead of taking turns with the colors of the folders.
- Photos as cameras write them (ARW, CR3, DNG, ORF, RAF, RW2 and more) and HEIF, AVIF and JPEG XL pictures count as media, MXF, OGV and VOB files as video. All of them used to be "Other", which could be most of a folder of photos.
- Views, the map and the rows of lists and of the folder tree are there at once, and so is everything that the keyboard asks for. They used to fade in at every visit and at every press of an arrow key. A menu grows from where it was asked for, and menus and dialogs fade out instead of vanishing. Buttons give way a little when they are pressed. With **Reduce motion** they still fade, but nothing moves.
- An item opened from a list that is too small for the map is named in a corner of it, on the sunburst as well. The text used to lie across the tiles, hard to read. A folder with nothing but small or empty files no longer claims to be empty.
- F5 and Ctrl+R (⌘R) scan the shown location again; on Overview they read the drives again. They never interrupt a scan, a cleanup or a duplicate search.
- Largest files leaves more room for the list. Its filters take one row and the types of files, now with how much there is of each, another. **Files / Folders** switches between the two lists; the quick searches for caches and build folders are filters of the second one. They no longer include `.git`: such a folder holds the history of a project, not something to clean up.
- A type, a size or an age that is set in Largest files or Duplicates stands out from the other filters. It could hardly be told from them, least of all in the dark theme.
- The rows in Largest files are one press of Tab away and are walked through with the arrow keys. It used to take hundreds of presses to get past them. Filters, order and place in the list stay when you look at something else, and the filters also after a new scan.
- Quitting with the keyboard or closing the window while items are being moved has to be asked for twice. It used to break off the move without a word.
- The sidebar shows every view from the start. Those that need a scan are dimmed until the first one is there, so nothing moves when it finishes.
- Scan history opens before anything has been scanned, so an earlier scan can be looked at right after the start. It took the place of the list in the sidebar, which cut off its dates.
- Automatic snapshots are kept for every location on its own: the newest 10 of each, or as many as Settings say. The number used to hold for all locations together, so scanning one folder often deleted the history of the others.
- Clicking a location whose scan is on screen opens its map instead of scanning it again; the button next to the location rescans it. A click on the location that is being scanned leads to that scan and no longer starts it over.

### Fixed

- Drives that could not be read are no longer reported as "No drives found". The sidebar and the Overview say what went wrong and can try again. So does the map, which used to write the error across the picture of the folder before.
- With a contrast theme of Windows it can be seen again which view is open, what is chosen or selected, how full a drive is and how large a share, and the legends of the map keep their colors. All of that was drawn with backgrounds, which such a theme takes away.
- Bars that show how full a drive is, or how large a share, can be told from the background in the light theme as well.
- A long location in the top bar keeps its name. Its end used to be cut off, which left the beginning of a path that many share.
- Figures are no longer cut or torn apart: sizes and shares in the folder tree, the totals above the map and the memory on the Overview, also with larger text.
- Counts agree with what they count: "1 file", not "1 files". Duplicates speaks of groups of the same size instead of "candidate files", and the status bar no longer names the way a scan was read.
- The selected item stays in sight in a folder with many entries. What was loaded above it used to push it away. A folder that could not be read can be tried again.
- When two items are moved one right after the other, both leave the folder tree. The first one could stay there.
- With the trash confirmation turned off, pressing or holding Shift+Delete again no longer moves the parent folder: a held key does nothing, a second request waits for the first move to finish, and a folder is never selected in place of its last item.
- Cleanup moves exactly the items its confirmation lists. An item taken out of the list right before is no longer moved, and a change of the list closes an open confirmation.
- A new scan or a restart as administrator no longer breaks off a cleanup that is moving items. ByteForest asks to wait for its end or to stop it first, and so does everything that would change the list meanwhile.
- **Choose folder…** works on Windows, where it only showed an error. File dialogs belong to the window now: they stay in front of it, and there is never a second one.
- F5, Ctrl+R and the browser menu under the right mouse button no longer reload the window, which lost the result, the cleanup list and the progress of everything that ran. The menu remains where text can be edited or copied.
- Backspace goes up only while the map is open. In other views it moved the hidden map, and on the sunburst it went up two folders at once.
- **Changes** lists what shrank and what is gone, not only what grew, the biggest change first. After freeing space it used to say that nothing had changed. A click on something that is gone opens the folder it was in. `byteforest scan --diff` prints the same list.
- A comparison started in Scan history appears at the top of that screen. It used to be added below the list of scans, out of sight. On the map, **Changes** takes the whole column; in a small window not one row had room.
- The window no longer stands still while details of an item are looked up on a slow drive or during the end of a scan, nor while the sunburst of a folder with thousands of files of one type is drawn.
- The free space of the drives is up to date after a move to the Recycle Bin or Trash and when you come back to the window, for example after emptying the bin.
- Scan history marks the scan that is on the screen. It used to offer to compare it with itself, which found nothing.
- Scan history shows how large every scan was. The number beside a saved scan used to be the size of its file.
- The command line writes paths the way the system does. On macOS and Linux it joined them with `\`.
- After a cancelled or failed scan the previous result stays usable: its items can be moved, compared and checked for duplicates again, and a snapshot comparison stays open. Cancelling at the last moment no longer replaces the result after all, and the shown location is selected again.
- When a scan cannot start, for example because its folder is gone, the one that runs goes on under its own name. Its result used to appear, and to be kept, under the name of the other location.
- A double click on **Scan** or **Find duplicates** no longer cancels what its first click started: the two buttons turn into **Cancel** under the pointer.
- While a scan runs, the shown items can still be collected for cleanup. Moving them waits for the end of the scan, and the menu, the inspector and Cleanup say so.
- Scanning the shown location again keeps Largest files, Duplicates or Cleanup open, and a scan that finishes never leaves Settings.
- When more than 10,000 items are selected for cleanup, ByteForest says how many had no room. They used to be left out silently.
- The cleanup list survives a new scan of the same location: its items are found again by path, and ByteForest says how many are gone. Files listed as duplicates have to be compared again first.
- A duplicate search that a new scan interrupts ends right away and says why, instead of showing its progress forever.
- The shortcut for quitting works on keyboards without Latin letters, such as Russian, and while a text field has the focus.
- Shortcuts work while a checkbox has the focus. They do nothing under an open menu or dialog, and a held key counts once.
- After a change of view or a new scan the keyboard and screen readers go on from the heading of the view. The focus used to fall out of it.
- A settings file that cannot be read no longer counts as missing. Nothing is saved over it, and a scan does not start without knowing which folders to leave out.
- A damaged settings file is kept as `settings.json.bad`, and ByteForest says that it uses the defaults. No snapshot is deleted because of that. A power cut right after a change no longer damages the file.
- If the interface fails, the window says what happened and can be reloaded. It used to stay empty, on Windows without even a close button.
- Long names no longer push sizes and buttons out of the Cleanup view, and lists with thousands of items open quickly. A long path no longer pushes the values out of the inspector.
- The folder tree keeps its open folders and its place while you visit another view. Duplicates, Cleanup, Scan history, Overview and Settings used to close it, and so did moving an item whose folder was not open in it.
- After a list has shown an item in the folder tree, the arrow keys go on from there. The focus used to get lost.
- After the context menu has closed, or an item it was opened for has moved, the keyboard goes on from the same place.
- A menu near the bottom of the window opens above its button instead of on top of it, and a second click on the button closes it.
- In the Largest files of one folder, the search for folders lists what is inside it, not the folder itself.
- A scan without administrator rights shows what OneDrive and other cloud folders hold. They used to look empty.
- A scan of Windows without administrator rights counts compressed and sparse files with the space they take up on the disk, as one with these rights does. It used to count their full length.
- On Windows, Duplicates compares what is in OneDrive and other cloud folders as well. It used to pass over all of it without saying so.
- On macOS the point at the end of the Load chart is round. It was stretched along with the drawing.
- On macOS the lists for the size and age of files have the look of the other controls.
- The menu of an item on the map no longer closes by itself when the folder tree scrolls to that item.
- The tooltip of the map never shows behind an open menu.
- A swipe to the side on a trackpad no longer leads out of the open folder on the map.
- On macOS a scan of the whole disk (`/`) lists the files of its users once. They showed up again below `/System/Volumes/Data` and counted twice.
- Searches, name filters and excluded names find letters with marks, such as "й", "ё" or "é", also where a Mac stores the mark apart from the letter.
- A folder that its program makes again right after it was moved, as many do with their cache, no longer counts as not moved.
- Icons, the rings of the drives and the Load chart take the colors of a contrast theme. They kept those of the theme chosen in ByteForest and could hardly be seen when one of the two is light and the other dark.

### Security

- Right before a move to the Recycle Bin / Trash, ByteForest checks that the item is still what the scan saw: a file that became a folder or a link, or a scanned folder that now leads elsewhere, stays where it is.
- A duplicate that is selected for cleanup only moves while it is unchanged since it was compared and an identical copy is still in place, as a file of its own and not as another path to the same one.
- A copy that is selected for cleanup stays protected when a duplicate search with other filters follows: ByteForest still checks that another copy stays, and says when none would.
- Duplicates leaves out what is in the Recycle Bin / Trash, also with hidden and system files included. A copy that was deleted already could be the one that stays, while the last real one was moved.
- A file that shows up at two paths, for example because its folder is mounted twice, is no longer listed as a duplicate of itself.
- Cleanup says when a selection would leave no copy of a duplicate, also when the last one lies in a selected folder, and then always asks first, even with the confirmation turned off.
- The confirmation says when more goes than the sizes tell: a folder with something the scan left out or could not read, or files that are only in the cloud. It then always asks, even with the confirmation turned off, and the inspector explains it as well.
- The confirmation for several items names the largest ones with their paths.
- Invisible characters that turn a name around or hide how it ends, as in `photo[U+202E]gnp.exe`, are spelled out in the confirmation and the inspector.
- Names that Windows silently changes (ending in a dot or a space, or reserved for devices) are never used as a path, so a neighbour with a similar name cannot be removed, opened or compared by mistake.
- On Windows the parent folder is held in place while an item moves.
- A CSV report stays harmless when a spreadsheet splits it at semicolons, tabs or line breaks: no part of a file name can start a formula there either.
- **Protected places**: system folders, folders with installed programs, user profiles and the folders programs keep their data in can no longer be queued for cleanup or moved to the Recycle Bin / Trash. The menu and the inspector say why. What is inside those folders, except the operating system itself, can still go.
- Updated `serde_json` to 1.0.157 and, in dev tooling, `minimatch` to 11.0.21 to fix published advisories.
- Updated `cross-spawn` to 7.1.2 in dev tooling to fix a command injection on Windows when spawning batch files (GHSA-ghv9-86vm-4v8m).

## [0.6.0] - 2026-12-01

### Added

- The new Settings page puts appearance, scanning, snapshots, Overview, cleanup and app information in the sidebar. Preview theme, accent, background and disk map colors, adjust density and interface size (90–125%), and choose reduced motion. Set the duplicate finder's hidden-file default, the Overview refresh interval (1, 2 or 5 seconds), whether to pause it while hidden, and whether moving items to the trash requires confirmation. Preferences are saved in `settings.json`; existing theme and map color preferences migrate on first use.
- **Top apps on Overview**: processes sharing an executable (for example 24 `chrome.exe` helpers) are grouped into one row with a muted `×24` count, summed memory, and summed CPU. Click a group to see its processes (PID, CPU, memory), up to 10 with a quiet `+N more`. Every row now shows a CPU % column, and a **Memory / CPU** toggle ranks the list and bars by either metric; the choice is remembered.

### Changed

- Redesigned the desktop interface around the silver ByteForest logo. Graphite and Silver use locally bundled Geist fonts, monochrome controls, and a shared metals palette for disk maps and file types.
- The main window opens centered in the monitor work area and adapts down to 960 × 640. Settings now includes Quit ByteForest, also available with Ctrl+Q on Windows and Command+Q on macOS.
- Overview shows CPU and memory readouts, dashed drive-capacity rings, and a 60-second Load chart with a solid CPU trace and dashed memory trace. Drive arcs turn amber at 90% usage.

### Security

- **Trash symlink & junction containment**: verify on disk right before moving an item to the Recycle Bin / Trash that no parent folder between the scanned root and the target was replaced with a symbolic link or NTFS junction pointing elsewhere.
- **Hardened Tauri capabilities & CSP**: replace broad `core:default` permissions with the minimal event and window permissions used by the UI, and add `font-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-src 'none'`, and `frame-ancestors 'none'` to the Content Security Policy.
- **Safer atomic file writes & elevation arguments**: create uniquely named temporary files with `create_new` when saving settings, snapshots, and reports (avoiding predictable `.tmp` symlink races), enforce local-drive validation without control characters or `..` traversal before relaunching elevated, sanitize settings loaded from disk, and open snapshot files before checking size limits.
- **CSV export & snapshot parser hardening**: neutralize leading newlines and whitespace-prefixed formula triggers in CSV reports, and guard snapshot decompression limits against integer overflow.
- **Dependency & CI hardening**: override `minimatch` to `^11.0.1` to resolve GHSA-g3hv-75wg-m249 in dev tooling, pin all GitHub Actions to full commit SHAs with `persist-credentials: false`, and ignore `.env` and credential files in `.gitignore`.
- **Privacy CI guard**: add a `privacy` CI job on pull requests and pushes to `main` that enforces GitHub noreply commit emails on PRs, scans the PR/push commit range for secrets with a pinned, checksum-verified `gitleaks` binary, and runs `scripts/check-privacy.mjs` over tracked text files to block personal profile paths, non-noreply emails, and private-key headers.

## [0.5.0] - 2026-11-28

### Added

- **Duplicate Finder**: find exact duplicate files from the **Duplicates** view in the sidebar or **Find duplicates here** on any folder. Estimates candidate groups instantly from the in-memory scan tree, verifies matches in three steps (`size` → partial hash → full BLAKE3 on a bounded I/O thread pool) while skipping hardlinks, reparse points, and cloud placeholders, and supports an optional hidden/system file toggle, category/size/name filters, auto-select presets (*Keep oldest*, *Keep newest*, *Keep shortest path*) with an all-copies-queued warning, cached results that prune automatically after cleanup, and direct Cleanup queue integration. The CLI adds `byteforest dupes <target>` with `--min-size`, `--top`, `--exclude`, `--include-hidden`, and `--json`.
- **System Overview**: new **Overview** tab and default landing view before scanning, showing a unified single-card strip of ambient-glow radial rings for CPU, memory, and clickable drives (click any drive ring to start scanning immediately), side-by-side full-width smooth SVG area sparklines for CPU and memory usage (60-second ring buffer), and a Top Processes by Memory list with horizontal usage bars and right-aligned tabular memory readouts. Backed by a single reusable lazy `sysinfo` sampler in Rust and polled every 2 seconds only while the Overview tab is mounted and the window is visible (zero background CPU usage when inactive).
- **Full-width Largest files & native file icons**: dedicated **Largest files** sidebar destination with a full-width table, file category counts, size filters, slim cache/space-hog preset pills (`Cache folders`, `node_modules`, `target`, `.venv`, `.git`, `Disk images`, `Over 1 GB`), shared file-type icons across tree and search, and native Windows executable icons for visible rows.
- **Dedicated workspace destinations**: switch cleanly among **Overview**, **Disk map**, **Largest files**, **Duplicates**, **Scan history**, and **Cleanup** in the sidebar, with resizable tree-beside-map layout, cache folder discovery in Cleanup, and a centered native Settings modal.

### Changed

- **Obsidian-Graphite & Frosted-Silver visual redesign**: signature dark obsidian-graphite and light frosted-silver themes inspired by the ByteForest pine mark, featuring frosted platinum / deep graphite primary actions, calm steel-blue selection and focus accents (WCAG AA verified), restrained translucent glass on floating chrome, tooltips, menus, modals, segmented controls, and Inspector/Cleanup cards while keeping tables, tree, and disk maps 100% opaque.
- **Seamless sidebar chrome & uniform card geometry**: moved the frameless `18px` ByteForest pine mark into a full-height left sidebar header beside understated `13px` secondary-ink brand text and a subtle collapse chevron (`«`), simplified the right-pane top bar to just the `Overview` title on Overview (and scan path pill, timestamp, compact Rescan icon, and window controls on scan views), eliminated nested box-inside-box framing across **Overview**, **Largest files**, **Duplicates**, and **Cleanup** with uniform `12px`/`8px` radii and `8%` top specular highlights, kept cache preset and category strips on clean single-row scrollable bars, and refreshed `README.md` screenshots across views.
- **Window launch & motion polish**: centered the desktop window on launch constrained to the display work area, surfaced drive capacity and scan history clearly, and added subtle reduced-motion-aware transitions.

### Fixed

- **Performance & reliability**: isolated fast-changing Zustand store subscriptions to granular selectors across `Explorer`, `FileSearch`, `Sidebar`, and `NodeDetailsPanel`, removed synchronous `setState` during render, extracted duplicate filtering/state into `useDuplicates`, fixed a generation race in `onDupesDone`, paginated large duplicate result sets (`Show more` in batches of 50 groups), and hardened Tauri event listener cleanup against unmount/StrictMode races and stale events.
- **Windows shell & tree reveal reliability**: serialized Windows shell thumbnail reads on a single worker thread and ensured revealing an item refreshes its opened folder and restores tree focus cleanly.

## [0.4.0] - 2026-11-24

This release also contains everything planned for 0.3.0, which was never released separately.

### Added

- Discard Pile: queue files and folders from the folder tree, treemap, sunburst or inspector (right-click, the Delete key, or the inspector button; Shift+Delete still moves one item right away), review the item count and total size in the sidebar, and move everything to the Recycle Bin/Trash in one confirmed step. Items that cannot be moved stay queued and are listed with the reason, and the tree, treemap and totals update once without losing expanded folders. Queued items are marked in the tree and on the maps.
- Sunburst disk chart (Treemap | Sunburst switch in the top bar): rings of the focused folder with the same zoom, selection, tooltip, breadcrumbs, keyboard (arrows move between siblings, parent and largest child), context menu, Discard Pile markers and Folders / File types colors as the treemap; the centre shows the folder and goes up when clicked. Tiny items of a folder are merged into one "other" arc, and the chart shows up to six rings and 20,000 arcs.
- Snapshots and compare mode: save a scan as a compact snapshot file (Snapshots, Save snapshot…) and compare a later scan with it (Compare with snapshot…). The folder tree shows what grew, shrank or is new, a Changes view lists the biggest increases, and the file inspector reports what is gone. The CLI gets `byteforest scan <target> --save-snapshot <FILE>` and `--diff <FILE>`, with JSON output for `--diff`.
- Diff highlights on the map while comparing with a snapshot, in both the treemap and the sunburst: grown items get a solid outline, new items a dotted outline and a "New" label, shrunk items a dashed outline, with the size change (such as +4.8 GB) shown where it fits and a Grown / New / Shrunk key under the toolbar. The tooltip also reports the change.
- Automatic snapshots and instant reopen: every finished scan is saved in the background to the app's local data folder (`snapshots/auto`; the last 10 are kept by default, 0 to 50 in Settings, Off to disable) without delaying the result. Recent Scans in the sidebar lists the saved snapshots per location with their age and size; click one to open it instantly and read-only (a banner and a Snapshot badge say so, and moving to the Recycle Bin/Trash or the Discard Pile is disabled), compare it with the current scan, or delete it. Snapshots contain file and folder names and sizes and never leave your computer.
- Scan exclusions in Settings (Excluded from scans): names and wildcards such as `node_modules` or `*.tmp` match in any folder, and an absolute path such as `C:\Windows\WinSxS` matches only that folder. Excluded items are left out of the tree, the treemap and all totals from the next scan on, and the status bar shows how much was excluded. The CLI gets a repeatable `byteforest scan --exclude <PATTERN>`.
- CSV or JSON report of any folder (Export report… in the file inspector): Excel-friendly UTF-8 CSV with formula-injection protection, or JSON. The CLI gets `byteforest scan --export <FILE>` with `--export-depth` and `--export-rows`.
- One-click search presets (node_modules, target, .venv, .git, disk images, files over 1 GB) that find outermost build and cache folders or large files and show the total size reclaimable.
- File-type breakdown (categories and top extensions) for the selected folder, with click-through to a search limited to that folder, and a Folders / File types color mode for the treemap with a legend. The size of folders themselves ("Folder metadata") is shown so the total matches the folder size.
- Right-click context menu (also Shift+F10 or the Menu key) on the folder tree and treemap, with Open folder, Show in Explorer/Finder, Copy Path and Move to Recycle Bin/Trash after confirmation. The tree, treemap and totals update instantly without a rescan.
- Keyboard navigation of the treemap: arrow keys move the selection, Enter opens the selected folder, and Escape or Backspace goes up a level.
- Left sidebar with drives (with available space and disk usage shown before scanning), Desktop, Downloads and Documents, recent scans and a Discard Pile dock; it collapses to an icon rail.
- Graphite, Silver and System appearances, and the silver ByteForest mark across the desktop app.
- Hover feedback on primary buttons in both Graphite and Silver, respecting the reduced-motion setting.

### Changed

- Graphite (dark) is the default appearance on fresh installs. Silver (light) and System are available in Settings, and the title bar and logo follow the selected theme.
- Redesign the workspace: Treemap | Sunburst switch in the top bar, Lucide icons throughout, soft elevation instead of panel borders in Graphite and Silver, a title bar integrated with the workspace, an expandable disk map, and the map beside a right-hand file browser and file inspector that shows the selected item's share of the scan.
- Choose a scan location from a list with available space.
- Open (zoom into) a treemap folder with a double click. A single click selects it.
- Keep expanded folders and the selection when starting or stopping a snapshot comparison.
- Hide parent folders in the Changes list when a single file or folder inside accounts for their whole increase.
- Remove the "⚡" icon from the Fast scan (admin) label.
- Hide the "Always run as administrator" setting on macOS.
- Update all READMEs as a v0.4.0 showcase with screenshots, and credit Radix as a UX inspiration.

### Fixed

- Saving one setting no longer wipes the others: the settings popover now always sends the complete settings.

### Security

- Refuse oversized or highly compressed snapshot files before decoding them, so a crafted file cannot exhaust memory.

## [0.2.0] - 2026-11-23

- Search the entire scan by file name, extension, and minimum size in Largest Files. Select a result to jump to it in the tree and on the map.
- View the path, size, allocated size estimate, and modification date. Copy the path or reveal the selection in Explorer or Finder.
- macOS beta for Apple Silicon and Intel. Scan the home folder, local volumes, and folders chosen in the system picker. Downloads include a universal DMG.

## [0.1.1] - 2026-11-16

### Added

- "⚡ Fast scan (admin)" button: restarts ByteForest with administrator rights and resumes the scan of the selected drive automatically.
- "Always run as administrator" setting, stored in `%APPDATA%\ByteForest\settings.json`.
- Elevation hint bar after a slow standard-mode scan, with a one-click restart as administrator.
- `--scan <drive>` startup argument of the app: scans the given local drive (`X:`, `X:\` or `X:\path`) right after start. UNC and relative paths are ignored.
- Logo as the application icon and in the window.
- Brand theme (light and dark) in the logo palette, with automated WCAG AA contrast tests.
- Multilingual README (English, Russian, Kazakh, Chinese, Spanish, German, Japanese) with screenshots and a script that creates the demo data (`scripts/make-demo-data.ps1`).

### Changed

- Security and conduct reports go through GitHub (private vulnerability reporting) instead of email.
- The NSIS installer installs per machine (into Program Files), so "Always run as administrator" cannot be abused by replacing a user-writable executable.
- Fallback message when raw disk reads are blocked: "Raw disk reads are blocked (likely an anti-cheat driver); reading MFT records one by one".
- Tests use the `BF_TEST_TMP` variable instead of machine-specific temporary paths.

### Fixed

- Paths ending with a backslash are quoted correctly when restarting as administrator.
- Elevation bar layout, and scans of a folder no longer offer elevation.
- Dates use the English format in the interface.
- Scan durations under 0.1 s are shown as `<0.1 s`.

### Security

- The startup `--scan` argument accepts only local drive paths, so a crafted shortcut cannot start a scan of a network share.
- Settings are not read or written when `APPDATA` is unset (no fallback to the current folder).
- The elevation request uses `SEE_MASK_NOASYNC` and `SEE_MASK_FLAG_NO_UI`.

## [0.1.0] - 2026-11-11

### Added

- `bf-ntfs`: pure NTFS parser for the `NTFS_VOLUME_DATA_BUFFER` returned by `FSCTL_GET_NTFS_VOLUME_DATA`, FILE records with update-sequence fixups, `$STANDARD_INFORMATION`, `$FILE_NAME`, `$DATA` and data runs. Corrupted records are skipped instead of failing the scan. A file's size is the logical size of its unnamed `$DATA` stream; named streams (alternate data streams, `WofCompressedData`) count only toward the allocated size.
- `bf-scan`: `MftScanner` that reads the MFT in raw blocks and merges extension records into their base record through the base-record reference. When raw volume reads are blocked (for example by an anti-cheat driver) or fail during the scan, it reads the MFT record by record with `FSCTL_GET_NTFS_FILE_RECORD` instead and reports why. `WalkScanner` is a directory walker used without administrator rights, on non-NTFS volumes, or when the MFT scan fails.
- `bf-core`: tree model with size and file count aggregates, and treemap layout.
- `byteforest` command-line tool: `drives`, `scan <drive> --top N [--json]` and `bench <drive> --runs N`.
- Desktop app (Tauri 2, React): folder tree with size, share, file count and date; Canvas treemap with zoom and breadcrumbs; synchronized selection; status bar; light and dark theme following the system.
- Repository documentation, dual MIT OR Apache-2.0 licensing, issue and pull request templates, Dependabot configuration, `cargo-deny` policy and GitHub Actions CI.

### Known issues

- Memory use is about 400 bytes per entry; the goal for v1.0 is 120 bytes or less.
- Hard links are not de-duplicated by the directory walker.
- Builds are not code-signed, so Windows SmartScreen shows a warning.

[Unreleased]: https://github.com/ErnarIT12/ByteForest/compare/v0.6.0...HEAD
[0.6.0]: https://github.com/ErnarIT12/ByteForest/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/ErnarIT12/ByteForest/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/ErnarIT12/ByteForest/compare/v0.2.0...v0.4.0
[0.2.0]: https://github.com/ErnarIT12/ByteForest/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/ErnarIT12/ByteForest/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/ErnarIT12/ByteForest/releases/tag/v0.1.0
