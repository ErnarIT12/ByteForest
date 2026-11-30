//! Lightweight on-demand system resource overview (CPU, memory, top processes).
//!
//! Keeps a single reusable [`sysinfo::System`] in app state and only refreshes when the
//! front end explicitly invokes `get_system_overview` (zero background polling/CPU usage).

use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use sysinfo::{CpuRefreshKind, MemoryRefreshKind, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::State;

use crate::state::AppState;

/// Maximum number of application groups returned by [`get_system_overview`].
const TOP_PROCESS_LIMIT: usize = 8;

/// Maximum number of member processes sent per application group.
const GROUP_MEMBER_LIMIT: usize = 10;

/// Metric used to rank processes and application groups.
#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProcessSort {
    #[default]
    Memory,
    Cpu,
}

/// One running process summarized for the Overview screen.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ProcessInfo {
    pub name: String,
    pub pid: u32,
    pub memory_bytes: u64,
    pub cpu_pct: f32,
}

/// Processes sharing one executable name, collapsed into a single application row.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ProcessGroup {
    /// Stable identity: normalized (trimmed, lowercase) executable name.
    pub key: String,
    /// Display name without a trailing `.exe`.
    pub name: String,
    /// Total number of processes in the group (members may be capped below this).
    pub member_count: usize,
    pub memory_bytes: u64,
    pub cpu_pct: f32,
    /// Top members by the active metric, capped at [`GROUP_MEMBER_LIMIT`].
    pub members: Vec<ProcessInfo>,
}

/// Snapshot of current CPU, memory, and top application groups.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct SystemOverview {
    pub cpu_usage_pct: f32,
    pub cpu_brand: String,
    pub cpu_cores: usize,
    pub mem_used_bytes: u64,
    pub mem_total_bytes: u64,
    pub top_groups: Vec<ProcessGroup>,
}

/// Reusable `sysinfo::System` wrapper that avoids reallocating OS handles on every poll.
#[derive(Default)]
pub struct SystemOverviewSampler {
    sys: Option<System>,
    cpu_metadata_loaded: bool,
}

impl SystemOverviewSampler {
    /// Refreshes CPU, RAM, and process memory/CPU usage on demand and returns a summary.
    pub fn sample(&mut self, sort: ProcessSort) -> Result<SystemOverview, String> {
        let sys = match self.sys.as_mut() {
            Some(existing) => existing,
            None => {
                let created = System::new()
                    .map_err(|e| format!("failed to initialize system monitor: {e}"))?;
                self.sys.insert(created)
            }
        };

        if !self.cpu_metadata_loaded {
            sys.refresh_cpu_all();
            self.cpu_metadata_loaded = true;
        } else {
            sys.refresh_cpu_specifics(CpuRefreshKind::nothing().with_usage());
        }
        sys.refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram());
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_memory().with_cpu(),
        );

        let cpus = sys.cpus();
        let cpu_cores = cpus.len();
        let cpu_brand = cpus
            .first()
            .map(|c| normalize_brand(c.brand()))
            .unwrap_or_default();
        let cpu_usage_pct = sanitize_pct(sys.global_cpu_usage());

        let mem_total_bytes = sys.total_memory();
        let mem_used_bytes = sys.used_memory().min(mem_total_bytes);

        let raw_processes: Vec<(String, ProcessInfo)> = sys
            .processes()
            .iter()
            .map(|(pid, proc_info)| {
                let pid_u32 = pid.as_u32();
                let raw_name = proc_info.name().to_string_lossy();
                (
                    group_key(&raw_name, pid_u32),
                    ProcessInfo {
                        name: format_process_name(&raw_name, pid_u32),
                        pid: pid_u32,
                        memory_bytes: proc_info.memory(),
                        cpu_pct: normalize_process_cpu(proc_info.cpu_usage(), cpu_cores),
                    },
                )
            })
            .collect();

        Ok(SystemOverview {
            cpu_usage_pct,
            cpu_brand,
            cpu_cores,
            mem_used_bytes,
            mem_total_bytes,
            top_groups: select_top_groups(raw_processes, sort, TOP_PROCESS_LIMIT),
        })
    }
}

/// Collapses repeated whitespace in CPU brand strings reported by firmware/OS APIs.
fn normalize_brand(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Ensures every process row has a clean, non-empty display name.
fn format_process_name(raw: &str, pid: u32) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        format!("pid {pid}")
    } else {
        trimmed.to_string()
    }
}

/// Clamps an arbitrary percentage into `[0.0, 100.0]` rounded to one decimal place.
fn sanitize_pct(raw: f32) -> f32 {
    if !raw.is_finite() {
        return 0.0;
    }
    (raw.clamp(0.0, 100.0) * 10.0).round() / 10.0
}

/// Normalizes multi-core per-process CPU usage onto `[0.0, 100.0]` of total CPU capacity.
fn normalize_process_cpu(raw_cpu: f32, cpu_cores: usize) -> f32 {
    if !raw_cpu.is_finite() {
        return 0.0;
    }
    let divisor = cpu_cores.max(1) as f32;
    sanitize_pct(raw_cpu / divisor)
}

/// Normalized grouping key: trimmed lowercase executable name; unnamed processes stay unique.
fn group_key(raw: &str, pid: u32) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        format!("#pid:{pid}")
    } else {
        trimmed.to_lowercase()
    }
}

/// Display name without a trailing `.exe` (case-insensitive); never returns an empty string.
fn display_name(name: &str) -> String {
    let len = name.len();
    if len > 4 && name.is_char_boundary(len - 4) && name[len - 4..].eq_ignore_ascii_case(".exe") {
        name[..len - 4].trim_end().to_string()
    } else {
        name.to_string()
    }
}

/// Orders by the active metric desc, then the other metric desc.
fn cmp_metrics(sort: ProcessSort, a: (u64, f32), b: (u64, f32)) -> Ordering {
    let by_mem = b.0.cmp(&a.0);
    let by_cpu = b.1.total_cmp(&a.1);
    match sort {
        ProcessSort::Memory => by_mem.then(by_cpu),
        ProcessSort::Cpu => by_cpu.then(by_mem),
    }
}

fn cmp_processes(sort: ProcessSort, a: &ProcessInfo, b: &ProcessInfo) -> Ordering {
    cmp_metrics(
        sort,
        (a.memory_bytes, a.cpu_pct),
        (b.memory_bytes, b.cpu_pct),
    )
    .then_with(|| a.name.cmp(&b.name))
    .then_with(|| a.pid.cmp(&b.pid))
}

/// Groups processes by key, ranks groups by `sort` (ties: name asc, key asc), keeps `limit` groups.
fn select_top_groups(
    items: Vec<(String, ProcessInfo)>,
    sort: ProcessSort,
    limit: usize,
) -> Vec<ProcessGroup> {
    let mut by_key: HashMap<String, Vec<ProcessInfo>> = HashMap::new();
    for (key, info) in items {
        by_key.entry(key).or_default().push(info);
    }

    let mut groups: Vec<ProcessGroup> = by_key
        .into_iter()
        .map(|(key, mut members)| {
            members.sort_by(|a, b| cmp_processes(sort, a, b));
            let memory_bytes = members
                .iter()
                .fold(0u64, |acc, m| acc.saturating_add(m.memory_bytes));
            let cpu_pct = sanitize_pct(
                members
                    .iter()
                    .map(|m| m.cpu_pct)
                    .filter(|c| c.is_finite())
                    .sum(),
            );
            let member_count = members.len();
            let name = display_name(&members[0].name);
            members.truncate(GROUP_MEMBER_LIMIT);
            ProcessGroup {
                key,
                name,
                member_count,
                memory_bytes,
                cpu_pct,
                members,
            }
        })
        .collect();

    groups.sort_by(|a, b| {
        cmp_metrics(
            sort,
            (a.memory_bytes, a.cpu_pct),
            (b.memory_bytes, b.cpu_pct),
        )
        .then_with(|| a.name.cmp(&b.name))
        .then_with(|| a.key.cmp(&b.key))
    });
    groups.truncate(limit);
    groups
}

/// Samples current CPU, memory, and top application groups on a blocking worker thread.
#[tauri::command]
pub async fn get_system_overview(
    state: State<'_, AppState>,
    sort: Option<ProcessSort>,
) -> Result<SystemOverview, String> {
    let sort = sort.unwrap_or_default();
    let sampler = Arc::clone(&state.system);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = sampler
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.sample(sort)
    })
    .await
    .map_err(|e| format!("failed to collect system overview: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proc_entry(name: &str, pid: u32, memory_bytes: u64, cpu_pct: f32) -> ProcessInfo {
        ProcessInfo {
            name: name.to_string(),
            pid,
            memory_bytes,
            cpu_pct,
        }
    }

    fn keyed(info: ProcessInfo) -> (String, ProcessInfo) {
        (group_key(&info.name, info.pid), info)
    }

    fn groups(items: Vec<ProcessInfo>, sort: ProcessSort, limit: usize) -> Vec<ProcessGroup> {
        select_top_groups(items.into_iter().map(keyed).collect(), sort, limit)
    }

    #[test]
    fn groups_processes_by_normalized_executable_name_and_strips_exe() {
        let out = groups(
            vec![
                proc_entry("Chrome.exe", 1, 300, 1.0),
                proc_entry("chrome.EXE", 2, 200, 2.0),
                proc_entry(" chrome.exe ", 3, 100, 0.5),
                proc_entry("Code.exe", 4, 50, 0.0),
            ],
            ProcessSort::Memory,
            8,
        );
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].key, "chrome.exe");
        assert_eq!(out[0].name, "Chrome");
        assert_eq!(out[0].member_count, 3);
        assert_eq!(out[0].memory_bytes, 600);
        assert_eq!(out[0].cpu_pct, 3.5);
        let pids: Vec<u32> = out[0].members.iter().map(|m| m.pid).collect();
        assert_eq!(pids, vec![1, 2, 3]);
        assert_eq!(out[1].name, "Code");
    }

    #[test]
    fn display_name_strips_only_trailing_exe() {
        assert_eq!(display_name("Orca.exe"), "Orca");
        assert_eq!(display_name("tool.EXE"), "tool");
        assert_eq!(display_name("exe"), "exe");
        assert_eq!(display_name(".exe"), ".exe");
        assert_eq!(display_name("a.exe.bak"), "a.exe.bak");
        assert_eq!(display_name("\u{dc}n\u{ef}.exe"), "\u{dc}n\u{ef}");
    }

    #[test]
    fn clamps_group_cpu_and_saturates_memory() {
        let out = groups(
            vec![
                proc_entry("a.exe", 1, u64::MAX, 80.0),
                proc_entry("a.exe", 2, 10, 70.0),
            ],
            ProcessSort::Memory,
            8,
        );
        assert_eq!(out[0].cpu_pct, 100.0);
        assert_eq!(out[0].memory_bytes, u64::MAX);
    }

    #[test]
    fn orders_groups_deterministically_for_both_metrics() {
        let items = vec![
            proc_entry("b.exe", 5, 500, 2.0),
            proc_entry("a.exe", 6, 500, 2.0),
            proc_entry("c.exe", 7, 900, 0.1),
            proc_entry("d.exe", 8, 100, 9.0),
            proc_entry("e.exe", 9, 500, 7.0),
        ];
        let by_mem: Vec<String> = groups(items.clone(), ProcessSort::Memory, 8)
            .into_iter()
            .map(|g| g.name)
            .collect();
        assert_eq!(by_mem, vec!["c", "e", "a", "b", "d"]);
        let by_cpu: Vec<String> = groups(items, ProcessSort::Cpu, 8)
            .into_iter()
            .map(|g| g.name)
            .collect();
        assert_eq!(by_cpu, vec!["d", "e", "a", "b", "c"]);
    }

    #[test]
    fn truncates_groups_to_limit() {
        let items = (0..12)
            .map(|i| proc_entry(&format!("p{i}.exe"), i, u64::from(i) * 10, 0.0))
            .collect();
        assert_eq!(
            groups(items, ProcessSort::Memory, TOP_PROCESS_LIMIT).len(),
            8
        );
    }

    #[test]
    fn caps_members_but_reports_total_count_and_sums_all() {
        let items = (0..15)
            .map(|i| proc_entry("w.exe", i, 10, 0.1))
            .collect::<Vec<_>>();
        let out = groups(items, ProcessSort::Cpu, 8);
        assert_eq!(out[0].member_count, 15);
        assert_eq!(out[0].members.len(), GROUP_MEMBER_LIMIT);
        assert_eq!(out[0].memory_bytes, 150);
        assert_eq!(out[0].cpu_pct, 1.5);
        let pids: Vec<u32> = out[0].members.iter().map(|m| m.pid).collect();
        assert_eq!(pids, (0..10).collect::<Vec<_>>());
    }

    #[test]
    fn keeps_unnamed_processes_as_separate_groups() {
        let raw = [("  ", 11u32), ("", 12u32)];
        let items: Vec<(String, ProcessInfo)> = raw
            .iter()
            .map(|(name, pid)| {
                (
                    group_key(name, *pid),
                    ProcessInfo {
                        name: format_process_name(name, *pid),
                        pid: *pid,
                        memory_bytes: 5,
                        cpu_pct: 0.0,
                    },
                )
            })
            .collect();
        let out = select_top_groups(items, ProcessSort::Memory, 8);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].name, "pid 11");
        assert_eq!(out[1].name, "pid 12");
        assert!(out.iter().all(|g| g.member_count == 1));
    }

    #[test]
    fn tolerates_non_finite_cpu_and_empty_input() {
        assert!(select_top_groups(Vec::new(), ProcessSort::Cpu, 8).is_empty());
        let out = groups(
            vec![
                proc_entry("n.exe", 1, 1, f32::NAN),
                proc_entry("n.exe", 2, 1, 1.0),
            ],
            ProcessSort::Cpu,
            8,
        );
        assert_eq!(out[0].cpu_pct, 1.0);
    }

    #[test]
    fn sort_metric_deserializes_lowercase_with_memory_default() {
        assert_eq!(
            serde_json::from_str::<ProcessSort>("\"cpu\"").unwrap(),
            ProcessSort::Cpu
        );
        assert_eq!(
            serde_json::from_str::<ProcessSort>("\"memory\"").unwrap(),
            ProcessSort::Memory
        );
        assert_eq!(ProcessSort::default(), ProcessSort::Memory);
    }

    #[test]
    fn formats_brand_and_process_names_cleanly() {
        assert_eq!(
            normalize_brand("  Intel(R)  Core(TM)   i7-13700K  "),
            "Intel(R) Core(TM) i7-13700K"
        );
        assert_eq!(normalize_brand("   "), "");
        assert_eq!(format_process_name("  Code Helper  ", 42), "Code Helper");
        assert_eq!(format_process_name("   ", 42), "pid 42");
    }

    #[test]
    fn sanitizes_and_normalizes_cpu_percentages() {
        assert_eq!(sanitize_pct(f32::NAN), 0.0);
        assert_eq!(sanitize_pct(f32::INFINITY), 0.0);
        assert_eq!(sanitize_pct(-5.0), 0.0);
        assert_eq!(sanitize_pct(145.0), 100.0);
        assert_eq!(sanitize_pct(23.46), 23.5);

        // 200% multi-core usage across 8 cores = 25.0% of total CPU.
        assert_eq!(normalize_process_cpu(200.0, 8), 25.0);
        assert_eq!(normalize_process_cpu(150.0, 0), 100.0);
        assert_eq!(normalize_process_cpu(f32::NAN, 8), 0.0);
    }

    #[test]
    fn reusable_sampler_collects_valid_live_snapshot() {
        let mut sampler = SystemOverviewSampler::default();
        let snap = sampler
            .sample(ProcessSort::Memory)
            .expect("live sample should succeed");
        assert!(snap.cpu_usage_pct.is_finite());
        assert!((0.0..=100.0).contains(&snap.cpu_usage_pct));
        assert!(snap.mem_used_bytes <= snap.mem_total_bytes);
        assert!(snap.top_groups.len() <= TOP_PROCESS_LIMIT);
        for pair in snap.top_groups.windows(2) {
            assert!(pair[0].memory_bytes >= pair[1].memory_bytes);
        }
    }
}
