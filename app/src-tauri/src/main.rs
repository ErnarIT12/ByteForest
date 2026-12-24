//! ByteForest desktop shell: window, IPC commands and logging.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod app_folders;
mod autosnap;
mod cleanup;
mod commands;
mod dialogs;
mod dropped;
mod dto;
mod duplicates;
#[cfg(windows)]
mod elevation;
mod logging;
mod places;
mod relocate;
mod scan_log;
mod search;
mod settings;
mod state;
mod system_overview;
mod trash_folder;
mod trash_target;
mod trashing;
mod window_setup;

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn main() {
    let _log_guard = logging::init();
    std::panic::set_hook(Box::new(|info| tracing::error!("panic: {info}")));
    tracing::info!("ByteForest starting");

    let app_state = state::AppState::default();
    #[cfg(windows)]
    if init_windows(&app_state) {
        return;
    }

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init());

    let result = builder
        .manage(app_state)
        .setup(window_setup::setup)
        .on_window_event(trashing::hold_window)
        .invoke_handler(tauri::generate_handler![
            quit_app,
            commands::list_drives,
            commands::start_scan,
            commands::cancel_scan,
            commands::get_children,
            commands::get_node,
            search::search_files,
            search::folder_ages,
            commands::folder_breakdown,
            cleanup::cleanup_suggestions,
            commands::locate_node,
            relocate::find_nodes,
            commands::node_details,
            commands::application_icon,
            commands::copy_node_path,
            trashing::move_node_to_trash,
            trashing::move_nodes_to_trash,
            trashing::cancel_trash,
            trashing::discard_summary,
            trash_folder::open_trash,
            commands::reveal_node_in_file_manager,
            commands::get_treemap,
            commands::get_sunburst,
            commands::is_elevated,
            commands::restart_elevated,
            commands::take_startup_scan,
            commands::get_settings,
            commands::set_settings,
            app_folders::open_app_folder,
            dialogs::pick_folder,
            dropped::is_local_folder,
            commands::user_folders,
            commands::save_snapshot,
            commands::export_report,
            commands::compare_with_snapshot,
            commands::clear_baseline,
            commands::top_changes,
            duplicates::duplicate_candidates,
            duplicates::get_cached_duplicates,
            duplicates::start_duplicates,
            duplicates::cancel_duplicates,
            autosnap::list_past_scans,
            autosnap::open_snapshot,
            autosnap::compare_with_auto_snapshot,
            autosnap::forget_past_scans,
            system_overview::get_system_overview,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        tracing::error!("tauri failed: {e}");
        eprintln!("error while running ByteForest: {e}");
        std::process::exit(1);
    }
}

#[cfg(windows)]
fn init_windows(app_state: &state::AppState) -> bool {
    let args: Vec<String> = std::env::args().collect();
    let always_elevated =
        settings::load_default_path().is_ok_and(|loaded| loaded.settings.always_elevated);
    if elevation::should_auto_elevate(always_elevated, bf_scan::is_elevated(), &args) {
        match elevation::relaunch_elevated(&elevation::build_elevated_args(
            elevation::parse_startup_scan(&args).as_deref(),
        )) {
            Ok(()) => return true,
            Err(e) => tracing::info!("continuing without elevation: {e:?}"),
        }
    }

    *app_state
        .startup_scan
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = elevation::parse_startup_scan(&args);

    false
}
