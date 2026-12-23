//! Asks before a quit or an update would stop transfers.

use crate::app::i18n;
use crate::domain::files::Queue;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tokio::sync::oneshot;

/// For removing unfinished files from servers.
const CLEAN_UP: Duration = Duration::from_secs(3);

/// The question is on screen, or its answer is being carried out.
#[derive(Default)]
pub struct Asking(AtomicBool);

#[derive(Debug, PartialEq)]
pub enum Decision {
    Go,
    Ask,
    /// The question is already on screen.
    Ignore,
}

pub fn decide(active: usize, asking: bool) -> Decision {
    match (active, asking) {
        (_, true) => Decision::Ignore,
        (0, false) => Decision::Go,
        _ => Decision::Ask,
    }
}

/// True when the app may stop now. Running transfers are cancelled by then.
pub async fn confirm(app: &AppHandle) -> bool {
    let asking = app.state::<Asking>();
    let queue = app.state::<Queue>();
    match decide(queue.active(), asking.0.swap(true, Ordering::Relaxed)) {
        Decision::Ignore => return false,
        Decision::Go => {}
        Decision::Ask => {
            let l = i18n::current(app);
            let (answer, answered) = oneshot::channel();
            let buttons = (l.stop_and_quit.to_string(), l.cancel.to_string());
            app.dialog()
                .message((l.transfers_running)(queue.active()))
                .title(l.stop_transfers)
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(buttons.0, buttons.1))
                .show(move |yes| {
                    let _ = answer.send(yes);
                });
            if !answered.await.unwrap_or(false) {
                asking.0.store(false, Ordering::Relaxed);
                return false;
            }
            queue.cancel_all(CLEAN_UP).await;
        }
    }
    asking.0.store(false, Ordering::Relaxed);
    true
}

pub fn request(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if confirm(&app).await {
            app.exit(0);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_once_and_only_during_transfers() {
        assert_eq!(decide(0, false), Decision::Go);
        assert_eq!(decide(2, false), Decision::Ask);
        assert_eq!(decide(2, true), Decision::Ignore);
        // They ended meanwhile, but the answer still counts.
        assert_eq!(decide(0, true), Decision::Ignore);
    }
}
