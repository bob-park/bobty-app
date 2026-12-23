//! Which system a server runs, for its icon.

use super::connect::Client;
use super::model::{Delegate, Target};
use russh::ChannelMsg;
use russh::client::Handle;
use std::sync::Arc;
use std::time::Duration;

/// Linux knows the first, macOS and BSD the second, Windows the third.
const QUESTION: &str = "cat /etc/os-release || uname -s || ver";
const LIMIT: Duration = Duration::from_secs(10);
const MAX_ANSWER: usize = 16 * 1024;

/// Asks in the background. A server that doesn't answer keeps the icon it has. Call it after the
/// channel the user waits for is open: some servers allow only one.
pub fn detect(handle: Arc<Handle<Client>>, target: &Target, delegate: Arc<dyn Delegate>) {
    let host_id = target.host_id.clone();
    tokio::spawn(async move {
        if let Ok(Some(answer)) = tokio::time::timeout(LIMIT, ask(&handle)).await
            && let Some(os) = parse(&answer)
        {
            delegate.found_os(&host_id, &os);
        }
    });
}

async fn ask(handle: &Handle<Client>) -> Option<String> {
    let mut channel = handle.channel_open_session().await.ok()?;
    channel.exec(true, QUESTION).await.ok()?;
    let mut answer = Vec::new();
    while let Some(msg) = channel.wait().await {
        match msg {
            ChannelMsg::Data { data } => answer.extend_from_slice(&data),
            ChannelMsg::Failure => break,
            _ => {}
        }
        if answer.len() > MAX_ANSWER {
            break;
        }
    }
    Some(String::from_utf8_lossy(&answer).into_owned())
}

fn parse(answer: &str) -> Option<String> {
    let id = answer.lines().find_map(|l| l.trim().strip_prefix("ID="));
    if let Some(id) = id {
        let id = id.trim_matches(['"', '\'']);
        let valid = |c: char| c.is_ascii_alphanumeric() || "._-".contains(c);
        let ok = !id.is_empty() && id.len() <= 32 && id.chars().all(valid);
        return ok.then(|| id.to_ascii_lowercase());
    }
    let os = match answer.trim() {
        "Linux" => "linux",
        "Darwin" => "macos",
        "FreeBSD" => "freebsd",
        a if a.starts_with("Microsoft Windows") => "windows",
        _ => return None,
    };
    Some(os.into())
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn reads_the_answers_of_known_systems() {
        for (answer, os) in [
            ("NAME=\"Ubuntu\"\nID=ubuntu\nID_LIKE=debian\n", "ubuntu"),
            ("PRETTY_NAME=x\r\nID=\"rhel\"\r\n", "rhel"),
            ("ID='opensuse-leap'\n", "opensuse-leap"),
            ("VERSION_ID=\"3.20\"\nID=alpine", "alpine"),
            ("Linux\n", "linux"),
            ("Darwin\n", "macos"),
            ("FreeBSD\n", "freebsd"),
            (
                "\r\nMicrosoft Windows [Version 10.0.20348.2227]\r\n",
                "windows",
            ),
        ] {
            assert_eq!(parse(answer).as_deref(), Some(os), "{answer}");
        }
    }

    #[test]
    fn ignores_everything_else() {
        let long = format!("ID={}", "x".repeat(33));
        for answer in ["", "Welcome!\n", "ID=\n", "ID=<b>\n", "SunOS", &long] {
            assert_eq!(parse(answer), None, "{answer}");
        }
    }
}
