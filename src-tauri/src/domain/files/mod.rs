//! Files domain: local folders, and moving files between this computer and servers. The server
//! side goes through `ssh::Remote`.

mod copy;
mod model;
mod names;
mod queue;
mod run;
mod side;

pub use model::*;
pub use queue::Queue;
