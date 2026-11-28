use serde_json::json;
use sharkord_core::vault::DesktopSettings;
use sharkord_tauri_lib::bridge::{
    get_diagnostics_info, BridgeState, HotkeyCapabilities, NotificationState, UnreadState,
};
use sharkord_tauri_lib::shortcuts::{self, HotkeyBinding, HotkeyError, ShortcutStateMap};
use sharkord_tauri_lib::tray::{self, overlay_status_dot, TrayVoiceState};
use std::sync::atomic::Ordering;

#[test]
fn test_bridge_contract_types() {
    let js_bridge = include_str!("../src/bridge_init.js");
    assert!(js_bridge.contains("window.sharkordDesktop"));
    assert!(js_bridge.contains("DESKTOP_BRIDGE_VERSION"));
}

#[test]
fn test_bridge_methods_present_in_js() {
    let js_bridge = include_str!("../src/bridge_init.js");

    let required_methods = [
        "getServerListVisible",
        "onServerListVisibleChange",
        "toggleServerList",
        "openSettings",
        "setUnreadState",
        "setConnectionState",
        "setVoiceActive",
        "setVoiceState",
        "startSystemAudio",
        "stopSystemAudio",
        "showNotification",
        "setHotkeys",
        "getHotkeyCapabilities",
        "onHotkey",
        "onHotkeyErrors",
        "onNotificationClick",
        "getSettings",
        "updateSettings",
        "getAppFolder",
        "openAppFolder",
        "getLogsFolder",
        "openLogsFolder",
        "getDiagnostics",
    ];

    for method in required_methods {
        assert!(
            js_bridge.contains(method),
            "bridge_init.js must implement {} to satisfy TDesktopBridge",
            method
        );
    }
}

#[test]
fn test_shortcuts_normalize_combo() {
    assert_eq!(
        shortcuts::normalize_combo("ctrl+KeyM"),
        Some("Ctrl+M".to_string())
    );
    assert_eq!(
        shortcuts::normalize_combo("ctrl+KeyV"),
        Some("Ctrl+V".to_string())
    );
    assert_eq!(
        shortcuts::normalize_combo("ctrl+shift+KeyA"),
        Some("Ctrl+Shift+A".to_string())
    );
    assert_eq!(shortcuts::normalize_combo("F8"), Some("F8".to_string()));
    assert_eq!(shortcuts::normalize_combo("F13"), Some("F13".to_string()));

    // Mouse buttons are rejected as unsupported for global OS shortcuts
    assert_eq!(shortcuts::normalize_combo("ctrl+Mouse4"), None);
    assert_eq!(shortcuts::normalize_combo(""), None);
    assert_eq!(shortcuts::normalize_combo("   "), None);
}

#[test]
fn test_bridge_data_serialization() {
    let unread = UnreadState {
        count: 5,
        mentioned: true,
    };
    let json_val = serde_json::to_value(&unread).unwrap();
    assert_eq!(json_val["count"], 5);
    assert_eq!(json_val["mentioned"], true);

    let binding = HotkeyBinding {
        action_id: "core:toggle-mic".into(),
        combo: "ctrl+KeyM".into(),
    };
    let binding_json = serde_json::to_value(&binding).unwrap();
    assert_eq!(binding_json["actionId"], "core:toggle-mic");
    assert_eq!(binding_json["combo"], "ctrl+KeyM");

    let error = HotkeyError {
        action_id: "core:push-to-talk".into(),
        reason: "unsupported".into(),
    };
    let error_json = serde_json::to_value(&error).unwrap();
    assert_eq!(error_json["actionId"], "core:push-to-talk");
    assert_eq!(error_json["reason"], "unsupported");

    let caps = HotkeyCapabilities {
        key_up: true,
        system_managed: false,
    };
    let caps_json = serde_json::to_value(&caps).unwrap();
    assert_eq!(caps_json["keyUp"], true);
    assert_eq!(caps_json["systemManaged"], false);

    let diag = get_diagnostics_info();
    let diag_json = serde_json::to_value(&diag).unwrap();
    assert!(diag_json.get("version").is_some());
    assert!(diag_json.get("platform").is_some());
    assert!(diag_json.get("arch").is_some());
    assert!(diag_json.get("osVersion").is_some());
    assert!(diag_json.get("webviewVersion").is_some());

    let settings = DesktopSettings::default();
    let settings_json = serde_json::to_value(&settings).unwrap();
    assert_eq!(settings_json["autoStart"], false);
    assert_eq!(settings_json["closeToTray"], true);
    assert_eq!(settings_json["startToTray"], false);
    assert_eq!(settings_json["dynamicTrayIcon"], true);
    assert_eq!(settings_json["gpuEncoding"], true);
}

#[test]
fn test_bridge_default_state() {
    let state = BridgeState::default();
    assert!(state.server_list_visible.load(Ordering::SeqCst));
    assert!(state.close_to_tray.load(Ordering::SeqCst));
    assert!(!state.start_to_tray.load(Ordering::SeqCst));
    assert!(state.dynamic_tray_icon.load(Ordering::SeqCst));
    state.server_list_visible.store(false, Ordering::SeqCst);
    assert!(!state.server_list_visible.load(Ordering::SeqCst));
    state.close_to_tray.store(false, Ordering::SeqCst);
    assert!(!state.close_to_tray.load(Ordering::SeqCst));
    state.start_to_tray.store(true, Ordering::SeqCst);
    assert!(state.start_to_tray.load(Ordering::SeqCst));
    state.dynamic_tray_icon.store(false, Ordering::SeqCst);
    assert!(!state.dynamic_tray_icon.load(Ordering::SeqCst));

    let shortcut_state = ShortcutStateMap::default();
    let map = shortcut_state.registered.lock().unwrap();
    assert_eq!(map.len(), 0);
}

#[test]
fn test_tray_toggle_press_release_cycle() {
    // Discrete tray menu actions must produce both "down" and "up" phases
    // to prevent dispatcher from permanently holding the key in client state
    let mic_events = tray::create_toggle_events("core:toggle-mic");
    assert_eq!(mic_events.len(), 2);
    assert_eq!(mic_events[0], ("core:toggle-mic".to_string(), "down"));
    assert_eq!(mic_events[1], ("core:toggle-mic".to_string(), "up"));

    let sound_events = tray::create_toggle_events("core:toggle-sound");
    assert_eq!(sound_events.len(), 2);
    assert_eq!(sound_events[0], ("core:toggle-sound".to_string(), "down"));
    assert_eq!(sound_events[1], ("core:toggle-sound".to_string(), "up"));
}

#[test]
fn test_notification_click_event_structure_and_state() {
    let notif_state = NotificationState::default();

    // 1. Message notification target matching TMessageNotificationTarget contract
    let msg_target = json!({
        "type": "message",
        "channelId": 42,
        "messageId": 101,
        "isDm": false
    });
    notif_state.store(1, msg_target.clone());

    // 2. Plugin notification target matching TPluginNotificationTarget contract
    let plugin_target = json!({
        "type": "plugin",
        "pluginId": "spotify",
        "data": { "song": "track_1" }
    });
    notif_state.store(2, plugin_target.clone());

    // Retrieval by specific id consumes pending entry
    let retrieved_msg = notif_state.get_or_latest(Some(1));
    assert_eq!(retrieved_msg, Some(msg_target));
    assert_eq!(notif_state.take_by_id(1), None);

    // Fallback to latest target when notification id is not available from OS platform
    let retrieved_latest = notif_state.get_or_latest(None);
    assert_eq!(retrieved_latest, Some(plugin_target.clone()));

    // Direct retrieval by ID for second notification
    let retrieved_plugin = notif_state.get_or_latest(Some(2));
    assert_eq!(retrieved_plugin, Some(plugin_target));
}

#[test]
fn test_tray_voice_state_from_str_and_tooltip() {
    assert_eq!(TrayVoiceState::from_str("idle"), TrayVoiceState::Idle);
    assert_eq!(TrayVoiceState::from_str("active"), TrayVoiceState::Active);
    assert_eq!(TrayVoiceState::from_str("muted"), TrayVoiceState::Muted);
    assert_eq!(TrayVoiceState::from_str("deafened"), TrayVoiceState::Deafened);
    assert_eq!(TrayVoiceState::from_str("unknown"), TrayVoiceState::Idle);
    assert_eq!(TrayVoiceState::from_str(""), TrayVoiceState::Idle);

    assert_eq!(TrayVoiceState::Idle.tooltip(), "VibeShark");
    assert_eq!(
        TrayVoiceState::Active.tooltip(),
        "VibeShark - Voice Active"
    );
    assert_eq!(TrayVoiceState::Muted.tooltip(), "VibeShark - Muted");
    assert_eq!(TrayVoiceState::Deafened.tooltip(), "VibeShark - Deafened");
}

#[test]
fn test_overlay_status_dot_modifies_bottom_right_and_handles_small_buffers() {
    // Empty and undersized buffers must not panic
    let mut empty: Vec<u8> = vec![];
    overlay_status_dot(&mut empty, 0, 0, [34, 197, 94, 255]);
    overlay_status_dot(&mut empty, 16, 16, [34, 197, 94, 255]);

    let mut tiny = vec![0u8; 4];
    overlay_status_dot(&mut tiny, 1, 1, [34, 197, 94, 255]);

    // 32x32 RGBA buffer initialized to transparent black
    let width = 32u32;
    let height = 32u32;
    let mut rgba = vec![0u8; (width * height * 4) as usize];
    let color = [34, 197, 94, 255];
    overlay_status_dot(&mut rgba, width, height, color);

    // Top-left pixel should remain untouched
    assert_eq!(&rgba[0..4], &[0, 0, 0, 0]);

    // Bottom-right region should contain the dot color
    let mut found_dot_pixel = false;
    for y in (height * 2 / 3)..height {
        for x in (width * 2 / 3)..width {
            let idx = ((y * width + x) * 4) as usize;
            if rgba[idx..idx + 4] == color {
                found_dot_pixel = true;
                break;
            }
        }
    }
    assert!(
        found_dot_pixel,
        "Expected bottom-right corner to contain status dot pixels"
    );
}
