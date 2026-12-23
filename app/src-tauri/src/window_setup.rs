//! Initial window placement, including taskbars, docks and per-monitor scaling.
use tauri::{LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

const MIN_WIDTH: f64 = 960.0;
const MIN_HEIGHT: f64 = 640.0;
/// Wide enough for the names in the sidebar, which is a strip of icons up to 1100 px.
const ROOMY_WIDTH: f64 = 1120.0;
const MAX_WIDTH: f64 = 1600.0;
const MAX_HEIGHT: f64 = 1000.0;

fn initial_size(work: PhysicalSize<u32>, scale: f64) -> Option<LogicalSize<u32>> {
    let safe_scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let logical = work.to_logical::<f64>(safe_scale);
    if logical.width < MIN_WIDTH || logical.height < MIN_HEIGHT {
        return None;
    }
    let least_width = ROOMY_WIDTH.min(logical.width);
    Some(LogicalSize::new(
        (logical.width * 0.85).clamp(least_width, MAX_WIDTH).round() as u32,
        (logical.height * 0.85)
            .round()
            .clamp(MIN_HEIGHT, MAX_HEIGHT) as u32,
    ))
}

fn centered_offset(work: u32, window: u32) -> i32 {
    i32::try_from(work.saturating_sub(window) / 2).unwrap_or(i32::MAX)
}

fn centered_position(
    origin: PhysicalPosition<i32>,
    work: PhysicalSize<u32>,
    frame: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
        origin
            .x
            .saturating_add(centered_offset(work.width, frame.width)),
        origin
            .y
            .saturating_add(centered_offset(work.height, frame.height)),
    )
}

fn target_monitor(window: &WebviewWindow) -> Option<tauri::Monitor> {
    match window.current_monitor() {
        Ok(Some(monitor)) => return Some(monitor),
        Ok(None) => {}
        Err(error) => tracing::warn!("current_monitor lookup failed: {error}"),
    }
    match window.primary_monitor() {
        Ok(monitor) => monitor,
        Err(error) => {
            tracing::warn!("primary_monitor lookup failed: {error}");
            None
        }
    }
}

fn place(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = target_monitor(window) else {
        let _ = window.center();
        return Ok(());
    };
    let area = monitor.work_area();
    if let Some(size) = initial_size(area.size, monitor.scale_factor()) {
        window.set_size(size)?;
        let frame = window.outer_size()?;
        window.set_position(centered_position(area.position, area.size, frame))
    } else {
        window.maximize()
    }
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(windows)]
        if let Err(error) = window.set_decorations(false) {
            tracing::warn!("could not disable native window decorations: {error}");
        }
        if let Err(error) = place(&window) {
            tracing::warn!("using fallback window placement: {error}");
            let _ = window.center();
        }
        window.show()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fits_work_areas_at_common_display_scales() {
        // Physical work areas below reserve 48 logical pixels for the taskbar.
        for (work, scale, expected) in [
            ((1366, 720), 1.0, Some((1161, 640))),
            ((1920, 1032), 1.0, Some((1600, 877))),
            ((1920, 1008), 1.5, Some((1120, 640))),
            ((2560, 1504), 2.0, Some((1120, 640))),
            ((2560, 1380), 1.25, Some((1600, 938))),
            ((3840, 2064), 2.0, Some((1600, 877))),
            ((1100, 700), 1.0, Some((1100, 640))),
            ((1000, 700), 1.0, Some((1000, 640))),
            ((1024, 552), 1.0, None),
            ((900, 1000), 1.0, None),
        ] {
            let size = initial_size(PhysicalSize::new(work.0, work.1), scale);
            assert_eq!(size.map(|s| (s.width, s.height)), expected);
        }
    }

    #[test]
    fn guards_non_positive_or_non_finite_scale_factors() {
        let work = PhysicalSize::new(1920, 1032);
        assert_eq!(
            initial_size(work, 0.0).map(|s| (s.width, s.height)),
            Some((1600, 877))
        );
        assert_eq!(
            initial_size(work, f64::NAN).map(|s| (s.width, s.height)),
            Some((1600, 877))
        );
    }

    #[test]
    fn centers_the_outer_frame_relative_to_the_work_area_origin() {
        assert_eq!(
            centered_position(
                PhysicalPosition::new(-1920, 0),
                PhysicalSize::new(1920, 1032),
                PhysicalSize::new(1600, 876),
            ),
            PhysicalPosition::new(-1760, 78)
        );
        assert_eq!(
            centered_position(
                PhysicalPosition::new(64, 48),
                PhysicalSize::new(1856, 1032),
                PhysicalSize::new(1600, 876),
            ),
            PhysicalPosition::new(192, 126)
        );
        // Oversized outer frame clamps to the work-area origin rather than going above it.
        assert_eq!(
            centered_position(
                PhysicalPosition::new(-1280, 32),
                PhysicalSize::new(1280, 720),
                PhysicalSize::new(1400, 800),
            ),
            PhysicalPosition::new(-1280, 32)
        );
    }
}
