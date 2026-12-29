use super::*;
use crate::shared::{db, local_key::tests::MemoryKeyStore};
use std::sync::atomic::Ordering;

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
        based_on: None,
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
fn a_copied_password_works_for_the_new_host() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(with_password("hunter2")).unwrap();
    let copy = v
        .save_host(HostInput {
            address: "192.168.0.12".into(),
            password: SecretInput::Copy(host.id.clone()),
            ..input()
        })
        .unwrap();
    assert_ne!(copy.id, host.id);
    assert_eq!(
        v.host_password(&copy.id).unwrap().unwrap().as_str(),
        "hunter2"
    );
    assert_eq!(
        v.host_password(&host.id).unwrap().unwrap().as_str(),
        "hunter2"
    );
}

#[test]
fn a_password_that_cannot_be_copied_saves_nothing() {
    let f = Fixture::new();
    let v = f.vault();
    let copy_of = |id: &str| HostInput {
        password: SecretInput::Copy(id.into()),
        ..input()
    };
    let gone = v.save_host(with_password("one")).unwrap();
    v.delete_host(&gone.id).unwrap();
    let r = v.save_host(copy_of(&gone.id));
    assert!(matches!(r, Err(AppError::ItemChanged)), "{r:?}");

    let without = v.save_host(input()).unwrap();
    let r = v.save_host(copy_of(&without.id));
    assert!(matches!(r, Err(AppError::ItemChanged)), "{r:?}");
    assert_eq!(v.hosts().unwrap().len(), 1);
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
    let group = v.save_group(None, " prod ", None).unwrap();
    assert_eq!(group.name, "prod");
    let host = v
        .save_host(HostInput {
            group_id: Some(group.id.clone()),
            ..input()
        })
        .unwrap();
    assert_eq!(host.group_id.as_ref(), Some(&group.id));
    v.save_group(Some(&group.id), "production", None).unwrap();
    assert_eq!(v.groups().unwrap()[0].name, "production");
    v.delete_group(&group.id).unwrap();
    assert!(v.groups().unwrap().is_empty());
    assert_eq!(v.hosts().unwrap()[0].group_id, None);
    invalid(v.save_group(None, "  ", None));
}

/// `name` or `parent/name`, sorted.
fn tree(v: &Vault) -> Vec<String> {
    let groups = v.groups().unwrap();
    let name = |id: &str| groups.iter().find(|g| g.id == id).unwrap().name.clone();
    let mut rows: Vec<String> = groups
        .iter()
        .map(|g| match &g.parent_id {
            Some(p) => format!("{}/{}", name(p), g.name),
            None => g.name.clone(),
        })
        .collect();
    rows.sort();
    rows
}

fn set_parent(f: &Fixture, id: &str, parent: &str) {
    f.conn
        .execute(
            "UPDATE vault_groups SET parent_id = ?2 WHERE id = ?1",
            [id, parent],
        )
        .unwrap();
}

#[test]
fn folders_nest_and_move() {
    let f = Fixture::new();
    let v = f.vault();
    let prod = v.save_group(None, "prod", None).unwrap();
    let web = v.save_group(None, "web", Some(&prod.id)).unwrap();
    let eu = v.save_group(None, "eu", Some(&web.id)).unwrap();
    assert_eq!(tree(&v), ["prod", "prod/web", "web/eu"]);
    invalid(v.save_group(Some(&prod.id), "prod", Some(&prod.id)));
    invalid(v.save_group(Some(&prod.id), "prod", Some(&eu.id)));
    invalid(v.save_group(None, "x", Some("gone")));
    assert_eq!(tree(&v), ["prod", "prod/web", "web/eu"]);
    v.save_group(Some(&eu.id), "eu", None).unwrap();
    assert_eq!(tree(&v), ["eu", "prod", "prod/web"]);
}

#[test]
fn deleting_a_folder_moves_its_contents_one_level_up() {
    let f = Fixture::new();
    let v = f.vault();
    let prod = v.save_group(None, "prod", None).unwrap();
    let web = v.save_group(None, "web", Some(&prod.id)).unwrap();
    let eu = v.save_group(None, "eu", Some(&web.id)).unwrap();
    v.save_host(HostInput {
        group_id: Some(web.id.clone()),
        ..input()
    })
    .unwrap();
    let host = || v.hosts().unwrap().remove(0);
    let times = || {
        let eu: i64 = f
            .conn
            .query_row(
                "SELECT updated_at FROM vault_groups WHERE id = ?1",
                [&eu.id],
                |r| r.get(0),
            )
            .unwrap();
        (eu, host().updated_at)
    };

    let before = times();
    v.delete_group(&web.id).unwrap();
    assert_eq!(tree(&v), ["prod", "prod/eu"]);
    assert_eq!(host().group_id.as_ref(), Some(&prod.id));
    let after = times();
    assert!(after.0 > before.0 && after.1 > before.1);

    v.delete_group(&prod.id).unwrap();
    assert_eq!(tree(&v), ["eu"]);
    assert_eq!(host().group_id, None);
    let last = times();
    assert!(last.0 > after.0 && last.1 > after.1);
}

#[test]
fn duplicating_a_folder_copies_everything_in_it() {
    let f = Fixture::new();
    let v = f.vault();
    let top = v.save_group(None, "top", None).unwrap();
    let ops = v.save_group(None, "ops", Some(&top.id)).unwrap();
    let web = v.save_group(None, "web", Some(&ops.id)).unwrap();
    v.save_host(HostInput {
        group_id: Some(web.id.clone()),
        ..with_password("hunter2")
    })
    .unwrap();
    v.save_host(HostInput {
        name: "db".into(),
        group_id: Some(ops.id.clone()),
        ..input()
    })
    .unwrap();
    v.save_host(HostInput {
        name: "outside".into(),
        group_id: Some(top.id.clone()),
        ..input()
    })
    .unwrap();

    let copy = v.duplicate_group(&ops.id, "ops copy").unwrap();

    assert_eq!(
        (copy.name.as_str(), copy.parent_id.as_deref()),
        ("ops copy", Some(top.id.as_str()))
    );
    let groups = v.groups().unwrap();
    assert_eq!(groups.len(), 5);
    let inner = groups
        .iter()
        .find(|g| g.parent_id.as_ref() == Some(&copy.id))
        .unwrap();
    assert_eq!(inner.name, "web");
    let hosts = v.hosts().unwrap();
    assert_eq!(hosts.len(), 5);
    let copied = hosts
        .iter()
        .find(|h| h.group_id.as_ref() == Some(&inner.id))
        .unwrap();
    assert_eq!(
        v.host_password(&copied.id).unwrap().unwrap().as_str(),
        "hunter2"
    );
    let db = hosts
        .iter()
        .find(|h| h.group_id.as_ref() == Some(&copy.id))
        .unwrap();
    assert_eq!((db.name.as_str(), db.has_password), ("db", false));
}

#[test]
fn a_folder_that_cannot_be_copied_whole_is_not_copied() {
    let f = Fixture::new();
    let v = f.vault();
    let ops = v.save_group(None, "ops", None).unwrap();
    for name in ["a", "b"] {
        v.save_host(HostInput {
            name: name.into(),
            group_id: Some(ops.id.clone()),
            ..with_password("x")
        })
        .unwrap();
    }
    // The second one can't be read.
    f.conn
        .execute(
            "UPDATE vault_hosts SET password = x'00' WHERE name = 'b'",
            [],
        )
        .unwrap();
    assert!(v.duplicate_group(&ops.id, "ops copy").is_err());
    assert_eq!(
        (v.groups().unwrap().len(), v.hosts().unwrap().len()),
        (1, 2)
    );
    invalid(v.duplicate_group("missing", "copy"));
}

#[test]
fn duplicating_a_folder_asks_the_keychain_once() {
    let f = Fixture::new();
    let v = f.vault();
    let ops = v.save_group(None, "ops", None).unwrap();
    for _ in 0..3 {
        v.save_host(HostInput {
            group_id: Some(ops.id.clone()),
            ..with_password("x")
        })
        .unwrap();
    }
    f.store.gets.store(0, Ordering::Relaxed);
    v.duplicate_group(&ops.id, "ops copy").unwrap();
    assert_eq!(f.store.gets.load(Ordering::Relaxed), 1);
}

#[test]
fn a_folder_with_a_missing_parent_is_at_the_top() {
    let f = Fixture::new();
    let v = f.vault();
    let web = v.save_group(None, "web", None).unwrap();
    set_parent(&f, &web.id, "gone");
    assert_eq!(tree(&v), ["web"]);
}

#[test]
fn a_cycle_is_opened_at_the_smallest_id() {
    for delete_top in [false, true] {
        let f = Fixture::new();
        let v = f.vault();
        let a = v.save_group(None, "a", None).unwrap();
        let b = v.save_group(None, "b", None).unwrap();
        v.save_group(None, "c", Some(&b.id)).unwrap();
        set_parent(&f, &a.id, &b.id);
        set_parent(&f, &b.id, &a.id);
        let (top, inner) = if a.id < b.id { (&a, &b) } else { (&b, &a) };
        let nested = format!("{}/{}", top.name, inner.name);
        let mut expected = vec![top.name.clone(), nested, "b/c".into()];
        expected.sort();
        assert_eq!(tree(&v), expected);

        let (gone, left) = if delete_top {
            (top, inner)
        } else {
            (inner, top)
        };
        v.delete_group(&gone.id).unwrap();
        // c was in b, so it moves up only when b is the deleted one.
        let expected = if delete_top && gone.id == b.id {
            vec!["a".into(), "c".into()]
        } else {
            vec![left.name.clone(), format!("{}/c", left.name)]
        };
        assert_eq!(tree(&v), expected);

        // `groups` hides a wrong parent, so look at what is stored.
        let own_parent: i64 = f
            .conn
            .query_row(
                "SELECT count(*) FROM vault_groups WHERE parent_id = id",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(own_parent, 0);
        if delete_top {
            let stored: Option<String> = f
                .conn
                .query_row(
                    "SELECT parent_id FROM vault_groups WHERE id = ?1",
                    [&left.id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(stored, None);
        }
    }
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
    assert!(updated > future);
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
    assert!(left.password_lost);
    let saved = v
        .save_host(edit(&host, SecretInput::Set("new".into())))
        .unwrap();
    assert_eq!((saved.has_password, saved.password_lost), (true, false));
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
    v.update_key(&KeyUpdate {
        name: "deploy-2",
        ..key_update(&key, None, None)
    })
    .unwrap();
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
        .save_snippet(None, None, " logs ", "tail -f a\ntail -f b\n")
        .unwrap();
    assert_eq!(
        (s.name.as_str(), s.command.as_str()),
        ("logs", "tail -f a\ntail -f b\n")
    );
    v.save_snippet(Some(&s.id), None, "logs", "ls").unwrap();
    assert_eq!(v.snippets().unwrap()[0].command, "ls");
    invalid(v.save_snippet(None, None, "x", " \n"));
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

/// Every kind of item, secrets and a deleted server. Returns the id of the server with a password.
fn fill(v: &Vault) -> String {
    let group = v.save_group(None, "prod", None).unwrap();
    v.save_group(None, "web", Some(&group.id)).unwrap();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    v.save_host(HostInput {
        auth_kind: AuthKind::Key,
        key_id: Some(key.id),
        group_id: Some(group.id),
        tags: vec!["eu".into()],
        ..input()
    })
    .unwrap();
    v.save_snippet(None, None, "logs", "tail -f a").unwrap();
    v.trust_host_key("::1", 22, ECDSA_PUB).unwrap();
    v.trust_host_key("web.example.com", 22, ECDSA_PUB).unwrap();
    let known = v.known_host("web.example.com", 22).unwrap().unwrap();
    v.delete_known_host(&known.id).unwrap();
    let gone = v.save_host(with_password("old")).unwrap();
    v.delete_host(&gone.id).unwrap();
    v.save_host(with_password("hunter2")).unwrap().id
}

#[test]
fn export_then_apply_gives_the_same_document() {
    let (a, b) = (Fixture::new(), Fixture::new());
    let id = fill(&a.vault());
    let doc = a.vault().export().unwrap();
    assert_eq!((doc.hosts.len(), doc.known_hosts.len()), (3, 2));
    assert!(b.vault().apply(&doc).unwrap());
    assert!(b.vault().export().unwrap() == doc);
    let v = b.vault();
    assert_eq!(v.host_password(&id).unwrap().unwrap().as_str(), "hunter2");
    let sorted = |v: &Vault| {
        let mut hosts = v.hosts().unwrap();
        hosts.sort_by(|a, b| a.id.cmp(&b.id));
        hosts
    };
    assert_eq!(sorted(&v), sorted(&a.vault()));
    assert_eq!(tree(&v), tree(&a.vault()));
    let known = v.known_host("::1", 22).unwrap().unwrap();
    assert_eq!(known.algorithm, "ecdsa-sha2-nistp256");
    let key_host = v.hosts().unwrap().into_iter().find(|h| h.key_id.is_some());
    assert!(matches!(
        v.credentials(&key_host.unwrap().id).unwrap().1,
        Credentials::Key { passphrase: Some(p), .. } if p.as_str() == "secret"
    ));
}

#[test]
fn apply_twice_changes_nothing() {
    let (a, b) = (Fixture::new(), Fixture::new());
    fill(&a.vault());
    let doc = a.vault().export().unwrap();
    assert!(!a.vault().apply(&doc).unwrap());
    assert!(b.vault().apply(&doc).unwrap());
    assert!(!b.vault().apply(&doc).unwrap());
}

#[test]
fn every_edit_is_remembered() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(input()).unwrap();
    let first = v.export().unwrap().hosts[0].updated_at;
    v.save_host(edit(&host, SecretInput::Keep)).unwrap();
    let second = v.export().unwrap().hosts[0].updated_at;
    v.save_host(edit(&host, SecretInput::Keep)).unwrap();
    let item = v.export().unwrap().hosts.remove(0);
    assert_eq!(item.seen.into_iter().collect::<Vec<_>>(), [first, second]);
    assert!(item.updated_at > second);
}

#[test]
fn a_reset_password_is_lost_not_cleared() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(with_password("hunter2")).unwrap();
    let plain = v.save_host(input()).unwrap();
    v.reset_secrets().unwrap();
    let lost = |id: &str| {
        let hosts = v.export().unwrap().hosts;
        let host = hosts.into_iter().find(|h| h.id == id).unwrap();
        host.content.unwrap().password_lost
    };
    assert!(lost(&host.id) && !lost(&plain.id));
    v.save_host(edit(&host, SecretInput::Keep)).unwrap();
    assert!(lost(&host.id));
    v.save_host(edit(&host, SecretInput::Clear)).unwrap();
    assert!(!lost(&host.id));
}

#[test]
fn a_host_trusted_again_follows_its_deletion() {
    let f = Fixture::new();
    let v = f.vault();
    v.trust_host_key("a", 22, ECDSA_PUB).unwrap();
    let first = v.export().unwrap().known_hosts.remove(0);
    // The clock was wrong when it was deleted.
    v.delete_known_host(&v.known_hosts().unwrap()[0].id)
        .unwrap();
    f.conn
        .execute(
            "UPDATE vault_known_hosts SET updated_at = 9000000000000",
            [],
        )
        .unwrap();
    assert!(v.export().unwrap().known_hosts[0].content.is_none());
    v.trust_host_key("a", 22, RSA_PUB).unwrap();
    let mut items = v.export().unwrap().known_hosts;
    assert_eq!(items.len(), 1);
    let item = items.remove(0);
    assert!(item.id == "a:22" && item.updated_at > 9000000000000);
    assert!(item.seen.contains(&first.updated_at) && item.seen.contains(&9000000000000));
    assert_eq!(item.content.unwrap().algorithm, "ssh-rsa");
}

#[test]
fn apply_keeps_the_os() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(input()).unwrap();
    v.set_host_os(&host.id, "ubuntu").unwrap();
    let mut doc = v.export().unwrap();
    doc.hosts[0].updated_at += 1;
    doc.hosts[0].content.as_mut().unwrap().name = "other".into();
    v.apply(&doc).unwrap();
    let host = v.hosts().unwrap().remove(0);
    assert_eq!(
        (host.name.as_str(), host.os.as_deref()),
        ("other", Some("ubuntu"))
    );
    doc.hosts[0].updated_at += 1;
    doc.hosts[0].content.as_mut().unwrap().port = 2222;
    v.apply(&doc).unwrap();
    assert_eq!(v.hosts().unwrap()[0].os, None);
}

#[test]
fn export_fails_when_the_key_is_gone() {
    let f = Fixture::new();
    f.vault().save_host(with_password("hunter2")).unwrap();
    *f.store.key.lock().unwrap() = None;
    let doc = f.vault().export();
    assert!(matches!(doc, Err(AppError::SecretUnreadable)));
}

fn changed<T: std::fmt::Debug>(r: AppResult<T>) {
    assert!(matches!(r, Err(AppError::ItemChanged)), "{r:?}");
}

#[test]
fn saving_over_a_synced_change_is_refused() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(input()).unwrap();
    let snippet = v.save_snippet(None, None, "logs", "ls").unwrap();
    let mut doc = v.export().unwrap();
    doc.hosts[0].updated_at += 1;
    doc.hosts[0].content.as_mut().unwrap().name = "other".into();
    doc.snippets[0].updated_at += 1;
    doc.snippets[0].content.as_mut().unwrap().command = "other".into();
    v.apply(&doc).unwrap();

    let mine = |based_on| HostInput {
        based_on: Some(based_on),
        ..edit(&host, SecretInput::Keep)
    };
    changed(v.save_host(mine(host.updated_at)));
    changed(v.save_snippet(Some(&snippet.id), Some(snippet.updated_at), "logs", "mine"));
    let (host, snippet) = (
        v.hosts().unwrap().remove(0),
        v.snippets().unwrap().remove(0),
    );
    assert_eq!(
        (host.name.as_str(), snippet.command.as_str()),
        ("other", "other")
    );
    // Opened again, it can be saved.
    v.save_host(mine(host.updated_at)).unwrap();
    v.save_snippet(Some(&snippet.id), Some(snippet.updated_at), "logs", "mine")
        .unwrap();
}

#[test]
fn saving_a_server_deleted_elsewhere_is_refused() {
    let f = Fixture::new();
    let v = f.vault();
    let host = v.save_host(input()).unwrap();
    let mut doc = v.export().unwrap();
    doc.hosts[0].updated_at += 1;
    doc.hosts[0].content = None;
    v.apply(&doc).unwrap();
    changed(v.save_host(HostInput {
        based_on: Some(host.updated_at),
        ..edit(&host, SecretInput::Keep)
    }));
    assert!(v.hosts().unwrap().is_empty());
}

const RSA: &str = include_str!("../ssh/fixtures/rsa_pem.pem");
const RSA_ENCRYPTED: &str = include_str!("../ssh/fixtures/rsa_pem_encrypted.pem");

fn key_update<'a>(
    key: &'a Key,
    pem: Option<&'a str>,
    passphrase: Option<&'a str>,
) -> KeyUpdate<'a> {
    KeyUpdate {
        id: &key.id,
        based_on: None,
        name: &key.name,
        pem,
        passphrase,
    }
}

#[test]
fn a_key_can_be_renamed_even_without_its_private_key() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    v.reset_secrets().unwrap();
    let renamed = v
        .update_key(&KeyUpdate {
            name: " deploy-2 ",
            ..key_update(&key, None, None)
        })
        .unwrap();
    assert_eq!(renamed.name, "deploy-2");
    assert!(!renamed.has_private_key);
    assert_eq!(v.keys().unwrap(), vec![renamed]);

    // A rename alone never reads the keychain.
    let other = v.import_key("other", ECDSA, None).unwrap();
    *f.store.key.lock().unwrap() = None;
    v.update_key(&KeyUpdate {
        name: "other-2",
        ..key_update(&other, None, None)
    })
    .unwrap();
}

#[test]
fn a_replaced_private_key_keeps_the_id() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    assert!(key.has_passphrase);
    let host = v
        .save_host(HostInput {
            auth_kind: AuthKind::Key,
            key_id: Some(key.id.clone()),
            ..input()
        })
        .unwrap();
    let replaced = v.update_key(&key_update(&key, Some(RSA), None)).unwrap();
    let expected = crate::domain::ssh::key::inspect(RSA, None).unwrap();
    assert_eq!(replaced.id, key.id);
    assert_eq!(
        (
            &replaced.public_key,
            &replaced.algorithm,
            &replaced.fingerprint
        ),
        (
            &expected.public_key,
            &expected.algorithm,
            &expected.fingerprint
        )
    );
    assert!(!replaced.has_passphrase);
    assert_eq!(v.keys().unwrap(), vec![replaced]);
    match v.credentials(&host.id).unwrap().1 {
        Credentials::Key {
            pem, passphrase, ..
        } => {
            assert_eq!(pem.as_str(), RSA);
            assert!(passphrase.is_none());
        }
        _ => panic!("expected a key"),
    }
}

#[test]
fn a_wrong_key_or_passphrase_saves_nothing() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    let before = v.keys().unwrap();
    let refused = |pem, passphrase, code: &str| {
        let r = v.update_key(&key_update(&key, pem, passphrase));
        assert_eq!(r.err().map(|e| e.code()), Some(code));
        assert_eq!(v.keys().unwrap(), before);
    };
    refused(Some("garbage"), None, "KEY_INVALID");
    refused(Some(RSA_ENCRYPTED), Some(""), "KEY_PASSPHRASE_REQUIRED");
    refused(Some(RSA_ENCRYPTED), Some("nope"), "KEY_PASSPHRASE_WRONG");
    refused(None, Some("nope"), "KEY_PASSPHRASE_WRONG");

    // The stored passphrase opens the new key.
    let saved = v
        .update_key(&key_update(&key, Some(RSA_ENCRYPTED), None))
        .unwrap();
    assert!(saved.has_passphrase);
    assert_eq!(
        saved.public_key,
        crate::domain::ssh::key::inspect(RSA_ENCRYPTED, Some("secret"))
            .unwrap()
            .public_key
    );
}

#[test]
fn only_another_key_changes_the_public_key() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ECDSA, None).unwrap();
    let padded = format!("\n\n  {ECDSA}\n\n");
    let renamed = KeyUpdate {
        name: "new name",
        ..key_update(&key, None, None)
    };
    assert!(!v.changes_public_key(&renamed).unwrap());
    assert!(
        !v.changes_public_key(&key_update(&key, Some(&padded), None))
            .unwrap()
    );
    assert!(
        v.changes_public_key(&key_update(&key, Some(RSA), None))
            .unwrap()
    );
    assert_eq!(v.keys().unwrap(), vec![key]);
}

#[test]
fn saving_over_a_synced_key_is_refused() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ECDSA, None).unwrap();
    let mut doc = v.export().unwrap();
    doc.keys[0].updated_at += 1;
    doc.keys[0].content.as_mut().unwrap().name = "other".into();
    v.apply(&doc).unwrap();

    let mine = |based_on| KeyUpdate {
        based_on: Some(based_on),
        name: "mine",
        ..key_update(&key, None, None)
    };
    changed(v.update_key(&mine(key.updated_at)));
    changed(v.changes_public_key(&mine(key.updated_at)));
    let key = v.keys().unwrap().remove(0);
    assert_eq!(key.name, "other");
    // Opened again, it can be saved.
    v.update_key(&mine(key.updated_at)).unwrap();
}

#[test]
fn key_secrets_are_given_one_at_a_time() {
    let f = Fixture::new();
    let v = f.vault();
    let key = v.import_key("deploy", ED25519, Some("secret")).unwrap();
    let secret = |id: &str, which| v.key_secret(id, which).unwrap().map(|s| s.to_string());
    assert_eq!(
        secret(&key.id, KeySecret::PrivateKey).as_deref(),
        Some(ED25519)
    );
    assert_eq!(
        secret(&key.id, KeySecret::Passphrase).as_deref(),
        Some("secret")
    );
    let json = serde_json::to_string(&v.keys().unwrap()).unwrap();
    assert!(
        !json.contains("PRIVATE") && !json.contains("secret"),
        "{json}"
    );

    let other = v.import_key("other", ECDSA, None).unwrap();
    v.delete_key(&other.id).unwrap();
    assert_eq!(secret(&other.id, KeySecret::PrivateKey), None);
    v.reset_secrets().unwrap();
    assert_eq!(secret(&key.id, KeySecret::PrivateKey), None);
    assert_eq!(secret(&key.id, KeySecret::Passphrase), None);
}
