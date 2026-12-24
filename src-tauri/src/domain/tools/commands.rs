//! Tauri adapters for the tool sidebar.

use super::{Stats, stats};
use crate::domain::ssh::Sessions;
use crate::shared::error::AppResult;
use tauri::State;

#[tauri::command]
pub async fn get_stats(sessions: State<'_, Sessions>, session_id: u64) -> AppResult<Stats> {
    let output = sessions.exec(session_id, &stats::question()).await?;
    stats::parse(&output.stdout)
}
