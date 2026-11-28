// Sharkord Plus Desktop Bridge for Tauri
const DESKTOP_BRIDGE_VERSION = 1;

(function () {
  if (typeof window === 'undefined') {
    return;
  }

  const invoke = (cmd, args = {}) => {
    if (window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === 'function') {
      return window.__TAURI_INTERNALS__.invoke(cmd, args);
    }
    if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function') {
      return window.__TAURI__.core.invoke(cmd, args);
    }
    return Promise.resolve();
  };

  const hotkeyListeners = new Set();
  const hotkeyErrorListeners = new Set();
  const notificationClickListeners = new Set();
  const serverListVisibleListeners = new Set();
  const openSettingsListeners = new Set();
  const settingsChangedListeners = new Set();
  let serverListVisible = true;

  // Single event dispatcher for incoming desktop events
  function dispatchDesktopEvent(event, payload) {
    if (event === 'hotkey') {
      if (payload && typeof payload.actionId === 'string' && typeof payload.phase === 'string') {
        hotkeyListeners.forEach((listener) => {
          try {
            listener(payload.actionId, payload.phase);
          } catch (e) {
            console.error('[SharkordDesktop] Hotkey listener error:', e);
          }
        });
      }
    } else if (event === 'hotkey-errors') {
      const errors = Array.isArray(payload) ? payload : [];
      hotkeyErrorListeners.forEach((listener) => {
        try {
          listener(errors);
        } catch (e) {
          console.error('[SharkordDesktop] Hotkey error listener error:', e);
        }
      });
    } else if (event === 'notification-click') {
      if (payload) {
        notificationClickListeners.forEach((listener) => {
          try {
            listener(payload);
          } catch (e) {
            console.error('[SharkordDesktop] Notification click listener error:', e);
          }
        });
      }
    } else if (event === 'server-list-visible') {
      serverListVisible = Boolean(payload);
      serverListVisibleListeners.forEach((listener) => {
        try {
          listener(serverListVisible);
        } catch (e) {
          console.error('[SharkordDesktop] Server list visible listener error:', e);
        }
      });
    } else if (event === 'open-settings') {
      openSettingsListeners.forEach((listener) => {
        try {
          listener();
        } catch (e) {
          console.error('[SharkordDesktop] Open settings listener error:', e);
        }
      });
    } else if (event === 'settings-changed') {
      settingsChangedListeners.forEach((listener) => {
        try {
          listener(payload);
        } catch (e) {
          console.error('[SharkordDesktop] Settings changed listener error:', e);
        }
      });
    }
  }

  // Exposed on window for debugging or manual testing if needed
  window.__sharkordDesktopDispatch = dispatchDesktopEvent;

  const setupTauriEventListeners = () => {
    const listen =
      (window.__TAURI__ && window.__TAURI__.event && window.__TAURI__.event.listen) ||
      (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.listen);

    if (typeof listen === 'function') {
      listen('desktop:hotkey', (e) => {
        if (e && e.payload) {
          dispatchDesktopEvent('hotkey', e.payload);
        }
      });

      listen('desktop:hotkey-errors', (e) => {
        if (e && e.payload) {
          dispatchDesktopEvent('hotkey-errors', e.payload);
        }
      });

      listen('desktop:notification-click', (e) => {
        if (e && e.payload) {
          dispatchDesktopEvent('notification-click', e.payload);
        }
      });

      listen('desktop:server-list-visible', (e) => {
        if (e && e.payload !== undefined) {
          dispatchDesktopEvent('server-list-visible', e.payload);
        }
      });

      listen('desktop:open-settings', () => {
        dispatchDesktopEvent('open-settings');
      });

      listen('desktop:settings-changed', (e) => {
        if (e && e.payload) {
          dispatchDesktopEvent('settings-changed', e.payload);
        }
      });
    }
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setupTauriEventListeners();
  } else {
    window.addEventListener('DOMContentLoaded', setupTauriEventListeners);
  }

  function createTauriBridge() {
    return {
      getServerListVisible: async () => {
        try {
          const visible = await invoke('get_server_list_visible');
          if (typeof visible === 'boolean') {
            serverListVisible = visible;
          }
          return serverListVisible;
        } catch {
          return serverListVisible;
        }
      },

      onServerListVisibleChange: (listener) => {
        serverListVisibleListeners.add(listener);
        return () => {
          serverListVisibleListeners.delete(listener);
        };
      },

      toggleServerList: async () => {
        try {
          const next = await invoke('toggle_server_list');
          if (typeof next === 'boolean') {
            serverListVisible = next;
          }
        } catch (e) {
          console.error('[SharkordDesktop] Failed to toggle server list:', e);
        }
      },

      openSettings: async () => {
        try {
          await invoke('open_settings');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to open settings:', e);
        }
      },

      onOpenSettings: (listener) => {
        openSettingsListeners.add(listener);
        return () => {
          openSettingsListeners.delete(listener);
        };
      },

      setUnreadState: (state) => {
        const count = state && typeof state.count === 'number' ? state.count : 0;
        const mentioned = Boolean(state && state.mentioned);
        invoke('set_unread_state', { count, mentioned }).catch((e) => {
          console.error('[SharkordDesktop] Failed to set unread state:', e);
        });
      },

      setConnectionState: (state) => {
        const connectionState = typeof state === 'string' ? state : 'disconnected';
        invoke('set_connection_state', { state: connectionState }).catch((e) => {
          console.error('[SharkordDesktop] Failed to set connection state:', e);
        });
      },

      setVoiceActive: (active) => {
        invoke('set_voice_active', { active: Boolean(active) }).catch((e) => {
          console.error('[SharkordDesktop] Failed to set voice active:', e);
        });
        invoke('set_mobile_voice_active', { active: Boolean(active) }).catch(() => {});
      },

      setVoiceState: (state) => {
        const voiceState = typeof state === 'string' ? state : 'idle';
        invoke('set_voice_state', { state: voiceState }).catch((e) => {
          console.error('[SharkordDesktop] Failed to set voice state:', e);
        });
      },

      startSystemAudio: async (options) => {
        try {
          const result = await invoke('start_system_audio', { options: options || null });
          return Boolean(result);
        } catch {
          return false;
        }
      },

      stopSystemAudio: async () => {
        try {
          await invoke('stop_system_audio');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to stop system audio:', e);
        }
      },

      showNotification: (notification) => {
        if (!notification) return;
        const title = notification.title || 'VibeShark';
        const body = notification.body || '';
        const icon = notification.icon || null;
        const target = notification.target || null;
        invoke('show_notification', { title, body, icon, target }).catch((e) => {
          console.error('[SharkordDesktop] Failed to show notification:', e);
        });
      },

      setHotkeys: async (bindings) => {
        try {
          const rawBindings = Array.isArray(bindings) ? bindings : [];
          const errors = await invoke('set_hotkeys', { bindings: rawBindings });
          return Array.isArray(errors) ? errors : [];
        } catch (e) {
          console.error('[SharkordDesktop] Failed to set hotkeys:', e);
          return [];
        }
      },

      getHotkeyCapabilities: async () => {
        try {
          const caps = await invoke('get_hotkey_capabilities');
          if (caps && typeof caps === 'object') {
            return {
              keyUp: Boolean(caps.keyUp),
              systemManaged: Boolean(caps.systemManaged)
            };
          }
        } catch (e) {
          console.error('[SharkordDesktop] Failed to get hotkey capabilities:', e);
        }
        return { keyUp: true, systemManaged: false };
      },

      onHotkey: (listener) => {
        hotkeyListeners.add(listener);
        return () => {
          hotkeyListeners.delete(listener);
        };
      },

      onHotkeyErrors: (listener) => {
        hotkeyErrorListeners.add(listener);
        return () => {
          hotkeyErrorListeners.delete(listener);
        };
      },

      onNotificationClick: (listener) => {
        notificationClickListeners.add(listener);
        return () => {
          notificationClickListeners.delete(listener);
        };
      },

      getSettings: async () => {
        try {
          return await invoke('get_desktop_settings');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to get desktop settings:', e);
          return null;
        }
      },

      updateSettings: async (settings) => {
        try {
          await invoke('update_desktop_settings', { settings });
        } catch (e) {
          console.error('[SharkordDesktop] Failed to update desktop settings:', e);
        }
      },

      onSettingsChanged: (listener) => {
        settingsChangedListeners.add(listener);
        return () => {
          settingsChangedListeners.delete(listener);
        };
      },

      getAppFolder: async () => {
        try {
          return await invoke('get_app_folder');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to get app folder:', e);
          return '';
        }
      },

      openAppFolder: async () => {
        try {
          await invoke('open_app_folder');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to open app folder:', e);
        }
      },

      getLogsFolder: async () => {
        try {
          return await invoke('get_logs_folder');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to get logs folder:', e);
          return '';
        }
      },

      openLogsFolder: async () => {
        try {
          await invoke('open_logs_folder');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to open logs folder:', e);
        }
      },

      getDiagnostics: async () => {
        try {
          return await invoke('get_desktop_diagnostics');
        } catch (e) {
          console.error('[SharkordDesktop] Failed to get diagnostics:', e);
          return null;
        }
      }
    };
  }

  window.sharkordDesktop = {
    version: DESKTOP_BRIDGE_VERSION,
    connect: function (_clientVersion) {
      return createTauriBridge();
    }
  };
})();
