//! Tauri adapters for both panes and the transfer queue.

use super::{
    Choice, Direction, FileEntry, Folder, HistoryEntry, Queue, Request, Transfer, history, local,
    names,
};
use crate::app::state::AppState;
use crate::domain::ssh::{FileLinks, LinkUse, Remote, RemoteEntry, RemotePath, Target};
use crate::shared::error::{AppError, AppResult};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// Payload: `Transfer[]`.
pub const TRANSFERS: &str = "files://transfers";

/// No payload: a transfer was added to the history.
pub const HISTORY: &str = "files://history";

/// Without a path: the home folder.
#[tauri::command(async)]
pub fn list_local(app: AppHandle, path: Option<String>) -> AppResult<Folder> {
    let path = match path {
        Some(path) => PathBuf::from(path),
        None => app.path().home_dir().map_err(|_| AppError::NotFound)?,
    };
    local::list(&path)
}

/// The path to open for what someone typed while `folder` was shown.
#[tauri::command(async)]
pub fn find_local_folder(app: AppHandle, folder: String, text: String) -> AppResult<String> {
    let home = app.path().home_dir().map_err(|_| AppError::NotFound)?;
    local::find_folder(&home, Path::new(&folder), &text)
}

#[tauri::command(async)]
pub fn create_local_folder(folder: String, name: String) -> AppResult<()> {
    local::create_folder(Path::new(&folder), &name)
}

#[tauri::command(async)]
pub fn rename_local(path: String, name: String) -> AppResult<()> {
    local::rename(Path::new(&path), &name)
}

/// The connection a view keeps open. Never opens one, so it never asks.
fn link(state: &AppState, links: &FileLinks, host_id: &str) -> AppResult<LinkUse> {
    let host = state.vault(|v| v.host(host_id))?;
    links
        .current(&Target::from(&host))
        .ok_or(AppError::Disconnected)
}

/// Without a path: where the server puts the user after login.
#[tauri::command]
pub async fn list_remote(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    path: Option<String>,
) -> AppResult<Folder> {
    let link = link(&state, &links, &host_id)?;
    let path = match path {
        Some(path) => RemotePath::parse(&path)?,
        None => link.remote.home().await?,
    };
    let entries = link.remote.list(&path).await?;
    Ok(Folder {
        path: path.text(),
        shown: path.display(),
        parent: path.parent().map(|p| p.text()),
        entries: entries.into_iter().map(FileEntry::from).collect(),
    })
}

impl From<RemoteEntry> for FileEntry {
    fn from(e: RemoteEntry) -> Self {
        Self {
            path: e.path.text(),
            is_hidden: e.name.starts_with('.'),
            name: e.name,
            kind: e.kind,
            leads_to_folder: e.leads_to_folder,
            size: e.size,
            modified: e.modified,
        }
    }
}

#[tauri::command]
pub async fn find_remote_folder(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    folder: String,
    text: String,
) -> AppResult<RemotePath> {
    let link = link(&state, &links, &host_id)?;
    let folder = RemotePath::parse(&folder)?;
    link.remote.find_folder(&folder, &text).await
}

#[tauri::command]
pub async fn create_remote_folder(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    folder: String,
    name: String,
) -> AppResult<()> {
    names::check_remote(&name)?;
    let link = link(&state, &links, &host_id)?;
    let path = RemotePath::parse(&folder)?.join(name.as_bytes());
    link.remote.create_folder(&path).await
}

#[tauri::command]
pub async fn create_remote_file(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    folder: String,
    name: String,
) -> AppResult<()> {
    names::check_remote(&name)?;
    let link = link(&state, &links, &host_id)?;
    let path = RemotePath::parse(&folder)?.join(name.as_bytes());
    link.remote.create_file(&path).await
}

#[tauri::command(async)]
pub fn pick_upload_files(app: AppHandle) -> Option<Vec<String>> {
    let files = app.dialog().file().blocking_pick_files()?;
    Some(files.iter().map(ToString::to_string).collect())
}

#[tauri::command]
pub fn get_downloads_folder(app: AppHandle) -> AppResult<String> {
    let path = app.path().download_dir().map_err(|_| AppError::NotFound)?;
    path.into_os_string()
        .into_string()
        .map_err(|_| AppError::BadName)
}

#[tauri::command]
pub async fn rename_remote(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    path: String,
    name: String,
) -> AppResult<()> {
    names::check_remote(&name)?;
    let link = link(&state, &links, &host_id)?;
    let path = RemotePath::parse(&path)?;
    let folder = path.parent().ok_or(AppError::BadName)?;
    link.remote
        .rename_new(&path, &folder.join(name.as_bytes()))
        .await
}

/// Folders with everything in them. The page has asked the user.
#[tauri::command]
pub async fn delete_remote(
    state: State<'_, AppState>,
    links: State<'_, FileLinks>,
    host_id: String,
    paths: Vec<String>,
) -> AppResult<()> {
    let link = link(&state, &links, &host_id)?;
    let remote: &Remote = &link.remote;
    for path in paths {
        match remote.remove_tree(&RemotePath::parse(&path)?).await {
            // Somebody else was faster.
            Ok(()) | Err(AppError::NotFound) => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

#[tauri::command(async)]
pub fn start_transfer(
    state: State<AppState>,
    queue: State<Queue>,
    host_id: String,
    direction: Direction,
    sources: Vec<String>,
    folder: String,
) -> AppResult<()> {
    let host = state.vault(|v| v.host(&host_id))?;
    queue.start(Request {
        target: Target::from(&host),
        host_name: host.name,
        direction,
        sources,
        folder,
    })
}

#[tauri::command]
pub fn answer_transfer(
    queue: State<Queue>,
    id: u64,
    question_id: u64,
    choice: Choice,
    for_all: bool,
) {
    queue.answer(id, question_id, choice, for_all);
}

#[tauri::command]
pub fn cancel_transfer(queue: State<Queue>, id: u64) {
    queue.cancel(id);
}

#[tauri::command(async)]
pub fn retry_transfer(queue: State<Queue>, id: u64) {
    queue.retry_failed(id);
}

#[tauri::command]
pub fn clear_transfers(queue: State<Queue>, ids: Vec<u64>) {
    queue.clear(&ids);
}

#[tauri::command]
pub fn get_transfers(queue: State<Queue>) -> Vec<Transfer> {
    queue.list()
}

#[tauri::command(async)]
pub fn show_in_finder(queue: State<Queue>, id: u64) -> AppResult<()> {
    let transfer = queue.list().into_iter().find(|t| t.id == id);
    reveal(transfer.and_then(|t| t.local_path))
}

fn reveal(path: Option<String>) -> AppResult<()> {
    let path = path.filter(|p| Path::new(p).exists());
    tauri_plugin_opener::reveal_item_in_dir(path.ok_or(AppError::NotFound)?)
        .map_err(|e| AppError::Io(std::io::Error::other(e)))
}

#[tauri::command(async)]
pub fn get_transfer_history(state: State<AppState>) -> AppResult<Vec<HistoryEntry>> {
    history::list(&state.db.lock().unwrap())
}

#[tauri::command(async)]
pub fn clear_transfer_history(state: State<AppState>) -> AppResult<()> {
    history::clear(&state.db.lock().unwrap())
}

#[tauri::command(async)]
pub fn show_history_in_finder(state: State<AppState>, id: String) -> AppResult<()> {
    let path = history::local_path(&state.db.lock().unwrap(), &id)?;
    reveal(path)
}
