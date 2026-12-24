//! The tool sidebar: asks a connected server with plain commands and reads the answers. Nothing is
//! installed there and nothing needs `sudo`.

pub mod commands;
mod stats;
mod text;

pub use stats::Stats;
