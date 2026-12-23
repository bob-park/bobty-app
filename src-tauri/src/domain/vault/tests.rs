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
