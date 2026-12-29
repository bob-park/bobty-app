//! Thin Tauri adapters over the vault API. Commands that may open the keychain are `async`, so an
//! OS prompt never blocks the main thread.

use super::{
    Group, Host, HostInput, Key, KeySecret, KeyUpdate, KnownHost, Snippet, Vault, key_file,
};
use crate::app::state::AppState;
use crate::shared::error::{AppError, AppResult};
use serde::Deserialize;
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

/// A stored secret reaches the page only when the user asks to see it, as here.
#[tauri::command(async)]
pub fn reveal_password(state: State<AppState>, id: String) -> AppResult<Option<String>> {
    let password = state.vault(|v| v.host_password(&id))?;
    Ok(password.map(|p| p.to_string()))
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

#[tauri::command(async)]
pub fn duplicate_group(state: State<AppState>, id: String, name: String) -> AppResult<Group> {
    state.vault(|v| v.duplicate_group(&id, &name))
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
    let pem = read_key_file(&path)?;
    state.vault(|v| v.import_key(&name, &pem, passphrase.as_deref()))
}

fn read_key_file(path: &str) -> AppResult<Zeroizing<String>> {
    if std::fs::metadata(path)?.len() > MAX_KEY_FILE {
        return Err(AppError::KeyInvalid);
    }
    let pem = String::from_utf8(std::fs::read(path)?).map_err(|_| AppError::KeyInvalid)?;
    Ok(Zeroizing::new(pem))
}

#[tauri::command(async)]
pub fn generate_key(state: State<AppState>, name: String) -> AppResult<Key> {
    state.vault(|v| v.generate_key(&name))
}

/// Where a changed private key comes from.
#[derive(Deserialize)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum KeySource {
    Keep,
    Set(String),
    /// A path, read in Rust like `import_key_file`.
    File(String),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyUpdateInput {
    id: String,
    based_on: Option<i64>,
    name: String,
    private_key: KeySource,
    passphrase: Option<String>,
}

fn with_key_update<T>(
    state: &AppState,
    input: KeyUpdateInput,
    f: impl FnOnce(&Vault, &KeyUpdate) -> AppResult<T>,
) -> AppResult<T> {
    let pem = match input.private_key {
        KeySource::Keep => None,
        KeySource::Set(pem) => Some(Zeroizing::new(pem)),
        KeySource::File(path) => Some(read_key_file(&path)?),
    };
    let passphrase = input.passphrase.map(Zeroizing::new);
    let update = KeyUpdate {
        id: &input.id,
        based_on: input.based_on,
        name: &input.name,
        pem: pem.as_ref().map(|p| p.as_str()),
        passphrase: passphrase.as_ref().map(|p| p.as_str()),
    };
    state.vault(|v| f(v, &update))
}

#[tauri::command(async)]
pub fn update_key(state: State<AppState>, input: KeyUpdateInput) -> AppResult<Key> {
    with_key_update(&state, input, |v, update| v.update_key(update))
}

/// Whether saving would change the public key, so the servers that use it need the new one.
#[tauri::command(async)]
pub fn check_key_update(state: State<AppState>, input: KeyUpdateInput) -> AppResult<bool> {
    with_key_update(&state, input, |v, update| v.changes_public_key(update))
}

#[tauri::command(async)]
pub fn reveal_key_secret(
    state: State<AppState>,
    id: String,
    secret: KeySecret,
) -> AppResult<Option<String>> {
    let value = state.vault(|v| v.key_secret(&id, secret))?;
    Ok(value.map(|v| v.to_string()))
}

/// Writes the private key to a file the user picks, without passing it through the page.
/// `false` = cancelled.
#[tauri::command(async)]
pub fn export_key(app: AppHandle, state: State<AppState>, id: String) -> AppResult<bool> {
    let pem = state
        .vault(|v| v.key_secret(&id, KeySecret::PrivateKey))?
        .ok_or(AppError::KeyInvalid)?;
    let name = state
        .vault(|v| v.keys())?
        .into_iter()
        .find(|k| k.id == id)
        .map(|k| k.name)
        .unwrap_or_default();
    let Some(path) = app
        .dialog()
        .file()
        .set_file_name(key_file::file_name(&name))
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = path
        .into_path()
        .map_err(|e| AppError::Io(std::io::Error::other(e.to_string())))?;
    key_file::write(&path, &pem)?;
    Ok(true)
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
