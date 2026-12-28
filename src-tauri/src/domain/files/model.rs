use crate::domain::ssh::{EntryKind, Target};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    Upload,
    Download,
}

impl Direction {
    /// Its name in JSON.
    pub fn as_str(self) -> &'static str {
        match self {
            Direction::Upload => "upload",
            Direction::Download => "download",
        }
    }
}

/// What one drop or one press of "Upload" sends.
pub struct Request {
    pub target: Target,
    pub host_name: String,
    pub direction: Direction,
    /// Local paths for an upload; server paths, as the page got them, for a download.
    pub sources: Vec<String>,
    /// On the other side.
    pub folder: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Waiting,
    Scanning,
    Running,
    Done,
    /// At least one file didn't arrive.
    Failed,
    Cancelled,
}

impl Status {
    /// Its name in JSON.
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Waiting => "waiting",
            Status::Scanning => "scanning",
            Status::Running => "running",
            Status::Done => "done",
            Status::Failed => "failed",
            Status::Cancelled => "cancelled",
        }
    }

    pub fn is_over(self) -> bool {
        matches!(self, Status::Done | Status::Failed | Status::Cancelled)
    }
}

/// One file or folder on its way, as the page shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transfer {
    pub id: u64,
    pub host_id: String,
    pub host_name: String,
    pub direction: Direction,
    pub name: String,
    pub is_folder: bool,
    /// On the other side, as in `Folder::path`.
    pub folder: String,
    pub status: Status,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub bytes_per_second: u64,
    pub done_files: u32,
    pub total_files: u32,
    pub skipped_links: u32,
    pub skipped_files: u32,
    pub failed_files: u32,
    /// The first `MAX_FAILURES`.
    pub failures: Vec<Failure>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub question: Option<Question>,
    /// Where a download arrived.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
}

/// A transfer that is over, for the history.
#[derive(Clone, Debug)]
pub struct Ended {
    pub started_at: i64,
    pub ended_at: i64,
    /// As in `Request::sources`.
    pub source: String,
    pub transfer: Transfer,
}

/// One record of the history, as the page shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub host_id: String,
    pub host_name: String,
    pub direction: String,
    pub name: String,
    pub is_folder: bool,
    /// `source` and `folder` are as in `Request`.
    pub source: String,
    pub folder: String,
    /// For people.
    pub shown_folder: String,
    pub status: String,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub failed_files: u32,
    pub skipped_files: u32,
    pub skipped_links: u32,
    /// Of the first failure.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    /// Unix milliseconds.
    pub ended_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Failure {
    pub path: String,
    pub code: &'static str,
}

/// Something only the user can decide during a transfer.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Question {
    Exists {
        id: u64,
        path: String,
        source_size: u64,
        /// Milliseconds.
        #[serde(skip_serializing_if = "Option::is_none")]
        source_modified: Option<i64>,
        target_size: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        target_modified: Option<i64>,
        /// False when one is a folder and the other a file.
        can_replace: bool,
    },
    /// The existing file can only be overwritten in place, which a lost connection would break.
    Unsafe { id: u64, path: String },
}

impl Question {
    pub fn id(&self) -> u64 {
        match self {
            Question::Exists { id, .. } | Question::Unsafe { id, .. } => *id,
        }
    }

    pub fn allows(&self, choice: Choice) -> bool {
        match self {
            Question::Exists { can_replace, .. } => match choice {
                Choice::Replace => *can_replace,
                Choice::Skip | Choice::Rename => true,
                Choice::Direct => false,
            },
            Question::Unsafe { .. } => matches!(choice, Choice::Skip | Choice::Direct),
        }
    }

    pub fn is_same_kind(&self, other: &Question) -> bool {
        std::mem::discriminant(self) == std::mem::discriminant(other)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Replace,
    Skip,
    Rename,
    Direct,
}

/// One row of a pane, on either side.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Opaque to the page: it passes this back.
    pub path: String,
    pub name: String,
    pub kind: EntryKind,
    /// A folder, or a link to one.
    pub leads_to_folder: bool,
    pub is_hidden: bool,
    pub size: u64,
    /// Milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    /// Opaque, like the paths of entries. Empty for the list of drives on Windows.
    pub path: String,
    /// `path` for people.
    pub shown: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    pub entries: Vec<FileEntry>,
}
