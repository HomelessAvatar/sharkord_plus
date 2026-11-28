#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::Emitter;
use tauri::Manager;

pub const TRAY_ID: &str = "main";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayVoiceState {
    Idle,
    Active,
    Muted,
    Deafened,
}

impl TrayVoiceState {
    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Self {
        match s {
            "active" => Self::Active,
            "muted" => Self::Muted,
            "deafened" => Self::Deafened,
            _ => Self::Idle,
        }
    }

    pub fn tooltip(&self) -> &'static str {
        match self {
            Self::Idle => "VibeShark",
            Self::Active => "VibeShark - Voice Active",
            Self::Muted => "VibeShark - Muted",
            Self::Deafened => "VibeShark - Deafened",
        }
    }
}

pub fn overlay_status_dot(rgba: &mut [u8], width: u32, height: u32, color: [u8; 4]) {
    if width == 0 || height == 0 {
        return;
    }

    let expected_len = (width as usize)
        .saturating_mul(height as usize)
        .saturating_mul(4);
    if rgba.len() < expected_len {
        return;
    }

    let min_dim = width.min(height) as i32;
    let radius = (min_dim / 5).max(1);
    let cx = (width as i32 - radius - 1).max(0);
    let cy = (height as i32 - radius - 1).max(0);

    let y_start = (cy - radius).max(0);
    let y_end = (cy + radius).min(height as i32 - 1);
    let x_start = (cx - radius).max(0);
    let x_end = (cx + radius).min(width as i32 - 1);

    for y in y_start..=y_end {
        for x in x_start..=x_end {
            let dx = x - cx;
            let dy = y - cy;
            if dx * dx + dy * dy <= radius * radius {
                let idx = ((y as usize) * (width as usize) + (x as usize)) * 4;
                rgba[idx..idx + 4].copy_from_slice(&color);
            }
        }
    }
}

/// Generates a press-and-release pair of hotkey phases for discrete tray actions.
pub fn create_toggle_events(action_id: &str) -> [(String, &'static str); 2] {
    [
        (action_id.to_string(), "down"),
        (action_id.to_string(), "up"),
    ]
}

#[cfg(desktop)]
pub fn setup_tray<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<(), Box<dyn std::error::Error>> {
    let show_item = MenuItem::with_id(app, "show", "Show Sharkord", true, None::<&str>)?;
    let mute_item = MenuItem::with_id(app, "mute", "Mute Microphone", true, None::<&str>)?;
    let deafen_item = MenuItem::with_id(app, "deafen", "Deafen", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_item, &mute_item, &deafen_item, &quit_item])?;

    let mut builder = TrayIconBuilder::<R>::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("VibeShark")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            match event.id.as_ref() {
                "show" => {
                    show_main_window(app);
                }
                "mute" => {
                    // Discrete click must emit down followed by up to complete the cycle
                    for (action_id, phase) in create_toggle_events("core:toggle-mic") {
                        let _ = app.emit(
                            "desktop:hotkey",
                            serde_json::json!({
                                "actionId": action_id,
                                "phase": phase
                            }),
                        );
                    }
                }
                "deafen" => {
                    // Discrete click must emit down followed by up to complete the cycle
                    for (action_id, phase) in create_toggle_events("core:toggle-sound") {
                        let _ = app.emit(
                            "desktop:hotkey",
                            serde_json::json!({
                                "actionId": action_id,
                                "phase": phase
                            }),
                        );
                    }
                }
                "quit" => {
                    app.exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg(not(desktop))]
pub fn setup_tray<R: tauri::Runtime>(
    _app: &tauri::AppHandle<R>,
) -> Result<(), Box<dyn std::error::Error>> {
    Ok(())
}

pub fn show_main_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn update_tray_tooltip<R: tauri::Runtime>(app: &tauri::AppHandle<R>, tooltip: &str) {
    #[cfg(desktop)]
    {
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            let _ = tray.set_tooltip(Some(tooltip));
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, tooltip);
    }
}

pub fn set_tray_connection_state<R: tauri::Runtime>(app: &tauri::AppHandle<R>, state: &str) {
    let tooltip = format!("VibeShark - {}", state);
    update_tray_tooltip(app, &tooltip);
}

pub fn set_tray_voice_active<R: tauri::Runtime>(app: &tauri::AppHandle<R>, active: bool) {
    let tooltip = if active {
        "VibeShark - Voice Active"
    } else {
        "VibeShark"
    };
    update_tray_tooltip(app, tooltip);
}

pub fn set_tray_voice_state<R: tauri::Runtime>(app: &tauri::AppHandle<R>, state: TrayVoiceState) {
    #[cfg(desktop)]
    {
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            let _ = tray.set_tooltip(Some(state.tooltip()));

            if let Some(base_icon) = app.default_window_icon() {
                let width = base_icon.width();
                let height = base_icon.height();
                let mut rgba = base_icon.rgba().to_vec();

                match state {
                    TrayVoiceState::Idle => {}
                    TrayVoiceState::Active => {
                        overlay_status_dot(&mut rgba, width, height, [34, 197, 94, 255]);
                    }
                    TrayVoiceState::Muted => {
                        overlay_status_dot(&mut rgba, width, height, [245, 158, 11, 255]);
                    }
                    TrayVoiceState::Deafened => {
                        overlay_status_dot(&mut rgba, width, height, [239, 68, 68, 255]);
                    }
                }

                let img = tauri::image::Image::new_owned(rgba, width, height);
                let _ = tray.set_icon(Some(img));
            }
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state);
    }
}
