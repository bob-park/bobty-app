use super::*;
use crate::domain::ssh::LinkUse;
use crate::domain::ssh::test_sftp::{SftpOptions, TestFiles};
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

const MB: usize = 1024 * 1024;

/// This computer's folder, and a server with an open file connection.
struct Case {
    files: TestFiles,
    local: tempfile::TempDir,
    links: FileLinks,
    link: Option<LinkUse>,
    queue: Queue,
    heard: Arc<Mutex<Vec<Transfer>>>,
    ended: Arc<Mutex<Vec<Ended>>>,
}

impl Case {
    async fn new(options: SftpOptions) -> Self {
        let files = TestFiles::start(options).await;
        let links = files.links(Duration::from_millis(50));
        let heard = Arc::new(Mutex::new(vec![]));
        let heard2 = heard.clone();
        let ended = Arc::new(Mutex::new(vec![]));
        let ended2 = ended.clone();
        let mut case = Self {
            queue: Queue::new(
                links.clone(),
                move |list| *heard2.lock().unwrap() = list,
                move |end| ended2.lock().unwrap().push(end),
            ),
            local: tempfile::tempdir().unwrap(),
            link: None,
            files,
            links,
            heard,
            ended,
        };
        case.connect().await;
        case
    }

    async fn connect(&mut self) {
        self.link = Some(self.files.open(&self.links).await);
    }

    fn here(&self, name: &str) -> PathBuf {
        self.local.path().join(name)
    }

    fn start(&self, direction: Direction, names: &[&str]) {
        let here = |name: &str| self.here(name).to_str().unwrap().to_string();
        let there = |name: &str| self.files.at(name).to_str().unwrap().to_string();
        let up = direction == Direction::Upload;
        let request = Request {
            target: self.files.server.target(),
            host_name: "test".into(),
            direction,
            sources: names
                .iter()
                .map(|n| if up { here(n) } else { there(n) })
                .collect(),
            folder: if up { there("") } else { here("") },
        };
        self.queue.start(request).unwrap();
    }

    fn up(&self, names: &[&str]) {
        self.start(Direction::Upload, names);
    }

    fn down(&self, names: &[&str]) {
        self.start(Direction::Download, names);
    }

    async fn until(&self, what: &str, check: impl Fn(&[Transfer]) -> bool) -> Vec<Transfer> {
        for _ in 0..1000 {
            let list = self.queue.list();
            if check(&list) {
                return list;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        panic!("timed out: {what}: {:#?}", self.queue.list());
    }

    /// The last transfer, once nothing runs any more.
    async fn end(&self) -> Transfer {
        let over = |l: &[Transfer]| !l.is_empty() && l.iter().all(|t| t.status.is_over());
        self.until("end", over).await.pop().unwrap()
    }

    /// What was recorded: when it started, which transfer, and how it ended.
    fn ends(&self) -> Vec<(i64, u64, Status)> {
        let ended = self.ended.lock().unwrap();
        ended
            .iter()
            .map(|e| (e.started_at, e.transfer.id, e.transfer.status))
            .collect()
    }

    async fn question(&self) -> (u64, Question) {
        let asks = |l: &[Transfer]| l.iter().any(|t| t.question.is_some());
        let list = self.until("question", asks).await;
        let find = |t: Transfer| t.question.map(|q| (t.id, q));
        list.into_iter().find_map(find).unwrap()
    }

    async fn answer(&self, choice: Choice, for_all: bool) {
        let (id, question) = self.question().await;
        self.queue.answer(id, question.id(), choice, for_all);
    }

    fn there(&self, name: &str) -> String {
        fs::read_to_string(self.files.at(name)).unwrap_or_else(|e| format!("{name}: {e}"))
    }
}

/// Parents are created too.
fn write(path: PathBuf, content: impl AsRef<[u8]>) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

fn leftovers(dir: PathBuf) -> usize {
    let entries = fs::read_dir(dir).unwrap().map(|e| e.unwrap());
    entries
        .map(|e| {
            let is_ours = e.file_name().to_string_lossy().contains(".bobty-");
            let below = e.file_type().unwrap().is_dir().then(|| leftovers(e.path()));
            usize::from(is_ours) + below.unwrap_or(0)
        })
        .sum()
}

#[tokio::test]
async fn folder_counts_files_and_bytes() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a/1.txt"), "one");
    write(c.here("a/sub/2.txt"), "four");
    fs::create_dir(c.here("a/empty")).unwrap();
    c.up(&["a"]);
    let t = c.end().await;
    assert_eq!((t.status, t.is_folder), (Status::Done, true));
    assert_eq!((t.done_files, t.total_files), (2, 2));
    assert_eq!((t.done_bytes, t.total_bytes), (7, 7));
    assert_eq!(c.there("a/1.txt") + &c.there("a/sub/2.txt"), "onefour");
    assert!(c.files.at("a/empty").is_dir());

    fs::remove_dir_all(c.here("a")).unwrap();
    c.down(&["a"]);
    let t = c.end().await;
    assert_eq!((t.status, t.done_files, t.done_bytes), (Status::Done, 2, 7));
    assert_eq!(t.local_path.as_deref(), c.here("a").to_str());
    assert_eq!(fs::read(c.here("a/sub/2.txt")).unwrap(), b"four");
    assert!(c.here("a/empty").is_dir());
}

#[tokio::test]
async fn the_page_hears_the_end() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), "x");
    c.up(&["a"]);
    c.end().await;
    let heard = || c.heard.lock().unwrap().last().map(|t| t.status);
    c.until("event", |_| heard() == Some(Status::Done)).await;
    let id = c.queue.list()[0].id;
    c.queue.clear(&[id + 1]);
    assert_eq!(c.queue.list().len(), 1);
    c.queue.clear(&[id]);
    assert!(c.queue.list().is_empty());
    c.until("event", |_| heard().is_none()).await;
}

#[tokio::test]
async fn never_more_than_four_at_once() {
    let options = SftpOptions {
        delay: Duration::from_millis(20),
        ..Default::default()
    };
    let open = options.open.clone();
    let c = Case::new(options).await;
    for i in 0..10 {
        write(c.here(&format!("a/{i}")), "x");
        write(c.here(&format!("b/{i}")), "x");
    }
    c.up(&["a", "b"]);
    assert_eq!(c.end().await.status, Status::Done);
    assert_eq!(*open.lock().unwrap(), (0, 4));
}

#[tokio::test]
async fn a_question_doesnt_stop_other_files() {
    let c = Case::new(SftpOptions::default()).await;
    for i in 0..12 {
        write(c.here(&format!("a/{i}")), "new");
        if i < 6 {
            write(c.files.at(&format!("a/{i}")), "old!");
        }
    }
    c.up(&["a"]);
    c.until("the others", |l| l[0].done_files == 6).await;
    let (_, question) = c.question().await;
    let Question::Exists {
        source_size,
        target_size,
        can_replace,
        source_modified,
        ..
    } = question
    else {
        panic!("{question:?}");
    };
    assert_eq!((source_size, target_size, can_replace), (3, 4, true));
    assert!(source_modified.unwrap() > 1_700_000_000_000);
    c.answer(Choice::Replace, false).await;
    c.until("one more", |l| l[0].done_files == 7).await;
    c.answer(Choice::Skip, true).await;
    let t = c.end().await;
    assert_eq!(
        (t.status, t.done_files, t.skipped_files),
        (Status::Done, 7, 5)
    );
    assert_eq!((t.done_bytes, t.total_bytes), (21, 21));
    assert!(t.question.is_none());
}

#[tokio::test]
async fn apply_to_all_ends_with_the_batch() {
    let c = Case::new(SftpOptions::default()).await;
    for name in ["a", "b", "c"] {
        write(c.here(name), "new");
        write(c.files.at(name), "old");
    }
    c.up(&["a", "b", "c"]);
    c.answer(Choice::Replace, true).await;
    c.end().await;
    assert_eq!(c.there("a") + &c.there("b") + &c.there("c"), "newnewnew");
    c.up(&["a"]);
    c.answer(Choice::Skip, false).await;
    assert_eq!(c.end().await.skipped_files, 1);
}

#[tokio::test]
async fn rename_choice_adds_a_number() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a.txt"), "new");
    write(c.files.at("a.txt"), "old");
    write(c.files.at("a (1).txt"), "older");
    c.up(&["a.txt"]);
    c.answer(Choice::Rename, false).await;
    assert_eq!(c.end().await.status, Status::Done);
    assert_eq!(c.there("a.txt"), "old");
    assert_eq!(c.there("a (2).txt"), "new");
}

#[tokio::test]
async fn folders_merge() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a/new"), "new");
    write(c.files.at("a/keep"), "keep");
    c.up(&["a"]);
    assert_eq!(c.end().await.status, Status::Done);
    assert_eq!(c.there("a/keep") + &c.there("a/new"), "keepnew");
}

#[tokio::test]
async fn file_against_folder_cant_replace() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), "file");
    write(c.files.at("a/keep"), "keep");
    write(c.here("b/x"), "x");
    write(c.files.at("b"), "file");
    for name in ["a", "b"] {
        c.up(&[name]);
        let (id, question) = c.question().await;
        assert!(!question.allows(Choice::Replace));
        c.queue.answer(id, question.id(), Choice::Replace, false);
        assert_eq!(c.question().await.1, question, "still asks");
        c.answer(Choice::Rename, false).await;
        assert_eq!(c.end().await.status, Status::Done);
    }
    assert_eq!(c.there("a/keep") + &c.there("a (1)"), "keepfile");
    assert_eq!(c.there("b") + &c.there("b (1)/x"), "filex");
}

#[tokio::test]
async fn one_failure_keeps_the_rest_and_retry_sends_only_it() {
    let c = Case::new(SftpOptions::default()).await;
    for name in ["a/1", "a/2", "a/closed/3"] {
        write(c.here(name), "x");
    }
    let set = |name, mode| {
        fs::set_permissions(c.here(name), fs::Permissions::from_mode(mode)).unwrap();
    };
    set("a/2", 0o000);
    set("a/closed", 0o000);
    c.up(&["a"]);
    let t = c.end().await;
    set("a/2", 0o644);
    set("a/closed", 0o755);
    assert_eq!(
        (t.status, t.done_files, t.failed_files),
        (Status::Failed, 1, 2)
    );
    assert!(t.failures.iter().all(|f| f.code == "PERMISSION_DENIED"));

    write(c.files.at("a/1"), "changed since");
    c.queue.retry_failed(t.id);
    let t = c.end().await;
    assert_eq!(
        (t.status, t.done_files, t.total_files),
        (Status::Done, 3, 3)
    );
    assert_eq!((t.done_bytes, t.failed_files), (3, 0));
    assert_eq!(c.there("a/1"), "changed since");
    assert_eq!(c.there("a/2") + &c.there("a/closed/3"), "xx");
}

#[tokio::test]
async fn links_are_skipped_and_counted() {
    let c = Case::new(SftpOptions::default()).await;
    for root in [c.here("a"), c.files.at("b")] {
        write(root.join("real"), "x");
        symlink(&root, root.join("loop")).unwrap();
        symlink(root.join("real"), root.join("link")).unwrap();
    }
    c.up(&["a"]);
    c.down(&["b"]);
    c.end().await;
    for t in c.queue.list() {
        assert_eq!((t.status, t.skipped_links), (Status::Done, 2));
        assert_eq!((t.done_files, t.total_files), (1, 1));
    }
    // Chosen itself, a link is followed.
    symlink(c.here("a/real"), c.here("chosen")).unwrap();
    c.up(&["chosen"]);
    assert_eq!(c.end().await.status, Status::Done);
    assert!(!c.files.at("chosen").is_symlink());
    assert_eq!(c.there("chosen"), "x");
}

#[tokio::test]
async fn two_jobs_for_one_target_dont_mix() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), vec![b'1'; 2 * MB]);
    c.up(&["a"]);
    c.up(&["a"]);
    let is_done = |t: &Transfer| t.status == Status::Done;
    let list = c.until("one of them", |l| l.iter().any(is_done)).await;
    let other = list.iter().find(|t| !is_done(t)).unwrap().id;
    write(c.here("a"), vec![b'2'; MB]);
    assert_eq!(c.question().await.0, other);
    c.answer(Choice::Replace, false).await;
    c.end().await;
    let t = c.queue.list().into_iter().find(|t| t.id == other).unwrap();
    // It shrank since it was counted.
    assert_eq!((t.status, t.total_bytes), (Status::Done, MB as u64));
    assert!(fs::read(c.files.at("a")).unwrap() == vec![b'2'; MB]);
}

#[tokio::test]
async fn cancel_removes_parts_of_all_running_files() {
    let options = SftpOptions {
        delay: Duration::from_millis(5),
        ..Default::default()
    };
    let open = options.open.clone();
    let c = Case::new(options).await;
    for i in 0..8 {
        write(c.here(&format!("a/{i}")), vec![1; 8 * MB]);
    }
    c.up(&["a"]);
    c.until("four files", |_| open.lock().unwrap().0 == 4).await;
    assert_eq!(c.queue.active(), 1);
    c.queue.cancel_all(Duration::from_secs(5)).await;
    assert_eq!(c.queue.active(), 0);
    assert_eq!(c.end().await.status, Status::Cancelled);
    assert_eq!(leftovers(c.files.at("")), 0);
}

#[tokio::test]
async fn each_end_is_recorded_once() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), "x");
    c.up(&["a"]);
    c.end().await;
    let ended = c.ended.lock().unwrap();
    assert_eq!(ended.len(), 1);
    assert_eq!(ended[0].transfer.status, Status::Done);
    assert_eq!(Some(ended[0].source.as_str()), c.here("a").to_str());
    assert!(0 < ended[0].started_at && ended[0].started_at <= ended[0].ended_at);
}

#[tokio::test]
async fn a_retry_keeps_its_start() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), "x");
    let closed = Mode::set(c.here("a"), 0o000);
    c.up(&["a"]);
    let id = c.end().await.id;
    drop(closed);
    // So that a second start could be told from the first.
    tokio::time::sleep(Duration::from_millis(5)).await;
    c.queue.retry_failed(id);
    c.end().await;
    let ends = c.ends();
    let start = ends[0].0;
    assert_eq!(
        ends,
        [(start, id, Status::Failed), (start, id, Status::Done)]
    );
}

#[tokio::test]
async fn a_folder_is_recorded_with_the_size_of_what_failed() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a/1"), "x");
    write(c.here("a/2"), "four");
    let closed = Mode::set(c.here("a/2"), 0o000);
    c.up(&["a"]);
    let id = c.end().await.id;
    drop(closed);
    c.queue.retry_failed(id);
    c.end().await;
    let ended = c.ended.lock().unwrap();
    let sizes = ended
        .iter()
        .map(|e| (e.transfer.done_bytes, e.transfer.total_bytes));
    assert_eq!(sizes.collect::<Vec<_>>(), [(1, 5), (5, 5)]);
}

#[tokio::test]
async fn quitting_records_what_it_stops() {
    let options = SftpOptions {
        delay: Duration::from_millis(5),
        ..Default::default()
    };
    let c = Case::new(options).await;
    write(c.here("a"), vec![1; 8 * MB]);
    write(c.here("b"), vec![1; 8 * MB]);
    c.up(&["a", "b"]);
    c.until("bytes", |l| l.iter().all(|t| t.done_bytes > 0))
        .await;
    c.queue.cancel_all(Duration::from_secs(5)).await;
    let ends: Vec<_> = c.ends().into_iter().map(|e| e.2).collect();
    assert_eq!(ends, [Status::Cancelled; 2]);
}

#[tokio::test]
async fn cancel_ends_a_waiting_question() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a"), "new");
    write(c.files.at("a"), "old");
    c.up(&["a"]);
    let (id, _) = c.question().await;
    c.queue.cancel(id);
    let t = c.end().await;
    assert_eq!((t.status, t.question), (Status::Cancelled, None));
    assert_eq!(c.there("a"), "old");
}

#[tokio::test]
async fn a_bad_server_name_fails_alone() {
    let c = Case::new(SftpOptions {
        extra_names: vec![b"../../x".to_vec(), b"a/b".to_vec(), vec![b'n', 0xc7]],
        ..Default::default()
    })
    .await;
    write(c.files.at("a/good"), "good");
    let inside = c.here("chosen/folder");
    fs::create_dir_all(&inside).unwrap();
    c.queue
        .start(Request {
            target: c.files.server.target(),
            host_name: "test".into(),
            direction: Direction::Download,
            sources: vec![c.files.at("a").to_str().unwrap().into()],
            folder: inside.to_str().unwrap().into(),
        })
        .unwrap();
    let t = c.end().await;
    assert_eq!(
        (t.status, t.done_files, t.failed_files),
        (Status::Failed, 2, 2)
    );
    assert!(t.failures.iter().all(|f| f.code == "BAD_NAME"), "{t:?}");
    assert_eq!(fs::read(inside.join("a/good")).unwrap(), b"good");
    assert_eq!(fs::read(inside.join("a/n\u{fffd}")).unwrap(), b"bad");
    assert_eq!(fs::read_dir(inside.join("a")).unwrap().count(), 2);
    assert_eq!(fs::read_dir(c.here("")).unwrap().count(), 1);
    assert_eq!(fs::read_dir(c.here("chosen")).unwrap().count(), 1);

    // Trying again must not forget that the names were refused.
    c.queue.retry_failed(t.id);
    let t = c.end().await;
    assert_eq!((t.status, t.failed_files), (Status::Failed, 2));
    assert!(t.failures.iter().all(|f| f.code == "BAD_NAME"), "{t:?}");
    assert_eq!(fs::read_dir(inside.join("a")).unwrap().count(), 2);
    assert_eq!(fs::read_dir(&inside).unwrap().count(), 1);
}

#[tokio::test]
async fn an_interrupted_swap_is_undone_by_the_next_try() {
    let options = SftpOptions {
        posix_rename: false,
        ..Default::default()
    };
    // The new file can't take the name, and the old one can't get it back.
    *options.fail_swap.lock().unwrap() = 2;
    let c = Case::new(options).await;
    write(c.here("a"), "new");
    write(c.files.at("a"), "old");
    fs::set_permissions(c.files.at("a"), fs::Permissions::from_mode(0o600)).unwrap();
    c.up(&["a"]);
    c.answer(Choice::Replace, false).await;
    let t = c.end().await;
    assert_eq!(t.failures[0].code, "REPLACE_INTERRUPTED");
    assert!(!c.files.at("a").exists());

    c.queue.retry_failed(t.id);
    let (_, question) = c.question().await;
    assert!(matches!(question, Question::Exists { .. }));
    assert_eq!(c.there("a"), "old");
    c.answer(Choice::Replace, false).await;
    assert_eq!(c.end().await.status, Status::Done);
    assert_eq!(c.there("a"), "new");
    let mode = fs::metadata(c.files.at("a")).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
    assert_eq!(leftovers(c.files.at("")), 0);
}

#[tokio::test]
async fn two_transfers_make_the_same_folders() {
    let c = Case::new(SftpOptions::default()).await;
    for i in 0..20 {
        write(c.here(&format!("x/a/{i}/x")), "x");
        write(c.here(&format!("y/a/{i}/y")), "y");
    }
    c.up(&["x/a", "y/a"]);
    c.end().await;
    let list = c.queue.list();
    assert!(list.iter().all(|t| t.status == Status::Done), "{list:#?}");
    assert_eq!(c.there("a/7/x") + &c.there("a/7/y"), "xy");
}

#[tokio::test]
async fn goes_on_after_the_view_closes() {
    let mut c = Case::new(SftpOptions {
        delay: Duration::from_millis(10),
        ..Default::default()
    })
    .await;
    for i in 0..40 {
        write(c.here(&format!("a/{i}")), "x");
    }
    c.up(&["a"]);
    c.until("running", |l| l[0].status == Status::Running).await;
    c.link = None;
    assert_eq!(c.end().await.status, Status::Done);
    // Only the connection of the test itself stays.
    let open = || c.files.server.log.lock().unwrap().open;
    c.until("idle", |_| open() == 1).await;
}

#[tokio::test]
async fn lost_connection_fails_with_a_code() {
    let mut c = Case::new(SftpOptions {
        delay: Duration::from_millis(5),
        ..Default::default()
    })
    .await;
    for i in 0..8 {
        write(c.here(&format!("a/{i}")), vec![b'x'; MB]);
    }
    c.up(&["a"]);
    c.until("bytes", |l| l[0].done_bytes > 0).await;
    c.files.server.cut();
    let t = c.end().await;
    assert_eq!(
        (t.status, t.failures[0].code),
        (Status::Failed, "DISCONNECTED")
    );
    c.queue.retry_failed(t.id);
    let t = c.end().await;
    assert_eq!(
        t.failures[0].code, "DISCONNECTED",
        "nobody is asked to log in"
    );
    c.connect().await;
    c.queue.retry_failed(t.id);
    let t = c.end().await;
    assert_eq!((t.status, t.done_files), (Status::Done, 8), "{t:?}");
    assert_eq!(
        (t.done_bytes, t.total_bytes),
        (8 * MB as u64, 8 * MB as u64)
    );
    assert_eq!(leftovers(c.files.at("")), 0);
}

#[test]
fn speed_counts_from_the_first_bytes() {
    let ago = |ms| Instant::now() - Duration::from_millis(ms);
    assert_eq!(speed(&VecDeque::new()), 0);
    assert_eq!(speed(&[(ago(200), 900)].into()), 900);
    let half = speed(&[(ago(2000), 500), (ago(10), 500)].into());
    assert!((495..=500).contains(&half), "{half}");
    assert_eq!(speed(&[(ago(4000), 900)].into()), 0);
}

/// Sets the mode, and gives it back so the folder can be deleted.
struct Mode(PathBuf);

impl Mode {
    fn set(path: PathBuf, mode: u32) -> Self {
        fs::set_permissions(&path, fs::Permissions::from_mode(mode)).unwrap();
        Self(path)
    }
}

impl Drop for Mode {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
    }
}

#[tokio::test]
async fn an_unreadable_file_or_folder_fails_alone() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a/ok.txt"), "ok");
    write(c.here("a/file.txt"), "x");
    write(c.here("a/folder/x.txt"), "x");
    let _file = Mode::set(c.here("a/file.txt"), 0o000);
    let _folder = Mode::set(c.here("a/folder"), 0o000);
    c.up(&["a"]);
    let t = c.end().await;
    assert_eq!(
        (t.status, t.done_files, t.failed_files),
        (Status::Failed, 1, 2)
    );
    assert_eq!(c.there("a/ok.txt"), "ok");
}

#[tokio::test]
async fn an_entry_without_details_fails_alone() {
    let c = Case::new(SftpOptions::default()).await;
    write(c.here("a/x.txt"), "x");
    write(c.here("a/y.txt"), "y");
    // The names can be listed, but not what they are.
    let folder = Mode::set(c.here("a"), 0o444);
    c.up(&["a"]);
    let t = c.end().await;
    let paths: Vec<_> = t.failures.iter().map(|f| f.path.clone()).collect();
    assert_eq!(t.failed_files, 2, "{paths:?}");
    assert!(paths[0].ends_with("a/x.txt") && paths[1].ends_with("a/y.txt"));

    drop(folder);
    c.queue.retry_failed(t.id);
    assert_eq!(c.end().await.status, Status::Done);
    assert_eq!(
        (c.there("a/x.txt"), c.there("a/y.txt")),
        ("x".into(), "y".into())
    );
}
