//! One command over a connection that is already open. Never a new login.

use super::connect::Client;
use super::sessions::{CHANNEL_LIMIT, Sessions};
use crate::shared::error::{AppError, AppResult};
use russh::client::{Handle, Msg};
use russh::{Channel, ChannelMsg};
use std::sync::Arc;
use std::time::Duration;
use tokio::time::timeout;

pub(super) const LIMIT: Duration = Duration::from_secs(if cfg!(test) { 1 } else { 10 });
const MAX_STDOUT: usize = if cfg!(test) { 64 } else { 4 * 1024 } * 1024;
/// More than any error message needs. The rest is dropped.
const MAX_STDERR: usize = 16 * 1024;

#[derive(Debug, Default)]
pub struct ExecOutput {
    pub stdout: Vec<u8>,
    pub stderr: String,
    pub status: Option<u32>,
}

impl Sessions {
    /// Runs `script` with `sh`, whatever the login shell is, on any live connection of the
    /// session's server.
    pub async fn exec(&self, session_id: u64, script: &str) -> AppResult<ExecOutput> {
        self.exec_for(LIMIT, session_id, script).await
    }

    pub async fn exec_for(
        &self,
        limit: Duration,
        session_id: u64,
        script: &str,
    ) -> AppResult<ExecOutput> {
        over(self.handles(session_id), limit, script).await
    }
}

/// On the first of these connections that opens a channel.
pub(super) async fn over(
    handles: impl IntoIterator<Item = Arc<Handle<Client>>>,
    limit: Duration,
    script: &str,
) -> AppResult<ExecOutput> {
    debug_assert!(!script.contains(['\'', '!']), "{script}");
    let mut failure = AppError::Disconnected;
    for handle in handles {
        match timeout(CHANNEL_LIMIT, handle.channel_open_session()).await {
            Ok(Ok(channel)) => return run(channel, &format!("sh -c '{script}'"), limit).await,
            Ok(Err(russh::Error::ChannelOpenFailure(_))) => failure = AppError::ChannelRefused,
            // Dead: another connection may still work.
            _ => {}
        }
    }
    Err(failure)
}

/// Like `Sessions::exec`, but the command goes to the server as it is.
pub(super) async fn on(handle: &Handle<Client>, command: &str) -> AppResult<ExecOutput> {
    let channel = timeout(CHANNEL_LIMIT, handle.channel_open_session());
    let channel = channel.await.map_err(|_| AppError::ConnectTimeout)??;
    run(channel, command, LIMIT).await
}

async fn run(mut channel: Channel<Msg>, command: &str, limit: Duration) -> AppResult<ExecOutput> {
    let output = timeout(limit, collect(&mut channel, command)).await;
    // russh doesn't close a channel that is only dropped.
    let _ = channel.close().await;
    output.map_err(|_| AppError::ConnectTimeout)?
}

async fn collect(channel: &mut Channel<Msg>, command: &str) -> AppResult<ExecOutput> {
    channel.exec(true, command).await?;
    let mut output = ExecOutput::default();
    let mut stderr = Vec::new();
    loop {
        match channel.wait().await {
            Some(ChannelMsg::Data { data }) => {
                output.stdout.extend_from_slice(&data);
                if output.stdout.len() > MAX_STDOUT {
                    return Err(AppError::Remote("too much output".into()));
                }
            }
            Some(ChannelMsg::ExtendedData { data, .. }) => {
                let room = MAX_STDERR - stderr.len();
                stderr.extend_from_slice(&data[..data.len().min(room)]);
            }
            Some(ChannelMsg::ExitStatus { exit_status }) => output.status = Some(exit_status),
            Some(ChannelMsg::Failure) => {
                return Err(AppError::Remote("commands are not allowed".into()));
            }
            Some(ChannelMsg::Close) => break,
            None if output.status.is_some() => break,
            None => return Err(AppError::Disconnected),
            Some(_) => {}
        }
    }
    output.stderr = String::from_utf8_lossy(&stderr).into_owned();
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ssh::sessions::tests::{connected, sessions, until};
    use crate::domain::ssh::test_server::*;
    use std::time::Duration;

    async fn server(commands: Vec<(&'static str, Reply)>, max_sessions: usize) -> TestServer {
        TestServer::start(Options {
            commands,
            max_sessions,
            ..Default::default()
        })
        .await
    }

    fn says(stdout: &str) -> Reply {
        Reply {
            stdout: stdout.into(),
            ..Default::default()
        }
    }

    /// Waits until every connection's question about the system is over: it holds a channel too.
    async fn channels(server: &TestServer, n: usize) {
        until("channels", || {
            let log = server.log.lock().unwrap();
            log.commands.len() >= log.logins && log.channels.len() == n
        })
        .await;
    }

    #[tokio::test]
    async fn returns_both_streams_and_the_status() {
        let reply = Reply {
            stderr: "oops",
            status: 3,
            ..says("fine")
        };
        let server = server(vec![("do it", reply)], 10).await;
        let s = sessions();
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        assert_eq!(s.target(id), Some(server.target()));
        let out = s.exec(id, "do it").await.unwrap();
        assert_eq!(out.stdout, b"fine");
        assert_eq!((out.stderr.as_str(), out.status), ("oops", Some(3)));
        let log = server.log.lock().unwrap();
        assert!(log.commands.contains(&"sh -c 'do it'".to_owned()));
    }

    #[tokio::test]
    async fn a_refused_channel_tries_the_next_connection() {
        let server = server(vec![("hi", says("yes"))], 2).await;
        let s = sessions();
        let d = TestDelegate::answering(&[]);
        let (first, _) = connected(&s, &server, d.clone()).await;
        channels(&server, 1).await;
        connected(&s, &server, d.clone()).await;
        connected(&s, &server, d).await;
        assert_eq!(server.log.lock().unwrap().logins, 2);
        channels(&server, 3).await;
        assert_eq!(s.exec(first, "hi").await.unwrap().stdout, b"yes");
        assert_eq!(server.log.lock().unwrap().logins, 2);
    }

    #[tokio::test]
    async fn never_logs_in() {
        let server = server(vec![("hi", says("yes"))], 1).await;
        let s = sessions();
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        let refused = s.exec(id, "hi").await;
        assert!(
            matches!(refused, Err(AppError::ChannelRefused)),
            "{refused:?}"
        );
        assert_eq!(server.log.lock().unwrap().logins, 1);
    }

    #[tokio::test]
    async fn gives_up_after_the_limit_and_closes_the_channel() {
        let slow = Reply {
            delay: Duration::from_secs(60),
            ..says("late")
        };
        let server = server(vec![("slow", slow)], 10).await;
        let s = sessions();
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        channels(&server, 1).await;
        let late = s.exec(id, "slow").await;
        assert!(matches!(late, Err(AppError::ConnectTimeout)), "{late:?}");
        channels(&server, 1).await;
    }

    #[tokio::test]
    async fn stops_at_the_size_limit() {
        let server = server(vec![("much", says(&"x".repeat(MAX_STDOUT + 1)))], 10).await;
        let s = sessions();
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        channels(&server, 1).await;
        let much = s.exec(id, "much").await;
        assert!(matches!(much, Err(AppError::Remote(_))), "{much:?}");
        channels(&server, 1).await;
    }

    #[tokio::test]
    async fn a_closed_session_is_disconnected() {
        let server = server(vec![("hi", says("yes"))], 10).await;
        let s = sessions();
        let (id, _) = connected(&s, &server, TestDelegate::answering(&[])).await;
        s.close(id);
        assert_eq!(s.target(id), None);
        assert!(matches!(
            s.exec(id, "hi").await,
            Err(AppError::Disconnected)
        ));
    }
}
