//! One system notification for transfers that ended while nobody was looking.

use crate::app::{i18n, window};
use crate::domain::files::{Status, Transfer};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

/// Ends this close together share a notification.
const COLLECT: Duration = Duration::from_secs(1);

/// What happened since the last notification.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct News {
    pub done: usize,
    pub failed: usize,
    pub asks: bool,
}

/// Finds what is new in the list the queue reports.
#[derive(Default)]
pub struct Watcher(HashMap<u64, (bool, bool)>);

impl Watcher {
    pub fn news(&mut self, list: &[Transfer]) -> News {
        let mut news = News::default();
        let mut seen = HashMap::new();
        for t in list {
            let now = (t.status.is_over(), t.question.is_some());
            let (was_over, asked) = self.0.get(&t.id).copied().unwrap_or_default();
            if now.0 && !was_over {
                news.done += usize::from(t.status == Status::Done);
                news.failed += usize::from(t.status == Status::Failed);
            }
            news.asks |= now.1 && !asked;
            seen.insert(t.id, now);
        }
        self.0 = seen;
        news
    }
}

/// `None` when there is nothing to tell.
pub fn summary(news: News, locale: &str) -> Option<String> {
    let News { done, failed, asks } = news;
    let is_korean = locale == "ko";
    let ends = if is_korean {
        match (done, failed) {
            (0, 0) => None,
            (_, 0) => Some(format!("전송 {done}개 완료")),
            (0, _) => Some(format!("전송 {failed}개 실패")),
            _ => Some(format!("전송 {done}개 완료, {failed}개 실패")),
        }
    } else {
        let transfers = |n| if n == 1 { "transfer" } else { "transfers" };
        match (done, failed) {
            (0, 0) => None,
            (_, 0) => Some(format!("{done} {} done", transfers(done))),
            (0, _) => Some(format!("{failed} {} failed", transfers(failed))),
            _ => Some(format!("{done} {} done, {failed} failed", transfers(done))),
        }
    };
    let question = asks.then(|| {
        if is_korean {
            "전송이 답을 기다리고 있어요".to_string()
        } else {
            "A transfer is waiting for your answer".to_string()
        }
    });
    let parts: Vec<_> = ends.into_iter().chain(question).collect();
    (!parts.is_empty()).then(|| parts.join(". "))
}

#[derive(Default)]
pub struct Notifier(Mutex<(Watcher, News)>);

/// Called with every list of the queue, inside the async runtime.
pub fn hear(app: &AppHandle, list: &[Transfer]) {
    let notifier = app.state::<Notifier>();
    let mut state = notifier.0.lock().unwrap();
    let new = state.0.news(list);
    if new == News::default() {
        return;
    }
    let is_first = state.1 == News::default();
    state.1.done += new.done;
    state.1.failed += new.failed;
    state.1.asks |= new.asks;
    if is_first {
        let app = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(COLLECT).await;
            let news = std::mem::take(&mut app.state::<Notifier>().0.lock().unwrap().1);
            tell(&app, news);
        });
    }
}

fn tell(app: &AppHandle, news: News) {
    let window = app.get_webview_window(window::MAIN);
    let is_seen =
        window.is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false));
    if is_seen {
        return;
    }
    if let Some(body) = summary(news, i18n::current_locale(app)) {
        let notification = app.notification().builder().title("Bobty").body(body);
        if let Err(e) = notification.show() {
            log::warn!("no notification: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::files::{Direction, Question, Status};

    fn transfer(id: u64, status: Status, asks: bool) -> Transfer {
        Transfer {
            id,
            host_id: "h".into(),
            host_name: "h".into(),
            direction: Direction::Upload,
            name: "a".into(),
            is_folder: false,
            folder: "/".into(),
            status,
            done_bytes: 0,
            total_bytes: 0,
            bytes_per_second: 0,
            done_files: 0,
            total_files: 0,
            skipped_links: 0,
            skipped_files: 0,
            failed_files: 0,
            failures: vec![],
            question: asks.then(|| Question::Unsafe {
                id: 9,
                path: "/a".into(),
            }),
            local_path: None,
        }
    }

    #[test]
    fn tells_each_end_and_question_once() {
        let mut w = Watcher::default();
        let news = |done, failed, asks| News { done, failed, asks };
        let running = [
            transfer(1, Status::Running, false),
            transfer(2, Status::Running, true),
        ];
        assert_eq!(w.news(&running), news(0, 0, true));
        assert_eq!(w.news(&running), news(0, 0, false));
        let over = [
            transfer(1, Status::Done, false),
            transfer(2, Status::Failed, false),
            transfer(3, Status::Done, false),
            transfer(4, Status::Cancelled, false),
        ];
        assert_eq!(w.news(&over), news(2, 1, false));
        assert_eq!(w.news(&over), news(0, 0, false));
        // Tried again.
        w.news(&[transfer(2, Status::Running, false)]);
        assert_eq!(
            w.news(&[transfer(2, Status::Done, false)]),
            news(1, 0, false)
        );
    }

    #[test]
    fn summary_in_both_languages() {
        let text = |done, failed, asks, locale| summary(News { done, failed, asks }, locale);
        let is = |t: Option<String>, expected: &str| assert_eq!(t.as_deref(), Some(expected));
        is(text(1, 0, false, "ko"), "전송 1개 완료");
        is(text(3, 0, false, "ko"), "전송 3개 완료");
        is(text(2, 1, false, "ko"), "전송 2개 완료, 1개 실패");
        is(text(0, 2, false, "ko"), "전송 2개 실패");
        is(text(0, 0, true, "ko"), "전송이 답을 기다리고 있어요");
        is(
            text(1, 0, true, "ko"),
            "전송 1개 완료. 전송이 답을 기다리고 있어요",
        );
        is(text(1, 0, false, "en"), "1 transfer done");
        is(text(2, 1, false, "en"), "2 transfers done, 1 failed");
        is(text(0, 1, false, "en"), "1 transfer failed");
        is(
            text(0, 0, true, "en"),
            "A transfer is waiting for your answer",
        );
        assert_eq!(text(0, 0, false, "en"), None);
    }
}
