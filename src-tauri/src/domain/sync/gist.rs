//! The GitHub Gist API, as far as sync needs it.

use super::envelope::FILE;
use crate::shared::error::{AppError, AppResult};
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::json;
use std::collections::BTreeMap;
use std::time::Duration;

const PER_PAGE: usize = 100;

/// A Gist with a sync file. `updated_at` is GitHub's ISO time.
#[derive(Deserialize)]
pub struct Found {
    pub id: String,
    pub updated_at: String,
}

#[derive(Deserialize)]
struct Listed {
    #[serde(flatten)]
    found: Found,
    files: BTreeMap<String, serde::de::IgnoredAny>,
}

#[derive(Deserialize)]
struct Gist {
    files: BTreeMap<String, File>,
}

#[derive(Deserialize)]
struct File {
    #[serde(default)]
    truncated: bool,
    raw_url: String,
    #[serde(default)]
    content: String,
}

#[derive(Deserialize)]
struct Created {
    id: String,
}

pub struct Gists {
    client: Client,
    api: String,
    /// Where a big file may be read from.
    raw_prefix: String,
}

impl Gists {
    pub fn new() -> AppResult<Self> {
        Self::with(
            "https://api.github.com",
            "https://gist.githubusercontent.com/",
        )
    }

    /// Another server that speaks the same API, for tests and development.
    pub fn at(api: &str) -> AppResult<Self> {
        Self::with(api, &format!("{api}/raw/"))
    }

    fn with(api: &str, raw_prefix: &str) -> AppResult<Self> {
        let client = Client::builder()
            .user_agent("Bobty")
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(offline)?;
        Ok(Self {
            client,
            api: api.into(),
            raw_prefix: raw_prefix.into(),
        })
    }

    /// The newest Gist of the account with a sync file.
    pub async fn find(&self, token: &str) -> AppResult<Option<Found>> {
        let all = self.list(token).await?;
        Ok(all
            .into_iter()
            .max_by(|a, b| a.updated_at.cmp(&b.updated_at)))
    }

    /// Every Gist of the account with a sync file.
    pub async fn list(&self, token: &str) -> AppResult<Vec<Found>> {
        let mut found = Vec::new();
        for page in 1.. {
            let path = format!("/gists?per_page={PER_PAGE}&page={page}");
            let request = self.request(Method::GET, &path, token)?;
            let list: Vec<Listed> = json(send(request).await.map_err(no_scope)?).await?;
            let is_last = list.len() < PER_PAGE;
            let ours = list.into_iter().filter(|g| g.files.contains_key(FILE));
            found.extend(ours.map(|g| g.found));
            if is_last {
                break;
            }
        }
        Ok(found)
    }

    pub async fn read(&self, token: &str, id: &str) -> AppResult<String> {
        let request = self.request(Method::GET, &format!("/gists/{id}"), token)?;
        let mut gist: Gist = json(send(request).await?).await?;
        let file = gist.files.remove(FILE).ok_or(AppError::SyncGone)?;
        if !file.truncated {
            return Ok(file.content);
        }
        if !file.raw_url.starts_with(&self.raw_prefix) {
            return Err(AppError::SyncDamaged);
        }
        // The address itself is the secret; the token stays with the API.
        let whole = send(self.client.get(&file.raw_url)).await?;
        whole.text().await.map_err(offline)
    }

    /// Makes a secret Gist and returns its id.
    pub async fn create(&self, token: &str, file: &str) -> AppResult<String> {
        let request = self.request(Method::POST, "/gists", token)?.json(&json!({
            "description": "Bobty (encrypted)",
            "public": false,
            "files": { FILE: { "content": file } },
        }));
        let created: Created = json(send(request).await.map_err(no_scope)?).await?;
        Ok(created.id)
    }

    pub async fn write(&self, token: &str, id: &str, file: &str) -> AppResult<()> {
        let request = self.request(Method::PATCH, &format!("/gists/{id}"), token)?;
        send(request.json(&json!({ "files": { FILE: { "content": file } } }))).await?;
        Ok(())
    }

    /// One that is gone already is fine.
    pub async fn delete(&self, token: &str, id: &str) -> AppResult<()> {
        let request = self.request(Method::DELETE, &format!("/gists/{id}"), token)?;
        match send(request).await {
            Ok(_) | Err(AppError::SyncGone) => Ok(()),
            Err(e) => Err(e),
        }
    }

    fn request(&self, method: Method, path: &str, token: &str) -> AppResult<RequestBuilder> {
        if token.is_empty() || !token.chars().all(|c| c.is_ascii_graphic()) {
            return Err(AppError::SyncTokenRejected);
        }
        Ok(self
            .client
            .request(method, format!("{}{path}", self.api))
            .bearer_auth(token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2026-03-10"))
    }
}

/// Never says more than the reason: an address can name a secret Gist.
fn offline(e: reqwest::Error) -> AppError {
    AppError::SyncOffline(e.without_url().to_string())
}

/// GitHub answers 404 when a token may not use Gists at all.
fn no_scope(e: AppError) -> AppError {
    match e {
        AppError::SyncGone => AppError::SyncTokenScope,
        e => e,
    }
}

async fn send(request: RequestBuilder) -> AppResult<Response> {
    let response = request.send().await.map_err(offline)?;
    let header = |name| response.headers().get(name);
    let limited = header("x-ratelimit-remaining").is_some_and(|v| v == "0")
        || header("retry-after").is_some();
    match response.status() {
        s if s.is_success() => Ok(response),
        StatusCode::UNAUTHORIZED => Err(AppError::SyncTokenRejected),
        StatusCode::FORBIDDEN if !limited => Err(AppError::SyncTokenScope),
        StatusCode::NOT_FOUND => Err(AppError::SyncGone),
        s => Err(AppError::SyncOffline(format!("GitHub answered {s}"))),
    }
}

async fn json<T: DeserializeOwned>(response: Response) -> AppResult<T> {
    response.json().await.map_err(offline)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::sync::test_gist::FakeGitHub;

    fn start() -> (FakeGitHub, Gists) {
        let fake = FakeGitHub::start();
        let gists = Gists::at(&fake.url).unwrap();
        (fake, gists)
    }

    fn code<T>(r: AppResult<T>) -> &'static str {
        r.err().map_or("ok", |e| e.code())
    }

    #[test]
    fn the_real_address_has_working_tls() {
        assert!(Gists::new().is_ok());
    }

    #[tokio::test]
    async fn creates_finds_reads_writes_deletes() {
        let (fake, gists) = start();
        assert!(gists.find("t").await.unwrap().is_none());
        let id = gists.create("t", "one").await.unwrap();
        assert!(!fake.state.lock().unwrap().gists[0].public);
        assert_eq!(gists.find("t").await.unwrap().unwrap().id, id);
        assert_eq!(gists.read("t", &id).await.unwrap(), "one");
        gists.write("t", &id, "two").await.unwrap();
        assert_eq!(gists.read("t", &id).await.unwrap(), "two");
        gists.delete("t", &id).await.unwrap();
        gists.delete("t", &id).await.unwrap();
        assert_eq!(code(gists.read("t", &id).await), "SYNC_GONE");
    }

    #[tokio::test]
    async fn the_newest_of_several_is_used() {
        let (fake, gists) = start();
        let add = |id, name| fake.state.lock().unwrap().add(id, name, "x");
        add("a", FILE);
        add("b", FILE);
        add("c", "notes.txt");
        gists.write("t", "a", "y").await.unwrap();
        let found = gists.find("t").await.unwrap().unwrap();
        assert_eq!((found.id.as_str(), &found.updated_at[..5]), ("a", "2026-"));
    }

    #[tokio::test]
    async fn finds_it_on_the_second_page() {
        let (fake, gists) = start();
        for i in 0..100 {
            let mut state = fake.state.lock().unwrap();
            state.add(&format!("n{i}"), "notes.txt", "x");
        }
        assert!(gists.find("t").await.unwrap().is_none());
        fake.state.lock().unwrap().add("a", FILE, "x");
        assert_eq!(gists.find("t").await.unwrap().unwrap().id, "a");
    }

    #[tokio::test]
    async fn a_truncated_file_is_read_whole_without_the_token() {
        let (fake, gists) = start();
        fake.state.lock().unwrap().add("a", FILE, "0123456789");
        fake.state.lock().unwrap().cut_after = Some(4);
        assert_eq!(gists.read("t", "a").await.unwrap(), "0123456789");
        let last = fake.state.lock().unwrap().requests.pop().unwrap();
        assert_eq!(last, ("GET /raw/a".into(), false));
    }

    #[tokio::test]
    async fn a_foreign_raw_url_is_refused() {
        let (fake, gists) = start();
        let other = FakeGitHub::start();
        {
            let mut state = fake.state.lock().unwrap();
            state.add("a", FILE, "0123456789");
            state.cut_after = Some(4);
            state.raw_url = Some(format!("{}/raw/a", other.url));
        }
        assert_eq!(code(gists.read("t", "a").await), "SYNC_DAMAGED");
        assert!(other.state.lock().unwrap().requests.is_empty());
    }

    #[tokio::test]
    async fn a_gist_without_the_file_is_gone() {
        let (fake, gists) = start();
        fake.state.lock().unwrap().add("a", "notes.txt", "x");
        assert_eq!(code(gists.read("t", "a").await), "SYNC_GONE");
    }

    #[tokio::test]
    async fn answers_become_codes() {
        let (fake, gists) = start();
        for (status, headers, find, read, create) in [
            (
                401,
                "",
                "SYNC_TOKEN_REJECTED",
                "SYNC_TOKEN_REJECTED",
                "SYNC_TOKEN_REJECTED",
            ),
            (
                403,
                "",
                "SYNC_TOKEN_SCOPE",
                "SYNC_TOKEN_SCOPE",
                "SYNC_TOKEN_SCOPE",
            ),
            (404, "", "SYNC_TOKEN_SCOPE", "SYNC_GONE", "SYNC_TOKEN_SCOPE"),
            (
                403,
                "x-ratelimit-remaining: 0\r\n",
                "SYNC_OFFLINE",
                "SYNC_OFFLINE",
                "SYNC_OFFLINE",
            ),
            (
                403,
                "retry-after: 60\r\n",
                "SYNC_OFFLINE",
                "SYNC_OFFLINE",
                "SYNC_OFFLINE",
            ),
            (429, "", "SYNC_OFFLINE", "SYNC_OFFLINE", "SYNC_OFFLINE"),
            (500, "", "SYNC_OFFLINE", "SYNC_OFFLINE", "SYNC_OFFLINE"),
            (422, "", "SYNC_OFFLINE", "SYNC_OFFLINE", "SYNC_OFFLINE"),
        ] {
            fake.state.lock().unwrap().fail = Some(("", status, headers));
            assert_eq!(code(gists.find("t").await), find, "find {status}");
            assert_eq!(code(gists.read("t", "a").await), read, "read {status}");
            assert_eq!(
                code(gists.create("t", "x").await),
                create,
                "create {status}"
            );
        }
        // Nobody listens there.
        let nobody = Gists::at("http://127.0.0.1:1").unwrap();
        assert_eq!(code(nobody.find("t").await), "SYNC_OFFLINE");
    }

    #[tokio::test]
    async fn the_token_is_in_no_error() {
        let (fake, gists) = start();
        for status in [401, 403, 404, 500] {
            fake.state.lock().unwrap().fail = Some(("", status, ""));
            for error in [
                gists.find("ghp_secret").await.err(),
                gists.write("ghp_secret", "a", "x").await.err(),
            ] {
                assert!(!format!("{:?}", error.unwrap()).contains("ghp_secret"));
            }
        }
        // Can't be sent in a header at all.
        assert_eq!(code(gists.find("ghp\n비밀").await), "SYNC_TOKEN_REJECTED");
    }
}
