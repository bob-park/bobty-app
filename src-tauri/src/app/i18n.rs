//! Native (tray / app menu) labels. Frontend strings live in src/shared/i18n.

use crate::app::state::AppState;
use crate::domain::settings::{self, LocalePref};
use tauri::{AppHandle, Manager};

pub struct Labels {
    pub open: &'static str,
    pub settings: &'static str,
    pub settings_menu: &'static str,
    pub check_update: &'static str,
    pub restart_update: &'static str,
    pub quit: &'static str,
    pub cancel: &'static str,
    pub stop_transfers: &'static str,
    pub transfers_running: fn(usize) -> String,
    pub stop_and_quit: &'static str,
}

/// Same rule as the frontend `resolveLocale`: "system" follows the OS language.
pub fn resolve(pref: LocalePref) -> &'static str {
    match pref {
        LocalePref::Ko => "ko",
        LocalePref::En => "en",
        LocalePref::System
            if sys_locale::get_locale().is_some_and(|l| l.to_lowercase().starts_with("ko")) =>
        {
            "ko"
        }
        LocalePref::System => "en",
    }
}

pub fn labels(locale: &str) -> Labels {
    if locale == "ko" {
        Labels {
            open: "열기",
            settings: "설정",
            settings_menu: "설정…",
            check_update: "업데이트 확인",
            restart_update: "업데이트 후 재시작",
            quit: "종료",
            cancel: "취소",
            stop_transfers: "전송을 중단할까요?",
            transfers_running: |n| {
                format!(
                    "전송 {n}개가 진행 중이에요. 지금 종료하면 중단되고, 이어서 보낼 수 없어요."
                )
            },
            stop_and_quit: "중단하고 종료",
        }
    } else {
        Labels {
            open: "Open",
            settings: "Settings",
            settings_menu: "Settings…",
            check_update: "Check for Updates",
            restart_update: "Restart to Update",
            quit: "Quit",
            cancel: "Cancel",
            stop_transfers: "Stop transfers?",
            transfers_running: |n| {
                let are = if n == 1 {
                    "transfer is"
                } else {
                    "transfers are"
                };
                format!("{n} {are} still running. Quitting stops them, and they can't be resumed.")
            },
            stop_and_quit: "Stop and Quit",
        }
    }
}

/// Labels for the stored locale preference.
pub fn current(app: &AppHandle) -> Labels {
    labels(current_locale(app))
}

pub fn current_locale(app: &AppHandle) -> &'static str {
    let pref = app
        .try_state::<AppState>()
        .and_then(|state| settings::locale(&state.db.lock().unwrap()).ok())
        .unwrap_or(LocalePref::System);
    resolve(pref)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::settings::LocalePref;

    #[test]
    fn explicit_pref_wins_over_os() {
        assert_eq!(resolve(LocalePref::Ko), "ko");
        assert_eq!(resolve(LocalePref::En), "en");
    }

    #[test]
    fn korean_labels() {
        assert_eq!(labels("ko").settings, "설정");
        assert_eq!(labels("en").settings, "Settings");
        assert_eq!(labels("xx").quit, "Quit");
    }
}
