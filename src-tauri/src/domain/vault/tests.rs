use super::*;
use crate::shared::{db, local_key::tests::MemoryKeyStore};

struct Fixture {
    conn: Connection,
    store: MemoryKeyStore,
}

impl Fixture {
    fn new() -> Self {
        Self {
            conn: db::open_in_memory().unwrap(),
            store: MemoryKeyStore::default(),
        }
    }
    fn vault(&self) -> Vault<'_> {
        Vault {
            conn: &self.conn,
            store: &self.store,
        }
    }
    fn blob(&self, id: &str) -> Option<Vec<u8>> {
        self.conn
            .query_row(
                "SELECT password FROM vault_hosts WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .unwrap()
    }
}

fn input() -> HostInput {
    HostInput {
        id: None,
        name: "web".into(),
        address: "web.example.com".into(),
        port: 22,
        username: "deploy".into(),
        auth_kind: AuthKind::Password,
        password: SecretInput::Keep,
        key_id: None,
        group_id: None,
        tags: vec![],
    }
}

fn with_password(password: &str) -> HostInput {
    HostInput {
        password: SecretInput::Set(password.into()),
        ..input()
    }
}

fn edit(host: &Host, password: SecretInput) -> HostInput {
    HostInput {
        id: Some(host.id.clone()),
        password,
        ..input()
    }
}

fn invalid<T: std::fmt::Debug>(r: AppResult<T>) {
    assert!(matches!(r, Err(AppError::InvalidInput(_))), "{r:?}");
}

#[test]
fn host_round_trips_without_exposing_the_password() {
    let f = Fixture::new();
    let host = f.vault().save_host(with_password("hunter2")).unwrap();
    assert_eq!(f.vault().hosts().unwrap(), vec![host.clone()]);
    let json = serde_json::to_string(&host).unwrap();
    assert!(json.contains(r#""hasPassword":true"#), "{json}");
    assert!(!json.contains("hunter2"));
    let blob = f.blob(&host.id).unwrap();
    assert!(!blob.windows(7).any(|w| w == b"hunter2"));
    assert_eq!(
        f.vault().host_password(&host.id).unwrap().unwrap().as_str(),
        "hunter2"
    );
}

#[test]
fn keep_clear_and_set_password() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(with_password("one")).unwrap();
    v.save_host(edit(&host, SecretInput::Keep)).unwrap();
    assert_eq!(v.host_password(&host.id).unwrap().unwrap().as_str(), "one");
    v.save_host(edit(&host, SecretInput::Set("two".into())))
        .unwrap();
    assert_eq!(v.host_password(&host.id).unwrap().unwrap().as_str(), "two");
    assert!(
        !v.save_host(edit(&host, SecretInput::Clear))
            .unwrap()
            .has_password
    );
    assert!(v.host_password(&host.id).unwrap().is_none());
    assert_eq!(v.hosts().unwrap().len(), 1);
}

#[test]
fn duplicate_keeps_a_working_password() {
    let f = Fixture::new();
    let host = f.vault().save_host(with_password("hunter2")).unwrap();
    let copy = f.vault().duplicate_host(&host.id, "web copy").unwrap();
    assert_ne!(copy.id, host.id);
    assert_eq!(
        (copy.name.as_str(), &copy.address),
        ("web copy", &host.address)
    );
    assert_eq!(
        f.vault().host_password(&copy.id).unwrap().unwrap().as_str(),
        "hunter2"
    );
}

#[test]
fn save_host_trims_and_validates() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v
        .save_host(HostInput {
            name: " ".into(),
            address: " web.example.com ".into(),
            ..input()
        })
        .unwrap();
    assert_eq!(
        (host.name.as_str(), host.address.as_str()),
        ("web.example.com", "web.example.com")
    );
    for bad in ["", "  ", "a b", "a\tb", "a\u{7}b"] {
        invalid(v.save_host(HostInput {
            address: bad.into(),
            ..input()
        }));
    }
    invalid(v.save_host(HostInput {
        username: " ".into(),
        ..input()
    }));
    invalid(v.save_host(HostInput { port: 0, ..input() }));
    invalid(v.save_host(HostInput {
        id: Some("missing".into()),
        ..input()
    }));
    assert_eq!(v.hosts().unwrap().len(), 1);
}

#[test]
fn tags_are_normalized() {
    let f = Fixture::new();
    let v = f.vault();
    let tags = |t: &[&str]| HostInput {
        tags: t.iter().map(|s| s.to_string()).collect(),
        ..input()
    };
    let host = v.save_host(tags(&[" prod ", "Prod", "", "web"])).unwrap();
    assert_eq!(host.tags, ["prod", "web"]);
    assert_eq!(v.hosts().unwrap()[0].tags, ["prod", "web"]);
    assert!(v.save_host(tags(&["가".repeat(32).as_str()])).is_ok());
    invalid(v.save_host(tags(&["x".repeat(33).as_str()])));
    let many: Vec<String> = (0..21).map(|i| i.to_string()).collect();
    invalid(v.save_host(HostInput {
        tags: many,
        ..input()
    }));
}

#[test]
fn deleting_a_group_keeps_its_hosts() {
    let f = Fixture::new();
    let v = f.vault();
    let group = v.save_group(None, " prod ").unwrap();
    assert_eq!(group.name, "prod");
    let host = v
        .save_host(HostInput {
            group_id: Some(group.id.clone()),
            ..input()
        })
        .unwrap();
    assert_eq!(host.group_id.as_ref(), Some(&group.id));
    v.save_group(Some(&group.id), "production").unwrap();
    assert_eq!(v.groups().unwrap()[0].name, "production");
    v.delete_group(&group.id).unwrap();
    assert!(v.groups().unwrap().is_empty());
    assert_eq!(v.hosts().unwrap()[0].group_id, None);
    invalid(v.save_group(None, "  "));
}

#[test]
fn a_host_in_an_unknown_group_reads_as_ungrouped() {
    let f = Fixture::new();
    f.vault()
        .save_host(HostInput {
            group_id: Some("gone".into()),
            ..input()
        })
        .unwrap();
    assert_eq!(f.vault().hosts().unwrap()[0].group_id, None);
}

#[test]
fn delete_leaves_a_tombstone_without_content() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v
        .save_host(HostInput {
            tags: vec!["prod".into()],
            ..with_password("x")
        })
        .unwrap();
    v.delete_host(&host.id).unwrap();
    assert!(v.hosts().unwrap().is_empty());
    let row: (String, String, String, String, Option<Vec<u8>>, Option<i64>) = f
        .conn
        .query_row(
            "SELECT name, address, username, tags, password, deleted_at FROM vault_hosts WHERE id = ?1",
            [&host.id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
        )
        .unwrap();
    assert_eq!(
        (&row.0[..], &row.1[..], &row.2[..], &row.3[..], &row.4),
        ("", "", "", "[]", &None)
    );
    assert!(row.5.is_some());
    invalid(v.save_host(edit(&host, SecretInput::Keep)));
}

#[test]
fn updated_at_always_increases() {
    let f = Fixture::new();
    let host = f.vault().save_host(input()).unwrap();
    let future = 9_000_000_000_000_i64;
    f.conn
        .execute("UPDATE vault_hosts SET updated_at = ?1", [future])
        .unwrap();
    f.vault().save_host(edit(&host, SecretInput::Keep)).unwrap();
    let updated: i64 = f
        .conn
        .query_row("SELECT updated_at FROM vault_hosts", [], |r| r.get(0))
        .unwrap();
    assert_eq!(updated, future + 1);
}

#[test]
fn a_lost_key_is_reported_until_secrets_are_reset() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(with_password("hunter2")).unwrap();
    *f.store.key.lock().unwrap() = None;
    assert!(matches!(
        v.host_password(&host.id),
        Err(AppError::SecretUnreadable)
    ));
    assert!(matches!(
        v.save_host(with_password("new")),
        Err(AppError::SecretUnreadable)
    ));
    assert!(f.store.key.lock().unwrap().is_none());

    v.reset_secrets().unwrap();
    assert!(!v.has_secrets().unwrap());
    let left = &v.hosts().unwrap()[0];
    assert_eq!((left.name.as_str(), left.has_password), ("web", false));
    assert!(
        v.save_host(edit(&host, SecretInput::Set("new".into())))
            .unwrap()
            .has_password
    );
}

#[test]
fn hosts_without_secrets_never_touch_the_keychain() {
    let f = Fixture {
        conn: db::open_in_memory().unwrap(),
        store: MemoryKeyStore {
            fail: true,
            ..Default::default()
        },
    };
    f.vault().save_host(input()).unwrap();
    assert_eq!(f.vault().hosts().unwrap().len(), 1);
}

const ED25519: &str = include_str!("../ssh/fixtures/ed25519_encrypted.pem");
const ECDSA: &str = include_str!("../ssh/fixtures/ecdsa.pem");
const ECDSA_PUB: &str = include_str!("../ssh/fixtures/ecdsa.pem.pub");
const RSA_PUB: &str = include_str!("../ssh/fixtures/rsa_pem.pem.pub");

#[test]
fn imported_key_logs_in_with_its_passphrase() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    assert_eq!(v.keys().unwrap(), vec![key.clone()]);
    assert!(!serde_json::to_string(&key).unwrap().contains("PRIVATE"));
    let host = v
        .save_host(HostInput {
            auth_kind: AuthKind::Key,
            key_id: Some(key.id.clone()),
            ..input()
        })
        .unwrap();
    match v.credentials(&host.id).unwrap().1 {
        Credentials::Key {
            pem, passphrase, ..
        } => {
            assert_eq!(pem.as_str(), ED25519);
            assert_eq!(passphrase.unwrap().as_str(), "secret");
        }
        _ => panic!("expected a key"),
    }
    v.rename_key(&key.id, "deploy-2").unwrap();
    assert_eq!(v.keys().unwrap()[0].name, "deploy-2");
}

#[test]
fn failed_import_saves_nothing() {
    let f = Fixture::new();
    let v = f.vault();
    assert!(matches!(
        v.import_key("k", ED25519, None),
        Err(AppError::KeyPassphraseRequired)
    ));
    assert!(matches!(
        v.import_key("k", "nope", None),
        Err(AppError::KeyInvalid)
    ));
    invalid(v.import_key(" ", ECDSA, None));
    assert!(v.keys().unwrap().is_empty());
}

#[test]
fn a_passphrase_is_not_stored_for_an_open_key() {
    let f = Fixture::new();
    f.vault().import_key("k", ECDSA, Some("typo")).unwrap();
    let stored: Option<Vec<u8>> = f
        .conn
        .query_row("SELECT passphrase FROM vault_keys", [], |r| r.get(0))
        .unwrap();
    assert_eq!(stored, None);
}

#[test]
fn credentials_for_a_deleted_key_ask() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.generate_key("k").unwrap();
    let host = v
        .save_host(HostInput {
            auth_kind: AuthKind::Key,
            key_id: Some(key.id.clone()),
            ..input()
        })
        .unwrap();
    assert!(matches!(
        v.credentials(&host.id).unwrap().1,
        Credentials::Key { .. }
    ));
    v.delete_key(&key.id).unwrap();
    assert!(matches!(
        v.credentials(&host.id).unwrap().1,
        Credentials::Ask
    ));
    assert!(!v.has_secrets().unwrap());

    let no_password = v.save_host(input()).unwrap();
    assert!(matches!(
        v.credentials(&no_password.id).unwrap().1,
        Credentials::Ask
    ));
    let saved = v.save_host(with_password("pw")).unwrap();
    assert!(
        matches!(v.credentials(&saved.id).unwrap().1, Credentials::Password(p) if p.as_str() == "pw")
    );
}

#[test]
fn snippets_round_trip() {
    let f = Fixture::new();
    let v = f.vault();
    let s = v
        .save_snippet(None, " logs ", "tail -f a\ntail -f b\n")
        .unwrap();
    assert_eq!(
        (s.name.as_str(), s.command.as_str()),
        ("logs", "tail -f a\ntail -f b\n")
    );
    v.save_snippet(Some(&s.id), "logs", "ls").unwrap();
    assert_eq!(v.snippets().unwrap()[0].command, "ls");
    invalid(v.save_snippet(None, "x", " \n"));
    v.delete_snippet(&s.id).unwrap();
    assert!(v.snippets().unwrap().is_empty());
}

#[test]
fn host_key_is_unknown_then_known_then_changed() {
    let f = Fixture::new();
    let v = f.vault();
    let check = |a: &str, p, k| v.check_host_key(a, p, k).unwrap();
    assert_eq!(
        check("Web.example.com", 22, ECDSA_PUB),
        HostKeyCheck::Unknown
    );
    v.trust_host_key("Web.example.com", 22, ECDSA_PUB).unwrap();
    v.trust_host_key("web.example.com", 22, ECDSA_PUB).unwrap();
    assert_eq!(check("web.EXAMPLE.com", 22, ECDSA_PUB), HostKeyCheck::Known);
    // Another port is another server.
    assert_eq!(
        check("web.example.com", 2222, ECDSA_PUB),
        HostKeyCheck::Unknown
    );
    let known = v.known_host("web.example.com", 22).unwrap().unwrap();
    assert_eq!(known.algorithm, "ecdsa-sha2-nistp256");
    assert_eq!(
        check("web.example.com", 22, RSA_PUB),
        HostKeyCheck::Changed {
            expected_fingerprint: known.fingerprint.clone()
        }
    );
    assert!(matches!(
        v.trust_host_key("web.example.com", 22, RSA_PUB),
        Err(AppError::HostKeyChanged(_))
    ));
    assert_eq!(v.known_hosts().unwrap(), vec![known.clone()]);

    v.delete_known_host(&known.id).unwrap();
    assert_eq!(check("web.example.com", 22, RSA_PUB), HostKeyCheck::Unknown);
    v.trust_host_key("web.example.com", 22, RSA_PUB).unwrap();
}

#[test]
fn importing_a_lost_key_again_repairs_it() {
    let f = Fixture::new();
    let v = f.vault();
    let pem = include_str!("../ssh/fixtures/rsa_pem.pem");
    let key = v.import_key("work", pem, None).unwrap();
    v.reset_secrets().unwrap();
    assert!(!v.keys().unwrap()[0].has_private_key);

    let again = v.import_key("work again", pem, None).unwrap();
    assert_eq!(again.id, key.id, "servers still point at the key");
    let keys = v.keys().unwrap();
    assert_eq!(keys.len(), 1);
    assert!(keys[0].has_private_key);
    assert_eq!(keys[0].name, "work again");

    // A key that isn't lost is not replaced.
    assert_ne!(v.import_key("copy", pem, None).unwrap().id, key.id);
}

#[test]
fn the_system_of_a_host_is_kept_until_its_address_changes() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(input()).unwrap();
    assert_eq!(host.os, None);
    let updated = || -> i64 {
        f.conn
            .query_row("SELECT updated_at FROM vault_hosts", [], |r| r.get(0))
            .unwrap()
    };
    let before = updated();
    assert!(v.set_host_os(&host.id, "ubuntu").unwrap());
    assert!(!v.set_host_os(&host.id, "ubuntu").unwrap(), "no news");
    assert!(!v.set_host_os("gone", "ubuntu").unwrap());
    assert_eq!(updated(), before, "not the user's edit, so nothing to sync");

    let renamed = HostInput {
        name: "other".into(),
        ..edit(&host, SecretInput::Keep)
    };
    let os = v.save_host(renamed).unwrap().os;
    assert_eq!(os.as_deref(), Some("ubuntu"));
    let moved = HostInput {
        address: "new.example.com".into(),
        ..edit(&host, SecretInput::Keep)
    };
    assert_eq!(v.save_host(moved).unwrap().os, None);
}

#[test]
fn a_password_can_be_revealed_only_while_its_host_exists() {
    let f = Fixture::new();
    let v = f.vault();
    let one = v.save_host(with_password("one")).unwrap();
    let two = v.save_host(with_password("two")).unwrap();
    let none = v.save_host(edit(&two, SecretInput::Clear)).unwrap();
    assert_eq!(v.host_password(&one.id).unwrap().unwrap().as_str(), "one");
    assert!(v.host_password(&none.id).unwrap().is_none());
    // A row that sync marked as deleted, but whose password is still there.
    f.conn
        .execute("UPDATE vault_hosts SET deleted_at = 1", [])
        .unwrap();
    assert!(v.host_password(&one.id).unwrap().is_none());
}
