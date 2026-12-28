//! One transfer from start to end: count, make folders, copy files, ask.

use super::copy::{CancelFlag, Outcome, Replace};
use super::model::*;
use super::names::numbered;
use super::queue::{Claim, Inner};
use super::side::{Child, Found, Side};
use crate::domain::ssh::{EntryKind, Remote, Target};
use crate::shared::error::{AppError, AppResult};
use std::collections::VecDeque;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinSet;
use uuid::Uuid;

/// Deeper than any real folder. Stops a server that invents folders without end.
const MAX_DEPTH: usize = 100;

/// What a transfer still has to do: everything at first, then what failed.
#[derive(Clone)]
pub enum Work {
    /// Not looked at yet.
    Scan {
        from: Side,
        folder: Side,
    },
    Copy {
        node: Node,
        folder: Side,
    },
    /// Has no usable name on the other side, however often it is tried.
    Refused {
        path: String,
        code: &'static str,
    },
}

impl Work {
    /// 0 for what was never measured.
    pub fn bytes(&self) -> u64 {
        match self {
            Work::Copy { node, .. } => node.count().1,
            _ => 0,
        }
    }
}

#[derive(Clone)]
pub struct Node {
    pub from: Side,
    /// On the other side.
    name: String,
    found: Found,
    /// Keeps the same unfinished file when trying again.
    job: Uuid,
    children: Vec<Node>,
    /// Entries that couldn't be looked at: source, shown path and why. No source: a refused name.
    broken: Vec<(Option<Side>, String, &'static str)>,
}

impl Node {
    fn is_folder(&self) -> bool {
        self.found.kind == EntryKind::Folder
    }

    /// Files and bytes.
    fn count(&self) -> (u32, u64) {
        if !self.is_folder() {
            return (1, self.found.size);
        }
        let below = self.children.iter().map(Node::count);
        below.fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1))
    }
}

pub struct Run {
    pub id: u64,
    pub queue: Arc<Inner>,
    pub remote: Remote,
    pub target: Target,
    pub permits: Arc<Semaphore>,
    pub cancel: CancelFlag,
}

/// Room for one file. Given back while waiting for something else.
struct Permit<'a>(&'a Run, Option<OwnedSemaphorePermit>);

impl Permit<'_> {
    async fn take(&mut self) -> AppResult<()> {
        if self.1.is_none() {
            self.1 = Some(self.0.permit().await?);
        }
        Ok(())
    }
}

impl Run {
    async fn permit(&self) -> AppResult<OwnedSemaphorePermit> {
        let permits = self.permits.clone();
        let permit = async {
            permits
                .acquire_owned()
                .await
                .map_err(|_| AppError::Cancelled)
        };
        self.cancel.guard(permit).await
    }

    fn update(&self, change: impl FnOnce(&mut Transfer)) {
        self.queue.update(self.id, change);
    }

    fn fail(&self, path: String, code: &'static str, again: Work) {
        self.queue.fail(self.id, Failure { path, code }, again);
    }

    /// Returns when nothing is left to do. What went wrong is in the transfer.
    pub async fn run(self: Arc<Self>, work: Vec<Work>) {
        let mut todo = VecDeque::new();
        for work in work {
            match work {
                Work::Copy { node, folder } => {
                    self.add(&node);
                    todo.push_back((node, folder, false));
                }
                Work::Refused { path, code } => {
                    self.fail(path.clone(), code, Work::Refused { path, code });
                }
                Work::Scan { from, folder } => match self.start_scan(&from).await {
                    Ok(node) => todo.push_back((node, folder, false)),
                    Err(AppError::Cancelled) => return,
                    Err(e) => self.fail(from.display(), e.code(), Work::Scan { from, folder }),
                },
            }
        }

        let mut files = JoinSet::new();
        while let Some((node, folder, waited)) = todo.pop_front() {
            if node.is_folder() {
                match self.folder(&node, &folder, waited).await {
                    Ok(Some(folder)) => {
                        for (from, path, code) in node.broken {
                            let again = match from {
                                Some(from) => Work::Scan {
                                    from,
                                    folder: folder.clone(),
                                },
                                None => Work::Refused {
                                    path: path.clone(),
                                    code,
                                },
                            };
                            self.fail(path, code, again);
                        }
                        // In front, so the list of open folders stays short.
                        for child in node.children.into_iter().rev() {
                            todo.push_front((child, folder.clone(), false));
                        }
                    }
                    Ok(None) => {}
                    // Asks after everything else has been sent off.
                    Err(AppError::AlreadyExists) if !waited => {
                        todo.push_back((node, folder, true));
                    }
                    Err(AppError::Cancelled) => break,
                    Err(e) => self.fail_all(node, folder, e.code()),
                }
                continue;
            }
            let Ok(permit) = self.permit().await else {
                break;
            };
            self.update(|t| t.status = Status::Running);
            let run = self.clone();
            files.spawn(async move { run.file(node, folder, permit).await });
            while files.try_join_next().is_some() {}
        }
        // Also after a cancel: each file cleans up after itself.
        while files.join_next().await.is_some() {}
    }

    async fn start_scan(&self, from: &Side) -> AppResult<Node> {
        let _permit = self.permit().await?;
        self.update(|t| t.status = Status::Scanning);
        let name = from.name()?;
        // A link the user chose is followed. Those inside a folder aren't.
        let found = self.cancel.guard(from.look(&self.remote, true)).await?;
        let found = found.ok_or(AppError::NotFound)?;
        if !matches!(found.kind, EntryKind::File | EntryKind::Folder) {
            return Err(AppError::NotFound);
        }
        let is_folder = found.kind == EntryKind::Folder;
        self.update(|t| t.is_folder |= is_folder);
        self.scan(from.clone(), name, found, 0).await
    }

    fn scan(
        &self,
        from: Side,
        name: String,
        found: Found,
        depth: usize,
    ) -> std::pin::Pin<Box<dyn Future<Output = AppResult<Node>> + Send + '_>> {
        Box::pin(async move {
            let mut node = Node {
                from,
                name,
                found,
                job: Uuid::new_v4(),
                children: vec![],
                broken: vec![],
            };
            if !node.is_folder() {
                self.add(&node);
                return Ok(node);
            }
            if depth > MAX_DEPTH {
                return Err(AppError::Remote("too many folders in folders".into()));
            }
            let children = self.cancel.guard(node.from.children(&self.remote)).await?;
            for child in children {
                let Child {
                    from,
                    shown,
                    name,
                    found,
                } = child;
                let path = format!("{}/{shown}", node.from.display());
                let found = match found {
                    Ok(found) => found,
                    Err(e) => {
                        node.broken.push((Some(from), path, e.code()));
                        continue;
                    }
                };
                match found.kind {
                    EntryKind::Link => {
                        self.update(|t| t.skipped_links += 1);
                        continue;
                    }
                    EntryKind::Other => {
                        self.update(|t| t.skipped_files += 1);
                        continue;
                    }
                    EntryKind::File | EntryKind::Folder => {}
                }
                let name = match name {
                    Ok(name) => name,
                    Err(e) => {
                        node.broken.push((None, path, e.code()));
                        continue;
                    }
                };
                match self.scan(from.clone(), name, found, depth + 1).await {
                    Ok(child) => node.children.push(child),
                    Err(AppError::Cancelled) => return Err(AppError::Cancelled),
                    Err(e) => node.broken.push((Some(from), path, e.code())),
                }
            }
            Ok(node)
        })
    }

    fn add(&self, node: &Node) {
        let (files, bytes) = node.count();
        self.update(|t| {
            t.total_files += files;
            t.total_bytes += bytes;
        });
    }

    fn skip(&self, node: &Node) {
        let (files, bytes) = node.count();
        self.update(|t| {
            t.total_files -= files;
            t.total_bytes -= bytes;
            t.skipped_files += files;
        });
    }

    /// Counts a node as failed; it is added again when it is tried again.
    fn fail_all(&self, node: Node, folder: Side, code: &'static str) {
        let (files, bytes) = node.count();
        self.update(|t| {
            t.total_files -= files;
            t.total_bytes -= bytes;
        });
        self.fail(node.from.display(), code, Work::Copy { node, folder });
    }

    /// Makes the folder, or uses the one that exists. `None`: the user skips it.
    async fn folder(&self, node: &Node, parent: &Side, may_ask: bool) -> AppResult<Option<Side>> {
        let mut to = parent.join(&node.name);
        loop {
            let there = self.cancel.guard(to.look(&self.remote, true)).await?;
            match there {
                Some(there) if there.kind == EntryKind::Folder => break,
                Some(there) => {
                    if !may_ask {
                        return Err(AppError::AlreadyExists);
                    }
                    match self.ask_exists(&to, node, there, false).await? {
                        Choice::Rename => to = self.free_name(parent, &node.name).await?.0,
                        _ => {
                            self.skip(node);
                            return Ok(None);
                        }
                    }
                }
                None => match to.create_folder(&self.remote).await {
                    Ok(()) => break,
                    // Another transfer was faster. OpenSSH answers only "Failure" then.
                    Err(AppError::AlreadyExists | AppError::Remote(_))
                        if to.look(&self.remote, true).await?.is_some() => {}
                    Err(e) => return Err(e),
                },
            }
        }
        self.arrived_at(&to);
        Ok(Some(to))
    }

    /// The first thing that arrives is the one the user chose.
    fn arrived_at(&self, to: &Side) {
        if let Side::Here(path) = to {
            let path = path.to_string_lossy().into_owned();
            self.update(|t| {
                t.local_path.get_or_insert(path);
            });
        }
    }

    async fn file(&self, node: Node, folder: Side, permit: OwnedSemaphorePermit) {
        let copied = AtomicU64::new(0);
        let mut permit = Permit(self, Some(permit));
        let result = self.copy(&node, &folder, &mut permit, &copied).await;
        let copied = copied.into_inner();
        match result {
            Ok(true) => self.update(|t| {
                t.done_files += 1;
                // It may have changed since it was counted.
                t.total_bytes = t.total_bytes - node.found.size + copied;
            }),
            Ok(false) => self.skip(&node),
            Err(AppError::Cancelled) => {}
            Err(e) => {
                self.update(|t| t.done_bytes -= copied);
                self.fail_all(node, folder, e.code());
            }
        }
    }

    /// False: skipped.
    async fn copy(
        &self,
        node: &Node,
        folder: &Side,
        permit: &mut Permit<'_>,
        copied: &AtomicU64,
    ) -> AppResult<bool> {
        let r = &self.remote;
        let on_bytes = |n| {
            copied.fetch_add(n, Ordering::Relaxed);
            self.queue.copied(self.id, n);
        };
        let mut to = folder.join(&node.name);
        let mut claim = match self.queue.try_claim(&self.target, &to) {
            Some(claim) => claim,
            None => {
                // Another transfer writes there.
                permit.1 = None;
                self.cancel
                    .guard(self.queue.claim(&self.target, &to))
                    .await?
            }
        };
        let mut how = Replace::No;
        loop {
            permit.take().await?;
            if how == Replace::No
                && let Some(there) = self.cancel.guard(to.look(r, true)).await?
            {
                permit.1 = None;
                let can_replace = there.kind == EntryKind::File;
                match self.ask_exists(&to, node, there, can_replace).await? {
                    Choice::Replace => how = Replace::Safely,
                    Choice::Rename => (to, claim) = self.free_name(folder, &node.name).await?,
                    _ => return Ok(false),
                }
                continue;
            }
            match node
                .from
                .copy(r, &to, how, node.job, &on_bytes, &self.cancel)
                .await
            {
                Ok(Outcome::Done) => break,
                Ok(Outcome::NeedsDirect) => {
                    permit.1 = None;
                    let path = to.display();
                    let question = |id| Question::Unsafe { id, path };
                    match self.queue.ask(self.id, &self.cancel, question).await? {
                        Choice::Direct => how = Replace::Directly,
                        _ => return Ok(false),
                    }
                }
                // It appeared, or vanished, since we looked.
                Err(AppError::AlreadyExists)
                    if how == Replace::No && to.look(r, true).await?.is_some() =>
                {
                    let n = copied.swap(0, Ordering::Relaxed);
                    self.update(|t| t.done_bytes -= n);
                }
                Err(AppError::NotFound)
                    if how == Replace::Safely && to.look(r, false).await?.is_none() =>
                {
                    how = Replace::No;
                }
                Err(e) => return Err(e),
            }
        }
        drop(claim);
        self.arrived_at(&to);
        Ok(true)
    }

    async fn ask_exists(
        &self,
        to: &Side,
        node: &Node,
        there: Found,
        can_replace: bool,
    ) -> AppResult<Choice> {
        let question = |id| Question::Exists {
            id,
            path: to.display(),
            source_size: node.found.size,
            source_modified: node.found.modified,
            target_size: there.size,
            target_modified: there.modified,
            can_replace: can_replace && !node.is_folder(),
        };
        self.queue.ask(self.id, &self.cancel, question).await
    }

    /// "name (1).ext", or the next number nobody uses.
    async fn free_name(&self, folder: &Side, name: &str) -> AppResult<(Side, Claim)> {
        let mut taken = self.cancel.guard(folder.names(&self.remote)).await?;
        loop {
            let name = numbered(name, |n| taken.iter().any(|t| t == n));
            let to = folder.join(&name);
            if let Some(claim) = self.queue.try_claim(&self.target, &to) {
                return Ok((to, claim));
            }
            taken.push(name);
        }
    }
}
