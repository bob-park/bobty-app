//! Tauri adapters for the tool sidebar.

use super::docker::{self, Action, Item, Kind};
use super::{Processes, Stats, processes, stats};
use crate::domain::ssh::Sessions;
use crate::shared::error::AppResult;
use std::time::Duration;
use tauri::State;

/// `docker stop` alone waits 10 s before it kills.
const ACTION_LIMIT: Duration = Duration::from_secs(30);

#[tauri::command]
pub async fn get_stats(sessions: State<'_, Sessions>, session_id: u64) -> AppResult<Stats> {
    let output = sessions.exec(session_id, &stats::question()).await?;
    stats::parse(&output.stdout)
}

#[tauri::command]
pub async fn get_processes(sessions: State<'_, Sessions>, session_id: u64) -> AppResult<Processes> {
    let output = sessions.exec(session_id, &processes::question()).await?;
    processes::parse(&output.stdout)
}

#[tauri::command]
pub async fn get_docker(
    sessions: State<'_, Sessions>,
    session_id: u64,
    kind: Kind,
) -> AppResult<Vec<Item>> {
    let output = sessions
        .exec(session_id, &docker::list_script(kind))
        .await?;
    Ok(docker::parse(kind, &docker::check(output)?))
}

#[tauri::command]
pub async fn run_docker(
    sessions: State<'_, Sessions>,
    session_id: u64,
    action: Action,
    id: String,
) -> AppResult<()> {
    let script = docker::action_script(action, &id)?;
    let output = sessions.exec_for(ACTION_LIMIT, session_id, &script).await?;
    docker::check(output).map(drop)
}
