//! A real SSH server on 127.0.0.1 for tests. It records every credential it receives.

use super::model::{Answer, BoxFuture, ConnectStep, Delegate, Prompt, Target};
use crate::domain::vault::{HostKeyCheck, KnownHost};
use crate::shared::error::{AppError, AppResult};
use russh::keys::{Algorithm, PrivateKey, PublicKey};
use russh::server::{Auth, Handler, Msg, Response, Session};
use russh::{Channel, ChannelId, ChannelOpenFailure, MethodKind, MethodSet, server};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use zeroize::Zeroizing;

pub fn host_key(algorithm: &str) -> PrivateKey {
    let pem = match algorithm {
        "ecdsa" => include_str!("fixtures/ecdsa.pem"),
        "rsa" => include_str!("fixtures/rsa_pem.pem"),
        _ => {
            return PrivateKey::from(russh::keys::ssh_key::private::Ed25519Keypair::from_seed(
                &[7; 32],
            ));
        }
    };
    russh::keys::decode_secret_key(pem, None).unwrap()
}

#[derive(Clone)]
pub struct Options {
    pub host_keys: Vec<PrivateKey>,
    pub sha1_only: bool,
    pub password: Option<&'static str>,
    /// Question and right answer, asked one round at a time.
    pub questions: Vec<(&'static str, &'static str)>,
    pub client_key: Option<PublicKey>,
    /// The first method alone is not enough: this one follows.
    pub second: Option<MethodKind>,
    /// The first connection answers no more channel requests after its first channel.
    pub first_stalls: bool,
    /// Ends the connection after a wrong password.
    pub hangs_up: bool,
    #[cfg(unix)]
    pub sftp: Option<super::test_sftp::SftpOptions>,
    pub max_sessions: usize,
    /// What the server answers to the question about its system.
    pub os: Option<&'static str>,
    /// Answers to commands that contain the text. Others are refused.
    pub commands: Vec<(&'static str, Reply)>,
    /// What `/proc/net/tcp` says, and where `direct-tcpip` leads to. `None`: no such file.
    pub listening: Arc<Mutex<Option<Vec<u16>>>>,
    pub forbids_forwarding: bool,
}

#[derive(Clone, Default)]
pub struct Reply {
    pub stdout: Vec<u8>,
    pub stderr: &'static str,
    pub status: u32,
    pub delay: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            host_keys: vec![host_key("ed25519")],
            sha1_only: false,
            password: Some("right"),
            questions: vec![],
            client_key: None,
            second: None,
            first_stalls: false,
            hangs_up: false,
            #[cfg(unix)]
            sftp: None,
            max_sessions: 10,
            os: None,
            commands: vec![],
            listening: Arc::default(),
            forbids_forwarding: false,
        }
    }
}

#[derive(Default)]
pub struct Log {
    pub credentials: Vec<String>,
    pub logins: usize,
    /// Connections open right now.
    pub open: usize,
    pub disconnects: usize,
    /// Shells running right now.
    pub shells: usize,
    /// Session channels open right now, with the port of their connection.
    pub channels: HashSet<(u16, ChannelId)>,
    pub commands: Vec<String>,
    /// Where `direct-tcpip` channels wanted to go.
    pub forwarded: Vec<(String, u16)>,
    pub term: String,
    pub size: (u32, u32),
}

pub struct TestServer {
    pub port: u16,
    pub log: Arc<Mutex<Log>>,
    task: tokio::task::JoinHandle<()>,
    connections: Arc<Mutex<Vec<std::net::TcpStream>>>,
}

impl TestServer {
    pub async fn start(options: Options) -> Self {
        let mut methods = MethodSet::empty();
        if options.client_key.is_some() {
            methods.push(MethodKind::PublicKey);
        }
        if options.password.is_some() && options.second != Some(MethodKind::Password) {
            methods.push(MethodKind::Password);
        }
        if !options.questions.is_empty() && options.second != Some(MethodKind::KeyboardInteractive)
        {
            methods.push(MethodKind::KeyboardInteractive);
        }
        let mut config = server::Config::default();
        config.methods = methods;
        config.keys = options.host_keys.clone();
        config.auth_rejection_time = Duration::ZERO;
        config.auth_rejection_time_initial = Some(Duration::ZERO);
        if options.sha1_only {
            config.preferred.key = Cow::Owned(vec![Algorithm::Rsa { hash: None }]);
        }
        let config = Arc::new(config);
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let log = Arc::new(Mutex::new(Log::default()));
        let connections = Arc::new(Mutex::new(Vec::new()));
        let (log2, connections2) = (log.clone(), connections.clone());
        let task = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                log2.lock().unwrap().open += 1;
                let stream = stream.into_std().unwrap();
                let handler = Client {
                    waiting: HashMap::new(),
                    socket: stream.try_clone().unwrap(),
                    options: options.clone(),
                    methods: config.methods.clone(),
                    log: log2.clone(),
                    round: 0,
                    peer: stream.peer_addr().unwrap().port(),
                    logged_in: false,
                };
                let config = config.clone();
                connections2
                    .lock()
                    .unwrap()
                    .push(stream.try_clone().unwrap());
                let stream = tokio::net::TcpStream::from_std(stream).unwrap();
                tokio::spawn(async move {
                    if let Ok(session) = server::run_stream(config, stream, handler).await {
                        let _ = session.await;
                    }
                });
            }
        });
        Self {
            port,
            log,
            task,
            connections,
        }
    }

    pub fn target(&self) -> Target {
        Target {
            host_id: "h".into(),
            address: "127.0.0.1".into(),
            port: self.port,
            username: "deploy".into(),
        }
    }

    pub fn credentials(&self) -> Vec<String> {
        self.log.lock().unwrap().credentials.clone()
    }

    /// Cuts every connection, like a server that lost power.
    pub fn kill(&self) {
        self.task.abort();
        self.cut();
    }

    /// Like `kill`, but the next connection works.
    pub fn cut(&self) {
        for c in self.connections.lock().unwrap().iter() {
            let _ = c.shutdown(std::net::Shutdown::Both);
        }
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        self.kill();
    }
}

struct Client {
    /// Open, but not told yet what for.
    waiting: HashMap<ChannelId, Channel<Msg>>,
    socket: std::net::TcpStream,
    options: Options,
    methods: MethodSet,
    log: Arc<Mutex<Log>>,
    round: usize,
    peer: u16,
    logged_in: bool,
}

impl Drop for Client {
    fn drop(&mut self) {
        self.log.lock().unwrap().open -= 1;
        if self.logged_in {
            self.log.lock().unwrap().disconnects += 1;
        }
    }
}

impl Client {
    fn sessions(&self) -> usize {
        let log = self.log.lock().unwrap();
        log.channels.iter().filter(|c| c.0 == self.peer).count()
    }

    fn saw(&self, credential: String) {
        self.log.lock().unwrap().credentials.push(credential);
    }

    /// Like OpenSSH: a wrong answer doesn't take the method off the list.
    fn reject(&self) -> Auth {
        Auth::Reject {
            proceed_with_methods: Some(self.methods.clone()),
            partial_success: false,
        }
    }

    /// The method that just worked is enough, or the second one follows.
    fn accept(&mut self) -> Auth {
        let Some(second) = self.options.second.take() else {
            return Auth::Accept;
        };
        self.methods = MethodSet::empty();
        self.methods.push(second);
        Auth::Reject {
            proceed_with_methods: Some(self.methods.clone()),
            partial_success: true,
        }
    }

    fn question(&self) -> Auth {
        Auth::Partial {
            name: "".into(),
            instructions: "".into(),
            prompts: Cow::Owned(vec![(self.options.questions[self.round].0.into(), false)]),
        }
    }
}

impl Handler for Client {
    type Error = russh::Error;

    async fn auth_password(&mut self, _: &str, password: &str) -> Result<Auth, Self::Error> {
        self.saw(format!("password:{password}"));
        let offered = self.methods.contains(&MethodKind::Password);
        Ok(if offered && self.options.password == Some(password) {
            self.accept()
        } else if self.options.hangs_up {
            let _ = self.socket.shutdown(std::net::Shutdown::Both);
            return Err(russh::Error::Disconnect);
        } else {
            self.reject()
        })
    }

    async fn auth_publickey(
        &mut self,
        _: &str,
        key: server::VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        self.saw(format!("key:{}", key.algorithm));
        let known = self.options.client_key.as_ref();
        if known.map(|k| k.key_data()) != Some(key.public_key.key_data()) {
            return Ok(self.reject());
        }
        Ok(self.accept())
    }

    async fn auth_keyboard_interactive<'a>(
        &'a mut self,
        _: &str,
        _: &str,
        response: Option<Response<'a>>,
    ) -> Result<Auth, Self::Error> {
        let Some(mut response) = response else {
            self.round = 0;
            return Ok(self.question());
        };
        let answer = String::from_utf8(response.next().unwrap_or_default().to_vec()).unwrap();
        self.saw(format!("answer:{answer}"));
        if answer != self.options.questions[self.round].1 {
            return Ok(self.reject());
        }
        self.round += 1;
        Ok(if self.round == self.options.questions.len() {
            Auth::Accept
        } else {
            self.question()
        })
    }

    async fn auth_succeeded(&mut self, _: &mut Session) -> Result<(), Self::Error> {
        self.logged_in = true;
        self.log.lock().unwrap().logins += 1;
        Ok(())
    }

    async fn channel_open_session(
        &mut self,
        channel: Channel<Msg>,
        reply: server::ChannelOpenHandle,
        _: &mut Session,
    ) -> Result<(), Self::Error> {
        let sessions = self.sessions();
        if self.options.first_stalls && sessions > 0 && self.log.lock().unwrap().logins == 1 {
            std::future::pending::<()>().await;
        }
        if sessions >= self.options.max_sessions {
            // Dropping the reply refuses the channel.
            return Ok(());
        }
        self.log
            .lock()
            .unwrap()
            .channels
            .insert((self.peer, channel.id()));
        reply.accept().await;
        self.waiting.insert(channel.id(), channel);
        Ok(())
    }

    /// Echoes until the end of the input, then says "bye".
    async fn channel_open_direct_tcpip(
        &mut self,
        channel: Channel<Msg>,
        host: &str,
        port: u32,
        _: &str,
        _: u32,
        reply: server::ChannelOpenHandle,
        _: &mut Session,
    ) -> Result<(), Self::Error> {
        let port = port as u16;
        self.log.lock().unwrap().forwarded.push((host.into(), port));
        if self.options.forbids_forwarding {
            reply
                .reject(ChannelOpenFailure::AdministrativelyProhibited)
                .await;
            return Ok(());
        }
        let listens = {
            let listening = self.options.listening.lock().unwrap();
            listening.as_ref().is_some_and(|l| l.contains(&port))
        };
        if !listens {
            reply.reject(ChannelOpenFailure::ConnectFailed).await;
            return Ok(());
        }
        reply.accept().await;
        tokio::spawn(async move {
            let (mut reader, mut writer) = tokio::io::split(channel.into_stream());
            let _ = tokio::io::copy(&mut reader, &mut writer).await;
            let _ = writer.write_all(b"bye").await;
            let _ = writer.shutdown().await;
        });
        Ok(())
    }

    /// Only called when the client closes first.
    async fn channel_close(&mut self, id: ChannelId, _: &mut Session) -> Result<(), Self::Error> {
        self.log.lock().unwrap().channels.remove(&(self.peer, id));
        Ok(())
    }

    async fn subsystem_request(
        &mut self,
        channel: ChannelId,
        _: &str,
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        #[cfg(unix)]
        if let Some(options) = self.options.sftp.clone() {
            let socket = self.socket.try_clone().unwrap();
            let sftp = super::test_sftp::Sftp::new(options, socket);
            session.channel_success(channel)?;
            let stream = self.waiting.remove(&channel).unwrap().into_stream();
            russh_sftp::server::run(stream, sftp).await;
            return Ok(());
        }
        session.channel_failure(channel)
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        command: &[u8],
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        let command = String::from_utf8(command.to_vec()).unwrap();
        self.log.lock().unwrap().commands.push(command.clone());
        let listening = self.options.listening.lock().unwrap().clone();
        if let Some(ports) = listening.filter(|_| command.contains("/proc/net/tcp")) {
            let lines = ports
                .iter()
                .map(|p| format!(" 0: 00000000:{p:04X} 0:0 0A\n"));
            let table = format!("  sl  local_address\n{}", lines.collect::<String>());
            session.channel_success(channel)?;
            session.data(channel, table)?;
            session.exit_status_request(channel, 0)?;
            self.log
                .lock()
                .unwrap()
                .channels
                .remove(&(self.peer, channel));
            return session.close(channel);
        }
        let known = |(text, _): &&(&str, Reply)| command.contains(text);
        if let Some((_, reply)) = self.options.commands.iter().find(known).cloned() {
            session.channel_success(channel)?;
            let channel = self.waiting.remove(&channel).unwrap();
            let (log, id) = (self.log.clone(), (self.peer, channel.id()));
            tokio::spawn(async move {
                tokio::time::sleep(reply.delay).await;
                let _ = channel.data_bytes(reply.stdout).await;
                let _ = channel.extended_data(1, reply.stderr.as_bytes()).await;
                let _ = channel.exit_status(reply.status).await;
                if channel.close().await.is_ok() {
                    log.lock().unwrap().channels.remove(&id);
                }
            });
            return Ok(());
        }
        let Some(os) = self.options.os else {
            return session.channel_failure(channel);
        };
        session.channel_success(channel)?;
        session.data(channel, os)?;
        self.log
            .lock()
            .unwrap()
            .channels
            .remove(&(self.peer, channel));
        session.close(channel)
    }

    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        let channel = self.waiting.remove(&channel).unwrap();
        let log = self.log.clone();
        log.lock().unwrap().shells += 1;
        tokio::spawn(async move {
            shell(channel).await;
            log.lock().unwrap().shells -= 1;
        });
        Ok(())
    }

    async fn pty_request(
        &mut self,
        channel: ChannelId,
        term: &str,
        cols: u32,
        rows: u32,
        _: u32,
        _: u32,
        _: &[(russh::Pty, u32)],
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        let mut log = self.log.lock().unwrap();
        log.term = term.into();
        log.size = (cols, rows);
        session.channel_success(channel)
    }

    async fn window_change_request(
        &mut self,
        _: ChannelId,
        cols: u32,
        rows: u32,
        _: u32,
        _: u32,
        _: &mut Session,
    ) -> Result<(), Self::Error> {
        self.log.lock().unwrap().size = (cols, rows);
        Ok(())
    }
}

/// Echoes input. "exit" ends the shell and "flood" prints without end.
async fn shell(mut channel: Channel<Msg>) {
    while let Some(msg) = channel.wait().await {
        let russh::ChannelMsg::Data { data } = msg else {
            continue;
        };
        match &data[..] {
            b"exit" => {
                let _ = channel.exit_status(0).await;
                let _ = channel.close().await;
                return;
            }
            b"flood" => while channel.data_bytes(vec![b'x'; 16 * 1024]).await.is_ok() {},
            _ => {
                let _ = channel.data_bytes(data).await;
            }
        }
    }
}

/// Answers prompts from a list and keeps trusted keys in memory.
#[derive(Default)]
pub struct TestDelegate {
    pub answers: Mutex<Vec<Answer>>,
    pub asked: Mutex<Vec<Prompt>>,
    pub trusted: Mutex<Option<String>>,
    pub os: Mutex<Option<(String, String)>>,
    pub steps: Mutex<Vec<ConnectStep>>,
}

impl TestDelegate {
    /// Trusts any host key; other prompts get `texts` in order, then cancel.
    pub fn answering(texts: &[&str]) -> Arc<Self> {
        let answers = texts
            .iter()
            .rev()
            .map(|t| Answer::Text(vec![Zeroizing::new(t.to_string())]));
        Arc::new(Self {
            answers: Mutex::new(answers.collect()),
            ..Default::default()
        })
    }

    pub fn trusting(key: &PrivateKey) -> Arc<Self> {
        let info = super::key::info(key.public_key()).unwrap();
        Arc::new(Self {
            trusted: Mutex::new(Some(info.public_key)),
            ..Default::default()
        })
    }

    pub fn asked(&self) -> Vec<Prompt> {
        self.asked.lock().unwrap().clone()
    }

    pub fn steps(&self) -> Vec<ConnectStep> {
        self.steps.lock().unwrap().clone()
    }
}

impl Delegate for TestDelegate {
    fn step(&self, step: ConnectStep) {
        self.steps.lock().unwrap().push(step);
    }

    fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer> {
        self.asked.lock().unwrap().push(prompt.clone());
        let answer = match prompt {
            Prompt::HostKey { .. } => Answer::Accept,
            _ => self.answers.lock().unwrap().pop().unwrap_or(Answer::Cancel),
        };
        Box::pin(async { answer })
    }

    fn found_os(&self, host_id: &str, os: &str) {
        *self.os.lock().unwrap() = Some((host_id.into(), os.into()));
    }

    fn known_host(&self, address: &str, port: u16) -> AppResult<Option<KnownHost>> {
        Ok(self.trusted.lock().unwrap().as_ref().map(|key| KnownHost {
            id: "k".into(),
            address: address.into(),
            port,
            algorithm: key.split(' ').next().unwrap().into(),
            public_key: key.clone(),
            fingerprint: super::key::fingerprint(key).unwrap(),
        }))
    }

    fn check_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<HostKeyCheck> {
        Ok(match self.known_host(address, port)? {
            None => HostKeyCheck::Unknown,
            Some(k) if k.public_key == key => HostKeyCheck::Known,
            Some(k) => HostKeyCheck::Changed {
                expected_fingerprint: k.fingerprint,
            },
        })
    }

    fn trust_host_key(&self, address: &str, _: u16, key: &str) -> AppResult<()> {
        let mut trusted = self.trusted.lock().unwrap();
        if trusted.as_deref().is_some_and(|t| t != key) {
            return Err(AppError::HostKeyChanged(address.into()));
        }
        *trusted = Some(key.into());
        Ok(())
    }
}
