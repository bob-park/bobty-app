//! Sync domain: keeps the vault the same on every device through one encrypted Gist.

mod envelope;
mod gist;
mod merge;
#[cfg(test)]
mod test_gist;
