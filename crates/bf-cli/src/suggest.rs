//! The `suggest` command: what could be cleaned up. It only reads.

use std::io::IsTerminal;
use std::time::{SystemTime, UNIX_EPOCH};

use bf_core::{CleanupLevel, CleanupRule, NodeFlags, SuggestOptions, SuggestionGroup, Tree};
use serde_json::json;

use crate::commands::{apply_exclusions, display_path, print_json, scan_header, scan_once};
use crate::format::human_size;
use crate::target::parse_target;

const LEVELS: [CleanupLevel; 3] = [
    CleanupLevel::Safe,
    CleanupLevel::Review,
    CleanupLevel::Manual,
];

pub struct SuggestArgs<'a> {
    pub target: &'a str,
    pub min_size: u64,
    pub top: usize,
    pub exclude: &'a [String],
    pub json: bool,
}

pub fn suggest(args: &SuggestArgs) -> Result<(), String> {
    let root = parse_target(args.target)?;
    let show_progress = !args.json && std::io::stderr().is_terminal();
    let (mut tree, mut stats) = scan_once(&root, show_progress)?;
    let read_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX));
    let excluded = (!args.exclude.is_empty())
        .then(|| apply_exclusions(&mut tree, &mut stats, &root, args.exclude));
    let groups = tree.cleanup_suggestions(&SuggestOptions::at_unix_ms(read_at, args.min_size));

    if args.json {
        let mut value = json!({
            "stats": stats,
            "summary": {
                "safe": bytes_of(CleanupLevel::Safe, &groups),
                "review": bytes_of(CleanupLevel::Review, &groups),
                "manual": bytes_of(CleanupLevel::Manual, &groups),
                "min_size": args.min_size,
            },
            "groups": groups.iter().map(|g| group_json(&tree, g, args.top)).collect::<Vec<_>>(),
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
    println!();
    print!("{}", suggestions_text(&tree, &groups, args.top));
    Ok(())
}

fn bytes_of(level: CleanupLevel, groups: &[SuggestionGroup]) -> u64 {
    groups
        .iter()
        .filter(|group| group.rule.level() == level)
        .fold(0, |sum, group| sum.saturating_add(group.bytes))
}

fn group_json(tree: &Tree, group: &SuggestionGroup, top: usize) -> serde_json::Value {
    let items: Vec<_> = group
        .items
        .iter()
        .take(top)
        .map(|item| {
            json!({
                "path": display_path(tree, item.id),
                "bytes": item.bytes,
                "is_dir": tree.flags(item.id).contains(NodeFlags::DIR),
                "newest": item.newest,
            })
        })
        .collect();
    json!({
        "rule": group.rule,
        "level": group.rule.level(),
        "bytes": group.bytes,
        "count": group.items.len(),
        "items": items,
    })
}

/// The groups by level, each with its `top` largest items.
fn suggestions_text(tree: &Tree, groups: &[SuggestionGroup], top: usize) -> String {
    if groups.is_empty() {
        return "Nothing to suggest here.\n".to_owned();
    }
    let mut out = String::new();
    for level in LEVELS {
        let here = || groups.iter().filter(|group| group.rule.level() == level);
        if here().next().is_none() {
            continue;
        }
        let size = human_size(bytes_of(level, groups));
        out.push_str(&format!("{} {size}\n", heading(level)));
        for group in here() {
            out.push_str(&format!(
                "  {} ({}): {}\n",
                title(group.rule),
                group.items.len(),
                human_size(group.bytes)
            ));
            if let Some(hint) = how_to_free(group.rule) {
                out.push_str(&format!("    {hint}\n"));
            }
            for item in group.items.iter().take(top) {
                let path = display_path(tree, item.id);
                out.push_str(&format!("{:>14}  {path}\n", human_size(item.bytes)));
            }
            let hidden = group.items.len().saturating_sub(top);
            if hidden > 0 {
                out.push_str(&format!("{:>14}  {hidden} more, see --top\n", ""));
            }
        }
        out.push('\n');
    }
    out.push_str("Nothing was changed: this command only reads.\n");
    out
}

fn heading(level: CleanupLevel) -> &'static str {
    match level {
        CleanupLevel::Safe => "Safe, programs create it again:",
        CleanupLevel::Review => "Review, getting it back takes a download or an installation:",
        CleanupLevel::Manual => "Manual, only the system or the program itself can free it:",
    }
}

fn title(rule: CleanupRule) -> &'static str {
    match rule {
        CleanupRule::TempFiles => "Temporary files",
        CleanupRule::BrowserCache => "Browser caches",
        CleanupRule::AppCache => "App caches",
        CleanupRule::PackageCache => "Package caches",
        CleanupRule::BuildOutput => "Build output",
        CleanupRule::CrashDumps => "Crash dumps",
        CleanupRule::PartialDownloads => "Unfinished downloads",
        CleanupRule::Dependencies => "Installed dependencies",
        CleanupRule::GameEngineCache => "Game engine caches",
        CleanupRule::AiModels => "AI models",
        CleanupRule::OldInstallers => "Old installers",
        CleanupRule::PreviousWindows => "Previous Windows",
        CleanupRule::Hibernation => "Hibernation file",
        CleanupRule::RecycleBin => "Recycle Bin and Trash",
        CleanupRule::UpdateDownloads => "Windows update files",
        CleanupRule::VirtualDisks => "Virtual disks",
        CleanupRule::DeviceBackups => "Device backups",
    }
}

/// What frees the space of a rule whose items are not to be deleted by hand.
fn how_to_free(rule: CleanupRule) -> Option<&'static str> {
    match rule {
        CleanupRule::PreviousWindows | CleanupRule::UpdateDownloads => {
            Some("Settings > System > Storage > Temporary files")
        }
        CleanupRule::Hibernation if cfg!(windows) => {
            Some("`powercfg /hibernate off` as administrator, if you do not use hibernation")
        }
        CleanupRule::Hibernation => Some("The system needs it to sleep and manages it itself"),
        CleanupRule::RecycleBin => Some("Empty it once you are sure"),
        CleanupRule::VirtualDisks => {
            Some("Clean up inside, for example with `docker system prune`, then compact the disk")
        }
        CleanupRule::DeviceBackups => Some("Finder, iTunes or Apple Devices, under backups"),
        _ => None,
    }
}
