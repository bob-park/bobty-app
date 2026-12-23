//! Asks before a quit or an update would stop transfers. The question is a dialog of the main window.

use crate::app::window;
use crate::domain::files::Queue;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::oneshot;

/// Payload: how many transfers are running.
pub const CONFIRM_QUIT: &str = "app://confirm-quit";

/// For removing unfinished files from servers.
const CLEAN_UP: Duration = Duration::from_secs(3);

/// The question on screen, waiting for its answer.
#[derive(Default)]
pub struct Asking(Mutex<Option<oneshot::Sender<bool>>>);

#[derive(Debug, PartialEq)]
pub enum Decision {
    Go,
    Ask,
    /// The question is already on screen. Only bring it to the front.
    ShowAgain,
}

pub fn decide(active: usize, asking: bool) -> Decision {
    match (active, asking) {
        (0, _) => Decision::Go,
        (_, true) => Decision::ShowAgain,
        _ => Decision::Ask,
    }
}

/// True when the app may stop now. Running transfers are cancelled by then.
pub async fn confirm(app: &AppHandle) -> bool {
    let queue = app.state::<Queue>();
    let answered = {
        let asking = app.state::<Asking>();
        let mut asking = asking.0.lock().unwrap();
        match decide(queue.active(), asking.is_some()) {
            Decision::Go => return true,
            Decision::ShowAgain => None,
            Decision::Ask => {
                let (answer, answered) = oneshot::channel();
                *asking = Some(answer);
                Some(answered)
            }
        }
    };
    window::show_main(app);
    let _ = app.emit_to(window::MAIN, CONFIRM_QUIT, queue.active());
    let Some(answered) = answered else {
        return false;
    };
    if !answered.await.unwrap_or(false) {
        return false;
    }
    queue.cancel_all(CLEAN_UP).await;
    true
}

#[tauri::command]
pub fn answer_quit(asking: State<Asking>, quit: bool) {
    if let Some(answer) = asking.0.lock().unwrap().take() {
        let _ = answer.send(quit);
    }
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
        assert_eq!(decide(2, true), Decision::ShowAgain);
        // They ended while the question was open.
        assert_eq!(decide(0, true), Decision::Go);
    }
}
