//! Containers, images, volumes and networks, through the server's own `docker` command.

use crate::domain::ssh::ExecOutput;
use crate::shared::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Containers,
    Images,
    Volumes,
    Networks,
}

/// One row of any list.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Item {
    pub id: String,
    pub name: String,
    /// A container's image, an image's size, or the driver.
    pub detail: String,
    /// Only containers, e.g. "running" and "Up 3 days".
    pub state: String,
    pub status: String,
    /// Ports of the server that lead into the container.
    pub ports: Vec<u16>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Action {
    Start,
    Stop,
    Restart,
    Pause,
    Unpause,
    Remove { kind: Kind },
}

/// What a terminal pane runs instead of a shell.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PaneTask {
    DockerLogs { id: String },
    DockerShell { id: String },
}

/// Docker is often not on the `PATH` of a shell that isn't a login shell.
const PATH: &str = "PATH=$PATH:/usr/local/bin:/snap/bin";

impl PaneTask {
    pub fn command(&self) -> AppResult<String> {
        let docker = match self {
            Self::DockerLogs { id } => format!("logs --tail 500 -f {}", container(id)?),
            Self::DockerShell { id } => format!(
                "exec -it {} sh -c \"command -v bash >/dev/null && exec bash || exec sh\"",
                container(id)?
            ),
        };
        Ok(format!("sh -c '{PATH}; exec docker {docker}'"))
    }
}

pub fn list_script(kind: Kind) -> String {
    let list = match kind {
        Kind::Containers => "ps -a --no-trunc",
        Kind::Images => "images --no-trunc",
        Kind::Volumes => "volume ls",
        Kind::Networks => "network ls --no-trunc",
    };
    format!("{PATH}; docker {list} --format \"{{{{json .}}}}\"")
}

pub fn action_script(action: Action, id: &str) -> AppResult<String> {
    let docker = match action {
        Action::Start => format!("start {}", container(id)?),
        Action::Stop => format!("stop {}", container(id)?),
        Action::Restart => format!("restart {}", container(id)?),
        Action::Pause => format!("pause {}", container(id)?),
        Action::Unpause => format!("unpause {}", container(id)?),
        Action::Remove { kind } => match kind {
            Kind::Containers => format!("rm {}", container(id)?),
            Kind::Images => format!("image rm {}", image(id)?),
            Kind::Volumes => format!("volume rm {}", volume(id)?),
            Kind::Networks => format!("network rm {}", container(id)?),
        },
    };
    Ok(format!("{PATH}; docker {docker}"))
}

/// These go into a command: nothing but a plain id may pass. Networks have the same ids.
fn container(id: &str) -> AppResult<&str> {
    let is_hex = |b| matches!(b, b'0'..=b'9' | b'a'..=b'f');
    let ok = (12..=64).contains(&id.len()) && id.bytes().all(is_hex);
    ok.then_some(id)
        .ok_or_else(|| AppError::InvalidInput("id".into()))
}

/// An id, or `repository:tag`: Docker refuses the id of an image with several names.
fn image(id: &str) -> AppResult<&str> {
    let is_name = id.len() <= 512
        && id.contains(':')
        && id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_.-/:".contains(&b));
    if is_name { Ok(id) } else { container(id) }
}

fn volume(name: &str) -> AppResult<&str> {
    let ok = name.len() <= 255
        && name.starts_with(|c: char| c.is_ascii_alphanumeric())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b));
    ok.then_some(name)
        .ok_or_else(|| AppError::InvalidInput("name".into()))
}

pub fn parse(kind: Kind, stdout: &[u8]) -> Vec<Item> {
    let text = String::from_utf8_lossy(stdout);
    let lines = text.lines().filter_map(|l| serde_json::from_str(l).ok());
    lines.map(|line: Value| item(kind, &line)).collect()
}

fn item(kind: Kind, line: &Value) -> Item {
    let read = |field: &str| line[field].as_str().unwrap_or_default().to_owned();
    match kind {
        Kind::Containers => Item {
            id: read("ID"),
            name: read("Names"),
            detail: read("Image"),
            state: read("State"),
            status: read("Status"),
            ports: ports(&read("Ports")),
        },
        Kind::Images => {
            let name = format!("{}:{}", read("Repository"), read("Tag"));
            Item {
                id: match name.contains("<none>") {
                    true => read("ID"),
                    false => name.clone(),
                },
                name,
                detail: read("Size"),
                ..Default::default()
            }
        }
        Kind::Volumes => Item {
            id: read("Name"),
            name: read("Name"),
            detail: read("Driver"),
            ..Default::default()
        },
        Kind::Networks => Item {
            id: read("ID"),
            name: read("Name"),
            detail: read("Driver"),
            ..Default::default()
        },
    }
}

/// From e.g. `0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 443/tcp`. A range counts by its first port.
fn ports(text: &str) -> Vec<u16> {
    let outside = text.split(", ").filter_map(|p| p.split_once("->"));
    let mut ports: Vec<u16> = outside
        .filter_map(|(address, _)| address.rsplit(':').next()?.split('-').next()?.parse().ok())
        .collect();
    ports.sort_unstable();
    ports.dedup();
    ports
}

/// The answer, or what went wrong.
pub fn check(output: ExecOutput) -> AppResult<Vec<u8>> {
    if output.status == Some(0) {
        return Ok(output.stdout);
    }
    let stderr = output.stderr.to_lowercase();
    Err(match output.status {
        Some(127) => AppError::DockerMissing,
        _ if stderr.contains("permission denied") => AppError::DockerDenied,
        _ if stderr.contains("cannot connect") || stderr.contains("failed to connect") => {
            AppError::DockerStopped
        }
        _ => {
            let mut lines = output.stderr.lines().map(str::trim);
            let first = lines.find(|l| !l.is_empty()).unwrap_or_default();
            AppError::DockerFailed(first.into())
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "4f1d2c3b4a59";

    #[test]
    fn parses_each_docker_list() {
        let containers = br#"{"Command":"\"nginx\"","ID":"4f1d2c3b4a59","Image":"nginx:1.29","Names":"app-gateway","Ports":"0.0.0.0:8080->80/tcp, [::]:8080->80/tcp, 443/tcp","State":"running","Status":"Up 3 days"}
{"ID":"aaaaaaaaaaaa","Image":"redis","Names":"cache","Ports":"","State":"exited","Status":"Exited (0) 2 days ago"}
"#;
        assert_eq!(
            parse(Kind::Containers, containers),
            [
                Item {
                    id: ID.into(),
                    name: "app-gateway".into(),
                    detail: "nginx:1.29".into(),
                    state: "running".into(),
                    status: "Up 3 days".into(),
                    ports: vec![8080],
                },
                Item {
                    id: "aaaaaaaaaaaa".into(),
                    name: "cache".into(),
                    detail: "redis".into(),
                    state: "exited".into(),
                    status: "Exited (0) 2 days ago".into(),
                    ports: vec![],
                },
            ]
        );
        let images =
            br#"{"ID":"sha256:4f1d2c3b4a59","Repository":"postgres","Tag":"17.7","Size":"450MB"}"#;
        let volumes = br#"{"Driver":"local","Name":"pg_data","Mountpoint":"/x"}"#;
        let networks = br#"{"Driver":"bridge","ID":"4f1d2c3b4a59","Name":"app","Scope":"local"}"#;
        for (kind, answer, id, name, detail) in [
            (
                Kind::Images,
                &images[..],
                "postgres:17.7",
                "postgres:17.7",
                "450MB",
            ),
            (Kind::Volumes, &volumes[..], "pg_data", "pg_data", "local"),
            (Kind::Networks, &networks[..], ID, "app", "bridge"),
        ] {
            let item = &parse(kind, answer)[0];
            assert_eq!(
                (item.id.as_str(), item.name.as_str(), item.detail.as_str()),
                (id, name, detail)
            );
        }
    }

    #[test]
    fn an_image_without_a_name_goes_by_its_id() {
        let answer = br#"{"ID":"sha256:4f1d2c3b4a59","Repository":"app","Tag":"<none>"}"#;
        assert_eq!(parse(Kind::Images, answer)[0].id, "sha256:4f1d2c3b4a59");
    }

    #[test]
    fn one_broken_line_keeps_the_rest() {
        let answer =
            b"WARNING: something\n{\"Name\":\"a\"\n{\"Name\":\"b\",\"Driver\":\"local\"}\n\n";
        let items = parse(Kind::Volumes, answer);
        assert_eq!(
            items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(),
            ["b"]
        );
    }

    #[test]
    fn names_docker_problems() {
        for (status, stderr, code) in [
            (127, "sh: docker: not found\n", "DOCKER_MISSING"),
            (
                1,
                "permission denied while trying to connect to the Docker daemon socket",
                "DOCKER_DENIED",
            ),
            (
                1,
                "Cannot connect to the Docker daemon at unix:///x. Is it running?",
                "DOCKER_STOPPED",
            ),
            (
                1,
                "failed to connect to the docker API at unix:///x; check if the path is correct",
                "DOCKER_STOPPED",
            ),
            (
                1,
                "\nError response from daemon: volume is in use\nmore",
                "DOCKER_FAILED",
            ),
        ] {
            let e = check(ExecOutput {
                stdout: vec![],
                stderr: stderr.into(),
                status: Some(status),
            })
            .unwrap_err();
            assert_eq!(e.code(), code);
            if code == "DOCKER_FAILED" {
                assert_eq!(
                    e.to_string(),
                    "Error response from daemon: volume is in use"
                );
            }
        }
        let fine = ExecOutput {
            stdout: b"x".to_vec(),
            stderr: "WARNING".into(),
            status: Some(0),
        };
        assert_eq!(check(fine).unwrap(), b"x");
    }

    #[test]
    fn rejects_ids_that_arent_ids() {
        for id in [
            "$(x)",
            "a;b",
            "-f",
            "../a",
            "",
            "4f1d2c3b4a5",
            "4f1d2c3b4a59 x",
            "4f1d2c3b4a59\n",
        ] {
            assert!(action_script(Action::Stop, id).is_err(), "{id}");
            assert!(PaneTask::DockerLogs { id: id.into() }.command().is_err());
            assert!(PaneTask::DockerShell { id: id.into() }.command().is_err());
            for kind in [Kind::Containers, Kind::Images, Kind::Networks] {
                assert!(action_script(Action::Remove { kind }, id).is_err(), "{id}");
            }
        }
        let volume = |id| {
            action_script(
                Action::Remove {
                    kind: Kind::Volumes,
                },
                id,
            )
        };
        for id in ["$(x)", "a;b", "-f", "../a", "", "a b", "a\n"] {
            assert!(volume(id).is_err(), "{id}");
        }
        assert!(
            volume("pg_data-1.x")
                .unwrap()
                .ends_with("docker volume rm pg_data-1.x")
        );
        let image = |id| action_script(Action::Remove { kind: Kind::Images }, id);
        assert!(image("sha256:4f1d2c3b4a59").is_ok());
        let name = "localhost:5000/team/app_x:v1.0-a";
        assert!(image(name).unwrap().ends_with(&format!("image rm {name}")));
        for id in ["a:$(x)", "a b:1", "-f:1", "a:1;b", "a:<none>", "a:1\n"] {
            assert!(image(id).is_err(), "{id}");
        }
        assert!(action_script(Action::Stop, "sha256:4f1d2c3b4a59").is_err());
    }

    #[test]
    fn scripts_are_safe_to_quote() {
        let mut scripts = vec![action_script(Action::Unpause, ID).unwrap()];
        for kind in [
            Kind::Containers,
            Kind::Images,
            Kind::Volumes,
            Kind::Networks,
        ] {
            scripts.push(list_script(kind));
        }
        for script in scripts {
            assert!(!script.contains(['\'', '!', '\n']), "{script}");
        }
        let shell = PaneTask::DockerShell { id: ID.into() }.command().unwrap();
        assert_eq!(shell.matches('\'').count(), 2, "{shell}");
        assert!(shell.starts_with("sh -c '") && shell.ends_with('\''));
    }
}
