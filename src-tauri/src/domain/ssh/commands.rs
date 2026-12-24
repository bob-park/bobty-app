//! Tauri adapters: a pane's output `Channel`, and prompts the page answers.

use super::{
    Answer, BoxFuture, ConnectionInfo, Delegate, FileLinks, Output, Prompt, SessionEvent, Sessions,
    Target,
};
use crate::app::state::AppState;
use crate::domain::tools::docker::PaneTask;
use crate::domain::vault::{HostKeyCheck, KnownHost};
use crate::shared::error::AppResult;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::oneshot;
use zeroize::Zeroizing;

/// Payload: `ConnectionInfo[]`.
/// Something other than the page changed a server.
pub const HOSTS_CHANGED: &str = "vault://hosts";
pub const CONNECTIONS: &str = "ssh://connections";

/// Prompts waiting for an answer from the page.
#[derive(Default)]
pub struct Prompts {
    next_id: AtomicU64,
    waiting: Mutex<HashMap<u64, oneshot::Sender<Answer>>>,
}

#[derive(Deserialize)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum AnswerInput {
    Accept,
    Text(Vec<String>),
    Cancel,
}

struct Page(Channel<InvokeResponseBody>);

impl Output for Page {
    fn data(&self, bytes: Vec<u8>) -> bool {
        self.0.send(InvokeResponseBody::Raw(bytes)).is_ok()
    }

    fn event(&self, event: SessionEvent) -> bool {
        let json = serde_json::to_string(&event).expect("events serialize");
        self.0.send(InvokeResponseBody::Json(json)).is_ok()
    }
}

struct PageDelegate {
    app: AppHandle,
    page: Arc<Page>,
}

/// Forgets the prompt when its pane closes before an answer.
struct Waiting<'a>(&'a Prompts, u64);

impl Drop for Waiting<'_> {
    fn drop(&mut self) {
        self.0.waiting.lock().unwrap().remove(&self.1);
    }
}

impl Delegate for PageDelegate {
    fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer> {
        Box::pin(async move {
            let prompts = self.app.state::<Prompts>();
            let prompt_id = prompts.next_id.fetch_add(1, Ordering::Relaxed);
            let (answer, answered) = oneshot::channel();
            prompts.waiting.lock().unwrap().insert(prompt_id, answer);
            let _waiting = Waiting(&prompts, prompt_id);
            if !self.page.event(SessionEvent::Prompt { prompt_id, prompt }) {
                return Answer::Cancel;
            }
            answered.await.unwrap_or(Answer::Cancel)
        })
    }

    fn known_host(&self, address: &str, port: u16) -> AppResult<Option<KnownHost>> {
        let state = self.app.state::<AppState>();
        state.vault(|v| v.known_host(address, port))
    }

    fn check_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<HostKeyCheck> {
        let state = self.app.state::<AppState>();
        state.vault(|v| v.check_host_key(address, port, key))
    }

    fn trust_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<()> {
        let state = self.app.state::<AppState>();
        state.vault(|v| v.trust_host_key(address, port, key))
    }

    fn found_os(&self, host_id: &str, os: &str) {
        let state = self.app.state::<AppState>();
        match state.vault(|v| v.set_host_os(host_id, os)) {
            Ok(true) => {
                let _ = self.app.emit(HOSTS_CHANGED, ());
            }
            Ok(false) => {}
            Err(e) => log::warn!("system of a server not saved: {e}"),
        }
    }
}

/// Keeps the server's file connection open until `close_files`. Sends the events of a terminal.
#[tauri::command(async)]
pub fn open_files(
    app: AppHandle,
    state: State<AppState>,
    links: State<FileLinks>,
    host_id: String,
    on_event: Channel<InvokeResponseBody>,
) -> AppResult<u64> {
    let (host, credentials) = state.vault(|v| v.credentials(&host_id))?;
    let target = Target::from(&host);
    let page = Arc::new(Page(on_event));
    let delegate = Arc::new(PageDelegate {
        app,
        page: page.clone(),
    });
    Ok(links.open_view(target, credentials, delegate, page))
}

#[tauri::command]
pub fn close_files(links: State<FileLinks>, view_id: u64) {
    links.close_view(view_id);
}

#[tauri::command(async)]
pub fn open_terminal(
    app: AppHandle,
    state: State<AppState>,
    sessions: State<Sessions>,
    host_id: String,
    task: Option<PaneTask>,
    cols: u32,
    rows: u32,
    on_output: Channel<InvokeResponseBody>,
) -> AppResult<u64> {
    let command = task.map(|t| t.command()).transpose()?;
    let (host, credentials) = state.vault(|v| v.credentials(&host_id))?;
    let target = Target::from(&host);
    let page = Arc::new(Page(on_output));
    let delegate = Arc::new(PageDelegate {
        app,
        page: page.clone(),
    });
    let size = (cols, rows);
    Ok(sessions.open_task(target, credentials, size, command, delegate, page))
}

#[tauri::command]
pub fn answer_prompt(prompts: State<Prompts>, prompt_id: u64, answer: AnswerInput) {
    if let Some(waiting) = prompts.waiting.lock().unwrap().remove(&prompt_id) {
        let _ = waiting.send(match answer {
            AnswerInput::Accept => Answer::Accept,
            AnswerInput::Text(t) => Answer::Text(t.into_iter().map(Zeroizing::new).collect()),
            AnswerInput::Cancel => Answer::Cancel,
        });
    }
}

#[tauri::command]
pub fn write_terminal(sessions: State<Sessions>, session_id: u64, data: String) -> AppResult<()> {
    sessions.write(session_id, data.into_bytes())
}

#[tauri::command]
pub fn resize_terminal(
    sessions: State<Sessions>,
    session_id: u64,
    cols: u32,
    rows: u32,
) -> AppResult<()> {
    sessions.resize(session_id, cols, rows)
}

#[tauri::command]
pub fn ack_terminal(sessions: State<Sessions>, session_id: u64, bytes: usize) {
    sessions.ack(session_id, bytes);
}

#[tauri::command]
pub fn close_terminal(sessions: State<Sessions>, session_id: u64) {
    sessions.close(session_id);
}

#[tauri::command]
pub fn close_all_terminals(sessions: State<Sessions>, links: State<FileLinks>) {
    sessions.close_all();
    links.close_views();
}

#[tauri::command]
pub fn get_connections(sessions: State<Sessions>) -> Vec<ConnectionInfo> {
    sessions.connections()
}
