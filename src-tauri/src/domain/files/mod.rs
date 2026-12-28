//! Files domain: local folders, and moving files between this computer and servers. The server
//! side goes through `ssh::Remote`.

pub mod commands;
mod copy;
pub mod history;
mod local;
mod model;
mod names;
mod queue;
mod run;
mod side;

pub use model::*;
pub use queue::Queue;
