//! Thin Tauri adapters over the settings domain API.

use super::{LocalePref, Shortcuts, Theme};
use crate::app::state::AppState;
use crate::domain::ssh::Sessions;
use crate::shared::error::AppResult;
use tauri::{AppHandle, Emitter, State};

pub const THEME_CHANGED: &str = "settings://theme-changed";
pub const LOCALE_CHANGED: &str = "settings://locale-changed";
pub const PORT_FORWARDING_CHANGED: &str = "settings://port-forwarding-changed";
pub const SHORTCUTS_CHANGED: &str = "settings://shortcuts-changed";

#[tauri::command]
pub fn get_theme(state: State<AppState>) -> AppResult<Theme> {
    super::theme(&state.db.lock().unwrap())
}

/// Every window keeps its own frontend state, so tell all of them.
#[tauri::command]
pub fn set_theme(app: AppHandle, state: State<AppState>, theme: String) -> AppResult<Theme> {
    let theme = super::set_theme(&state.db.lock().unwrap(), &theme)?;
    let _ = app.emit(THEME_CHANGED, theme);
    Ok(theme)
}

#[tauri::command]
pub fn get_auto_update(state: State<AppState>) -> AppResult<bool> {
    super::auto_update(&state.db.lock().unwrap())
}

#[tauri::command]
pub fn set_auto_update(state: State<AppState>, enabled: bool) -> AppResult<bool> {
    super::set_auto_update(&state.db.lock().unwrap(), enabled)
}

#[tauri::command]
pub fn get_locale(state: State<AppState>) -> AppResult<LocalePref> {
    super::locale(&state.db.lock().unwrap())
}

/// Also relabels the native tray and app menu.
#[tauri::command]
pub fn set_locale(app: AppHandle, state: State<AppState>, locale: String) -> AppResult<LocalePref> {
    let locale = super::set_locale(&state.db.lock().unwrap(), &locale)?;
    crate::app::tray::refresh(&app);
    crate::app::menu::refresh(&app);
    crate::app::window::refresh_titles(&app);
    let _ = app.emit(LOCALE_CHANGED, locale);
    Ok(locale)
}

#[tauri::command]
pub fn get_port_forwarding(state: State<AppState>) -> AppResult<bool> {
    super::port_forwarding(&state.db.lock().unwrap())
}

/// Works at once, also for servers that are connected.
#[tauri::command]
pub fn set_port_forwarding(
    app: AppHandle,
    state: State<AppState>,
    sessions: State<Sessions>,
    enabled: bool,
) -> AppResult<bool> {
    let enabled = super::set_port_forwarding(&state.db.lock().unwrap(), enabled)?;
    sessions.ports().set_enabled(enabled);
    let _ = app.emit(PORT_FORWARDING_CHANGED, enabled);
    Ok(enabled)
}

#[tauri::command]
pub fn get_shortcuts(state: State<AppState>) -> AppResult<Shortcuts> {
    super::shortcuts(&state.db.lock().unwrap())
}

#[tauri::command]
pub fn set_shortcuts(
    app: AppHandle,
    state: State<AppState>,
    shortcuts: Shortcuts,
) -> AppResult<Shortcuts> {
    super::set_shortcuts(&state.db.lock().unwrap(), &shortcuts)?;
    let _ = app.emit(SHORTCUTS_CHANGED, &shortcuts);
    Ok(shortcuts)
}
