//! Thin Tauri adapters over the vault API. Commands that may open the keychain are `async`, so an
//! OS prompt never blocks the main thread.

use super::{Group, Host, HostInput, Key, KnownHost, Snippet};
use crate::app::state::AppState;
use crate::shared::error::{AppError, AppResult};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

/// Far above any real key file.
const MAX_KEY_FILE: u64 = 64 * 1024;

#[tauri::command]
pub fn get_hosts(state: State<AppState>) -> AppResult<Vec<Host>> {
    state.vault(|v| v.hosts())
}

#[tauri::command(async)]
pub fn save_host(state: State<AppState>, input: HostInput) -> AppResult<Host> {
    state.vault(|v| v.save_host(input))
}

/// The only way a stored secret reaches the page: the user pressed "show" in the editor.
#[tauri::command(async)]
pub fn reveal_password(state: State<AppState>, id: String) -> AppResult<Option<String>> {
    let password = state.vault(|v| v.host_password(&id))?;
    Ok(password.map(|p| p.to_string()))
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
pub fn save_group(
    state: State<AppState>,
    id: Option<String>,
    name: String,
    parent_id: Option<String>,
) -> AppResult<Group> {
    state.vault(|v| v.save_group(id.as_deref(), &name, parent_id.as_deref()))
}

#[tauri::command]
pub fn delete_group(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_group(&id))
}

#[tauri::command(async)]
pub fn reset_secrets(state: State<AppState>) -> AppResult<()> {
    state.vault(|v| v.reset_secrets())
}

#[tauri::command]
pub fn get_keys(state: State<AppState>) -> AppResult<Vec<Key>> {
    state.vault(|v| v.keys())
}

#[tauri::command(async)]
pub fn import_key(
    state: State<AppState>,
    name: String,
    pem: String,
    passphrase: Option<String>,
) -> AppResult<Key> {
    let pem = Zeroizing::new(pem);
    state.vault(|v| v.import_key(&name, &pem, passphrase.as_deref()))
}

/// Picks and reads the file in Rust, so its content never reaches the webview. `None` = cancelled.
/// Returns the path too, so a retry with a passphrase doesn't open the dialog again.
#[tauri::command(async)]
pub fn pick_key_file(app: AppHandle) -> Option<String> {
    let mut dialog = app.dialog().file();
    if let Ok(home) = app.path().home_dir() {
        dialog = dialog.set_directory(home.join(".ssh"));
    }
    Some(dialog.blocking_pick_file()?.to_string())
}

#[tauri::command(async)]
pub fn import_key_file(
    state: State<AppState>,
    name: String,
    path: String,
    passphrase: Option<String>,
) -> AppResult<Key> {
    if std::fs::metadata(&path)?.len() > MAX_KEY_FILE {
        return Err(AppError::KeyInvalid);
    }
    let pem = String::from_utf8(std::fs::read(&path)?).map_err(|_| AppError::KeyInvalid)?;
    let pem = Zeroizing::new(pem);
    state.vault(|v| v.import_key(&name, &pem, passphrase.as_deref()))
}

#[tauri::command(async)]
pub fn generate_key(state: State<AppState>, name: String) -> AppResult<Key> {
    state.vault(|v| v.generate_key(&name))
}

#[tauri::command]
pub fn rename_key(state: State<AppState>, id: String, name: String) -> AppResult<()> {
    state.vault(|v| v.rename_key(&id, &name))
}

#[tauri::command]
pub fn delete_key(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_key(&id))
}

/// The webview's own clipboard API needs a permission the user would have to confirm.
#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> AppResult<()> {
    app.clipboard()
        .write_text(text)
        .map_err(|e| AppError::Io(std::io::Error::other(e)))
}

/// Empty when the clipboard holds no text, such as an image.
#[tauri::command]
pub fn read_clipboard(app: AppHandle) -> String {
    app.clipboard().read_text().unwrap_or_default()
}

#[tauri::command]
pub fn get_snippets(state: State<AppState>) -> AppResult<Vec<Snippet>> {
    state.vault(|v| v.snippets())
}

#[tauri::command]
pub fn save_snippet(
    state: State<AppState>,
    id: Option<String>,
    based_on: Option<i64>,
    name: String,
    command: String,
) -> AppResult<Snippet> {
    state.vault(|v| v.save_snippet(id.as_deref(), based_on, &name, &command))
}

#[tauri::command]
pub fn delete_snippet(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_snippet(&id))
}

#[tauri::command]
pub fn get_known_hosts(state: State<AppState>) -> AppResult<Vec<KnownHost>> {
    state.vault(|v| v.known_hosts())
}

#[tauri::command]
pub fn delete_known_host(state: State<AppState>, id: String) -> AppResult<()> {
    state.vault(|v| v.delete_known_host(&id))
}
