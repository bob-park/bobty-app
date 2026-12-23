//! Thin Tauri adapters over the vault API. Commands that may open the keychain are `async`, so an
//! OS prompt never blocks the main thread.

use super::{Group, Host, HostInput};
use crate::app::state::AppState;
use crate::shared::error::AppResult;
use tauri::State;

#[tauri::command]
pub fn get_hosts(state: State<AppState>) -> AppResult<Vec<Host>> {
    state.vault(|v| v.hosts())
}

#[tauri::command(async)]
pub fn save_host(state: State<AppState>, input: HostInput) -> AppResult<Host> {
    state.vault(|v| v.save_host(input))
}

#[tauri::command(async)]
pub fn duplicate_host(state: State<AppState>, id: String, name: String) -> AppResult<Host> {
    state.vault(|v| v.duplicate_host(&id, &name))
}

#[tauri::command]
pub fn delete_host(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_host(&id))
}

#[tauri::command]
pub fn get_groups(state: State<AppState>) -> AppResult<Vec<Group>> {
    state.vault(|v| v.groups())
}

#[tauri::command]
pub fn save_group(state: State<AppState>, id: Option<String>, name: String) -> AppResult<Group> {
    state.vault(|v| v.save_group(id.as_deref(), &name))
}

#[tauri::command]
pub fn delete_group(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_group(&id))
}

#[tauri::command(async)]
pub fn reset_secrets(state: State<AppState>) -> AppResult<()> {
    state.vault(|v| v.reset_secrets())
}
