//! Transfers in the background. They belong to no screen: tabs and windows may close.

use super::copy::CancelFlag;
use super::model::*;
use super::run::{Run, Work};
use super::side::Side;
use crate::domain::ssh::{FileLinks, RemotePath, Target};
use crate::domain::vault;
use crate::shared::error::{AppError, AppResult};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{Notify, Semaphore, oneshot, watch};
use tokio::time::{sleep, timeout};

/// Files copied at once per server.
const AT_ONCE: usize = 4;
const TELL_EVERY: Duration = Duration::from_millis(200);
const SPEED_OVER: Duration = Duration::from_secs(3);
/// Kept in a transfer for the page. The rest is only counted.
const MAX_FAILURES: usize = 50;

#[derive(Clone)]
pub struct Queue(Arc<Inner>);

pub struct Inner {
    links: FileLinks,
    next_id: AtomicU64,
    jobs: Mutex<BTreeMap<u64, Job>>,
    permits: Mutex<HashMap<Target, Arc<Semaphore>>>,
    /// Files being written. Local ones have no target: two servers may send to the same file.
    claims: watch::Sender<HashSet<Key>>,
    on_change: Box<dyn Fn(Vec<Transfer>) + Send + Sync>,
    on_end: Box<dyn Fn(Ended) + Send + Sync>,
    changed: Notify,
    is_telling: AtomicBool,
}

type Key = (Option<Target>, Side);

struct Job {
    view: Transfer,
    started_at: i64,
    /// As in `Request::sources`.
    source: String,
    target: Target,
    cancel: CancelFlag,
    batch: Arc<Mutex<Batch>>,
    waiting: Vec<(Question, oneshot::Sender<Choice>)>,
    /// What `retry_failed` does.
    failed: Vec<Work>,
    recent: VecDeque<(Instant, u64)>,
}

/// "Apply to the rest" answers for what was started together.
#[derive(Default)]
struct Batch(Vec<(Question, Choice)>);

impl Batch {
    fn answer(&self, question: &Question) -> Option<Choice> {
        let mut known = self.0.iter().filter(|(q, _)| q.is_same_kind(question));
        let (_, choice) = known.next_back()?;
        question.allows(*choice).then_some(*choice)
    }
}

impl Job {
    fn snapshot(&self) -> Transfer {
        let mut view = self.view.clone();
        view.question = self.waiting.first().map(|(q, _)| q.clone());
        if !view.status.is_over() {
            view.bytes_per_second = speed(&self.recent);
        }
        view
    }
}

/// Bytes per second over the last `SPEED_OVER`, or less at the start.
fn speed(recent: &VecDeque<(Instant, u64)>) -> u64 {
    let recent = || recent.iter().filter(|(t, _)| t.elapsed() < SPEED_OVER);
    let bytes: u64 = recent().map(|(_, n)| n).sum();
    let since = recent()
        .next()
        .map_or(0.0, |(t, _)| t.elapsed().as_secs_f64());
    (bytes as f64 / since.max(1.0)) as u64
}

/// Nobody else writes to this file while it exists.
pub struct Claim(Arc<Inner>, Key);

impl Drop for Claim {
    fn drop(&mut self) {
        self.0.claims.send_modify(|claims| {
            claims.remove(&self.1);
        });
    }
}

impl Queue {
    /// `on_end` hears of a transfer just before it counts as over, so also before a quit goes on.
    pub fn new(
        links: FileLinks,
        on_change: impl Fn(Vec<Transfer>) + Send + Sync + 'static,
        on_end: impl Fn(Ended) + Send + Sync + 'static,
    ) -> Self {
        Self(Arc::new(Inner {
            links,
            next_id: AtomicU64::new(1),
            jobs: Mutex::default(),
            permits: Mutex::default(),
            claims: watch::Sender::default(),
            on_change: Box::new(on_change),
            on_end: Box::new(on_end),
            changed: Notify::new(),
            is_telling: AtomicBool::new(false),
        }))
    }

    /// One transfer per source. Must run inside the async runtime.
    pub fn start(&self, request: Request) -> AppResult<()> {
        let is_upload = request.direction == Direction::Upload;
        let here = |path: &str| match path {
            "" => Err(AppError::InvalidInput("path".into())),
            path => Ok(Side::Here(PathBuf::from(path))),
        };
        let there = |path: &str| RemotePath::parse(path).map(Side::There);
        let sources = request
            .sources
            .iter()
            .map(|path| if is_upload { here(path) } else { there(path) });
        let sources = sources.collect::<AppResult<Vec<_>>>()?;
        let folder = if is_upload {
            there(&request.folder)?
        } else {
            here(&request.folder)?
        };
        let batch = Arc::new(Mutex::new(Batch::default()));
        for (from, source) in sources.into_iter().zip(request.sources) {
            let id = self.0.next_id.fetch_add(1, Ordering::Relaxed);
            let job = Job {
                view: Transfer {
                    id,
                    host_id: request.target.host_id.clone(),
                    host_name: request.host_name.clone(),
                    direction: request.direction,
                    name: from.shown(),
                    is_folder: false,
                    folder: request.folder.clone(),
                    status: Status::Waiting,
                    done_bytes: 0,
                    total_bytes: 0,
                    bytes_per_second: 0,
                    done_files: 0,
                    total_files: 0,
                    skipped_links: 0,
                    skipped_files: 0,
                    failed_files: 0,
                    failures: vec![],
                    question: None,
                    local_path: None,
                },
                started_at: vault::now_ms(),
                source,
                target: request.target.clone(),
                cancel: CancelFlag::new(),
                batch: batch.clone(),
                waiting: vec![],
                failed: vec![],
                recent: VecDeque::new(),
            };
            self.0.jobs.lock().unwrap().insert(id, job);
            let folder = folder.clone();
            self.run(id, vec![Work::Scan { from, folder }]);
        }
        Ok(())
    }

    fn run(&self, id: u64, work: Vec<Work>) {
        let inner = self.0.clone();
        if !inner.is_telling.swap(true, Ordering::Relaxed) {
            tokio::spawn(tell(Arc::downgrade(&inner)));
        }
        inner.changed.notify_one();
        tokio::spawn(async move {
            let Some((target, cancel)) = inner.with(id, |j| (j.target.clone(), j.cancel.clone()))
            else {
                return;
            };
            if let Some(link) = inner.links.current(&target) {
                let permits = {
                    let mut permits = inner.permits.lock().unwrap();
                    let new = || Arc::new(Semaphore::new(AT_ONCE));
                    permits.entry(target.clone()).or_insert_with(new).clone()
                };
                let run = Run {
                    id,
                    queue: inner.clone(),
                    remote: link.remote.clone(),
                    target,
                    permits,
                    cancel: cancel.clone(),
                };
                // In a task of its own, so that a bug in it can't leave the transfer running.
                if tokio::spawn(Arc::new(run).run(work)).await.is_err() {
                    log::error!("a transfer stopped unexpectedly");
                    cancel.cancel();
                }
            } else {
                // Never opens a login prompt by itself.
                let code = AppError::Disconnected.code();
                for work in work {
                    let path = match &work {
                        Work::Scan { from, .. } => from.display(),
                        Work::Copy { node, .. } => node.from.display(),
                        Work::Refused { path, .. } => path.clone(),
                    };
                    inner.fail(id, Failure { path, code }, work);
                }
            }
            let ended = inner.with(id, |j| {
                let mut transfer = j.snapshot();
                if transfer.is_folder {
                    // The running total leaves out what failed. The record shows what is missing.
                    transfer.total_bytes += j.failed.iter().map(Work::bytes).sum::<u64>();
                }
                transfer.status = if cancel.is_cancelled() {
                    Status::Cancelled
                } else if transfer.failed_files > 0 {
                    Status::Failed
                } else {
                    Status::Done
                };
                Ended {
                    started_at: j.started_at,
                    ended_at: vault::now_ms(),
                    source: j.source.clone(),
                    transfer,
                }
            });
            if let Some(ended) = ended {
                let status = ended.transfer.status;
                (inner.on_end)(ended);
                inner.update(id, |t| t.status = status);
            }
        });
    }

    /// Ignores an answer the question doesn't allow, or to a question that is gone.
    pub fn answer(&self, id: u64, question: u64, choice: Choice, for_all: bool) {
        let mut jobs = self.0.jobs.lock().unwrap();
        let Some(job) = jobs.get_mut(&id) else {
            return;
        };
        let at = job.waiting.iter().position(|(q, _)| q.id() == question);
        let Some(at) = at.filter(|at| job.waiting[*at].0.allows(choice)) else {
            return;
        };
        let (question, answer) = job.waiting.remove(at);
        let _ = answer.send(choice);
        if for_all {
            let batch = job.batch.clone();
            let mut known = batch.lock().unwrap();
            known.0.push((question, choice));
            for job in jobs.values_mut().filter(|j| Arc::ptr_eq(&j.batch, &batch)) {
                let (answered, waiting) = std::mem::take(&mut job.waiting)
                    .into_iter()
                    .partition(|(q, _)| known.answer(q).is_some());
                job.waiting = waiting;
                let answered: Vec<(Question, oneshot::Sender<Choice>)> = answered;
                for (question, answer) in answered {
                    let _ = answer.send(known.answer(&question).unwrap_or(Choice::Skip));
                }
            }
        }
        drop(jobs);
        self.0.changed.notify_one();
    }

    pub fn cancel(&self, id: u64) {
        self.0.with(id, |j| j.cancel.cancel());
    }

    /// Only what failed, with the connection there is now.
    pub fn retry_failed(&self, id: u64) {
        let work = self.0.with(id, |job| {
            if job.view.status != Status::Failed {
                return vec![];
            }
            job.view.status = Status::Waiting;
            job.view.failed_files = 0;
            job.view.failures.clear();
            job.recent.clear();
            // Answers for all were meant for the first try.
            job.batch = Arc::default();
            std::mem::take(&mut job.failed)
        });
        if let Some(work) = work.filter(|w| !w.is_empty()) {
            self.run(id, work);
        }
    }

    /// Forgets these transfers, except the ones that aren't over.
    pub fn clear(&self, ids: &[u64]) {
        let mut jobs = self.0.jobs.lock().unwrap();
        jobs.retain(|id, j| !(ids.contains(id) && j.view.status.is_over()));
        drop(jobs);
        self.0.changed.notify_one();
    }

    pub fn list(&self) -> Vec<Transfer> {
        self.0.list()
    }

    /// Transfers that aren't over.
    pub fn active(&self) -> usize {
        let jobs = self.0.jobs.lock().unwrap();
        jobs.values().filter(|j| !j.view.status.is_over()).count()
    }

    /// Returns when the unfinished files are removed, or after `wait`.
    pub async fn cancel_all(&self, wait: Duration) {
        for job in self.0.jobs.lock().unwrap().values() {
            job.cancel.cancel();
        }
        let over = async {
            while self.active() > 0 {
                sleep(Duration::from_millis(20)).await;
            }
        };
        let _ = timeout(wait, over).await;
    }
}

/// Tells the page about changes, at most every `TELL_EVERY`.
async fn tell(inner: std::sync::Weak<Inner>) {
    while let Some(inner) = inner.upgrade() {
        // The speed of a transfer that stands still falls without a change.
        let is_active = inner.list().iter().any(|t| t.status == Status::Running);
        let wait = Duration::from_secs(if is_active { 1 } else { 60 });
        if timeout(wait, inner.changed.notified()).await.is_ok() || is_active {
            (inner.on_change)(inner.list());
        }
        drop(inner);
        sleep(TELL_EVERY).await;
    }
}

impl Inner {
    fn with<T>(&self, id: u64, run: impl FnOnce(&mut Job) -> T) -> Option<T> {
        self.jobs.lock().unwrap().get_mut(&id).map(run)
    }

    fn list(&self) -> Vec<Transfer> {
        let jobs = self.jobs.lock().unwrap();
        jobs.values().map(Job::snapshot).collect()
    }

    pub fn update(&self, id: u64, change: impl FnOnce(&mut Transfer)) {
        self.with(id, |j| change(&mut j.view));
        self.changed.notify_one();
    }

    pub fn copied(&self, id: u64, bytes: u64) {
        self.with(id, |j| {
            j.view.done_bytes += bytes;
            j.recent.push_back((Instant::now(), bytes));
            while j
                .recent
                .front()
                .is_some_and(|(t, _)| t.elapsed() > SPEED_OVER)
            {
                j.recent.pop_front();
            }
        });
        self.changed.notify_one();
    }

    pub fn fail(&self, id: u64, failure: Failure, again: Work) {
        self.with(id, |j| {
            log::info!("transfer {id}: {}", failure.code);
            j.view.failed_files += 1;
            if j.view.failures.len() < MAX_FAILURES {
                j.view.failures.push(failure);
            }
            j.failed.push(again);
        });
        self.changed.notify_one();
    }

    /// Waits for the user, or uses an earlier answer for all.
    pub async fn ask(
        &self,
        id: u64,
        cancel: &CancelFlag,
        question: impl FnOnce(u64) -> Question,
    ) -> AppResult<Choice> {
        let question = question(self.next_id.fetch_add(1, Ordering::Relaxed));
        let question_id = question.id();
        let (answer, answered) = oneshot::channel();
        // Under one lock with `answer`, so no answer for all is missed.
        let known = self.with(id, |j| {
            let known = j.batch.lock().unwrap().answer(&question);
            if known.is_none() {
                j.waiting.push((question, answer));
            }
            known
        });
        if let Some(choice) = known.ok_or(AppError::Cancelled)? {
            return Ok(choice);
        }
        self.changed.notify_one();
        let choice = async { answered.await.map_err(|_| AppError::Cancelled) };
        let choice = cancel.guard(choice).await;
        self.with(id, |j| j.waiting.retain(|(q, _)| q.id() != question_id));
        choice
    }

    /// `None` while another file is being written to `to`.
    pub fn try_claim(self: &Arc<Self>, target: &Target, to: &Side) -> Option<Claim> {
        let key = key(target, to);
        let mut is_mine = false;
        self.claims.send_if_modified(|claims| {
            is_mine = claims.insert(key.clone());
            false
        });
        is_mine.then(|| Claim(self.clone(), key))
    }

    pub async fn claim(self: &Arc<Self>, target: &Target, to: &Side) -> AppResult<Claim> {
        let mut claims = self.claims.subscribe();
        let key = key(target, to);
        loop {
            if let Some(claim) = self.try_claim(target, to) {
                return Ok(claim);
            }
            let free = claims.wait_for(|claims| !claims.contains(&key)).await;
            free.map_err(|_| AppError::Cancelled)?;
        }
    }
}

fn key(target: &Target, to: &Side) -> Key {
    let target = matches!(to, Side::There(_)).then(|| target.clone());
    (target, to.clone())
}

#[cfg(all(test, unix))]
#[path = "queue_tests.rs"]
mod tests;
