//! Opens one SSH connection: TCP, key exchange, host key check, login.

use super::key;
use super::model::{Answer, ConnectStep, Delegate, Prompt, Question, Reason, Target};
use crate::domain::vault::{Credentials, HostKeyCheck};
use crate::shared::error::{AppError, AppResult};
use russh::client::{self, AuthResult, Handle, KeyboardInteractiveAuthResponse as Reply};
use russh::keys::{Algorithm, HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh::{MethodKind, MethodSet, Preferred};
use std::borrow::Cow;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::net::TcpStream;
use tokio::sync::watch;
use zeroize::Zeroizing;

/// For TCP and key exchange. Time spent on a prompt doesn't count.
const CONNECT_LIMIT: Duration = Duration::from_secs(15);
/// For one login step; some servers check passwords slowly.
const AUTH_LIMIT: Duration = Duration::from_secs(60);
const MAX_ATTEMPTS: u32 = 3;
/// Stops a server that keeps asking without end.
const MAX_ROUNDS: u32 = 20;

impl From<russh::Error> for AppError {
    fn from(e: russh::Error) -> Self {
        use russh::Error as E;
        match e {
            E::NoCommonAlgo { .. } | E::UnknownAlgo => AppError::UnsupportedServer(e.to_string()),
            E::Disconnect
            | E::HUP
            | E::KeepaliveTimeout
            | E::InactivityTimeout
            | E::SendError
            | E::RecvError => AppError::Disconnected,
            E::ConnectionTimeout => AppError::ConnectTimeout,
            e => AppError::ConnectFailed(e.to_string()),
        }
    }
}

/// Asks the user, and remembers that it is doing so.
struct Asker {
    target: Target,
    reason: Option<Reason>,
    delegate: Arc<dyn Delegate>,
    asking: AtomicBool,
    /// Its sender lives as long as `connect`: russh checks the host key in a task of its own,
    /// which would wait for an answer forever.
    gone: watch::Receiver<()>,
}

impl Asker {
    async fn ask(&self, prompt: Prompt) -> AppResult<Vec<Zeroizing<String>>> {
        self.asking.store(true, Ordering::Relaxed);
        let mut gone = self.gone.clone();
        let answer = tokio::select! {
            answer = self.delegate.ask(prompt) => answer,
            _ = gone.changed() => Answer::Cancel,
        };
        self.asking.store(false, Ordering::Relaxed);
        match answer {
            Answer::Accept => Ok(vec![]),
            Answer::Text(texts) => Ok(texts),
            Answer::Cancel => Err(AppError::Cancelled),
        }
    }
}

pub struct Client {
    asker: Arc<Asker>,
}

impl client::Handler for Client {
    type Error = AppError;

    /// Runs before any credential is sent.
    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> AppResult<bool> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Err(AppError::UnsupportedServer("host certificate".into()));
        };
        let info = key::info(key)?;
        let (address, port) = (&self.asker.target.address, self.asker.target.port);
        let delegate = &self.asker.delegate;
        match delegate.check_host_key(address, port, &info.public_key)? {
            HostKeyCheck::Known => {}
            HostKeyCheck::Changed { .. } => {
                return Err(AppError::HostKeyChanged(format!("{address}:{port}")));
            }
            HostKeyCheck::Unknown => {
                let prompt = Prompt::HostKey {
                    address: address.clone(),
                    port,
                    algorithm: info.algorithm,
                    fingerprint: info.fingerprint,
                };
                self.asker.ask(prompt).await?;
                delegate.trust_host_key(address, port, &info.public_key)?;
            }
        }
        Ok(true)
    }
}

/// Returns the credentials that worked, so another connection needn't ask for a typed password.
/// `reason`: set when the user already has a connection to this server.
pub async fn connect(
    target: &Target,
    credentials: &Credentials,
    reason: Option<Reason>,
    delegate: Arc<dyn Delegate>,
) -> AppResult<(Handle<Client>, Credentials)> {
    connect_within(CONNECT_LIMIT, target, credentials, reason, delegate).await
}

async fn connect_within(
    limit: Duration,
    target: &Target,
    credentials: &Credentials,
    reason: Option<Reason>,
    delegate: Arc<dyn Delegate>,
) -> AppResult<(Handle<Client>, Credentials)> {
    let stored = delegate.known_host(&target.address, target.port)?;
    let mut config = client::Config::default();
    config.preferred.key = Cow::Owned(host_key_order(stored.map(|k| k.algorithm).as_deref()));
    config.keepalive_interval = Some(Duration::from_secs(15));
    config.keepalive_max = 3;
    let (_alive, gone) = watch::channel(());
    let asker = Arc::new(Asker {
        gone,
        target: target.clone(),
        reason,
        delegate,
        asking: AtomicBool::new(false),
    });
    let client = Client {
        asker: asker.clone(),
    };
    let address = (target.address.as_str(), target.port);
    let delegate = &asker.delegate;
    // As `client::connect`, split to tell the steps apart.
    let open = async {
        delegate.step(ConnectStep::Tcp);
        let socket = TcpStream::connect(address)
            .await
            .map_err(russh::Error::IO)?;
        if let Err(e) = socket.set_nodelay(true) {
            log::warn!("nodelay not set: {e}");
        }
        delegate.step(ConnectStep::Handshake);
        client::connect_stream(Arc::new(config), socket, client).await
    };
    let mut handle = within(limit, &asker, open).await?;
    delegate.step(ConnectStep::Auth);
    let used = login(&mut handle, credentials, &asker).await?;
    Ok((handle, used))
}

/// Runs `work` with a time limit that stands still while the user is being asked.
async fn within<T>(
    limit: Duration,
    asker: &Asker,
    work: impl Future<Output = AppResult<T>>,
) -> AppResult<T> {
    let step = Duration::from_millis(100);
    let mut left = limit;
    let mut work = std::pin::pin!(work);
    while !left.is_zero() {
        let slice = step.min(left);
        if let Ok(result) = tokio::time::timeout(slice, &mut work).await {
            return result;
        }
        if !asker.asking.load(Ordering::Relaxed) {
            left -= slice;
        }
    }
    Err(AppError::ConnectTimeout)
}

/// russh's order without SHA-1 (`ssh-rsa`), and with the trusted key's type first, so a server
/// with several keys shows the one we know.
fn host_key_order(stored: Option<&str>) -> Vec<Algorithm> {
    let mut order: Vec<Algorithm> = Preferred::DEFAULT.key.to_vec();
    order.retain(|a| !matches!(a, Algorithm::Rsa { hash: None }));
    if let Some(stored) = stored {
        // Stable sort: matches first.
        order.sort_by_key(|a| match a {
            Algorithm::Rsa { .. } => stored != "ssh-rsa",
            a => a.as_str() != stored,
        });
    }
    order
}

async fn login(
    handle: &mut Handle<Client>,
    credentials: &Credentials,
    asker: &Asker,
) -> AppResult<Credentials> {
    let user = asker.target.username.as_str();
    let mut used = credentials.clone();
    let first = match credentials {
        Credentials::Key {
            pem, passphrase, ..
        } => {
            let key = key::decode(pem, passphrase.as_ref().map(|p| p.as_str()))?;
            let hash = match key.algorithm() {
                Algorithm::Rsa { .. } => match step(handle.best_supported_rsa_hash()).await? {
                    Some(Some(hash)) => Some(hash),
                    Some(None) => {
                        return Err(AppError::UnsupportedServer(
                            "only SHA-1 for RSA keys".into(),
                        ));
                    }
                    // The server didn't say. Every supported OpenSSH accepts this one.
                    None => Some(HashAlg::Sha512),
                },
                _ => None,
            };
            let key = PrivateKeyWithHashAlg::new(Arc::new(key), hash);
            step(handle.authenticate_publickey(user, key)).await?
        }
        // Also tells which methods the server offers.
        _ => step(handle.authenticate_none(user)).await?,
    };
    let AuthResult::Failure {
        remaining_methods: mut methods,
        partial_success: key_accepted,
    } = first
    else {
        return Ok(used);
    };

    let mut saved = match credentials {
        Credentials::Password(p) => Some(p.clone()),
        Credentials::Key { password, .. } => password.clone(),
        Credentials::Ask => None,
    };
    // An accepted key stays: the server wants both.
    let mut remember = |typed: Zeroizing<String>| match &mut used {
        Credentials::Key { password, .. } if key_accepted => *password = Some(typed),
        used => *used = Credentials::Password(typed),
    };
    // What follows an accepted password is a one-time code, not the password.
    let mut password_accepted = false;
    let mut failed = 0;
    // Some servers only take the same password through keyboard-interactive.
    let mut try_interactive = true;
    while failed < MAX_ATTEMPTS {
        if methods.contains(&MethodKind::Password) {
            let password = match saved.take() {
                Some(p) => p,
                None => {
                    let prompt = Prompt::Password {
                        username: user.into(),
                        address: asker.target.address.clone(),
                        retry: failed > 0,
                        reason: asker.reason,
                    };
                    let mut texts = asker.ask(prompt).await?;
                    texts.pop().ok_or(AppError::Cancelled)?
                }
            };
            let result = step(handle.authenticate_password(user, password.as_str())).await?;
            let AuthResult::Failure {
                remaining_methods,
                partial_success,
            } = result
            else {
                remember(password);
                return Ok(used);
            };
            if partial_success {
                remember(password);
                password_accepted = true;
                methods = remaining_methods;
                continue;
            }
            // Empty after the server hung up.
            methods = remaining_methods;
            let interactive = methods.contains(&MethodKind::KeyboardInteractive);
            if interactive && std::mem::take(&mut try_interactive) {
                let password = Some(password);
                if let Interactive::Success(typed) = answer(handle, user, password, asker).await? {
                    typed.into_iter().for_each(remember);
                    return Ok(used);
                }
            }
            failed += 1;
        } else if methods.contains(&MethodKind::KeyboardInteractive) {
            match answer(handle, user, saved.take(), asker).await? {
                Interactive::Success(typed) => {
                    if !key_accepted && !password_accepted {
                        typed.into_iter().for_each(remember);
                    }
                    return Ok(used);
                }
                Interactive::Partial(remaining) => methods = remaining,
                Interactive::Failure => failed += 1,
            }
        } else {
            break;
        }
    }
    Err(AppError::AuthFailed)
}

enum Interactive {
    /// With the text given to a lone secret first question, which is normally the password.
    Success(Option<Zeroizing<String>>),
    Partial(MethodSet),
    Failure,
}

/// One keyboard-interactive login. A saved password answers the first question if that is the
/// only one and secret; the user answers the rest.
async fn answer(
    handle: &mut Handle<Client>,
    user: &str,
    mut saved: Option<Zeroizing<String>>,
    asker: &Asker,
) -> AppResult<Interactive> {
    let mut password = None;
    let mut asked_before = false;
    let mut reply = step(handle.authenticate_keyboard_interactive_start(user, None)).await?;
    for _ in 0..MAX_ROUNDS {
        let (name, instructions, prompts) = match reply {
            Reply::Success => return Ok(Interactive::Success(password)),
            Reply::Failure {
                remaining_methods,
                partial_success: true,
            } => return Ok(Interactive::Partial(remaining_methods)),
            Reply::Failure { .. } => return Ok(Interactive::Failure),
            Reply::InfoRequest {
                name,
                instructions,
                prompts,
            } => (name, instructions, prompts),
        };
        let mut texts = vec![];
        if !prompts.is_empty() {
            let is_password = !asked_before && prompts.len() == 1 && !prompts[0].echo;
            asked_before = true;
            texts = match saved.take().filter(|_| is_password) {
                Some(p) => vec![p],
                None => {
                    let questions = prompts.iter().map(|p| Question {
                        text: p.prompt.clone(),
                        echo: p.echo,
                    });
                    let prompt = Prompt::Questions {
                        username: user.into(),
                        address: asker.target.address.clone(),
                        reason: asker.reason,
                        name,
                        instructions,
                        questions: questions.collect(),
                    };
                    asker.ask(prompt).await?
                }
            };
            texts.resize(prompts.len(), Zeroizing::default());
            if is_password {
                password = Some(texts[0].clone());
            }
        }
        let texts = texts.iter().map(|t| t.to_string()).collect();
        reply = step(handle.authenticate_keyboard_interactive_respond(texts)).await?;
    }
    Ok(Interactive::Failure)
}

async fn step<T>(work: impl Future<Output = Result<T, russh::Error>>) -> AppResult<T> {
    match tokio::time::timeout(AUTH_LIMIT, work).await {
        Ok(result) => Ok(result?),
        Err(_) => Err(AppError::ConnectTimeout),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ssh::BoxFuture;
    use crate::domain::ssh::test_server::*;
    use crate::domain::vault::KnownHost;
    use russh::keys::PrivateKey;
    use russh::keys::ssh_key::private::Ed25519Keypair;

    fn password(p: &str) -> Credentials {
        Credentials::Password(Zeroizing::new(p.into()))
    }

    fn key(pem: &str, passphrase: Option<&str>) -> Credentials {
        Credentials::Key {
            pem: Zeroizing::new(pem.into()),
            passphrase: passphrase.map(|p| Zeroizing::new(p.into())),
            password: None,
        }
    }

    fn public(pem: &str, passphrase: Option<&str>) -> Option<russh::keys::PublicKey> {
        Some(key::decode(pem, passphrase).unwrap().public_key().clone())
    }

    async fn code(server: &TestServer, c: Credentials, d: Arc<TestDelegate>) -> &'static str {
        match connect(&server.target(), &c, None, d).await {
            Ok(_) => "OK",
            Err(e) => e.code(),
        }
    }

    use ConnectStep::*;

    const ED25519: &str = include_str!("fixtures/ed25519_encrypted.pem");
    const RSA: &str = include_str!("fixtures/rsa_pem.pem");

    #[tokio::test]
    async fn password_login() {
        let server = TestServer::start(Options::default()).await;
        let d = TestDelegate::answering(&[]);
        assert_eq!(code(&server, password("right"), d.clone()).await, "OK");
        assert_eq!(server.credentials(), ["password:right"]);
        assert_eq!(d.steps(), [Tcp, Handshake, Auth]);
        assert_eq!(d.asked().len(), 1, "only the host key");
        assert_eq!(code(&server, password("right"), d.clone()).await, "OK");
        assert_eq!(d.asked().len(), 1, "a trusted key is not asked about again");
    }

    #[tokio::test]
    async fn key_login() {
        for (pem, passphrase, sent) in [
            (ED25519, Some("secret"), "key:ssh-ed25519"),
            (RSA, None, "key:rsa-sha2-512"),
        ] {
            let server = TestServer::start(Options {
                client_key: public(pem, passphrase),
                password: None,
                ..Default::default()
            })
            .await;
            let d = TestDelegate::answering(&[]);
            assert_eq!(code(&server, key(pem, passphrase), d).await, "OK");
            assert_eq!(server.credentials(), [sent]);
        }
    }

    #[tokio::test]
    async fn rejected_key_without_other_methods_fails() {
        let server = TestServer::start(Options {
            client_key: public(RSA, None),
            password: None,
            ..Default::default()
        })
        .await;
        let d = TestDelegate::answering(&["x"]);
        assert_eq!(
            code(&server, key(ED25519, Some("secret")), d).await,
            "AUTH_FAILED"
        );
    }

    #[tokio::test]
    async fn keyboard_interactive_uses_the_saved_password_once() {
        let server = TestServer::start(Options {
            password: None,
            questions: vec![("Password: ", "right"), ("Code: ", "123456")],
            ..Default::default()
        })
        .await;
        let d = TestDelegate::answering(&["123456"]);
        assert_eq!(code(&server, password("right"), d.clone()).await, "OK");
        assert_eq!(server.credentials(), ["answer:right", "answer:123456"]);
        assert!(matches!(&d.asked()[1], Prompt::Questions { questions, .. }
            if questions[0].text == "Code: " && !questions[0].echo));
    }

    #[tokio::test]
    async fn key_then_otp() {
        let server = TestServer::start(Options {
            password: None,
            client_key: public(RSA, None),
            second: Some(MethodKind::KeyboardInteractive),
            questions: vec![("Code: ", "123456")],
            ..Default::default()
        })
        .await;
        let d = TestDelegate::answering(&["123456"]);
        assert_eq!(code(&server, key(RSA, None), d).await, "OK");
        assert_eq!(server.credentials(), ["key:rsa-sha2-512", "answer:123456"]);
    }

    #[tokio::test]
    async fn typed_password_is_returned_for_later_connections() {
        let server = TestServer::start(Options::default()).await;
        let d = TestDelegate::answering(&["right"]);
        let (_, used) = connect(&server.target(), &Credentials::Ask, None, d.clone())
            .await
            .unwrap();
        assert!(matches!(used, Credentials::Password(p) if p.as_str() == "right"));
        assert!(matches!(
            &d.asked()[1],
            Prompt::Password { retry: false, .. }
        ));
    }

    #[tokio::test]
    async fn wrong_saved_password_asks_again() {
        let server = TestServer::start(Options::default()).await;
        let d = TestDelegate::answering(&["right"]);
        assert_eq!(code(&server, password("old"), d.clone()).await, "OK");
        assert!(matches!(
            &d.asked()[1],
            Prompt::Password { retry: true, .. }
        ));

        let d = TestDelegate::answering(&["b", "c", "right"]);
        assert_eq!(code(&server, password("a"), d).await, "AUTH_FAILED");
    }

    #[tokio::test]
    async fn cancelling_a_password_prompt_cancels() {
        let server = TestServer::start(Options::default()).await;
        let d = TestDelegate::answering(&[]);
        assert_eq!(
            code(&server, Credentials::Ask, d.clone()).await,
            "CANCELLED"
        );
        assert_eq!(d.steps(), [Tcp, Handshake, Auth]);
    }

    struct Refusing(TestDelegate);
    impl Delegate for Refusing {
        fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer> {
            self.0.asked.lock().unwrap().push(prompt);
            Box::pin(async { Answer::Cancel })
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
    async fn unknown_host_key_asks_before_any_credential() {
        let server = TestServer::start(Options::default()).await;
        let d = Arc::new(Refusing(TestDelegate::default()));
        let r = connect(&server.target(), &password("right"), None, d.clone()).await;
        assert_eq!(r.err().unwrap().code(), "CANCELLED");
        assert!(server.credentials().is_empty());
        assert!(d.0.trusted.lock().unwrap().is_none());
        let expected = key::info(host_key("ed25519").public_key()).unwrap();
        assert!(
            matches!(&d.0.asked()[0], Prompt::HostKey { fingerprint, .. }
            if *fingerprint == expected.fingerprint)
        );
    }

    #[tokio::test]
    async fn changed_host_key_stops_before_any_credential() {
        // Same type and another type than the stored key.
        for offered in ["ed25519", "ecdsa"] {
            let server = TestServer::start(Options {
                host_keys: vec![host_key(offered)],
                ..Default::default()
            })
            .await;
            let other = PrivateKey::from(Ed25519Keypair::from_seed(&[9; 32]));
            let d = TestDelegate::trusting(&other);
            assert_eq!(
                code(&server, password("right"), d.clone()).await,
                "HOST_KEY_CHANGED"
            );
            assert!(server.credentials().is_empty());
            assert!(d.asked().is_empty());
            assert_eq!(d.steps(), [Tcp, Handshake]);
        }
    }

    #[tokio::test]
    async fn prefers_the_stored_key_type() {
        for stored in ["ecdsa", "rsa"] {
            let server = TestServer::start(Options {
                host_keys: vec![host_key("ed25519"), host_key(stored)],
                ..Default::default()
            })
            .await;
            let d = TestDelegate::trusting(&host_key(stored));
            assert_eq!(
                code(&server, password("right"), d.clone()).await,
                "OK",
                "{stored}"
            );
            assert!(d.asked().is_empty());
        }
    }

    #[tokio::test]
    async fn refuses_sha1_only_host_keys() {
        let server = TestServer::start(Options {
            host_keys: vec![host_key("rsa")],
            sha1_only: true,
            ..Default::default()
        })
        .await;
        let d = TestDelegate::answering(&[]);
        assert_eq!(
            code(&server, password("right"), d).await,
            "UNSUPPORTED_SERVER"
        );
    }

    #[tokio::test]
    async fn silent_server_times_out() {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let target = Target {
            host_id: "h".into(),
            address: "127.0.0.1".into(),
            port: listener.local_addr().unwrap().port(),
            username: "u".into(),
        };
        let d = TestDelegate::answering(&[]);
        let limit = Duration::from_millis(200);
        let r = connect_within(limit, &target, &Credentials::Ask, None, d.clone()).await;
        assert_eq!(r.err().unwrap().code(), "CONNECT_TIMEOUT");
        assert_eq!(d.steps(), [Tcp, Handshake]);

        drop(listener);
        let d = TestDelegate::answering(&[]);
        let r = connect(&target, &Credentials::Ask, None, d.clone()).await;
        assert_eq!(r.err().unwrap().code(), "CONNECT_FAILED");
        assert_eq!(d.steps(), [Tcp]);
    }

    #[tokio::test]
    async fn a_hang_up_during_login_doesnt_ask_again() {
        let server = TestServer::start(Options {
            hangs_up: true,
            ..Default::default()
        })
        .await;
        let d = TestDelegate::answering(&["a", "b", "c"]);
        let code = code(&server, Credentials::Ask, d.clone()).await;
        assert!(["AUTH_FAILED", "DISCONNECTED"].contains(&code), "{code}");
        assert_eq!(d.asked().len(), 2, "host key and one password");
    }

    /// Never answers, and notices when nobody waits any more.
    struct Waits(TestDelegate, Arc<()>);
    impl Delegate for Waits {
        fn ask(&self, _: Prompt) -> BoxFuture<'_, Answer> {
            let waiting = self.1.clone();
            Box::pin(async move {
                let _waiting = waiting;
                std::future::pending().await
            })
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
    async fn closing_during_the_host_key_prompt_closes_the_socket() {
        let server = TestServer::start(Options::default()).await;
        let waiting = Arc::new(());
        let d = Arc::new(Waits(TestDelegate::default(), waiting.clone()));
        let target = server.target();
        let asked = async {
            while Arc::strong_count(&waiting) < 3 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        tokio::select! {
            _ = connect(&target, &Credentials::Ask, None, d) => panic!("nobody answered"),
            _ = asked => {}
        }
        for _ in 0..200 {
            if server.log.lock().unwrap().open == 0 && Arc::strong_count(&waiting) == 1 {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the connection is still open");
    }

    struct Slow(Arc<TestDelegate>);
    impl Delegate for Slow {
        fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer> {
            Box::pin(async {
                tokio::time::sleep(Duration::from_millis(900)).await;
                self.0.ask(prompt).await
            })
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
    async fn the_limit_pauses_while_the_user_decides() {
        let server = TestServer::start(Options::default()).await;
        let d = Arc::new(Slow(TestDelegate::answering(&[])));
        let limit = Duration::from_millis(600);
        let r = connect_within(limit, &server.target(), &password("right"), None, d).await;
        assert!(r.is_ok(), "{:?}", r.err());
    }
}
