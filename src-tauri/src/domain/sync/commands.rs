//! Thin Tauri adapters over the sync engine, and the loop that syncs by itself.

use super::{Counts, Device, Engine, Notice, SyncStatus};
use crate::app::{i18n, state::AppState};
use crate::shared::error::{AppError, AppResult};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use zeroize::Zeroizing;

pub const STATUS: &str = "sync://status";
/// A sync changed the vault, so the lists are out of date.
pub const APPLIED: &str = "sync://applied";

const AFTER_CHANGE: Duration = Duration::from_secs(5);
const EVERY: Duration = Duration::from_secs(5 * 60);

pub fn tell(app: &AppHandle, notice: Notice) {
    let _ = match notice {
        Notice::Status(status) => app.emit(STATUS, status),
        Notice::Applied => app.emit(APPLIED, ()),
    };
}

fn device<'a>(app: &AppHandle, state: &'a AppState) -> Device<'a> {
    Device {
        db: &state.db,
        local: &*state.key_store,
        sync: &*state.sync_store,
        copy_suffix: i18n::current(app).copy_suffix,
    }
}

/// Syncs at the start, 5 s after the last change and every 5 minutes. Pauses when only the user
/// can go on.
pub async fn run(app: AppHandle) {
    let state = app.state::<AppState>();
    let engine = app.state::<Engine>();
    let mut changed = false;
    loop {
        if !engine.is_stopped(changed)
            && let Err(e) = engine.sync(device(&app, &state)).await
        {
            log::warn!("sync failed: {e}");
        }
        changed = tokio::time::timeout(EVERY, state.changed.notified())
            .await
            .is_ok();
        if changed {
            while tokio::time::timeout(AFTER_CHANGE, state.changed.notified())
                .await
                .is_ok()
            {}
        }
    }
}

#[tauri::command]
pub fn get_sync_status(app: AppHandle, state: State<AppState>) -> AppResult<SyncStatus> {
    app.state::<Engine>().status(device(&app, &state))
}

#[tauri::command]
pub async fn look_for_vault(engine: State<'_, Engine>, token: String) -> AppResult<Option<String>> {
    engine.look(&Zeroizing::new(token)).await
}

/// Without a token it uses the stored one.
#[tauri::command]
pub async fn unlock_vault(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
    token: Option<String>,
    passphrase: String,
) -> AppResult<Counts> {
    let (token, passphrase) = (token.map(Zeroizing::new), Zeroizing::new(passphrase));
    let token = token.as_ref().map(|t| t.as_str());
    engine
        .unlock(device(&app, &state), token, &passphrase)
        .await
}

#[tauri::command]
pub async fn import_vault(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
) -> AppResult<SyncStatus> {
    engine.import(device(&app, &state)).await
}

#[tauri::command]
pub async fn start_sync(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
    token: Option<String>,
    passphrase: String,
) -> AppResult<SyncStatus> {
    let (token, passphrase) = (token.map(Zeroizing::new), Zeroizing::new(passphrase));
    let token = token.as_ref().map(|t| t.as_str());
    engine.start(device(&app, &state), token, &passphrase).await
}

#[tauri::command]
pub async fn sync_now(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
) -> AppResult<SyncStatus> {
    engine.sync(device(&app, &state)).await
}

/// Switching it on syncs at once.
#[tauri::command]
pub async fn set_sync_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
    enabled: bool,
) -> AppResult<SyncStatus> {
    let status = engine.set_enabled(device(&app, &state), enabled)?;
    match enabled {
        true => engine.sync(device(&app, &state)).await,
        false => Ok(status),
    }
}

#[tauri::command]
pub async fn change_sync_token(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
    token: String,
) -> AppResult<SyncStatus> {
    let token = Zeroizing::new(token);
    engine.change_token(device(&app, &state), &token).await
}

#[tauri::command]
pub async fn change_sync_passphrase(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
    passphrase: String,
) -> AppResult<SyncStatus> {
    let passphrase = Zeroizing::new(passphrase);
    let device = device(&app, &state);
    engine.change_passphrase(device, &passphrase).await
}

#[tauri::command]
pub async fn disconnect_sync(
    app: AppHandle,
    state: State<'_, AppState>,
    engine: State<'_, Engine>,
) -> AppResult<SyncStatus> {
    engine.disconnect(device(&app, &state)).await
}

/// The page can't choose the address.
#[tauri::command]
pub fn open_token_page() -> AppResult<()> {
    open("https://github.com/settings/tokens/new?scopes=gist&description=Bobty")
}

#[tauri::command]
pub fn open_gist_page() -> AppResult<()> {
    open("https://gist.github.com/mine")
}

fn open(url: &str) -> AppResult<()> {
    tauri_plugin_opener::open_url(url, None::<&str>)
        .map_err(|e| AppError::Io(std::io::Error::other(e)))
}
