//! Two devices on one fake GitHub.

use super::*;
use crate::domain::sync::envelope::{self, FILE};
use crate::domain::sync::test_gist::FakeGitHub;
use crate::domain::vault::{AuthKind, HostInput, SecretInput, Vault};
use crate::shared::db;
use crate::shared::local_key::tests::MemoryKeyStore;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

const TOKEN: &str = "ghp_token";
const PASS: &str = "correct horse battery";
const NEW_PASS: &str = "another horse battery";

struct Side {
    dir: tempfile::TempDir,
    db: Arc<Mutex<Connection>>,
    local: MemoryKeyStore,
    keychain: MemoryKeyStore,
    engine: Engine,
    applied: Arc<AtomicUsize>,
}

impl Side {
    fn new(fake: &FakeGitHub) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let applied = Arc::new(AtomicUsize::new(0));
        let count = applied.clone();
        let engine = Engine::new(Gists::at(&fake.url).unwrap(), move |notice| {
            if matches!(notice, Notice::Applied) {
                count.fetch_add(1, Ordering::Relaxed);
            }
        });
        Self {
            db: Arc::new(Mutex::new(db::open(&dir.path().join("app.db")).unwrap())),
            dir,
            local: Default::default(),
            keychain: Default::default(),
            engine,
            applied,
        }
    }
    fn d(&self) -> Device<'_> {
        Device {
            db: &self.db,
            local: &self.local,
            sync: &self.keychain,
            copy_suffix: " (copy)",
        }
    }
    fn vault<T>(&self, f: impl FnOnce(&Vault) -> T) -> T {
        f(&Vault {
            conn: &self.db.lock().unwrap(),
            store: &self.local,
        })
    }
    fn add(&self, name: &str) -> String {
        self.vault(|v| v.save_host(host(name)).unwrap().id)
    }
    fn rename(&self, id: &str, name: &str) {
        let input = HostInput {
            id: Some(id.into()),
            password: SecretInput::Keep,
            ..host(name)
        };
        self.vault(|v| v.save_host(input).unwrap());
    }
    fn names(&self) -> Vec<String> {
        let hosts = self.vault(|v| v.hosts().unwrap());
        let mut names: Vec<String> = hosts.into_iter().map(|h| h.name).collect();
        names.sort();
        names
    }
    async fn sync(&self) -> SyncStatus {
        self.engine.sync(self.d()).await.unwrap()
    }
    async fn synced(&self) {
        let status = self.sync().await;
        assert!(matches!(status, SyncStatus::Synced { .. }), "{status:?}");
    }
    async fn stopped(&self) -> &'static str {
        match self.sync().await {
            SyncStatus::Stopped { code, .. } => code,
            other => panic!("{other:?}"),
        }
    }
    async fn join(&self, pass: &str) -> Counts {
        let counts = self.engine.unlock(self.d(), Some(TOKEN), pass).await;
        let status = self.engine.import(self.d()).await.unwrap();
        assert!(matches!(status, SyncStatus::Synced { .. }), "{status:?}");
        counts.unwrap()
    }
}

fn host(name: &str) -> HostInput {
    HostInput {
        id: None,
        based_on: None,
        name: name.into(),
        address: "web.example.com".into(),
        port: 22,
        username: "deploy".into(),
        auth_kind: AuthKind::Password,
        password: SecretInput::Set("hunter2".into()),
        key_id: None,
        group_id: None,
        tags: vec![],
    }
}

fn file(fake: &FakeGitHub) -> String {
    fake.state.lock().unwrap().gists[0].files[FILE].clone()
}

fn set_file(fake: &FakeGitHub, content: &str) {
    let mut state = fake.state.lock().unwrap();
    state.gists[0].files.insert(FILE.into(), content.into());
}

/// A has one server, "web", and B joined.
async fn two() -> (FakeGitHub, Side, Side, String) {
    let fake = FakeGitHub::start();
    let (a, b) = (Side::new(&fake), Side::new(&fake));
    let id = a.add("web");
    a.engine.start(a.d(), Some(TOKEN), PASS).await.unwrap();
    b.join(PASS).await;
    (fake, a, b, id)
}

fn code<T>(r: AppResult<T>) -> &'static str {
    r.err().map_or("ok", |e| e.code())
}

#[tokio::test]
async fn a_new_device_gets_everything() {
    let fake = FakeGitHub::start();
    let (a, b) = (Side::new(&fake), Side::new(&fake));
    let id = a.add("web");
    a.add("api");
    let key = a.vault(|v| {
        v.save_group(None, "prod", None).unwrap();
        v.save_snippet(None, None, "logs", "tail").unwrap();
        v.generate_key("work").unwrap().id
    });
    assert_eq!(a.engine.status(a.d()).unwrap(), SyncStatus::Off);
    assert!(a.engine.look(TOKEN).await.unwrap().is_none());
    a.engine.start(a.d(), Some(TOKEN), PASS).await.unwrap();
    assert!(!fake.state.lock().unwrap().gists[0].public);

    assert!(b.engine.look(TOKEN).await.unwrap().is_some());
    let wrong = b.engine.unlock(b.d(), Some(TOKEN), NEW_PASS).await;
    assert_eq!(code(wrong), "SYNC_PASSPHRASE_WRONG");
    assert_eq!(b.engine.status(b.d()).unwrap(), SyncStatus::Off);
    let counts = b.join(PASS).await;
    let expected = Counts {
        hosts: 2,
        groups: 1,
        keys: 1,
        snippets: 1,
    };
    assert_eq!(counts, expected);
    let password = b.vault(|v| v.host_password(&id).unwrap().unwrap());
    assert_eq!(password.as_str(), "hunter2");
    let keys = b.vault(|v| v.keys().unwrap());
    assert!(keys[0].id == key && keys[0].has_private_key);
    assert_eq!(b.applied.load(Ordering::Relaxed), 1);
}

#[tokio::test]
async fn unlocking_alone_changes_nothing() {
    let (fake, a, _, _) = two().await;
    let c = Side::new(&fake);
    c.add("mine");
    c.engine.unlock(c.d(), Some(TOKEN), PASS).await.unwrap();
    assert_eq!(c.names(), ["mine"]);
    a.synced().await;
    assert_eq!(a.names(), ["web"]);
}

#[tokio::test]
async fn importing_keeps_what_is_here() {
    let fake = FakeGitHub::start();
    let (a, b) = (Side::new(&fake), Side::new(&fake));
    a.add("web");
    b.add("b1");
    b.add("web");
    a.engine.start(a.d(), Some(TOKEN), PASS).await.unwrap();
    b.join(PASS).await;
    a.synced().await;
    assert_eq!(a.names(), ["b1", "web", "web"]);
    assert_eq!(b.names(), a.names());
}

#[tokio::test]
async fn nothing_changed_uploads_nothing() {
    let (fake, a, b, _) = two().await;
    let before = fake.state.lock().unwrap().count("PATCH");
    a.synced().await;
    b.synced().await;
    a.synced().await;
    assert_eq!(fake.state.lock().unwrap().count("PATCH"), before);
    assert_eq!(a.applied.load(Ordering::Relaxed), 0);
}

#[tokio::test]
async fn edits_and_deletions_travel() {
    let (_fake, a, b, id) = two().await;
    a.rename(&id, "www");
    a.synced().await;
    b.synced().await;
    assert_eq!(b.names(), ["www"]);
    b.vault(|v| v.delete_host(&id).unwrap());
    b.synced().await;
    a.synced().await;
    assert!(a.names().is_empty());
}

#[tokio::test]
async fn overlapping_uploads_recover() {
    let (fake, a, b, id) = two().await;
    let before = file(&fake);
    a.rename(&id, "from a");
    a.synced().await;
    // B had read the file before A wrote it, and writes last.
    set_file(&fake, &before);
    b.add("from b");
    b.synced().await;
    a.synced().await;
    b.synced().await;
    assert_eq!(a.names(), ["from a", "from b"]);
    assert_eq!(b.names(), a.names());
}

#[tokio::test]
async fn an_edit_during_the_download_survives() {
    let (fake, a, b, id) = two().await;
    b.rename(&id, "from b");
    b.synced().await;
    let db = a.db.clone();
    fake.state.lock().unwrap().on_read = Some(Box::new(move || {
        let vault = Vault {
            conn: &db.lock().unwrap(),
            store: &MemoryKeyStore::default(),
        };
        vault
            .save_snippet(None, None, "typed meanwhile", "ls")
            .unwrap();
    }));
    a.synced().await;
    b.synced().await;
    assert_eq!(a.names(), ["from b"]);
    assert_eq!(b.vault(|v| v.snippets().unwrap().len()), 1);
}

#[tokio::test]
async fn a_file_that_does_not_open_is_never_overwritten() {
    let (fake, a, _b, _) = two().await;
    a.add("not sent yet");
    let salt = envelope::salt_of(&file(&fake)).unwrap();
    let other = envelope::derive(NEW_PASS, salt).unwrap();
    let foreign = envelope::seal(&Default::default(), &other).unwrap();
    for (content, expected) in [
        (r#"{"format":3}"#, "SYNC_TOO_NEW"),
        ("<html>", "SYNC_DAMAGED"),
        ("", "SYNC_DAMAGED"),
        (foreign.as_str(), "SYNC_PASSPHRASE_WRONG"),
    ] {
        set_file(&fake, content);
        assert_eq!(a.stopped().await, expected);
        assert_eq!(file(&fake), content);
        assert_eq!(a.names(), ["not sent yet", "web"]);
    }
}

#[tokio::test]
async fn an_unreadable_local_secret_sends_nothing() {
    let (fake, a, b, id) = two().await;
    let before = file(&fake);
    a.local.delete().unwrap();
    assert_eq!(a.stopped().await, "SECRET_UNREADABLE");
    assert_eq!(file(&fake), before);
    assert!(a.engine.is_stopped(false));
    assert!(
        !a.engine.is_stopped(true),
        "the reset is a change, and syncs by itself"
    );
    // After the reset the password comes back from the Gist, and B keeps its own.
    a.vault(|v| v.reset_secrets().unwrap());
    a.synced().await;
    b.synced().await;
    for side in [&a, &b] {
        let password = side.vault(|v| v.host_password(&id).unwrap());
        assert_eq!(password.unwrap().as_str(), "hunter2");
    }
}

#[tokio::test]
async fn offline_then_back() {
    let (fake, a, b, _) = two().await;
    a.add("api");
    fake.state.lock().unwrap().fail = Some(("", 502, ""));
    assert!(matches!(
        a.sync().await,
        SyncStatus::Offline { at: Some(_) }
    ));
    assert!(!a.engine.is_stopped(false));
    // The download works, the upload doesn't.
    fake.state.lock().unwrap().fail = Some(("PATCH", 502, ""));
    assert!(matches!(a.sync().await, SyncStatus::Offline { .. }));
    fake.state.lock().unwrap().fail = None;
    a.synced().await;
    b.synced().await;
    assert_eq!(b.names(), ["api", "web"]);
}

#[tokio::test]
async fn a_deleted_gist_is_not_made_again() {
    let (fake, a, _b, _) = two().await;
    fake.state.lock().unwrap().gists.clear();
    assert_eq!(a.stopped().await, "SYNC_GONE");
    assert!(a.engine.is_stopped(true));
    assert_eq!(a.names(), ["web"]);
    assert_eq!(fake.state.lock().unwrap().count("POST"), 1);
    // Only when the user asks, with the token that is there.
    a.engine.start(a.d(), None, NEW_PASS).await.unwrap();
    a.synced().await;
}

#[tokio::test]
async fn starting_never_makes_a_second_gist() {
    let (fake, _a, _b, _) = two().await;
    let c = Side::new(&fake);
    let again = c.engine.start(c.d(), Some(TOKEN), PASS).await;
    assert_eq!(code(again), "ALREADY_EXISTS");
    assert_eq!(fake.state.lock().unwrap().gists.len(), 1);
}

#[tokio::test]
async fn a_new_passphrase_makes_a_new_gist() {
    let (fake, a, b, _) = two().await;
    let old = fake.state.lock().unwrap().gists[0].id.clone();
    a.engine.change_passphrase(a.d(), NEW_PASS).await.unwrap();
    {
        let state = fake.state.lock().unwrap();
        assert!(state.gists.len() == 1 && state.gists[0].id != old);
    }
    a.synced().await;
    b.add("not sent yet");
    assert_eq!(b.stopped().await, "SYNC_PASSPHRASE_CHANGED");
    let old_one = b.engine.unlock(b.d(), None, PASS).await;
    assert_eq!(code(old_one), "SYNC_PASSPHRASE_WRONG");
    b.engine.unlock(b.d(), None, NEW_PASS).await.unwrap();
    b.engine.import(b.d()).await.unwrap();
    a.synced().await;
    assert_eq!(a.names(), ["not sent yet", "web"]);
}

#[tokio::test]
async fn a_failed_passphrase_change_changes_nothing() {
    let (fake, a, b, _) = two().await;
    let before = file(&fake);
    let short = a.engine.change_passphrase(a.d(), "short").await;
    assert_eq!(code(short), "INVALID_INPUT");
    fake.state.lock().unwrap().fail = Some(("POST", 500, ""));
    let failed = a.engine.change_passphrase(a.d(), NEW_PASS).await;
    assert_eq!(code(failed), "SYNC_OFFLINE");
    fake.state.lock().unwrap().fail = None;
    assert_eq!(file(&fake), before);
    a.synced().await;
    b.synced().await;
}

#[tokio::test]
async fn an_old_gist_left_behind_is_deleted_later() {
    let (fake, a, _b, _) = two().await;
    fake.state.lock().unwrap().fail = Some(("DELETE", 500, ""));
    a.engine.change_passphrase(a.d(), NEW_PASS).await.unwrap();
    assert_eq!(fake.state.lock().unwrap().gists.len(), 2);
    a.synced().await;
    let again = a.engine.change_passphrase(a.d(), PASS).await;
    assert_eq!(code(again), "SYNC_OFFLINE", "or the first one is forgotten");
    fake.state.lock().unwrap().fail = None;
    a.synced().await;
    assert_eq!(fake.state.lock().unwrap().gists.len(), 1);
    a.synced().await;
}

#[tokio::test]
async fn switched_off_sends_nothing() {
    let (fake, a, b, _) = two().await;
    let status = a.engine.set_enabled(a.d(), false).unwrap();
    assert!(matches!(status, SyncStatus::Paused { at: Some(_) }));
    a.add("api");
    let before = fake.state.lock().unwrap().requests.len();
    assert!(matches!(a.sync().await, SyncStatus::Paused { .. }));
    assert_eq!(fake.state.lock().unwrap().requests.len(), before);
    a.engine.set_enabled(a.d(), true).unwrap();
    a.synced().await;
    b.synced().await;
    assert_eq!(b.names(), ["api", "web"]);
}

#[tokio::test]
async fn a_new_token_replaces_the_old_one() {
    let (fake, a, _b, _) = two().await;
    fake.state.lock().unwrap().tokens = vec!["ghp_new".into()];
    assert_eq!(a.stopped().await, "SYNC_TOKEN_REJECTED");
    let bad = a.engine.change_token(a.d(), "ghp_bad").await;
    assert_eq!(code(bad), "SYNC_TOKEN_REJECTED");
    a.engine.change_token(a.d(), "ghp_new").await.unwrap();
    a.synced().await;
}

#[tokio::test]
async fn a_token_that_cannot_see_the_gist_is_refused() {
    let (fake, a, _b, _) = two().await;
    // Another account: its own list has no sync file.
    let gists = std::mem::take(&mut fake.state.lock().unwrap().gists);
    let other = a.engine.change_token(a.d(), "ghp_other").await;
    assert_eq!(code(other), "SYNC_GONE");
    let mut state = fake.state.lock().unwrap();
    state.gists = gists;
    state.tokens = vec![TOKEN.into()];
    drop(state);
    a.synced().await;
}

#[tokio::test]
async fn disconnect_keeps_gist_and_data() {
    let (fake, a, _b, _) = two().await;
    let before = file(&fake);
    let status = a.engine.disconnect(a.d()).await.unwrap();
    assert_eq!(status, SyncStatus::Off);
    assert_eq!(a.engine.status(a.d()).unwrap(), SyncStatus::Off);
    assert!(a.keychain.key.lock().unwrap().is_none());
    assert_eq!((a.names(), file(&fake)), (vec!["web".to_string()], before));
    assert_eq!(a.sync().await, SyncStatus::Off);
    a.join(PASS).await;
    assert_eq!(a.names(), ["web"], "the same servers, not twice");
}

#[tokio::test]
async fn a_restart_remembers_the_connection() {
    let (fake, a, _b, _) = two().await;
    let again = Engine::new(Gists::at(&fake.url).unwrap(), |_| {});
    let status = again.status(a.d()).unwrap();
    assert!(matches!(status, SyncStatus::Synced { .. }), "{status:?}");
    let status = again.sync(a.d()).await.unwrap();
    assert!(matches!(status, SyncStatus::Synced { .. }), "{status:?}");
}

#[tokio::test]
async fn secrets_are_nowhere_in_plain() {
    let (fake, a, b, _) = two().await;
    a.engine.change_passphrase(a.d(), NEW_PASS).await.unwrap();
    let mut places: Vec<Vec<u8>> = vec![file(&fake).into_bytes()];
    for side in [&a, &b] {
        for entry in std::fs::read_dir(side.dir.path()).unwrap() {
            places.push(std::fs::read(entry.unwrap().path()).unwrap());
        }
    }
    for secret in [TOKEN, PASS, NEW_PASS, "hunter2"] {
        for place in &places {
            let found = place.windows(secret.len()).any(|w| w == secret.as_bytes());
            assert!(!found, "{secret}");
        }
    }
}

#[tokio::test]
async fn a_lost_keychain_entry_says_so() {
    let (fake, a, _b, _) = two().await;
    // The data folder came from a backup, the keychain didn't.
    a.keychain.delete().unwrap();
    let before = fake.state.lock().unwrap().requests.len();
    assert_eq!(a.stopped().await, "SYNC_KEY_LOST");
    assert_eq!(fake.state.lock().unwrap().requests.len(), before);
    a.engine.disconnect(a.d()).await.unwrap();
    a.join(PASS).await;
}

fn password(side: &Side, id: &str) -> Option<String> {
    let password = side.vault(|v| v.host_password(id).unwrap());
    password.map(|p| p.to_string())
}

#[tokio::test]
async fn a_new_address_after_a_reset_keeps_the_password() {
    let (_fake, a, b, id) = two().await;
    a.vault(|v| v.reset_secrets().unwrap());
    let input = HostInput {
        id: Some(id.clone()),
        address: "new.example.com".into(),
        password: SecretInput::Keep,
        ..host("web")
    };
    a.vault(|v| v.save_host(input).unwrap());
    a.synced().await;
    b.synced().await;
    for side in [&a, &b] {
        assert_eq!(password(side, &id).as_deref(), Some("hunter2"));
        assert_eq!(
            side.vault(|v| v.host(&id).unwrap()).address,
            "new.example.com"
        );
    }
}

#[tokio::test]
async fn after_a_fast_clock_no_edit_vanishes() {
    let (_fake, a, b, id) = two().await;
    let ahead = now_ms() + 86_400_000;
    let sql = "UPDATE vault_hosts SET updated_at = ?1";
    a.db.lock().unwrap().execute(sql, [ahead]).unwrap();
    a.synced().await;
    b.synced().await;
    a.rename(&id, "a1");
    a.rename(&id, "a2");
    let input = HostInput {
        id: Some(id),
        password: SecretInput::Set("new password".into()),
        ..host("web")
    };
    b.vault(|v| v.save_host(input).unwrap());
    a.synced().await;
    b.synced().await;
    a.synced().await;
    let hosts = b.vault(|v| v.hosts().unwrap());
    let passwords: Vec<_> = hosts.iter().map(|h| password(&b, &h.id)).collect();
    assert!(
        passwords.contains(&Some("new password".into())),
        "{passwords:?}"
    );
}

#[tokio::test]
async fn a_token_of_another_account_with_its_own_vault_is_refused() {
    let (fake, a, _b, _) = two().await;
    let mine = {
        let mut state = fake.state.lock().unwrap();
        let mine = state.gists.remove(0);
        state.add("theirs", FILE, "{}");
        mine
    };
    let other = a.engine.change_token(a.d(), "ghp_other").await;
    assert_eq!(code(other), "SYNC_GONE");
    let mut state = fake.state.lock().unwrap();
    state.gists = vec![mine];
    state.tokens = vec![TOKEN.into()];
    drop(state);
    a.synced().await;
}

#[tokio::test]
async fn a_passphrase_change_survives_a_failing_database() {
    let (fake, a, b, _) = two().await;
    let on =
        "CREATE TRIGGER die BEFORE INSERT ON sync_state BEGIN SELECT RAISE(ABORT, 'disk'); END";
    a.db.lock().unwrap().execute_batch(on).unwrap();
    let _ = a.engine.change_passphrase(a.d(), NEW_PASS).await;
    let off = "DROP TRIGGER die";
    a.db.lock().unwrap().execute_batch(off).unwrap();
    a.synced().await;
    assert_eq!(fake.state.lock().unwrap().gists.len(), 1);
    assert_eq!(b.stopped().await, "SYNC_PASSPHRASE_CHANGED");
}

#[tokio::test]
async fn an_old_gist_in_use_again_is_not_deleted() {
    let (fake, a, _b, _) = two().await;
    fake.state.lock().unwrap().fail = Some(("DELETE", 500, ""));
    a.engine.change_passphrase(a.d(), NEW_PASS).await.unwrap();
    let mut state = fake.state.lock().unwrap();
    state.fail = None;
    state.gists.pop();
    drop(state);
    a.stopped().await;
    a.join(PASS).await;
    a.synced().await;
    assert_eq!(fake.state.lock().unwrap().gists.len(), 1);
}

#[tokio::test]
async fn disconnecting_deletes_an_old_gist_left_behind() {
    let (fake, a, _b, _) = two().await;
    fake.state.lock().unwrap().fail = Some(("DELETE", 500, ""));
    a.engine.change_passphrase(a.d(), NEW_PASS).await.unwrap();
    fake.state.lock().unwrap().fail = None;
    a.engine.disconnect(a.d()).await.unwrap();
    assert_eq!(fake.state.lock().unwrap().gists.len(), 1);
}

#[tokio::test]
async fn importing_brings_back_what_was_deleted_here() {
    let (_fake, a, b, id) = two().await;
    a.engine.disconnect(a.d()).await.unwrap();
    a.vault(|v| v.delete_host(&id).unwrap());
    let counts = a.join(PASS).await;
    assert_eq!(counts.hosts, 1);
    b.synced().await;
    a.synced().await;
    for side in [&a, &b] {
        assert_eq!(side.names(), ["web"]);
        assert_eq!(password(side, &id).as_deref(), Some("hunter2"));
    }
}

#[tokio::test]
async fn a_new_passphrase_brings_nothing_deleted_back() {
    let (_fake, a, b, id) = two().await;
    b.engine.change_passphrase(b.d(), NEW_PASS).await.unwrap();
    a.stopped().await;
    a.vault(|v| v.delete_host(&id).unwrap());
    a.engine.unlock(a.d(), None, NEW_PASS).await.unwrap();
    a.engine.import(a.d()).await.unwrap();
    b.synced().await;
    assert!(a.names().is_empty() && b.names().is_empty());
}

#[tokio::test]
async fn the_folder_tree_travels() {
    let (_fake, a, b, id) = two().await;
    let (prod, web) = a.vault(|v| {
        let prod = v.save_group(None, "prod", None).unwrap();
        let web = v.save_group(None, "web", Some(&prod.id)).unwrap();
        (prod, web)
    });
    let in_web = HostInput {
        id: Some(id.clone()),
        password: SecretInput::Keep,
        group_id: Some(web.id.clone()),
        ..host("web")
    };
    a.vault(|v| v.save_host(in_web).unwrap());
    a.synced().await;
    b.synced().await;
    let groups = b.vault(|v| v.groups().unwrap());
    let b_web = groups.iter().find(|g| g.id == web.id).unwrap();
    assert_eq!(b_web.parent_id.as_deref(), Some(prod.id.as_str()));
    let group_of = |side: &Side| side.vault(|v| v.hosts().unwrap()[0].group_id.clone());
    assert_eq!(group_of(&b), Some(web.id.clone()));
    b.vault(|v| v.delete_group(&web.id).unwrap());
    b.synced().await;
    a.synced().await;
    assert_eq!(group_of(&a), Some(prod.id));
}

#[tokio::test]
async fn an_unchanged_old_file_is_not_rewritten() {
    let (fake, a, _b, id) = two().await;
    let key = Access::load(&a.keychain).unwrap().key;
    let doc = envelope::open(&file(&fake), &key).unwrap();
    let old = envelope::seal_as(1, &serde_json::to_vec(&doc).unwrap(), &key).unwrap();
    set_file(&fake, &old);
    a.synced().await;
    assert_eq!(file(&fake), old);
    a.rename(&id, "www");
    a.synced().await;
    assert!(
        file(&fake).starts_with(r#"{"format":2,"#),
        "{}",
        file(&fake)
    );
}
