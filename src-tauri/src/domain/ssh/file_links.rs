//! One SFTP connection per server, shared by every view and transfer, apart from the terminals:
//! it outlives them, and a big transfer doesn't slow down typing.

use super::connect::connect;
use super::model::{Delegate, Output, Reason, SessionEvent, Target};
use super::os;
use super::remote::Remote;
use super::sessions::Sessions;
use crate::domain::vault::Credentials;
use crate::shared::error::{AppError, AppResult};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;
use tokio::sync::oneshot;
use tokio::time::timeout;

/// For the first answer of a connection that was open already, e.g. after sleep.
const CHECK_LIMIT: Duration = Duration::from_secs(if cfg!(test) { 1 } else { 10 });
/// How soon a view notices a lost connection.
const WATCH_EVERY: Duration = Duration::from_millis(500);

#[derive(Clone)]
pub struct FileLinks(Arc<Inner>);

struct Inner {
    idle: Duration,
    sessions: Sessions,
    slots: Mutex<HashMap<Target, Arc<Slot>>>,
    next_view: AtomicU64,
    /// Dropping the sender closes the view.
    views: Mutex<HashMap<u64, oneshot::Sender<()>>>,
}

#[derive(Default)]
struct Slot {
    /// Makes everyone who opens together wait for one login.
    connecting: tokio::sync::Mutex<()>,
    link: Mutex<Weak<Link>>,
}

struct Link {
    remote: Remote,
    credentials: Credentials,
}

/// The connection stays while one of these exists, and the idle time longer.
pub struct LinkUse {
    pub remote: Remote,
    link: Arc<Link>,
    idle: Duration,
    runtime: tokio::runtime::Handle,
}

impl LinkUse {
    fn new(link: Arc<Link>, idle: Duration) -> Self {
        Self {
            remote: link.remote.clone(),
            link,
            idle,
            runtime: tokio::runtime::Handle::current(),
        }
    }
}

impl Drop for LinkUse {
    fn drop(&mut self) {
        let (link, idle) = (self.link.clone(), self.idle);
        self.runtime.spawn(async move {
            tokio::time::sleep(idle).await;
            drop(link);
        });
    }
}

impl FileLinks {
    pub fn new(idle: Duration, sessions: Sessions) -> Self {
        Self(Arc::new(Inner {
            idle,
            sessions,
            slots: Mutex::default(),
            next_view: AtomicU64::new(1),
            views: Mutex::default(),
        }))
    }

    /// The live connection, or a new one, which may ask the user.
    pub async fn open(
        &self,
        target: &Target,
        credentials: Credentials,
        delegate: Arc<dyn Delegate>,
    ) -> AppResult<LinkUse> {
        let slot = self.slot(target);
        let _connecting = slot.connecting.lock().await;
        let mut credentials = credentials;
        if let Some(open) = self.current(target) {
            if matches!(timeout(CHECK_LIMIT, open.remote.home()).await, Ok(Ok(_))) {
                return Ok(open);
            }
            // These worked, and may hold a password the user typed.
            credentials = open.link.credentials.clone();
        }
        let mut reason = None;
        if let Some(used) = self.0.sessions.credentials(target) {
            credentials = used;
            reason = Some(Reason::Files);
        }
        let (handle, credentials) = connect(target, &credentials, reason, delegate.clone()).await?;
        let handle = Arc::new(handle);
        let remote = Remote::open(handle.clone()).await?;
        os::detect(handle, target, delegate);
        let link = Arc::new(Link {
            remote,
            credentials,
        });
        *slot.link.lock().unwrap() = Arc::downgrade(&link);
        Ok(LinkUse::new(link, self.0.idle))
    }

    /// Never connects and never asks. Must run inside the async runtime.
    pub fn current(&self, target: &Target) -> Option<LinkUse> {
        let link = self.slot(target).link.lock().unwrap().upgrade()?;
        (!link.remote.is_closed()).then(|| LinkUse::new(link, self.0.idle))
    }

    fn slot(&self, target: &Target) -> Arc<Slot> {
        let mut slots = self.0.slots.lock().unwrap();
        slots.entry(target.clone()).or_default().clone()
    }

    /// Keeps the connection open for a screen. Returns at once; progress arrives as events. Must
    /// run inside the async runtime.
    pub fn open_view(
        &self,
        target: Target,
        credentials: Credentials,
        delegate: Arc<dyn Delegate>,
        output: Arc<dyn Output>,
    ) -> u64 {
        let links = self.clone();
        let id = links.0.next_view.fetch_add(1, Ordering::Relaxed);
        let (open, closed) = oneshot::channel();
        links.0.views.lock().unwrap().insert(id, open);
        tokio::spawn(async move {
            output.event(SessionEvent::Connecting);
            let work = async {
                let link = links.open(&target, credentials, delegate).await?;
                output.event(SessionEvent::Connected);
                while !link.remote.is_closed() {
                    tokio::time::sleep(WATCH_EVERY).await;
                }
                Err::<(), _>(AppError::Disconnected)
            };
            let code = tokio::select! {
                r = work => r.err().map(|e| {
                    log::info!("files of {}: {e}", target.address);
                    e.code()
                }),
                _ = closed => None,
            };
            output.event(SessionEvent::Closed { code });
            links.close_view(id);
        });
        id
    }

    pub fn close_view(&self, id: u64) {
        self.0.views.lock().unwrap().remove(&id);
    }

    pub fn close_views(&self) {
        self.0.views.lock().unwrap().clear();
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::domain::ssh::test_server::*;
    use crate::domain::ssh::test_sftp::SftpOptions;
    use zeroize::Zeroizing;

    async fn until(what: &str, check: impl Fn() -> bool) {
        for _ in 0..500 {
            if check() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("timed out: {what}");
    }

    #[derive(Default)]
    struct Page(Mutex<Vec<SessionEvent>>);

    impl Output for Page {
        fn data(&self, _: Vec<u8>) -> bool {
            true
        }
        fn event(&self, event: SessionEvent) -> bool {
            self.0.lock().unwrap().push(event);
            true
        }
    }

    impl Page {
        fn last(&self) -> Option<SessionEvent> {
            self.0.lock().unwrap().last().cloned()
        }
    }

    async fn server() -> TestServer {
        TestServer::start(Options {
            sftp: Some(SftpOptions::default()),
            ..Default::default()
        })
        .await
    }

    fn links(idle: u64) -> (FileLinks, Sessions) {
        let sessions = crate::domain::ssh::sessions::tests::sessions();
        let idle = Duration::from_millis(idle);
        (FileLinks::new(idle, sessions.clone()), sessions)
    }

    async fn terminal(s: &Sessions, server: &TestServer, d: Arc<TestDelegate>) -> u64 {
        let page = Arc::new(Page::default());
        let id = s.open(server.target(), Credentials::Ask, (80, 24), d, page.clone());
        until("terminal", || page.last() == Some(SessionEvent::Connected)).await;
        id
    }

    fn logins(server: &TestServer) -> usize {
        server.log.lock().unwrap().logins
    }

    #[tokio::test]
    async fn views_and_jobs_share_one_connection() {
        let server = server().await;
        let (links, _) = links(50);
        let d = TestDelegate::answering(&["right"]);
        let target = server.target();
        let open = || links.open(&target, Credentials::Ask, d.clone());
        let (a, b, c) = tokio::join!(open(), open(), open());
        for link in [a, b, c] {
            link.unwrap().remote.home().await.unwrap();
        }
        assert_eq!(logins(&server), 1);
        assert_eq!(d.asked().len(), 2, "one host key, one password");
    }

    #[tokio::test]
    async fn tells_which_system_the_server_runs() {
        let server = TestServer::start(Options {
            sftp: Some(SftpOptions::default()),
            os: Some("Linux\n"),
            ..Default::default()
        })
        .await;
        let (links, _) = links(50);
        let d = TestDelegate::answering(&["right"]);
        let _open = links
            .open(&server.target(), Credentials::Ask, d.clone())
            .await
            .unwrap();
        until("system", || d.os.lock().unwrap().is_some()).await;
        assert_eq!(d.os.lock().unwrap().as_ref().unwrap().1, "linux");
    }

    #[tokio::test]
    async fn is_separate_from_the_terminal() {
        let server = server().await;
        let (links, sessions) = links(50);
        let d = TestDelegate::answering(&["right"]);
        let id = terminal(&sessions, &server, d.clone()).await;
        let files = links.open(&server.target(), Credentials::Ask, d).await;
        let files = files.unwrap();
        assert_eq!(logins(&server), 2);
        sessions.close(id);
        until("terminal gone", || server.log.lock().unwrap().open == 1).await;
        files.remote.home().await.unwrap();
        assert_eq!(sessions.connections().len(), 0);
    }

    #[tokio::test]
    async fn reuses_a_password_typed_for_the_terminal() {
        let server = server().await;
        let (links, sessions) = links(50);
        let d = TestDelegate::answering(&["right"]);
        terminal(&sessions, &server, d.clone()).await;
        let asked = d.asked().len();
        links
            .open(&server.target(), Credentials::Ask, d.clone())
            .await
            .unwrap();
        assert_eq!(d.asked().len(), asked);
    }

    #[tokio::test]
    async fn a_second_login_says_that_it_is_for_files() {
        for with_terminal in [false, true] {
            let server = TestServer::start(Options {
                sftp: Some(SftpOptions::default()),
                questions: vec![("Code: ", "123456")],
                second: Some(russh::MethodKind::KeyboardInteractive),
                ..Default::default()
            })
            .await;
            let (links, sessions) = links(50);
            let d = TestDelegate::answering(&["right", "123456", "123456"]);
            if with_terminal {
                terminal(&sessions, &server, d.clone()).await;
            }
            links
                .open(&server.target(), Credentials::Ask, d.clone())
                .await
                .unwrap();
            let last = d.asked().pop();
            let Some(super::super::Prompt::Questions { reason, .. }) = last else {
                panic!("{last:?}");
            };
            assert_eq!(reason, with_terminal.then_some(Reason::Files));
        }
    }

    #[tokio::test]
    async fn disconnects_after_the_idle_time() {
        let server = server().await;
        let (links, _) = links(200);
        let open = || {
            let password = Credentials::Password(Zeroizing::new("right".into()));
            let (links, target) = (links.clone(), server.target());
            async move {
                let d = TestDelegate::answering(&[]);
                links.open(&target, password, d).await.unwrap()
            }
        };
        let (first, second) = (open().await, open().await);
        drop(first);
        tokio::time::sleep(Duration::from_millis(400)).await;
        assert_eq!(server.log.lock().unwrap().open, 1, "still in use");
        drop(second);
        tokio::time::sleep(Duration::from_millis(50)).await;
        drop(open().await);
        assert_eq!(logins(&server), 1, "reopened in time");
        until("idle", || server.log.lock().unwrap().open == 0).await;
        assert!(links.current(&server.target()).is_none());
    }

    #[tokio::test]
    async fn current_returns_none_after_a_lost_connection() {
        let server = server().await;
        let (links, _) = links(5000);
        let target = server.target();
        assert!(links.current(&target).is_none(), "never connects");
        let d = TestDelegate::answering(&["right"]);
        let _used = links.open(&target, Credentials::Ask, d).await.unwrap();
        assert!(links.current(&target).is_some());
        server.kill();
        until("lost", || links.current(&target).is_none()).await;
    }

    #[tokio::test]
    async fn a_view_reports_the_connection_until_it_is_lost() {
        let server = server().await;
        let (links, _) = links(50);
        let page = Arc::new(Page::default());
        let d = TestDelegate::answering(&["right"]);
        links.open_view(server.target(), Credentials::Ask, d, page.clone());
        until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        assert_eq!(page.0.lock().unwrap()[0], SessionEvent::Connecting);
        server.kill();
        let code = Some("DISCONNECTED");
        let lost = Some(SessionEvent::Closed { code });
        until("closed", || page.last() == lost).await;
    }

    #[tokio::test]
    async fn closing_a_view_lets_the_connection_go() {
        let server = server().await;
        let (links, _) = links(50);
        let page = Arc::new(Page::default());
        let d = TestDelegate::answering(&["right"]);
        let id = links.open_view(server.target(), Credentials::Ask, d, page.clone());
        until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        links.close_view(id);
        until("gone", || server.log.lock().unwrap().open == 0).await;
    }
}
