//! A stand-in for GitHub: just enough HTTP for the five calls of `gist.rs`, in memory.

use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

pub struct Gist {
    pub id: String,
    pub updated: u32,
    pub public: bool,
    pub files: BTreeMap<String, String>,
}

#[derive(Default)]
pub struct State {
    pub gists: Vec<Gist>,
    /// "METHOD /path" and whether a token came with it.
    pub requests: Vec<(String, bool)>,
    /// Answers every request, or only those with this method, with a status and extra headers.
    pub fail: Option<(&'static str, u16, &'static str)>,
    /// Cuts file contents off after this many bytes, as GitHub does after 1 MB.
    pub cut_after: Option<usize>,
    pub raw_url: Option<String>,
    /// Tokens other than these get a 401. Empty = any token.
    pub tokens: Vec<String>,
    /// Runs once, before the next read is answered.
    pub on_read: Option<Box<dyn FnOnce() + Send>>,
    clock: u32,
}

impl State {
    pub fn add(&mut self, id: &str, name: &str, content: &str) {
        self.clock += 1;
        self.gists.push(Gist {
            id: id.into(),
            updated: self.clock,
            public: false,
            files: [(name.to_owned(), content.to_owned())].into(),
        });
    }

    pub fn count(&self, method: &str) -> usize {
        let by_method = |(r, _): &&(String, bool)| r.starts_with(method);
        self.requests.iter().filter(by_method).count()
    }
}

#[derive(Clone)]
pub struct FakeGitHub {
    pub url: String,
    pub state: Arc<Mutex<State>>,
}

impl FakeGitHub {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let fake = Self {
            url: format!("http://{}", listener.local_addr().unwrap()),
            state: Default::default(),
        };
        let server = fake.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = server.answer(stream);
            }
        });
        fake
    }

    fn answer(&self, mut stream: TcpStream) -> std::io::Result<()> {
        let mut reader = BufReader::new(stream.try_clone()?);
        let mut line = String::new();
        reader.read_line(&mut line)?;
        let mut parts = line.split_whitespace();
        let method = parts.next().unwrap_or_default().to_owned();
        let path = parts.next().unwrap_or_default().to_owned();
        let (mut length, mut token) = (0, None);
        loop {
            let mut header = String::new();
            reader.read_line(&mut header)?;
            let header = header.trim();
            if header.is_empty() {
                break;
            }
            let (name, value) = header.split_once(": ").unwrap_or_default();
            match name.to_lowercase().as_str() {
                "content-length" => length = value.parse().unwrap(),
                "authorization" => token = Some(value.replace("Bearer ", "")),
                _ => {}
            }
        }
        let mut body = vec![0; length];
        reader.read_exact(&mut body)?;
        let body: Value = serde_json::from_slice(&body).unwrap_or_default();

        let hook = {
            let mut state = self.state.lock().unwrap();
            state
                .requests
                .push((format!("{method} {path}"), token.is_some()));
            let is_read = method == "GET" && path.starts_with("/gists/");
            is_read.then(|| state.on_read.take()).flatten()
        };
        // Answers with what was there before the hook ran, like a slow download.
        let (status, headers, answer) = self.route(&method, &path, token, &body);
        if let Some(hook) = hook {
            hook();
        }
        write!(
            stream,
            "HTTP/1.1 {status} X\r\nConnection: close\r\nContent-Length: {}\r\n{headers}\r\n{answer}",
            answer.len()
        )
    }

    fn route(
        &self,
        method: &str,
        path: &str,
        token: Option<String>,
        body: &Value,
    ) -> (u16, String, String) {
        let mut state = self.state.lock().unwrap();
        let state = &mut *state;
        let plain = |status: u16, text: String| (status, String::new(), text);
        if let Some((only, status, headers)) = state.fail
            && (only.is_empty() || only == method)
        {
            return (status, headers.to_owned(), "{}".into());
        }
        if let Some(id) = path.strip_prefix("/raw/") {
            let gist = state.gists.iter().find(|g| g.id == id).unwrap();
            return plain(200, gist.files.values().next().unwrap().clone());
        }
        let allowed = |t: &String| state.tokens.is_empty() || state.tokens.contains(t);
        if !token.as_ref().is_some_and(allowed) {
            return plain(401, "{}".into());
        }
        let show = |g: &Gist, content: bool| {
            let files: BTreeMap<&String, Value> = g
                .files
                .iter()
                .map(|(name, text)| {
                    let cut = state.cut_after.filter(|n| *n < text.len());
                    let raw = format!("{}/raw/{}", self.url, g.id);
                    let mut file = json!({"filename": name, "truncated": cut.is_some(),
                        "raw_url": state.raw_url.clone().unwrap_or(raw)});
                    if content {
                        file["content"] = json!(&text[..cut.unwrap_or(text.len())]);
                    }
                    (name, file)
                })
                .collect();
            json!({"id": g.id, "updated_at": format!("2026-12-24T00:{:02}:{:02}Z", g.updated / 60, g.updated % 60),
                "files": files})
        };
        let id = path.strip_prefix("/gists/").unwrap_or_default();
        let found = state.gists.iter().position(|g| g.id == id);
        match (method, found) {
            ("GET", _) if path.starts_with("/gists?") => {
                let page: usize = path.rsplit_once("page=").unwrap().1.parse().unwrap();
                let list: Vec<Value> = state
                    .gists
                    .iter()
                    .skip((page - 1) * 100)
                    .take(100)
                    .map(|g| show(g, false))
                    .collect();
                plain(200, json!(list).to_string())
            }
            ("POST", _) => {
                state.clock += 1;
                let id = format!("gist{}", state.clock);
                let files = body["files"].as_object().unwrap();
                state.gists.push(Gist {
                    id: id.clone(),
                    updated: state.clock,
                    public: body["public"] != json!(false),
                    files: files
                        .iter()
                        .map(|(k, v)| (k.clone(), v["content"].as_str().unwrap().into()))
                        .collect(),
                });
                plain(201, json!({ "id": id }).to_string())
            }
            ("GET", Some(i)) => plain(200, show(&state.gists[i], true).to_string()),
            ("PATCH", Some(i)) => {
                state.clock += 1;
                state.gists[i].updated = state.clock;
                for (name, file) in body["files"].as_object().unwrap() {
                    let content = file["content"].as_str().unwrap();
                    state.gists[i].files.insert(name.clone(), content.into());
                }
                plain(200, "{}".into())
            }
            ("DELETE", Some(i)) => {
                state.gists.remove(i);
                plain(204, String::new())
            }
            _ => plain(404, "{}".into()),
        }
    }
}
