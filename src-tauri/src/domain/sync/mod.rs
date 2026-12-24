//! Sync domain: keeps the vault the same on every device through one encrypted Gist.

pub mod commands;
mod engine;
mod envelope;
mod gist;
mod merge;
#[cfg(test)]
mod test_gist;

pub use engine::{Counts, Device, Engine, Notice, SyncStatus};
pub use gist::Gists;
