//! The `drives`, `scan`, `dupes` and `bench` commands, and what `suggest` shares with them.

use std::fs::{File, OpenOptions};
use std::io::{BufReader, BufWriter, IsTerminal, Read, Write};
use std::path::{MAIN_SEPARATOR, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn create_unique_temp(path: &Path) -> std::io::Result<(PathBuf, File)> {
    let pid = std::process::id();
    for _ in 0..128 {
        let seq = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let mut tmp_name = path.as_os_str().to_owned();
        tmp_name.push(format!(".{pid}.{seq}.tmp"));
        let tmp = PathBuf::from(tmp_name);
        match OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Ok(file) => return Ok((tmp, file)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "could not allocate a unique temporary file",
    ))
}

use bf_core::{
    DiffStatus, DuplicateCandidates, DuplicateFilter, Excluded, ExclusionSet, NodeId, NodeView,
    ReportOptions, Snapshot, SnapshotDiff, SnapshotLimits, SortKey, Tree, diff,
    read_snapshot_with_limits, write_csv, write_snapshot,
};
use bf_scan::{
    CancelToken, DuplicateOutcome, HashOptions, HashPhase, HashProgress, Phase, ScanProgress,
    ScanRoot, ScanStats, VolumeSummary, find_duplicates, is_elevated, list_volumes, native_path_of,
    scan_auto,
};
use serde_json::json;

use crate::cli::Command;
use crate::format::{
    DupesGroupOutput, DupesSummary, dupes_groups_text, dupes_summary_line, hex_encode, human_size,
    signed_size, top_table, utc_minute,
};
use crate::mem::peak_working_set;
use crate::suggest::{SuggestArgs, suggest};
use crate::target::parse_target;

/// Runs a command; the error string is printed as `error: <message>` by `main`.
pub fn run(command: Command) -> Result<(), String> {
    match command {
        Command::Drives { json } => drives(json),
        Command::Scan {
            target,
            top,
            json,
            save_snapshot,
            diff,
            exclude,
            export,
            export_depth,
            export_rows,
        } => scan(&ScanArgs {
            target: &target,
            top: top.clamp(1, 1000),
            json,
            save_snapshot: save_snapshot.as_deref(),
            diff: diff.as_deref(),
            exclude: &exclude,
            export: export.as_deref(),
            export_depth,
            export_rows: usize::try_from(export_rows).unwrap_or(usize::MAX),
        }),
        Command::Dupes {
            target,
            min_size,
            top,
            exclude,
            include_hidden,
            json,
        } => dupes(&DupesArgs {
            target: &target,
            min_size,
            top: top.clamp(1, 1000),
            exclude: &exclude,
            include_hidden,
            json,
        }),
        Command::Suggest {
            target,
            min_size,
            top,
            exclude,
            json,
        } => suggest(&SuggestArgs {
            target: &target,
            min_size,
            top: top.clamp(1, 1000),
            exclude: &exclude,
            json,
        }),
        Command::Bench { target, runs, json } => bench(&target, runs, json),
    }
}

pub(crate) fn print_json(value: &serde_json::Value) -> Result<(), String> {
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    println!("{text}");
    Ok(())
}

fn drives(json: bool) -> Result<(), String> {
    let volumes = list_volumes();
    if json {
        return print_json(&serde_json::to_value(&volumes).map_err(|e| e.to_string())?);
    }
    print!("{}", drives_table(&volumes));
    Ok(())
}

fn drives_table(volumes: &[VolumeSummary]) -> String {
    let mut out = format!(
        "{:<6}  {:<20}  {:<8}  {:>10}  {:>10}\n",
        "DRIVE", "LABEL", "FS", "TOTAL", "FREE"
    );
    for v in volumes {
        out.push_str(&format!(
            "{:<6}  {:<20}  {:<8}  {:>10}  {:>10}\n",
            volume_target(v),
            v.label,
            v.fs,
            human_size(v.total),
            human_size(v.free)
        ));
    }
    out
}

fn volume_target(volume: &VolumeSummary) -> String {
    #[cfg(windows)]
    return format!("{}:", volume.letter);
    #[cfg(unix)]
    return volume.path.clone();
}

/// Scans once, drawing a one-line progress display on stderr when `show_progress` is set.
pub(crate) fn scan_once(root: &ScanRoot, show_progress: bool) -> Result<(Tree, ScanStats), String> {
    let progress = move |p: ScanProgress| {
        if show_progress {
            let mut err = std::io::stderr();
            let _ = write!(err, "\r{:60}", progress_line(&p));
            let _ = err.flush();
        }
    };
    let result = scan_auto(root, None, &progress, &CancelToken::new());
    if show_progress {
        eprint!("\r{:60}\r", "");
    }
    result.map_err(|e| e.to_string())
}

/// What a running scan has come to, such as `Walking 43%: 1200 files, 90 dirs, 3.1 GiB`.
fn progress_line(p: &ScanProgress) -> String {
    // Once everything has been read, the share says nothing about what is left to do.
    let share = match (p.phase, p.share) {
        (Phase::Reading | Phase::Walking, Some(share)) => format!(" {}%", (share * 100.0) as u8),
        _ => String::new(),
    };
    // The MFT is read before any file in it is known.
    let found = match (p.files, p.dirs) {
        (0, 0) => String::new(),
        (files, dirs) => format!("{files} files, {dirs} dirs, "),
    };
    format!("{:?}{share}: {found}{}", p.phase, human_size(p.bytes))
}

fn top_children(tree: &Tree, n: usize) -> Vec<NodeView> {
    tree.children(tree.root(), SortKey::SizeDesc, 0, n)
}

struct ScanArgs<'a> {
    target: &'a str,
    top: usize,
    json: bool,
    save_snapshot: Option<&'a Path>,
    diff: Option<&'a Path>,
    exclude: &'a [String],
    export: Option<&'a Path>,
    export_depth: u8,
    export_rows: usize,
}

/// Report file formats chosen by the file extension.
#[derive(Clone, Copy, PartialEq, Eq)]
enum ExportFormat {
    Csv,
    Json,
}

fn export_format(path: &Path) -> ExportFormat {
    let is_json = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("json"));
    if is_json {
        ExportFormat::Json
    } else {
        ExportFormat::Csv
    }
}

/// The scan root as a path string, for turning absolute exclusion paths into relative ones.
fn root_path(root: &ScanRoot) -> String {
    match root {
        #[cfg(windows)]
        ScanRoot::Volume(letter) => format!("{letter}:"),
        ScanRoot::Folder(path) => path.to_string_lossy().into_owned(),
    }
}

/// Cuts the excluded names and paths out of the tree and takes them out of the stats too.
pub(crate) fn apply_exclusions(
    tree: &mut Tree,
    stats: &mut ScanStats,
    root: &ScanRoot,
    patterns: &[String],
) -> Excluded {
    let set = ExclusionSet::from_patterns(patterns, &root_path(root), case_insensitive_names());
    let excluded = tree.apply_exclusions(&set, case_insensitive_names());
    stats.files = stats.files.saturating_sub(excluded.files);
    stats.dirs = stats.dirs.saturating_sub(excluded.dirs);
    stats.bytes = stats.bytes.saturating_sub(excluded.bytes);
    excluded
}

/// Writes the report to a unique sibling temp file (`create_new`) and renames it over `path`.
fn export_report_file(
    tree: &Tree,
    path: &Path,
    format: ExportFormat,
    opts: ReportOptions,
) -> Result<bf_core::Report, String> {
    let report = tree
        .report(tree.root(), opts)
        .ok_or_else(|| "nothing to export".to_string())?;
    let (tmp, file) = create_unique_temp(path)
        .map_err(|e| format!("cannot write report {}: {e}", path.display()))?;
    let write = || -> Result<(), String> {
        let mut w = BufWriter::new(file);
        match format {
            ExportFormat::Csv => write_csv(&report, ',', &mut w).map_err(|e| e.to_string())?,
            ExportFormat::Json => {
                serde_json::to_writer(&mut w, &report).map_err(|e| e.to_string())?;
                w.write_all(b"\n").map_err(|e| e.to_string())?;
            }
        }
        w.flush().map_err(|e| e.to_string())?;
        drop(w);
        std::fs::rename(&tmp, path).map_err(|e| e.to_string())
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("cannot write report {}: {e}", path.display())
    })?;
    Ok(report)
}

/// Whether file names compare case-insensitively on this platform's usual file systems.
fn case_insensitive_names() -> bool {
    cfg!(windows) || cfg!(target_os = "macos")
}

/// Largest snapshot file `load_snapshot` reads.
const MAX_SNAPSHOT_FILE: u64 = 4 * 1024 * 1024 * 1024;

fn load_snapshot(path: &Path) -> Result<Snapshot, String> {
    let file =
        File::open(path).map_err(|e| format!("cannot open snapshot {}: {e}", path.display()))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("cannot open snapshot {}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!(
            "cannot open snapshot {}: not a regular file",
            path.display()
        ));
    }
    let len = meta.len();
    if len > MAX_SNAPSHOT_FILE {
        return Err(format!(
            "cannot open snapshot {}: file is too large",
            path.display()
        ));
    }
    let limits = SnapshotLimits::for_compressed_len(len);
    read_snapshot_with_limits(BufReader::new(file.take(len.saturating_add(1))), limits)
        .map_err(|e| format!("cannot read snapshot {}: {e}", path.display()))
}

/// Writes to a unique sibling temp file (`create_new`) and renames it over `path`, so a
/// failure never leaves a partial file and a pre-existing `.tmp` link cannot be followed.
fn save_snapshot_file(tree: &Tree, label: &str, path: &Path) -> Result<(), String> {
    let created = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX));
    let (tmp, file) = create_unique_temp(path)
        .map_err(|e| format!("cannot save snapshot {}: {e}", path.display()))?;
    let write = || -> Result<(), String> {
        let mut w = BufWriter::new(file);
        write_snapshot(tree, label, created, &mut w).map_err(|e| e.to_string())?;
        w.flush().map_err(|e| e.to_string())?;
        drop(w);
        std::fs::rename(&tmp, path).map_err(|e| e.to_string())
    };
    write().map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("cannot save snapshot {}: {e}", path.display())
    })
}

fn status_name(status: DiffStatus) -> &'static str {
    match status {
        DiffStatus::Added => "added",
        DiffStatus::Grown => "grown",
        DiffStatus::Shrunk => "shrunk",
        DiffStatus::Unchanged => "unchanged",
        DiffStatus::Removed => "removed",
    }
}

fn diff_json(snap: &Snapshot, d: &SnapshotDiff, tree: &Tree, limit: usize) -> serde_json::Value {
    let summary = d.summary();
    let changes: Vec<_> = d
        .top_changes(tree, limit)
        .into_iter()
        .map(|change| {
            json!({
                "path": change.path(&snap.tree, tree, MAIN_SEPARATOR),
                "status": status_name(change.entry.status),
                "base": change.entry.base,
                "current": change.entry.current,
                "delta": change.entry.delta,
            })
        })
        .collect();
    json!({
        "base_label": snap.label,
        "base_created_unix_ms": snap.created_unix_ms,
        "total_delta": summary.total_delta,
        "added": { "bytes": summary.added.bytes, "count": summary.added.count },
        "removed": { "bytes": summary.removed.bytes, "count": summary.removed.count },
        "changes": changes,
    })
}

fn diff_text(snap: &Snapshot, d: &SnapshotDiff, tree: &Tree, limit: usize) -> String {
    let summary = d.summary();
    let mut out = format!(
        "changes since snapshot of {} ({} UTC): net {}, {} new ({}), {} gone ({})
",
        snap.label,
        utc_minute(snap.created_unix_ms),
        signed_size(summary.total_delta),
        summary.added.count,
        human_size(summary.added.bytes),
        summary.removed.count,
        human_size(summary.removed.bytes),
    );
    out.push_str(&format!(
        "{:>10}  {:>10}  PATH
",
        "CHANGE", "NOW"
    ));
    for change in d.top_changes(tree, limit) {
        let entry = change.entry;
        let (delta, now) = match entry.status {
            DiffStatus::Added => ("new".to_string(), human_size(entry.current)),
            DiffStatus::Removed => (signed_size(entry.delta), "gone".to_string()),
            _ => (signed_size(entry.delta), human_size(entry.current)),
        };
        let path = change.path(&snap.tree, tree, MAIN_SEPARATOR);
        out.push_str(&format!("{delta:>10}  {now:>10}  {path}\n"));
    }
    out
}

fn scan(args: &ScanArgs) -> Result<(), String> {
    let root = parse_target(args.target)?;
    // Load the baseline first so a bad file fails before a long scan.
    let baseline = args.diff.map(load_snapshot).transpose()?;
    let show_progress = !args.json && std::io::stderr().is_terminal();
    let (mut tree, mut stats) = scan_once(&root, show_progress)?;
    let excluded = (!args.exclude.is_empty())
        .then(|| apply_exclusions(&mut tree, &mut stats, &root, args.exclude));
    let rows = top_children(&tree, args.top);
    let diffed = baseline
        .as_ref()
        .map(|snap| (snap, diff(&snap.tree, &tree, case_insensitive_names())));

    if args.json {
        let mut value = json!({ "stats": stats, "top": rows });
        if let Some(ex) = &excluded {
            value["stats"]["excluded"] = json!({ "items": ex.items, "bytes": ex.bytes });
        }
        if let Some((snap, d)) = &diffed {
            value["diff"] = diff_json(snap, d, &tree, args.top);
        }
        print_json(&value)?;
    } else {
        print!("{}", scan_header(&stats));
        if let Some(ex) = excluded.filter(|ex| ex.items > 0) {
            println!("excluded: {} items, {}", ex.items, human_size(ex.bytes));
        }
        println!();
        print!("{}", top_table(&rows, stats.bytes));
        if let Some((snap, d)) = &diffed {
            println!();
            print!("{}", diff_text(snap, d, &tree, args.top));
        }
    }
    if let Some(path) = args.save_snapshot {
        save_snapshot_file(&tree, args.target, path)?;
        if !args.json {
            println!("snapshot saved to {}", path.display());
        }
    }
    if let Some(path) = args.export {
        let opts = ReportOptions {
            max_depth: args.export_depth,
            max_rows: args.export_rows,
            path_separator: MAIN_SEPARATOR,
        };
        let report = export_report_file(&tree, path, export_format(path), opts)?;
        if !args.json {
            let note = if report.truncated {
                " (truncated, raise --export-rows)"
            } else {
                ""
            };
            println!(
                "report with {} rows saved to {}{note}",
                report.rows.len(),
                path.display()
            );
        }
    }
    Ok(())
}

pub(crate) fn scan_header(stats: &ScanStats) -> String {
    let mut out = format!(
        "method: {:?}  files: {}  dirs: {}  size: {}  elapsed: {:.2} s  skipped_records: {}  errors: {}\n",
        stats.method,
        stats.files,
        stats.dirs,
        human_size(stats.bytes),
        Duration::from_millis(stats.elapsed_ms).as_secs_f64(),
        stats.skipped_records,
        stats.errors
    );
    if let Some(reason) = &stats.fallback_reason {
        out.push_str(&format!("note: {reason}\n"));
    }
    out
}

struct DupesArgs<'a> {
    target: &'a str,
    min_size: u64,
    top: usize,
    exclude: &'a [String],
    include_hidden: bool,
    json: bool,
}

fn hash_candidates(
    tree: &Tree,
    candidates: &DuplicateCandidates,
    show_progress: bool,
) -> Result<DuplicateOutcome, String> {
    let progress = move |p: HashProgress| {
        if show_progress {
            let phase = match p.phase {
                HashPhase::Partial => "partial hash",
                HashPhase::Full => "full hash",
            };
            let mut err = std::io::stderr();
            let _ = write!(
                err,
                "\r{phase}: {}/{} files, {}/{}   ",
                p.files_done,
                p.files_total,
                human_size(p.bytes_done),
                human_size(p.bytes_total),
            );
            let _ = err.flush();
        }
    };
    let result = find_duplicates(
        candidates,
        &|id| native_path_of(tree, id),
        &HashOptions::default(),
        &progress,
        &CancelToken::new(),
    );
    if show_progress {
        eprint!("\r{:72}\r", "");
    }
    result.map_err(|e| e.to_string())
}

pub(crate) fn display_path(tree: &Tree, id: NodeId) -> String {
    native_path_of(tree, id)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| tree.path_of(id, MAIN_SEPARATOR))
}

fn dupes(args: &DupesArgs) -> Result<(), String> {
    let root = parse_target(args.target)?;
    let show_progress = !args.json && std::io::stderr().is_terminal();
    let (mut tree, mut stats) = scan_once(&root, show_progress)?;
    let excluded = (!args.exclude.is_empty())
        .then(|| apply_exclusions(&mut tree, &mut stats, &root, args.exclude));

    let filter = DuplicateFilter {
        min_size: args.min_size,
        include_hidden: args.include_hidden,
        ..Default::default()
    };
    let candidates = tree.duplicate_candidates(&filter);
    let outcome = hash_candidates(&tree, &candidates, show_progress)?;

    let summary = DupesSummary {
        groups: outcome.groups.len() as u64,
        files: outcome.groups.iter().map(|g| g.ids.len() as u64).sum(),
        reclaimable_bytes: outcome
            .groups
            .iter()
            .fold(0u64, |acc, g| acc.saturating_add(g.reclaimable())),
        skipped: outcome.skipped,
        bytes_read: outcome.bytes_read,
        min_size: args.min_size,
        candidates_files: candidates.files,
        candidates_bytes: candidates.bytes,
    };

    let shown: Vec<DupesGroupOutput> = outcome
        .groups
        .iter()
        .take(args.top)
        .map(|g| DupesGroupOutput {
            size: g.size,
            reclaimable: g.reclaimable(),
            hash: hex_encode(&g.hash),
            files: g.ids.iter().map(|&id| display_path(&tree, id)).collect(),
        })
        .collect();

    if args.json {
        let groups_json: Vec<_> = shown
            .iter()
            .map(|g| {
                json!({
                    "size": g.size,
                    "reclaimable": g.reclaimable,
                    "hash": g.hash,
                    "files": g.files,
                })
            })
            .collect();
        let mut value = json!({
            "stats": stats,
            "summary": {
                "groups": summary.groups,
                "files": summary.files,
                "reclaimable_bytes": summary.reclaimable_bytes,
                "skipped": summary.skipped,
                "bytes_read": summary.bytes_read,
                "min_size": summary.min_size,
                "candidates_files": summary.candidates_files,
                "candidates_bytes": summary.candidates_bytes,
            },
            "groups": groups_json,
        });
        if let Some(ex) = &excluded {
            value["stats"]["excluded"] = json!({ "items": ex.items, "bytes": ex.bytes });
        }
        return print_json(&value);
    }

    print!("{}", scan_header(&stats));
    if let Some(ex) = excluded.filter(|ex| ex.items > 0) {
        println!("excluded: {} items, {}", ex.items, human_size(ex.bytes));
    }
    print!("{}", dupes_summary_line(&summary));
    println!();
    print!("{}", dupes_groups_text(&shown, &summary));
    Ok(())
}

/// Median of a non-empty list (mean of the two middle values for an even count).
fn median(values: &[u64]) -> u64 {
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[mid]
    } else {
        (sorted[mid - 1] + sorted[mid]) / 2
    }
}

fn bench(target: &str, runs: u32, json: bool) -> Result<(), String> {
    let root = parse_target(target)?;
    let mut results: Vec<ScanStats> = Vec::new();
    let mut nodes = 0usize;
    for _ in 0..runs {
        let (tree, stats) = scan_once(&root, false)?;
        nodes = tree.len();
        results.push(stats);
        // `tree` drops here, so each run starts from a freed tree; peak memory is the max.
    }
    let elapsed: Vec<u64> = results.iter().map(|s| s.elapsed_ms).collect();
    let median_ms = median(&elapsed);
    let peak = peak_working_set().unwrap_or(0);
    let bytes_per_node = if nodes == 0 {
        0.0
    } else {
        peak as f64 / nodes as f64
    };
    let elevated = is_elevated();

    if json {
        let runs_json: Vec<_> = results
            .iter()
            .map(|s| json!({ "elapsed_ms": s.elapsed_ms, "method": s.method }))
            .collect();
        return print_json(&json!({
            "target": target,
            "elevated": elevated,
            "runs": runs_json,
            "median_ms": median_ms,
            "nodes": nodes,
            "peak_working_set": peak,
            "bytes_per_node": bytes_per_node,
        }));
    }

    println!(
        "target: {target}  (elevated: {})",
        if elevated { "yes" } else { "no" }
    );
    for (i, s) in results.iter().enumerate() {
        println!("run {}: {} ms  ({:?})", i + 1, s.elapsed_ms, s.method);
    }
    if let Some(reason) = results.first().and_then(|s| s.fallback_reason.as_ref()) {
        println!("note: {reason}");
    }
    println!("median: {median_ms} ms");
    println!("nodes: {nodes}");
    println!("peak working set: {}", human_size(peak));
    println!("bytes per node: {bytes_per_node:.1}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn median_odd_and_even() {
        assert_eq!(median(&[5, 1, 3]), 3);
        assert_eq!(median(&[4, 2]), 3);
        assert_eq!(median(&[7]), 7);
    }

    #[test]
    fn progress_shows_the_share_of_what_is_still_being_read() {
        let mut now = ScanProgress {
            bytes: 3 << 20,
            share: Some(0.439),
            ..ScanProgress::default()
        };
        assert_eq!(progress_line(&now), "Reading 43%: 3.0 MB");
        (now.phase, now.files, now.dirs) = (Phase::Walking, 12, 0);
        assert_eq!(progress_line(&now), "Walking 43%: 12 files, 0 dirs, 3.0 MB");
        now.share = None;
        assert_eq!(progress_line(&now), "Walking: 12 files, 0 dirs, 3.0 MB");
        (now.phase, now.share) = (Phase::Building, Some(1.0));
        assert_eq!(progress_line(&now), "Building: 12 files, 0 dirs, 3.0 MB");
        now.phase = Phase::Parsing;
        assert_eq!(progress_line(&now), "Parsing: 12 files, 0 dirs, 3.0 MB");
    }
}
