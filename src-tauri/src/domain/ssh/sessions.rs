//! Terminal sessions. Panes of one target share a connection, each with its own channel.

use super::connect::{Client, connect};
use super::model::{ConnectStep, ConnectionInfo, Delegate, Output, Reason, SessionEvent, Target};
use super::os;
use super::ports::Ports;
use crate::domain::vault::Credentials;
use crate::shared::error::{AppError, AppResult};
use russh::client::{Handle, Msg};
use russh::{Channel, ChannelMsg, ChannelReadHalf, ChannelWriteHalf, Pty};
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};
use tokio::sync::{Notify, mpsc, oneshot};
use tokio::time::timeout;

/// Output the page hasn't drawn yet may grow to this. Above it the pane stops reading, which
/// stops the server from sending to this channel only.
const HIGH_WATER: usize = 256 * 1024;
const CHUNK: usize = 32 * 1024;
/// For opening a channel. russh itself notices a dead connection only after a minute.
pub(super) const CHANNEL_LIMIT: Duration = Duration::from_secs(if cfg!(test) { 1 } else { 10 });
const PING_EVERY: Duration = Duration::from_secs(5);

#[derive(Clone)]
pub struct Sessions(Arc<Inner>);

struct Inner {
    next_id: AtomicU64,
    sessions: Mutex<HashMap<u64, Session>>,
    /// The async lock makes panes that open together wait for one login.
    links: Mutex<HashMap<Target, Arc<tokio::sync::Mutex<Vec<Weak<Link>>>>>>,
    connections: Mutex<BTreeMap<u64, ConnectionInfo>>,
    on_change: Box<dyn Fn(Vec<ConnectionInfo>) + Send + Sync>,
    ports: Ports,
}

struct Session {
    input: mpsc::UnboundedSender<Input>,
    flow: Arc<Flow>,
    /// Once connected.
    link: Option<(Target, Weak<Link>)>,
    /// Dropped to close the session.
    _open: oneshot::Sender<()>,
}

enum Input {
    Data(Vec<u8>),
    Resize(u32, u32),
}

/// Bytes sent to the page and not drawn yet.
#[derive(Default)]
struct Flow {
    unacked: AtomicUsize,
    drained: Notify,
}

/// One SSH connection. Sessions own it; it disconnects with the last one.
struct Link {
    id: u64,
    handle: Arc<Handle<Client>>,
    credentials: Credentials,
    ping: tokio::task::AbortHandle,
    target: Target,
    ports: Ports,
    inner: Weak<Inner>,
}

impl Drop for Link {
    fn drop(&mut self) {
        self.ping.abort();
        self.ports.leave(&self.target, self.id);
        if let Some(inner) = self.inner.upgrade() {
            inner.update(|c| c.remove(&self.id).is_some());
        }
    }
}

impl Sessions {
    pub fn new(
        ports: Ports,
        on_change: impl Fn(Vec<ConnectionInfo>) + Send + Sync + 'static,
    ) -> Self {
        Self(Arc::new(Inner {
            next_id: AtomicU64::new(1),
            sessions: Mutex::default(),
            links: Mutex::default(),
            connections: Mutex::default(),
            on_change: Box::new(on_change),
            ports,
        }))
    }

    pub fn ports(&self) -> &Ports {
        &self.0.ports
    }

    /// Returns at once; progress arrives as events. Must run inside the async runtime.
    pub fn open(
        &self,
        target: Target,
        credentials: Credentials,
        size: (u32, u32),
        delegate: Arc<dyn Delegate>,
        output: Arc<dyn Output>,
    ) -> u64 {
        self.open_task(target, credentials, size, None, delegate, output)
    }

    /// Like `open`, but runs `command` in the terminal instead of a shell.
    pub fn open_task(
        &self,
        target: Target,
        credentials: Credentials,
        size: (u32, u32),
        command: Option<String>,
        delegate: Arc<dyn Delegate>,
        output: Arc<dyn Output>,
    ) -> u64 {
        let inner = self.0.clone();
        let id = inner.next_id.fetch_add(1, Ordering::Relaxed);
        let (input, input_rx) = mpsc::unbounded_channel();
        let (open, mut closed) = oneshot::channel();
        let flow = Arc::new(Flow::default());
        let session = Session {
            input,
            flow: flow.clone(),
            link: None,
            _open: open,
        };
        inner.sessions.lock().unwrap().insert(id, session);
        tokio::spawn(async move {
            output.event(SessionEvent::Connecting);
            let work = async {
                let (link, channel) = tokio::select! {
                    r = inner.channel(&target, &credentials, delegate) => r?,
                    _ = &mut closed => return Ok(()),
                };
                if let Some(session) = inner.sessions.lock().unwrap().get_mut(&id) {
                    session.link = Some((target.clone(), Arc::downgrade(&link)));
                }
                run(channel, size, command, input_rx, &flow, &*output, closed).await
            };
            let code = work.await.err().map(|e: AppError| {
                log::info!("session to {} ended: {e}", target.address);
                e.code()
            });
            output.event(SessionEvent::Closed { code });
            inner.sessions.lock().unwrap().remove(&id);
        });
        id
    }

    pub fn write(&self, id: u64, data: Vec<u8>) -> AppResult<()> {
        self.send(id, Input::Data(data))
    }

    pub fn resize(&self, id: u64, cols: u32, rows: u32) -> AppResult<()> {
        self.send(id, Input::Resize(cols, rows))
    }

    fn send(&self, id: u64, input: Input) -> AppResult<()> {
        let sessions = self.0.sessions.lock().unwrap();
        let session = sessions.get(&id).ok_or(AppError::Disconnected)?;
        session
            .input
            .send(input)
            .map_err(|_| AppError::Disconnected)
    }

    /// The page has drawn `bytes` more.
    pub fn ack(&self, id: u64, bytes: usize) {
        if let Some(session) = self.0.sessions.lock().unwrap().get(&id) {
            let flow = &session.flow;
            let _ = flow
                .unacked
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |n| {
                    Some(n.saturating_sub(bytes))
                });
            flow.drained.notify_one();
        }
    }

    pub fn close(&self, id: u64) {
        self.0.sessions.lock().unwrap().remove(&id);
    }

    pub fn close_all(&self) {
        self.0.sessions.lock().unwrap().clear();
    }

    pub fn connections(&self) -> Vec<ConnectionInfo> {
        self.0.list()
    }

    /// `None` until the session is connected.
    pub fn target(&self, id: u64) -> Option<Target> {
        let sessions = self.0.sessions.lock().unwrap();
        Some(sessions.get(&id)?.link.as_ref()?.0.clone())
    }

    /// The live connections to the session's server, its own first.
    pub(super) fn handles(&self, id: u64) -> Vec<Arc<Handle<Client>>> {
        let own = {
            let sessions = self.0.sessions.lock().unwrap();
            sessions.get(&id).and_then(|s| s.link.clone())
        };
        let Some((target, own)) = own else {
            return vec![];
        };
        let mut links = vec![own.clone()];
        let slot = self.0.links.lock().unwrap().get(&target).cloned();
        // Locked while a pane logs in, maybe for as long as its question is open: don't wait.
        if let Some(others) = slot.as_ref().and_then(|s| s.try_lock().ok()) {
            links.extend(others.iter().filter(|l| !l.ptr_eq(&own)).cloned());
        }
        links
            .iter()
            .filter_map(Weak::upgrade)
            .filter(|l| !l.handle.is_closed())
            // Not the link itself: the server counts as disconnected with its last pane.
            .map(|l| l.handle.clone())
            .collect()
    }

    /// Those of a live connection. `None` while one is still logging in.
    pub fn credentials(&self, target: &Target) -> Option<Credentials> {
        let slot = self.0.links.lock().unwrap().get(target)?.clone();
        let links = slot.try_lock().ok()?;
        let mut links = links.iter().filter_map(Weak::upgrade);
        let link = links.find(|l| !l.handle.is_closed())?;
        Some(link.credentials.clone())
    }
}

impl Inner {
    /// One entry per host, even when it needed a second connection.
    fn list(&self) -> Vec<ConnectionInfo> {
        let mut list: Vec<ConnectionInfo> = Vec::new();
        for c in self.connections.lock().unwrap().values() {
            if !list.iter().any(|l| l.host_id == c.host_id) {
                list.push(c.clone());
            }
        }
        list
    }

    fn update(&self, change: impl FnOnce(&mut BTreeMap<u64, ConnectionInfo>) -> bool) {
        let changed = change(&mut self.connections.lock().unwrap());
        if changed {
            (self.on_change)(self.list());
        }
    }

    /// A channel on a live connection to `target`, or on a new one.
    async fn channel(
        self: &Arc<Self>,
        target: &Target,
        credentials: &Credentials,
        delegate: Arc<dyn Delegate>,
    ) -> AppResult<(Arc<Link>, Channel<Msg>)> {
        let slot = {
            let mut links = self.links.lock().unwrap();
            links.entry(target.clone()).or_default().clone()
        };
        let mut links = slot.lock().await;
        let mut credentials = credentials.clone();
        links.retain(|l| l.strong_count() > 0);
        let mut reason = None;
        for link in links.iter().filter_map(Weak::upgrade).collect::<Vec<_>>() {
            if link.handle.is_closed() {
                continue;
            }
            delegate.step(ConnectStep::Shell);
            match timeout(CHANNEL_LIMIT, link.handle.channel_open_session()).await {
                Ok(Ok(channel)) => return Ok((link, channel)),
                // The server's channel limit is reached: try the next connection.
                Ok(Err(_)) => reason = Some(Reason::ExtraPane),
                // Dead, e.g. after sleep. Its panes notice later; new ones don't wait for it.
                Err(_) => links.retain(|l| l.as_ptr() != Arc::as_ptr(&link)),
            }
            // These worked, and may hold a password the user typed.
            credentials = link.credentials.clone();
        }

        let (handle, credentials) = connect(target, &credentials, reason, delegate.clone()).await?;
        let handle = Arc::new(handle);
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let info = ConnectionInfo {
            host_id: target.host_id.clone(),
            server: target.server(),
            latency_ms: None,
        };
        self.update(|c| c.insert(id, info).is_none());
        let ping = tokio::spawn(ping(Arc::downgrade(self), id, handle.clone())).abort_handle();
        let link = Arc::new(Link {
            id,
            handle,
            credentials,
            ping,
            target: target.clone(),
            ports: self.ports.clone(),
            inner: Arc::downgrade(self),
        });
        delegate.step(ConnectStep::Shell);
        let channel = timeout(CHANNEL_LIMIT, link.handle.channel_open_session())
            .await
            .map_err(|_| AppError::ConnectTimeout)??;
        os::detect(link.handle.clone(), target, delegate);
        links.push(Arc::downgrade(&link));
        self.ports.join(target, id, link.handle.clone());
        Ok((link, channel))
    }
}

async fn ping(inner: Weak<Inner>, id: u64, handle: Arc<Handle<Client>>) {
    loop {
        let start = Instant::now();
        if handle.send_ping().await.is_err() || handle.is_closed() {
            return;
        }
        let ms = start.elapsed().as_millis().max(1) as u32;
        let Some(inner) = inner.upgrade() else {
            return;
        };
        inner.update(|c| {
            c.get_mut(&id)
                .is_some_and(|c| c.latency_ms.replace(ms) != Some(ms))
        });
        drop(inner);
        tokio::time::sleep(PING_EVERY).await;
    }
}

/// Runs the shell until it exits, the connection drops or the pane closes.
async fn run(
    channel: Channel<Msg>,
    (cols, rows): (u32, u32),
    command: Option<String>,
    input: mpsc::UnboundedReceiver<Input>,
    flow: &Flow,
    output: &dyn Output,
    closed: oneshot::Receiver<()>,
) -> AppResult<()> {
    // Lets the server erase a whole Korean character on backspace.
    let modes = [(Pty::IUTF8, 1)];
    channel
        .request_pty(false, "xterm-256color", cols, rows, 0, 0, &modes)
        .await?;
    match command {
        Some(command) => channel.exec(true, command).await?,
        None => channel.request_shell(true).await?,
    }
    let (reader, writer) = channel.split();
    // Reading and writing go on independently: a server that stops reading still gets read.
    let result = tokio::select! {
        r = read(reader, flow, output) => r,
        r = write(&writer, input) => r,
        _ = closed => Ok(()),
    };
    let _ = writer.close().await;
    result
}

async fn read(mut reader: ChannelReadHalf, flow: &Flow, output: &dyn Output) -> AppResult<()> {
    let mut exited = false;
    let mut connected = false;
    loop {
        let message = if connected {
            reader.wait().await
        } else {
            timeout(CHANNEL_LIMIT, reader.wait())
                .await
                .map_err(|_| AppError::ConnectTimeout)?
        };
        // The server's yes to the shell, or output that proves it.
        let accepted = matches!(
            message,
            Some(ChannelMsg::Success | ChannelMsg::Data { .. } | ChannelMsg::ExtendedData { .. })
        );
        if accepted && !std::mem::replace(&mut connected, true) {
            output.event(SessionEvent::Connected);
        }
        match message {
            Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                // russh joins waiting data into one message of up to a whole window.
                for chunk in data.chunks(CHUNK) {
                    while flow.unacked.load(Ordering::Relaxed) > HIGH_WATER {
                        flow.drained.notified().await;
                    }
                    flow.unacked.fetch_add(chunk.len(), Ordering::Relaxed);
                    if !output.data(chunk.to_vec()) {
                        return Ok(());
                    }
                }
            }
            // The server refused the shell.
            Some(ChannelMsg::Failure) => {
                return Err(AppError::ConnectFailed("no shell".into()));
            }
            Some(ChannelMsg::ExitStatus { .. } | ChannelMsg::ExitSignal { .. }) => exited = true,
            Some(ChannelMsg::Close) => return Ok(()),
            Some(_) => {}
            None if exited => return Ok(()),
            None => return Err(AppError::Disconnected),
        }
    }
}

async fn write(
    writer: &ChannelWriteHalf<Msg>,
    mut input: mpsc::UnboundedReceiver<Input>,
) -> AppResult<()> {
    while let Some(input) = input.recv().await {
        match input {
            Input::Data(data) => writer.data_bytes(data).await?,
            Input::Resize(cols, rows) => writer.window_change(cols, rows, 0, 0).await?,
        }
    }
    Ok(())
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::domain::ssh::model::{Answer, BoxFuture, Prompt};
    use crate::domain::ssh::test_server::*;
    use crate::domain::vault::{HostKeyCheck, KnownHost};
    use ConnectStep::*;
    use zeroize::Zeroizing;

    #[derive(Default)]
    pub struct Page {
        data: Mutex<Vec<u8>>,
        events: Mutex<Vec<SessionEvent>>,
    }

    impl Output for Page {
        fn data(&self, bytes: Vec<u8>) -> bool {
            self.data.lock().unwrap().extend(bytes);
            true
        }
        fn event(&self, event: SessionEvent) -> bool {
            self.events.lock().unwrap().push(event);
            true
        }
    }

    impl Page {
        fn len(&self) -> usize {
            self.data.lock().unwrap().len()
        }
        fn last(&self) -> Option<SessionEvent> {
            self.events.lock().unwrap().last().cloned()
        }
        fn closed(&self) -> bool {
            matches!(self.last(), Some(SessionEvent::Closed { .. }))
        }
    }

    pub async fn until(what: &str, check: impl Fn() -> bool) {
        for _ in 0..500 {
            if check() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("timed out: {what}");
    }

    /// Never looks at the server.
    pub fn no_ports() -> Ports {
        Ports::new(false, Duration::MAX, |_| {})
    }

    pub fn sessions() -> Sessions {
        Sessions::new(no_ports(), |_| {})
    }

    fn right() -> Credentials {
        Credentials::Password(Zeroizing::new("right".into()))
    }

    pub async fn connected(
        s: &Sessions,
        server: &TestServer,
        d: Arc<TestDelegate>,
    ) -> (u64, Arc<Page>) {
        let page = Arc::new(Page::default());
        let id = s.open(server.target(), right(), (80, 24), d, page.clone());
        until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        (id, page)
    }

    #[tokio::test]
    async fn echo_round_trip_with_size_and_terminal_type() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let (id, page) = connected(&s, &server, TestDelegate::answering(&[])).await;
        assert_eq!(page.events.lock().unwrap()[0], SessionEvent::Connecting);
        s.write(id, "안녕".into()).unwrap();
        until("echo", || *page.data.lock().unwrap() == "안녕".as_bytes()).await;
        {
            let log = server.log.lock().unwrap();
            assert_eq!((log.term.as_str(), log.size), ("xterm-256color", (80, 24)));
        }
        s.resize(id, 120, 40).unwrap();
        until("resize", || server.log.lock().unwrap().size == (120, 40)).await;
    }

    #[tokio::test]
    async fn a_task_runs_its_command_with_a_terminal() {
        let reply = Reply {
            stdout: b"log line".to_vec(),
            ..Default::default()
        };
        let server = TestServer::start(Options {
            commands: vec![("show logs", reply)],
            ..Default::default()
        })
        .await;
        let page = Arc::new(Page::default());
        sessions().open_task(
            server.target(),
            right(),
            (80, 24),
            Some("show logs".into()),
            TestDelegate::answering(&[]),
            page.clone(),
        );
        until("closed", || page.closed()).await;
        assert_eq!(page.last(), Some(SessionEvent::Closed { code: None }));
        assert_eq!(*page.data.lock().unwrap(), b"log line");
        assert_eq!(server.log.lock().unwrap().term, "xterm-256color");
    }

    #[tokio::test]
    async fn panes_of_one_target_share_a_connection() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&["right"]);
        let pages: Vec<_> = (0..3)
            .map(|_| {
                let page = Arc::new(Page::default());
                s.open(
                    server.target(),
                    Credentials::Ask,
                    (80, 24),
                    d.clone(),
                    page.clone(),
                );
                page
            })
            .collect();
        for page in &pages {
            until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        }
        assert_eq!(server.log.lock().unwrap().logins, 1);
        assert_eq!(d.asked().len(), 2, "one host key, one password");
        assert_eq!(s.connections().len(), 1);
    }

    #[tokio::test]
    async fn tells_which_system_the_server_runs() {
        let server = TestServer::start(Options {
            os: Some("ID=debian\n"),
            ..Default::default()
        })
        .await;
        let s = sessions();
        let d = TestDelegate::answering(&["right"]);
        connected(&s, &server, d.clone()).await;
        until("system", || d.os.lock().unwrap().is_some()).await;
        let expected = (server.target().host_id, "debian".to_owned());
        assert_eq!(*d.os.lock().unwrap(), Some(expected));
    }

    #[tokio::test]
    async fn an_edited_host_gets_its_own_connection() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        connected(&s, &server, d.clone()).await;
        let page = Arc::new(Page::default());
        let target = Target {
            username: "root".into(),
            ..server.target()
        };
        s.open(target, right(), (80, 24), d, page.clone());
        until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        assert_eq!(server.log.lock().unwrap().logins, 2);
    }

    #[tokio::test]
    async fn a_second_pane_only_opens_a_shell() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let first = TestDelegate::answering(&[]);
        connected(&s, &server, first.clone()).await;
        assert_eq!(first.steps(), [Tcp, Handshake, Auth, Shell]);
        let second = TestDelegate::answering(&[]);
        connected(&s, &server, second.clone()).await;
        assert_eq!(second.steps(), [Shell]);
    }

    #[tokio::test]
    async fn a_refused_shell_never_counts_as_connected() {
        let server = TestServer::start(Options::default()).await;
        let page = Arc::new(Page::default());
        let d = TestDelegate::answering(&[]);
        let command = Some("unknown".into());
        sessions().open_task(
            server.target(),
            right(),
            (80, 24),
            command,
            d.clone(),
            page.clone(),
        );
        until("closed", || page.closed()).await;
        let code = Some("CONNECT_FAILED");
        assert_eq!(page.last(), Some(SessionEvent::Closed { code }));
        assert!(
            !page
                .events
                .lock()
                .unwrap()
                .contains(&SessionEvent::Connected)
        );
        assert_eq!(d.steps().last(), Some(&Shell));
    }

    #[tokio::test]
    async fn opens_another_connection_when_channels_run_out() {
        let server = TestServer::start(Options {
            max_sessions: 1,
            ..Default::default()
        })
        .await;
        let s = sessions();
        let d = TestDelegate::answering(&["right"]);
        let steps = [
            vec![Tcp, Handshake, Auth, Shell],
            vec![Shell, Tcp, Handshake, Auth, Shell],
        ];
        for (logins, steps) in (1..=2).zip(steps) {
            let before = d.steps().len();
            let page = Arc::new(Page::default());
            let id = s.open(
                server.target(),
                Credentials::Ask,
                (80, 24),
                d.clone(),
                page.clone(),
            );
            until("connected", || page.last() == Some(SessionEvent::Connected)).await;
            s.write(id, b"hi".to_vec()).unwrap();
            until("echo", || page.len() == 2).await;
            assert_eq!(server.log.lock().unwrap().logins, logins);
            assert_eq!(d.steps()[before..], steps);
        }
        assert_eq!(d.asked().len(), 2, "the typed password is reused");
    }

    /// Opens two panes on a server with room for one per connection.
    async fn two_connections(
        options: Options,
        first: Credentials,
        d: Arc<TestDelegate>,
    ) -> TestServer {
        let server = TestServer::start(Options {
            max_sessions: 1,
            ..options
        })
        .await;
        let s = sessions();
        for _ in 0..2 {
            let page = Arc::new(Page::default());
            s.open(
                server.target(),
                first.clone(),
                (80, 24),
                d.clone(),
                page.clone(),
            );
            until("connected", || page.last() == Some(SessionEvent::Connected)).await;
        }
        server
    }

    #[tokio::test]
    async fn another_connection_sends_the_key_and_the_typed_password() {
        let pem = include_str!("fixtures/rsa_pem.pem");
        let options = Options {
            client_key: Some(host_key("rsa").public_key().clone()),
            second: Some(russh::MethodKind::Password),
            ..Default::default()
        };
        let key = Credentials::Key {
            pem: Zeroizing::new(pem.into()),
            passphrase: None,
            password: None,
        };
        let d = TestDelegate::answering(&["right"]);
        let server = two_connections(options, key, d.clone()).await;
        let once = ["key:rsa-sha2-512", "password:right"];
        assert_eq!(server.credentials(), [once, once].concat());
        assert_eq!(d.asked().len(), 2, "host key and password, once");
    }

    #[tokio::test]
    async fn another_connection_asks_for_a_new_code_and_says_why() {
        let options = Options {
            questions: vec![("Code: ", "123456")],
            second: Some(russh::MethodKind::KeyboardInteractive),
            ..Default::default()
        };
        let d = TestDelegate::answering(&["123456", "123456"]);
        let server = two_connections(options, right(), d.clone()).await;
        let once = ["password:right", "answer:123456"];
        assert_eq!(server.credentials(), [once, once].concat());
        let why: Vec<_> = d
            .asked()
            .into_iter()
            .filter_map(|p| match p {
                Prompt::Questions {
                    username,
                    address,
                    reason,
                    ..
                } => Some((format!("{username}@{address}"), reason)),
                _ => None,
            })
            .collect();
        let who = "deploy@127.0.0.1".to_string();
        assert_eq!(why, [(who.clone(), None), (who, Some(Reason::ExtraPane))]);
    }

    #[tokio::test]
    async fn a_connection_that_stops_answering_is_replaced() {
        let server = TestServer::start(Options {
            first_stalls: true,
            ..Default::default()
        })
        .await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        connected(&s, &server, d.clone()).await;
        connected(&s, &server, d.clone()).await;
        assert_eq!(server.log.lock().unwrap().logins, 2);
        // The next pane doesn't wait for the dead one again.
        let start = Instant::now();
        connected(&s, &server, d).await;
        assert!(start.elapsed() < CHANNEL_LIMIT);
        assert_eq!(server.log.lock().unwrap().logins, 2);
    }

    #[tokio::test]
    async fn closing_the_last_pane_disconnects() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        let (a, _) = connected(&s, &server, d.clone()).await;
        let (b, page) = connected(&s, &server, d).await;
        s.close(a);
        s.write(b, b"hi".to_vec()).unwrap();
        until("echo", || page.len() == 2).await;
        assert_eq!(server.log.lock().unwrap().disconnects, 0);
        s.close(b);
        until("disconnect", || server.log.lock().unwrap().disconnects == 1).await;
        assert!(s.connections().is_empty());
        assert!(s.write(b, vec![1]).is_err());
    }

    #[tokio::test]
    async fn closing_a_pane_frees_its_channel() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        connected(&s, &server, d.clone()).await;
        let (b, _) = connected(&s, &server, d).await;
        until("two shells", || server.log.lock().unwrap().shells == 2).await;
        s.close(b);
        until("one shell", || server.log.lock().unwrap().shells == 1).await;
    }

    struct Never(TestDelegate);
    impl Delegate for Never {
        fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer> {
            self.0.asked.lock().unwrap().push(prompt);
            Box::pin(std::future::pending())
        }
        fn known_host(&self, a: &str, p: u16) -> AppResult<Option<KnownHost>> {
            self.0.known_host(a, p)
        }
        fn check_host_key(&self, a: &str, p: u16, k: &str) -> AppResult<HostKeyCheck> {
            self.0.check_host_key(a, p, k)
        }
        fn trust_host_key(&self, a: &str, p: u16, k: &str) -> AppResult<()> {
            self.0.trust_host_key(a, p, k)
        }
    }

    #[tokio::test]
    async fn closing_during_a_prompt_lets_the_next_pane_connect() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let never = Arc::new(Never(TestDelegate::default()));
        let page = Arc::new(Page::default());
        let id = s.open(server.target(), right(), (80, 24), never.clone(), page);
        until("prompt", || !never.0.asked().is_empty()).await;
        s.close(id);
        connected(&s, &server, TestDelegate::answering(&[])).await;
    }

    #[tokio::test]
    async fn unacked_output_is_bounded_and_stalls_no_other_pane() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        let (flood, flood_page) = connected(&s, &server, d.clone()).await;
        let (other, other_page) = connected(&s, &server, d).await;
        s.write(flood, b"flood".to_vec()).unwrap();
        until("flood", || flood_page.len() > HIGH_WATER).await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        let stalled = flood_page.len();
        assert!(stalled <= HIGH_WATER + CHUNK, "{stalled}");

        s.write(other, b"hi".to_vec()).unwrap();
        until("other pane", || other_page.len() == 2).await;
        assert_eq!(flood_page.len(), stalled);

        s.ack(flood, stalled);
        until("flood goes on", || flood_page.len() > stalled + 100_000).await;
    }

    #[tokio::test]
    async fn shell_exit_reports_no_code() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let (id, page) = connected(&s, &server, TestDelegate::answering(&[])).await;
        s.write(id, b"exit".to_vec()).unwrap();
        until("closed", || page.closed()).await;
        assert_eq!(page.last(), Some(SessionEvent::Closed { code: None }));
    }

    #[tokio::test]
    async fn lost_connection_reports_disconnected_to_every_pane() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        let (_, a) = connected(&s, &server, d.clone()).await;
        let (_, b) = connected(&s, &server, d).await;
        server.kill();
        for page in [a, b] {
            until("closed", || page.closed()).await;
            let code = Some("DISCONNECTED");
            assert_eq!(page.last(), Some(SessionEvent::Closed { code }));
        }
        until("no connections", || s.connections().is_empty()).await;
    }

    #[tokio::test]
    async fn a_failed_login_reports_its_code() {
        let server = TestServer::start(Options::default()).await;
        let s = sessions();
        let page = Arc::new(Page::default());
        let d = TestDelegate::answering(&[]);
        s.open(server.target(), Credentials::Ask, (80, 24), d, page.clone());
        until("closed", || page.closed()).await;
        let code = Some("CANCELLED");
        assert_eq!(page.last(), Some(SessionEvent::Closed { code }));
    }

    #[tokio::test]
    async fn latency_is_listed_only_while_connected() {
        let server = TestServer::start(Options::default()).await;
        let seen = Arc::new(Mutex::new(Vec::new()));
        let seen2 = seen.clone();
        let s = Sessions::new(no_ports(), move |list| seen2.lock().unwrap().push(list));
        assert!(s.connections().is_empty());
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        until("latency", || s.connections()[0].latency_ms.is_some()).await;
        assert_eq!(s.connections()[0].host_id, "h");
        s.close(id);
        until("gone", || s.connections().is_empty()).await;
        assert!(seen.lock().unwrap().last().unwrap().is_empty());
    }
}
