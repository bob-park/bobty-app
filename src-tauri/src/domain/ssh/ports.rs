//! Local port forwarding: what a connected server listens on also opens here, on 127.0.0.1 only.

use super::connect::Client;
use super::exec;
use super::model::Target;
use super::proc_net::{Listener, listening};
use super::sessions::CHANNEL_LIMIT;
use crate::shared::error::{AppError, AppResult};
use russh::ChannelOpenFailure;
use russh::client::Handle;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;
use tokio::io::copy_bidirectional;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Notify, watch};
use tokio::task::{AbortHandle, JoinHandle};
use tokio::time::timeout;

/// Every one keeps a file open here, and an app may have only 256 on macOS.
const MAX_AUTO: usize = 64;
/// `tcp6` is missing where IPv6 is off.
const SCRIPT: &str = "cat /proc/net/tcp /proc/net/tcp6";
/// A busy port of this computer answers at once. Windows needs seconds to say that nobody does.
const PROBE_LIMIT: Duration = Duration::from_millis(300);

#[derive(Clone)]
pub struct Ports(Arc<Inner>);

struct Inner {
    every: Duration,
    next_id: AtomicU64,
    state: Mutex<State>,
    /// One port opens at a time, so a number that is just being closed isn't taken for busy.
    opening: tokio::sync::Mutex<()>,
    /// Lists go out in the order they were made.
    telling: Mutex<()>,
    on_change: Box<dyn Fn(Vec<PortInfo>) + Send + Sync>,
}

#[derive(Default)]
struct State {
    enabled: bool,
    servers: HashMap<Target, Server>,
    /// The number each port had last, also of servers that aren't connected now.
    used: HashMap<(Target, u16), u16>,
    closing: Vec<JoinHandle<()>>,
}

/// A server with at least one connection.
struct Server {
    links: Vec<(u64, Arc<Handle<Client>>)>,
    wake: Arc<Notify>,
    watcher: AbortHandle,
    found: Vec<Listener>,
    /// By the user: not opened again by itself.
    closed: HashSet<u16>,
    forwards: Vec<Forward>,
}

struct Forward {
    info: PortInfo,
    /// Dropped to end the listener and what goes through it.
    _open: watch::Sender<()>,
    task: JoinHandle<()>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    pub id: u64,
    pub host_id: String,
    /// `Target::server`: the host may be edited while this one is still connected.
    pub server: String,
    pub local: u16,
    pub remote: u16,
    /// Found on the server, not added by hand.
    pub is_auto: bool,
    /// An error code. The port stays in the list.
    pub error: Option<&'static str>,
}

impl State {
    fn close(&mut self, forwards: impl IntoIterator<Item = Forward>) {
        self.closing.retain(|t| !t.is_finished());
        // Dropping the rest of `Forward` ends the task.
        self.closing.extend(forwards.into_iter().map(|f| f.task));
    }

    fn forward(&mut self, id: u64) -> Option<&mut Forward> {
        let forwards = self.servers.values_mut().flat_map(|s| &mut s.forwards);
        forwards.into_iter().find(|f| f.info.id == id)
    }
}

impl Ports {
    /// Looks at every connected server `every` so often.
    pub fn new(
        enabled: bool,
        every: Duration,
        on_change: impl Fn(Vec<PortInfo>) + Send + Sync + 'static,
    ) -> Self {
        Self(Arc::new(Inner {
            every,
            next_id: AtomicU64::new(1),
            state: Mutex::new(State {
                enabled,
                ..Default::default()
            }),
            opening: Default::default(),
            telling: Mutex::default(),
            on_change: Box::new(on_change),
        }))
    }

    pub fn list(&self) -> Vec<PortInfo> {
        self.0.list()
    }

    /// Off closes everything at once, on looks for open ports at once.
    pub fn set_enabled(&self, on: bool) {
        {
            let mut state = self.0.state.lock().unwrap();
            state.enabled = on;
            let servers = state.servers.values_mut();
            if on {
                servers.for_each(|s| s.wake.notify_one());
                return;
            }
            let all: Vec<_> = servers.flat_map(|s| s.forwards.drain(..)).collect();
            state.close(all);
        }
        self.0.tell();
    }

    /// By hand. Without a `local` number: the same one, or the next that is free.
    pub async fn add(&self, target: &Target, local: Option<u16>, remote: u16) -> AppResult<()> {
        self.0.open(target, local, remote, false).await
    }

    pub fn remove(&self, id: u64) {
        {
            let mut state = self.0.state.lock().unwrap();
            let has_it = |s: &&mut Server| s.forwards.iter().any(|f| f.info.id == id);
            let Some(server) = state.servers.values_mut().find(has_it) else {
                return;
            };
            let gone: Vec<_> = server
                .forwards
                .extract_if(.., |f| f.info.id == id)
                .collect();
            server.closed.extend(gone.iter().map(|f| f.info.remote));
            state.close(gone);
        }
        self.0.tell();
    }

    /// A new connection to `target`. The first one starts the look for ports.
    pub(super) fn join(&self, target: &Target, link: u64, handle: Arc<Handle<Client>>) {
        let mut state = self.0.state.lock().unwrap();
        let server = state.servers.entry(target.clone()).or_insert_with(|| {
            let wake = Arc::new(Notify::new());
            let watcher = watch(Arc::downgrade(&self.0), target.clone(), wake.clone());
            Server {
                links: vec![],
                wake,
                watcher: tokio::spawn(watcher).abort_handle(),
                found: vec![],
                closed: HashSet::new(),
                forwards: vec![],
            }
        });
        server.links.push((link, handle));
    }

    /// The connection is over. The last one takes the ports with it.
    pub(super) fn leave(&self, target: &Target, link: u64) {
        {
            let mut state = self.0.state.lock().unwrap();
            let Some(server) = state.servers.get_mut(target) else {
                return;
            };
            server.links.retain(|(id, _)| *id != link);
            if !server.links.is_empty() {
                return;
            }
            let server = state.servers.remove(target).expect("found above");
            server.watcher.abort();
            state.close(server.forwards);
        }
        self.0.tell();
    }
}

impl Inner {
    fn list(&self) -> Vec<PortInfo> {
        let state = self.state.lock().unwrap();
        let forwards = state.servers.values().flat_map(|s| &s.forwards);
        let mut list: Vec<_> = forwards.map(|f| f.info.clone()).collect();
        list.sort_by_key(|p| (p.remote, p.id));
        list
    }

    fn tell(&self) {
        let _telling = self.telling.lock().unwrap();
        (self.on_change)(self.list());
    }

    async fn open(
        self: &Arc<Self>,
        target: &Target,
        local: Option<u16>,
        remote: u16,
        is_auto: bool,
    ) -> AppResult<()> {
        let _opening = self.opening.lock().await;
        let (closing, used) = {
            let mut state = self.state.lock().unwrap();
            if !state.enabled {
                return Err(AppError::InvalidInput("port forwarding is off".into()));
            }
            let used = state.used.get(&(target.clone(), remote)).copied();
            let server = state.servers.get(target).ok_or(AppError::Disconnected)?;
            let mut same = server.forwards.iter().filter(|f| f.info.remote == remote);
            if same.any(|f| local.is_none_or(|l| l == f.info.local)) {
                return Ok(());
            }
            (std::mem::take(&mut state.closing), used)
        };
        for task in closing {
            let _ = task.await;
        }
        let listener = match (local, used) {
            (Some(local), _) => bind(local).await?,
            (None, Some(used)) => match bind(used).await {
                Ok(listener) => listener,
                Err(_) => bind_from(remote).await?,
            },
            (None, None) => bind_from(remote).await?,
        };
        let info = PortInfo {
            id: self.next_id.fetch_add(1, Ordering::Relaxed),
            host_id: target.host_id.clone(),
            server: target.server(),
            local: listener.local_addr()?.port(),
            remote,
            is_auto,
            error: None,
        };
        {
            // It took a moment: everything may have changed.
            let mut state = self.state.lock().unwrap();
            if !state.enabled {
                return Err(AppError::Cancelled);
            }
            let server = state.servers.get_mut(target);
            let server = server.ok_or(AppError::Disconnected)?;
            if is_auto && server.closed.contains(&remote) {
                return Ok(());
            }
            server.closed.remove(&remote);
            let (open, closed) = watch::channel(());
            let serve = serve(
                Arc::downgrade(self),
                target.clone(),
                info.clone(),
                listener,
                closed,
            );
            let used = info.local;
            server.forwards.push(Forward {
                info,
                _open: open,
                task: tokio::spawn(serve),
            });
            state.used.insert((target.clone(), remote), used);
        }
        self.tell();
        Ok(())
    }

    /// `None`: not a Linux server, or one that runs no commands.
    async fn look(&self, target: &Target) -> AppResult<Option<Vec<Listener>>> {
        let handles = {
            let state = self.state.lock().unwrap();
            let links = state.servers.get(target).map(|s| s.links.clone());
            links.unwrap_or_default().into_iter().map(|(_, h)| h)
        };
        let output = match exec::over(handles, exec::LIMIT, SCRIPT).await {
            Err(AppError::Remote(_)) => return Ok(None),
            output => output?,
        };
        let text = String::from_utf8_lossy(&output.stdout);
        Ok(text.contains("local_address").then(|| listening(&text)))
    }

    /// Opens what is new on the server and closes what is gone there.
    async fn follow(self: &Arc<Self>, target: &Target, found: Vec<Listener>) {
        let missing: Vec<u16> = {
            let mut state = self.state.lock().unwrap();
            let Some(server) = state.servers.get_mut(target) else {
                return;
            };
            let gone: Vec<_> = server
                .forwards
                .extract_if(.., |f| {
                    f.info.is_auto && !found.iter().any(|l| l.port == f.info.remote)
                })
                .collect();
            let is_new = |port: &u16| {
                *port >= 1024
                    && *port != target.port
                    && !server.closed.contains(port)
                    && !server.forwards.iter().any(|f| f.info.remote == *port)
            };
            let room = MAX_AUTO.saturating_sub(server.forwards.len());
            let new = found.iter().map(|l| l.port).filter(is_new);
            let new = new.take(room).collect();
            server.found = found;
            if !gone.is_empty() {
                state.close(gone);
                drop(state);
                self.tell();
            }
            new
        };
        for port in missing {
            if let Err(e) = self.open(target, None, port, true).await {
                log::warn!("port {port} of {} not forwarded: {e}", target.address);
            }
        }
    }

    fn mark(&self, id: u64, error: Option<&'static str>) {
        let changed = {
            let mut state = self.state.lock().unwrap();
            let forward = state.forward(id);
            forward.is_some_and(|f| std::mem::replace(&mut f.info.error, error) != error)
        };
        if changed {
            self.tell();
        }
    }

    /// A live connection, and the name the port has on the server.
    fn way(&self, target: &Target, port: u16) -> Option<(Arc<Handle<Client>>, String)> {
        let state = self.state.lock().unwrap();
        let server = state.servers.get(target)?;
        let link = server.links.iter().find(|(_, h)| !h.is_closed())?;
        let listener = server.found.iter().find(|l| l.port == port);
        let host = listener.map_or("localhost".into(), Listener::host);
        Some((link.1.clone(), host))
    }
}

/// Runs as long as the server is connected.
async fn watch(ports: Weak<Inner>, target: Target, wake: Arc<Notify>) {
    let mut has_proc = false;
    loop {
        let Some(ports) = ports.upgrade() else {
            return;
        };
        let every = ports.every;
        let enabled = ports.state.lock().unwrap().enabled;
        let mut again = enabled;
        if enabled {
            match ports.look(&target).await {
                Ok(Some(found)) => {
                    has_proc = true;
                    ports.follow(&target, found).await;
                }
                Ok(None) => again = has_proc,
                Err(e) => log::debug!("ports of {} not read: {e}", target.address),
            }
        }
        drop(ports);
        if again {
            let _ = timeout(every, wake.notified()).await;
        } else {
            wake.notified().await;
        }
    }
}

/// Accepts connections until the port closes.
async fn serve(
    ports: Weak<Inner>,
    target: Target,
    info: PortInfo,
    listener: TcpListener,
    mut closed: watch::Receiver<()>,
) {
    loop {
        let accepted = tokio::select! {
            accepted = listener.accept() => accepted,
            _ = closed.changed() => return,
        };
        let Ok((stream, _)) = accepted else {
            // E.g. too many open files.
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        let (ports, target, mut closed) = (ports.clone(), target.clone(), closed.clone());
        let (id, port) = (info.id, info.remote);
        tokio::spawn(async move {
            tokio::select! {
                _ = carry(ports, &target, id, port, stream) => {}
                _ = closed.changed() => {}
            }
        });
    }
}

/// One connection. Dropping it closes both ends.
async fn carry(ports: Weak<Inner>, target: &Target, id: u64, port: u16, mut stream: TcpStream) {
    let Some(ports) = ports.upgrade() else {
        return;
    };
    let Some((handle, host)) = ports.way(target, port) else {
        return;
    };
    let peer = stream.peer_addr().map_or(0, |a| a.port().into());
    let channel = handle.channel_open_direct_tcpip(host, port.into(), "127.0.0.1", peer);
    let channel = timeout(CHANNEL_LIMIT, channel).await;
    drop(handle);
    match channel {
        Ok(Ok(channel)) => {
            ports.mark(id, None);
            drop(ports);
            let _ = stream.set_nodelay(true);
            let _ = copy_bidirectional(&mut stream, &mut channel.into_stream()).await;
        }
        Ok(Err(russh::Error::ChannelOpenFailure(
            ChannelOpenFailure::AdministrativelyProhibited,
        ))) => ports.mark(id, Some("FORWARDING_REFUSED")),
        // The server's program doesn't answer, or the connection is just ending.
        _ => {}
    }
}

/// Listens on 127.0.0.1 unless any program has the number. Binding alone doesn't tell: macOS
/// allows it next to a program that listens on every address.
async fn bind(port: u16) -> AppResult<TcpListener> {
    let answers = async |ip: IpAddr| {
        let probe = TcpStream::connect((ip, port));
        matches!(timeout(PROBE_LIMIT, probe).await, Ok(Ok(_)))
    };
    let (v4, v6) = tokio::join!(
        answers(Ipv4Addr::LOCALHOST.into()),
        answers(Ipv6Addr::LOCALHOST.into())
    );
    if v4 || v6 {
        return Err(AppError::PortInUse);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await;
    listener.map_err(|e| match e.kind() {
        std::io::ErrorKind::AddrInUse => AppError::PortInUse,
        // The first 1024 on macOS, reserved ranges on Windows.
        std::io::ErrorKind::PermissionDenied => AppError::PermissionDenied,
        _ => e.into(),
    })
}

/// The first free number from `first` on. 80 becomes 8080 where the system keeps low ones.
async fn bind_from(first: u16) -> AppResult<TcpListener> {
    let mut port = first;
    loop {
        match bind(port).await {
            Err(AppError::PermissionDenied) if port < 1024 => port += 8000,
            Err(AppError::PortInUse | AppError::PermissionDenied) => {
                port = port.checked_add(1).ok_or(AppError::PortInUse)?;
            }
            done => return done,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ssh::sessions::Sessions;
    use crate::domain::ssh::sessions::tests::{connected, until};
    use crate::domain::ssh::test_server::*;
    use std::net::{Ipv4Addr, Ipv6Addr};
    use std::sync::Mutex;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    type Listening = Arc<Mutex<Option<Vec<u16>>>>;

    struct Setup {
        server: TestServer,
        listening: Listening,
        sessions: Sessions,
    }

    async fn setup(ports: &[u16], forbids_forwarding: bool) -> Setup {
        let listening: Listening = Arc::new(Mutex::new(Some(ports.to_vec())));
        let server = TestServer::start(Options {
            listening: listening.clone(),
            forbids_forwarding,
            ..Default::default()
        })
        .await;
        let ports = Ports::new(true, Duration::from_millis(30), |_| {});
        let sessions = Sessions::new(ports, |_| {});
        Setup {
            server,
            listening,
            sessions,
        }
    }

    impl Setup {
        fn list(&self) -> Vec<PortInfo> {
            self.sessions.ports().list()
        }
        fn remotes(&self) -> Vec<u16> {
            self.list().iter().map(|p| p.remote).collect()
        }
        async fn until(&self, remotes: &[u16]) {
            until("ports", || self.remotes() == remotes).await;
        }
        async fn connect(&self) -> u64 {
            connected(&self.sessions, &self.server, TestDelegate::answering(&[]))
                .await
                .0
        }
        fn listens(&self, ports: Option<&[u16]>) {
            *self.listening.lock().unwrap() = ports.map(<[u16]>::to_vec);
        }
        /// Long enough for several looks at the server.
        async fn looks(&self) {
            let looks = || self.server.log.lock().unwrap().commands.len();
            let before = looks();
            until("looks", || looks() > before + 3).await;
        }
    }

    /// Free a moment ago.
    fn free_port() -> u16 {
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        listener.local_addr().unwrap().port()
    }

    /// Two, in order.
    fn free_ports() -> [u16; 2] {
        let mut two = [free_port(), free_port()];
        while two[0] == two[1] {
            two[1] = free_port();
        }
        two.sort();
        two
    }

    async fn is_open(port: u16) -> bool {
        TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .is_ok()
    }

    /// Sends `size` bytes, says it is done, and reads to the end.
    async fn round_trip(port: u16, size: usize) -> Vec<u8> {
        let stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))
            .await
            .unwrap();
        let (mut reader, mut writer) = stream.into_split();
        let sent = vec![b'x'; size];
        let send = async {
            writer.write_all(&sent).await.unwrap();
            writer.shutdown().await.unwrap();
        };
        let mut back = Vec::new();
        let read = async {
            let _ = reader.read_to_end(&mut back).await;
        };
        tokio::join!(send, read);
        back
    }

    #[tokio::test]
    async fn takes_the_next_number_when_taken() {
        for ip in [
            Ipv4Addr::LOCALHOST.into(),
            Ipv4Addr::UNSPECIFIED.into(),
            std::net::IpAddr::from(Ipv6Addr::LOCALHOST),
        ] {
            let other = std::net::TcpListener::bind((ip, 0)).unwrap();
            let port = other.local_addr().unwrap().port();
            let taken = bind(port).await;
            assert!(matches!(taken, Err(AppError::PortInUse)), "{ip}");
            let next = bind_from(port).await.unwrap();
            assert!(next.local_addr().unwrap().port() > port, "{ip}");
        }
    }

    #[tokio::test]
    async fn no_number_after_the_last_one() {
        // Somebody else may have it: taken either way.
        let _other = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 65535));
        let end = bind_from(65535).await;
        assert!(matches!(end, Err(AppError::PortInUse)), "{end:?}");
    }

    #[tokio::test]
    async fn binds_only_this_computer() {
        let listener = bind_from(free_port()).await.unwrap();
        assert_eq!(listener.local_addr().unwrap().ip(), Ipv4Addr::LOCALHOST);
    }

    #[tokio::test]
    async fn forwards_a_found_port() {
        let port = free_port();
        let s = setup(&[port], false).await;
        s.connect().await;
        s.until(&[port]).await;
        let info = s.list().remove(0);
        assert_eq!((info.is_auto, info.host_id.as_str()), (true, "h"));
        let session = s.connect().await;
        let target = s.sessions.target(session).unwrap();
        assert_eq!(info.server, format!("deploy@127.0.0.1:{}", target.port));
        const SIZE: usize = 5 * 1024 * 1024;
        let back = round_trip(info.local, SIZE).await;
        // The server still answers after the end of what we send.
        assert_eq!(back.len(), SIZE + 3);
        assert!(back.ends_with(b"xbye"));
        let forwarded = s.server.log.lock().unwrap().forwarded.clone();
        assert_eq!(forwarded, [("localhost".to_owned(), port)]);
        assert_eq!(s.list()[0].error, None);
    }

    #[tokio::test]
    async fn closes_when_the_server_closes_it() {
        let two = free_ports();
        let s = setup(&two, false).await;
        s.connect().await;
        s.until(&two).await;
        let gone = s.list()[1].local;
        s.listens(Some(&two[..1]));
        s.until(&two[..1]).await;
        until_closed(gone).await;
    }

    async fn until_closed(port: u16) {
        for _ in 0..200 {
            if !is_open(port).await {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("{port} is still open");
    }

    #[tokio::test]
    async fn a_failed_read_keeps_the_ports() {
        let port = free_port();
        let s = setup(&[port], false).await;
        s.connect().await;
        s.until(&[port]).await;
        let id = s.list()[0].id;
        s.listens(None);
        s.looks().await;
        assert_eq!(s.list()[0].id, id);
        // And it goes on looking.
        s.listens(Some(&[]));
        s.until(&[]).await;
    }

    #[tokio::test]
    async fn leaves_out_low_and_ssh_ports() {
        let port = free_port();
        let s = setup(&[80, port], false).await;
        s.listens(Some(&[80, s.server.port, port]));
        s.connect().await;
        s.until(&[port]).await;
        s.looks().await;
        assert_eq!(s.remotes(), [port]);
    }

    #[tokio::test]
    async fn a_closed_port_stays_closed() {
        let port = free_port();
        let s = setup(&[port], false).await;
        let session = s.connect().await;
        s.until(&[port]).await;
        let info = s.list().remove(0);
        s.sessions.ports().remove(info.id);
        assert!(s.remotes().is_empty());
        until_closed(info.local).await;
        s.looks().await;
        assert!(s.remotes().is_empty());
        let target = s.sessions.target(session).unwrap();
        s.sessions.ports().add(&target, None, port).await.unwrap();
        assert_eq!(s.remotes(), [port]);
        assert!(!s.list()[0].is_auto);
    }

    #[tokio::test]
    async fn adds_a_low_port_by_hand() {
        let s = setup(&[80], false).await;
        let session = s.connect().await;
        let target = s.sessions.target(session).unwrap();
        let other = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let taken = other.local_addr().unwrap().port();
        let ports = s.sessions.ports();
        let refused = ports.add(&target, Some(taken), 80).await;
        assert!(matches!(refused, Err(AppError::PortInUse)), "{refused:?}");
        assert!(s.remotes().is_empty());
        let local = free_port();
        ports.add(&target, Some(local), 80).await.unwrap();
        assert_eq!(s.list()[0].local, local);
        assert_eq!(round_trip(local, 1).await, b"xbye");
        // Twice is once. The server's own list doesn't matter for it.
        ports.add(&target, Some(local), 80).await.unwrap();
        s.listens(Some(&[]));
        s.looks().await;
        assert_eq!(s.remotes(), [80]);
    }

    #[tokio::test]
    async fn ends_with_the_last_pane() {
        let port = free_port();
        let s = setup(&[port], false).await;
        let first = s.connect().await;
        let second = s.connect().await;
        s.until(&[port]).await;
        let local = s.list()[0].local;
        s.sessions.close(first);
        s.looks().await;
        assert_eq!(round_trip(local, 1).await, b"xbye");
        s.sessions.close(second);
        s.until(&[]).await;
        until_closed(local).await;
        until("disconnect", || s.server.log.lock().unwrap().open == 0).await;
    }

    /// A browser holds a connection open when the server goes away, or the user does.
    #[tokio::test]
    async fn what_is_in_use_ends_with_the_connection() {
        let port = free_port();
        let s = setup(&[port], false).await;
        for is_cut in [true, false] {
            let session = s.connect().await;
            s.until(&[port]).await;
            let local = s.list()[0].local;
            let mut open = TcpStream::connect((Ipv4Addr::LOCALHOST, local))
                .await
                .unwrap();
            open.write_all(b"a").await.unwrap();
            assert_eq!(open.read_u8().await.unwrap(), b'a');
            match is_cut {
                true => s.server.cut(),
                false => s.sessions.close(session),
            }
            let end = timeout(Duration::from_secs(5), open.read(&mut [0; 8])).await;
            assert!(matches!(end, Ok(Ok(0) | Err(_))), "cut: {is_cut}");
            s.until(&[]).await;
            until_closed(local).await;
        }
    }

    #[tokio::test]
    async fn keeps_going_while_one_pane_is_left() {
        let port = free_port();
        let s = setup(&[port], false).await;
        let first = s.connect().await;
        s.until(&[port]).await;
        let info = s.list().remove(0);
        s.connect().await;
        s.sessions.close(first);
        s.looks().await;
        assert_eq!(s.list(), [info]);
    }

    #[tokio::test]
    async fn a_reconnect_keeps_the_number() {
        let other = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = other.local_addr().unwrap().port();
        let s = setup(&[port], false).await;
        s.connect().await;
        s.until(&[port]).await;
        let local = s.list()[0].local;
        assert_ne!(local, port);
        s.server.cut();
        s.until(&[]).await;
        // The first choice is free now, but the user may have the old address open.
        drop(other);
        s.connect().await;
        s.until(&[port]).await;
        assert_eq!(s.list()[0].local, local);
    }

    #[tokio::test]
    async fn switching_off_closes_everything_and_on_finds_them() {
        let port = free_port();
        let s = setup(&[port], false).await;
        let session = s.connect().await;
        s.until(&[port]).await;
        let local = s.list()[0].local;
        let mut open = TcpStream::connect((Ipv4Addr::LOCALHOST, local))
            .await
            .unwrap();
        open.write_all(b"a").await.unwrap();
        assert_eq!(open.read_u8().await.unwrap(), b'a');
        let ports = s.sessions.ports();
        ports.set_enabled(false);
        assert!(s.remotes().is_empty());
        // Also what is in use.
        assert!(matches!(open.read(&mut [0; 8]).await, Ok(0) | Err(_)));
        until_closed(local).await;
        let target = s.sessions.target(session).unwrap();
        assert!(ports.add(&target, None, port).await.is_err());
        ports.set_enabled(true);
        s.until(&[port]).await;
        assert_eq!(s.list()[0].local, local);
    }

    #[tokio::test]
    async fn a_refusal_is_shown() {
        let port = free_port();
        let s = setup(&[port], true).await;
        s.connect().await;
        s.until(&[port]).await;
        assert_eq!(round_trip(s.list()[0].local, 0).await, b"");
        until("refusal", || {
            s.list()[0].error == Some("FORWARDING_REFUSED")
        })
        .await;
    }

    #[tokio::test]
    async fn a_failed_connect_ends_only_that_one() {
        let port = free_port();
        let s = setup(&[port], false).await;
        let session = s.connect().await;
        let target = s.sessions.target(session).unwrap();
        // Nobody listens there.
        s.sessions.ports().add(&target, None, 1).await.unwrap();
        s.until(&[1, port]).await;
        let [nobody, somebody] = [s.list()[0].local, s.list()[1].local];
        assert_eq!(round_trip(nobody, 0).await, b"");
        assert_eq!(round_trip(somebody, 1).await, b"xbye");
        assert!(s.list().iter().all(|p| p.error.is_none()));
    }

    #[tokio::test]
    async fn a_server_without_proc_is_asked_once() {
        let s = setup(&[], false).await;
        s.listens(None);
        let session = s.connect().await;
        tokio::time::sleep(Duration::from_millis(300)).await;
        let asked = |c: &&String| c.contains("/proc/net/tcp");
        let log = s.server.log.lock().unwrap().commands.clone();
        assert_eq!(log.iter().filter(asked).count(), 1);
        // By hand still works.
        let target = s.sessions.target(session).unwrap();
        let port = free_port();
        s.sessions.ports().add(&target, None, port).await.unwrap();
        assert_eq!(s.remotes(), [port]);
    }
}
