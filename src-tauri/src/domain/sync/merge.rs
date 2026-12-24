//! Merges two vaults item by item. Every device gets the same result from the same two sides, and
//! no edit disappears without a copy.

use crate::domain::vault::document::{
    Document, GroupContent, HostContent, Item, KeyContent, KnownHostContent, SnippetContent,
};
use serde::Serialize;
use std::collections::BTreeMap;
use uuid::Uuid;

/// What to do when both sides changed an item in different ways.
enum Conflict {
    /// The later edit wins, the other becomes a new item.
    Copy,
    /// The later edit wins.
    Newer,
    /// Nobody wins: the user is asked again at the next login.
    Remove,
}

trait Content: Clone + PartialEq + Serialize {
    const CONFLICT: Conflict;

    /// Takes a secret this side can't read any more from the other side.
    fn fill_lost(&mut self, _other: &Self) {}

    fn add_to_name(&mut self, _suffix: &str) {}
}

impl Content for GroupContent {
    const CONFLICT: Conflict = Conflict::Newer;
}

impl Content for HostContent {
    const CONFLICT: Conflict = Conflict::Copy;

    fn fill_lost(&mut self, other: &Self) {
        // Also for another address: an edit without a reset would have kept the password too.
        if self.password_lost && other.password.is_some() {
            self.password = other.password.clone();
            self.password_lost = false;
        }
    }

    fn add_to_name(&mut self, suffix: &str) {
        self.name += suffix;
    }
}

impl Content for KeyContent {
    const CONFLICT: Conflict = Conflict::Copy;

    fn fill_lost(&mut self, other: &Self) {
        if self.private_key.is_none() && self.public_key == other.public_key {
            self.private_key = other.private_key.clone();
            self.passphrase = other.passphrase.clone();
        }
    }

    fn add_to_name(&mut self, suffix: &str) {
        self.name += suffix;
    }
}

impl Content for SnippetContent {
    const CONFLICT: Conflict = Conflict::Copy;

    fn add_to_name(&mut self, suffix: &str) {
        self.name += suffix;
    }
}

impl Content for KnownHostContent {
    const CONFLICT: Conflict = Conflict::Remove;
}

pub fn merge(local: &Document, remote: &Document, copy_suffix: &str) -> Document {
    Document {
        groups: merge_items(&local.groups, &remote.groups, copy_suffix),
        hosts: merge_items(&local.hosts, &remote.hosts, copy_suffix),
        keys: merge_items(&local.keys, &remote.keys, copy_suffix),
        snippets: merge_items(&local.snippets, &remote.snippets, copy_suffix),
        known_hosts: merge_items(&local.known_hosts, &remote.known_hosts, copy_suffix),
    }
}

/// For an import the user asked for: what was deleted here but is still in the Gist comes back, as
/// a version after both, so no device deletes it again. Not for known hosts: a key the user stopped
/// trusting is asked for again.
pub fn restore_deleted(local: &mut Document, remote: &Document) {
    restore_items(&mut local.groups, &remote.groups);
    restore_items(&mut local.hosts, &remote.hosts);
    restore_items(&mut local.keys, &remote.keys);
    restore_items(&mut local.snippets, &remote.snippets);
}

fn restore_items<T: Content>(local: &mut [Item<T>], remote: &[Item<T>]) {
    for ours in local.iter_mut().filter(|i| i.content.is_none()) {
        let Some(theirs) = remote.iter().find(|i| i.id == ours.id) else {
            continue;
        };
        if theirs.content.is_some() {
            let times = [ours.updated_at, theirs.updated_at];
            ours.content = theirs.content.clone();
            ours.updated_at = times[0].max(times[1]) + 1;
            ours.remember(theirs.seen.iter().copied().chain(times));
        }
    }
}

/// An item only one side has stays: a deletion always leaves a mark, so missing means "not known
/// there yet".
fn merge_items<T: Content>(local: &[Item<T>], remote: &[Item<T>], suffix: &str) -> Vec<Item<T>> {
    let mut merged: BTreeMap<String, Item<T>> =
        local.iter().map(|i| (i.id.clone(), i.clone())).collect();
    let mut copies = Vec::new();
    for theirs in remote {
        let item = match merged.remove(&theirs.id) {
            None => theirs.clone(),
            Some(ours) => {
                let (item, copy) = merge_item(ours, theirs.clone(), suffix);
                copies.extend(copy);
                item
            }
        };
        merged.insert(item.id.clone(), item);
    }
    for copy in copies {
        merged.entry(copy.id.clone()).or_insert(copy);
    }
    merged.into_values().collect()
}

/// The merged item, and a copy of the edit that lost.
fn merge_item<T: Content>(
    mut a: Item<T>,
    mut b: Item<T>,
    suffix: &str,
) -> (Item<T>, Option<Item<T>>) {
    if let (Some(a), Some(b)) = (&mut a.content, &mut b.content) {
        a.fill_lost(b);
        b.fill_lost(a);
    }
    let json = |i: &Item<T>| serde_json::to_string(&i.content).expect("plain data serializes");
    let same_time = a.updated_at == b.updated_at;
    let b_is_later = if same_time {
        json(&b) > json(&a)
    } else {
        b.updated_at > a.updated_at
    };
    let (mut later, earlier) = if b_is_later { (b, a) } else { (a, b) };
    later.created_at = later.created_at.min(earlier.created_at);

    let follows = later.seen.contains(&earlier.updated_at);
    // Two devices made the same copy, only named in two languages.
    let same_copy = same_time && is_copy(&later.id);
    let conflict = later.content != earlier.content && !follows && !same_copy;
    let times = earlier.seen.iter().copied().chain([earlier.updated_at]);
    if !conflict {
        later.remember(times);
        return (later, None);
    }

    let times: Vec<i64> = times.chain([later.updated_at]).collect();
    let mut copy = None;
    match (T::CONFLICT, &later.content, &earlier.content) {
        (Conflict::Remove, ..) => later.content = None,
        (_, None, _) => later.content = earlier.content,
        (Conflict::Copy, Some(_), Some(lost)) => {
            let mut lost = lost.clone();
            lost.add_to_name(suffix);
            copy = Some(Item {
                id: copy_id(&earlier.id, earlier.updated_at),
                created_at: earlier.created_at,
                updated_at: earlier.updated_at,
                seen: Default::default(),
                content: Some(lost),
            });
        }
        _ => {}
    }
    later.updated_at += 1;
    later.remember(times);
    (later, copy)
}

/// The same on every device. Made from the time and not from the content, which has passwords in
/// it: a hash of one could be guessed.
fn copy_id(id: &str, time: i64) -> String {
    let mut bytes = Uuid::parse_str(id).unwrap_or_default().into_bytes();
    for (byte, t) in bytes[8..].iter_mut().zip(time.to_be_bytes()) {
        *byte ^= t;
    }
    // Marks it as version 8; the app's own ids are version 4.
    uuid::Builder::from_custom_bytes(bytes)
        .into_uuid()
        .to_string()
}

fn is_copy(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|id| id.get_version_num() == 8)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::vault::AuthKind;
    use crate::domain::vault::document::*;
    use std::collections::BTreeSet;

    const ID: &str = "3b241101-e2bb-4255-8caf-4136c566a962";
    const OTHER: &str = "8f14e45f-ceea-467f-a3d1-1c2b3d4e5f60";
    const KO: &str = " (충돌 사본)";

    fn item<T>(id: &str, time: i64, content: T) -> Item<T> {
        Item {
            id: id.into(),
            created_at: 1,
            updated_at: time,
            seen: BTreeSet::new(),
            content: Some(content),
        }
    }
    fn host(name: &str) -> HostContent {
        HostContent {
            name: name.into(),
            address: "a".into(),
            port: 22,
            username: "u".into(),
            auth_kind: AuthKind::Password,
            password: Some("pw".into()),
            password_lost: false,
            key_id: None,
            group_id: None,
            tags: vec![],
        }
    }
    fn folder(name: &str) -> GroupContent {
        GroupContent {
            name: name.into(),
            parent_id: None,
        }
    }
    fn base() -> Document {
        Document {
            hosts: vec![item(ID, 100, host("server"))],
            ..Default::default()
        }
    }
    /// An edit as the app makes it: a new time, and the old one is remembered.
    fn edit<T>(item: &mut Item<T>, time: i64, change: impl FnOnce(&mut T)) {
        let before = item.updated_at;
        item.updated_at = time;
        item.remember([before]);
        change(item.content.as_mut().unwrap());
    }
    fn delete<T>(item: &mut Item<T>, time: i64) {
        edit(item, time, |_| {});
        item.content = None;
    }
    fn renamed(time: i64, name: &str) -> Document {
        let mut doc = base();
        edit(&mut doc.hosts[0], time, |h| h.name = name.into());
        doc
    }
    fn names(doc: &Document) -> Vec<&str> {
        let mut names: Vec<&str> = doc
            .hosts
            .iter()
            .filter_map(|h| h.content.as_ref().map(|c| c.name.as_str()))
            .collect();
        names.sort();
        names
    }
    /// Merges both ways round and checks what must always hold.
    fn both(a: &Document, b: &Document) -> Document {
        let m = merge(a, b, KO);
        assert!(m == merge(b, a, KO), "both devices get the same");
        for side in [a, b, &m] {
            assert!(merge(&m, side, KO) == m, "merging again changes nothing");
            assert!(merge(side, &m, KO) == m, "merging again changes nothing");
        }
        m
    }

    #[test]
    fn one_sided_edit_wins() {
        assert_eq!(names(&both(&base(), &renamed(200, "web"))), ["web"]);
    }

    #[test]
    fn one_sided_deletion_wins() {
        let mut gone = base();
        delete(&mut gone.hosts[0], 200);
        assert!(both(&base(), &gone) == gone);
    }

    #[test]
    fn an_item_missing_on_one_side_stays() {
        let mut other = base();
        other.hosts = vec![item(OTHER, 5, host("other"))];
        assert_eq!(names(&both(&base(), &other)), ["other", "server"]);
        assert!(both(&base(), &Document::default()) == base());
    }

    #[test]
    fn both_edited_keeps_both() {
        let m = both(&renamed(200, "web"), &renamed(300, "api"));
        assert_eq!(names(&m), ["api", "web (충돌 사본)"]);
        let kept = m.hosts.iter().find(|h| h.id == ID).unwrap();
        assert!(kept.content.as_ref().unwrap().name == "api");
        assert_eq!(kept.updated_at, 301);
        assert_eq!(
            kept.seen.iter().copied().collect::<Vec<_>>(),
            [100, 200, 300]
        );
        let copy = m.hosts.iter().find(|h| h.id != ID).unwrap();
        assert_eq!((copy.updated_at, copy.seen.len()), (200, 0));
        // A device that still has the losing edit doesn't make another copy.
        assert!(merge(&renamed(200, "web"), &m, KO) == m);
    }

    #[test]
    fn keys_and_snippets_get_copies_too() {
        let key = |time, name: &str| {
            let mut i = item(
                ID,
                100,
                KeyContent {
                    name: "k".into(),
                    algorithm: "ssh-ed25519".into(),
                    public_key: "p".into(),
                    private_key: Some("s".into()),
                    passphrase: None,
                },
            );
            edit(&mut i, time, |c| c.name = name.into());
            i
        };
        let snippet = |time, command: &str| {
            let mut i = item(
                OTHER,
                100,
                SnippetContent {
                    name: "s".into(),
                    command: "ls".into(),
                },
            );
            edit(&mut i, time, |c| c.command = command.into());
            i
        };
        let doc = |time, text: &str| Document {
            keys: vec![key(time, text)],
            snippets: vec![snippet(time, text)],
            ..Default::default()
        };
        let m = both(&doc(200, "x"), &doc(300, "y"));
        assert_eq!((m.keys.len(), m.snippets.len()), (2, 2));
        assert!(
            m.snippets
                .iter()
                .any(|s| s.content.as_ref().unwrap().name == "s (충돌 사본)")
        );
    }

    #[test]
    fn folders_get_no_copy() {
        let doc = |time, name: &str| {
            let mut i = item(ID, 100, folder("g"));
            edit(&mut i, time, |c| c.name = name.into());
            Document {
                groups: vec![i],
                ..Default::default()
            }
        };
        let m = both(&doc(200, "x"), &doc(300, "y"));
        assert_eq!(m.groups.len(), 1);
        assert_eq!(m.groups[0].content.as_ref().unwrap().name, "y");
    }

    #[test]
    fn a_folder_moved_into_a_deleted_one_survives() {
        let (p, c) = (ID, OTHER);
        let base = Document {
            groups: vec![item(p, 100, folder("P")), item(c, 100, folder("C"))],
            ..Default::default()
        };
        let (mut a, mut b) = (base.clone(), base);
        delete(&mut a.groups[0], 200);
        edit(&mut b.groups[1], 200, |g| g.parent_id = Some(p.into()));
        let m = both(&a, &b);
        let content = |id: &str| &m.groups.iter().find(|g| g.id == id).unwrap().content;
        assert!(content(p).is_none());
        assert!(content(c).is_some());
    }

    #[test]
    fn edited_beats_deleted() {
        let mut gone = base();
        delete(&mut gone.hosts[0], 300);
        let m = both(&renamed(200, "web"), &gone);
        assert_eq!(names(&m), ["web"]);
        assert_eq!(m.hosts[0].updated_at, 301);
    }

    #[test]
    fn same_edit_on_both_sides_makes_no_copy() {
        let m = both(&renamed(200, "web"), &renamed(300, "web"));
        assert_eq!((names(&m), m.hosts[0].updated_at), (vec!["web"], 300));
    }

    #[test]
    fn a_wrong_clock_loses_nothing() {
        let mut slow = base();
        edit(&mut slow.hosts[0], 101, |h| h.password = Some("new".into()));
        let m = both(&renamed(9_000_000, "web"), &slow);
        assert_eq!(names(&m), ["server (충돌 사본)", "web"]);
        assert!(
            m.hosts
                .iter()
                .any(|h| h.content.as_ref().unwrap().password.as_deref() == Some("new"))
        );
    }

    #[test]
    fn same_time_gives_the_same_result_on_both_sides() {
        let m = both(&renamed(200, "web"), &renamed(200, "api"));
        assert_eq!(m.hosts.len(), 2);
    }

    #[test]
    fn copies_named_in_two_languages_stay_one() {
        let (a, b) = (renamed(200, "web"), renamed(300, "api"));
        let ko = merge(&a, &b, KO);
        let en = merge(&b, &a, " (conflict copy)");
        assert_eq!(both(&ko, &en).hosts.len(), 2);
    }

    #[test]
    fn an_overwritten_upload_comes_back() {
        // A uploaded "web". B had read the file before that and wrote over it.
        let a = renamed(200, "web");
        let mut overwritten = base();
        overwritten.hosts.push(item(OTHER, 150, host("from b")));
        assert_eq!(names(&both(&a, &overwritten)), ["from b", "web"]);
    }

    #[test]
    fn an_edit_after_my_upload_makes_no_copy() {
        let a = renamed(200, "web");
        let mut b = a.clone();
        edit(&mut b.hosts[0], 300, |h| h.name = "api".into());
        assert!(both(&a, &b) == b);
    }

    fn lost(mut doc: Document) -> Document {
        let c = doc.hosts[0].content.as_mut().unwrap();
        (c.password, c.password_lost) = (None, true);
        doc
    }

    #[test]
    fn a_lost_password_is_filled_in() {
        assert!(both(&lost(base()), &base()) == base());
    }

    #[test]
    fn a_renamed_server_with_a_lost_password_keeps_the_others_password() {
        let m = both(&lost(renamed(200, "web")), &base());
        assert!(m == renamed(200, "web"));
        let moved = |mut doc: Document| {
            edit(&mut doc.hosts[0], 200, |h| h.address = "new".into());
            doc
        };
        assert!(both(&moved(lost(base())), &base()) == moved(base()));
    }

    #[test]
    fn a_lost_private_key_is_filled_in() {
        let doc = |private: Option<&str>| Document {
            keys: vec![item(
                ID,
                100,
                KeyContent {
                    name: "k".into(),
                    algorithm: "ssh-ed25519".into(),
                    public_key: "p".into(),
                    private_key: private.map(Into::into),
                    passphrase: private.map(Into::into),
                },
            )],
            ..Default::default()
        };
        assert!(both(&doc(None), &doc(Some("s"))) == doc(Some("s")));
    }

    fn trusted(time: i64, key: &str) -> Document {
        Document {
            known_hosts: vec![item(
                "a:22",
                time,
                KnownHostContent {
                    algorithm: "x".into(),
                    public_key: key.into(),
                },
            )],
            ..Default::default()
        }
    }

    #[test]
    fn two_trusted_keys_cancel_out() {
        let m = both(&trusted(200, "x"), &trusted(300, "y"));
        assert!(m.known_hosts.len() == 1 && m.known_hosts[0].content.is_none());
        assert_eq!(
            both(&trusted(200, "x"), &trusted(300, "x"))
                .known_hosts
                .len(),
            1
        );
    }

    #[test]
    fn an_untrusted_host_stays_untrusted() {
        let mut gone = trusted(200, "x");
        delete(&mut gone.known_hosts[0], 250);
        for other in [trusted(200, "x"), trusted(300, "x"), trusted(300, "y")] {
            let m = both(&gone, &other);
            assert!(m.known_hosts[0].content.is_none());
        }
        // Trusting it again after the removal counts.
        let mut again = gone.clone();
        again.known_hosts[0].updated_at = 400;
        again.known_hosts[0].remember([250]);
        again.known_hosts[0].content = trusted(1, "y").known_hosts.remove(0).content;
        assert!(both(&gone, &again) == again);
    }
}
