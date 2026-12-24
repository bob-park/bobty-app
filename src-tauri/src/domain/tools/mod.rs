//! The tool sidebar: asks a connected server with plain commands and reads the answers. Nothing is
//! installed there and nothing needs `sudo`.

pub mod commands;
pub mod docker;
mod processes;
mod stats;
mod text;

pub use processes::Processes;
pub use stats::Stats;
