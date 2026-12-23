//! SSH domain. The only place that uses `russh`.

mod connect;
pub mod key;
mod model;
#[cfg(test)]
mod test_server;

pub use model::{Answer, BoxFuture, Delegate, Prompt, Target};
