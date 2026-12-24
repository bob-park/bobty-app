//! Encrypts single fields with XChaCha20-Poly1305. Sealed layout: 24-byte nonce, then ciphertext.

use crate::shared::error::{AppError, AppResult};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use zeroize::Zeroizing;

const NONCE_LEN: usize = 24;

#[derive(Clone)]
pub struct SecretKey(Zeroizing<[u8; 32]>);

impl SecretKey {
    pub fn generate() -> AppResult<Self> {
        let mut key = Zeroizing::new([0; 32]);
        fill_random(&mut *key)?;
        Ok(Self(key))
    }

    pub fn from_slice(bytes: &[u8]) -> AppResult<Self> {
        let key = bytes.try_into().map_err(|_| AppError::SecretUnreadable)?;
        Ok(Self(Zeroizing::new(key)))
    }

    pub fn as_bytes(&self) -> &[u8] {
        &*self.0
    }

    fn cipher(&self) -> XChaCha20Poly1305 {
        XChaCha20Poly1305::new(&(*self.0).into())
    }
}

/// `aad` names the field ("host:<id>:password"), so a sealed value can't be moved to another one.
pub fn seal(key: &SecretKey, aad: &str, plain: &[u8]) -> AppResult<Vec<u8>> {
    let mut nonce = [0; NONCE_LEN];
    fill_random(&mut nonce)?;
    let payload = Payload {
        msg: plain,
        aad: aad.as_bytes(),
    };
    let sealed = key
        .cipher()
        .encrypt(&XNonce::from(nonce), payload)
        .map_err(|_| AppError::InvalidInput("value too long to encrypt".into()))?;
    Ok([&nonce[..], &sealed].concat())
}

pub fn open(key: &SecretKey, aad: &str, sealed: &[u8]) -> AppResult<Zeroizing<Vec<u8>>> {
    let (nonce, msg) = sealed
        .split_first_chunk::<NONCE_LEN>()
        .ok_or(AppError::SecretUnreadable)?;
    let payload = Payload {
        msg,
        aad: aad.as_bytes(),
    };
    key.cipher()
        .decrypt(&XNonce::from(*nonce), payload)
        .map(Zeroizing::new)
        .map_err(|_| AppError::SecretUnreadable)
}

pub fn fill_random(buf: &mut [u8]) -> AppResult<()> {
    getrandom::fill(buf).map_err(|e| AppError::Io(std::io::Error::other(e.to_string())))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unreadable<T: std::fmt::Debug>(r: AppResult<T>) {
        assert!(matches!(r, Err(AppError::SecretUnreadable)), "{r:?}");
    }

    #[test]
    fn seal_open_round_trips() {
        let key = SecretKey::generate().unwrap();
        let sealed = seal(&key, "host:1:password", b"hunter2").unwrap();
        assert_eq!(
            &*open(&key, "host:1:password", &sealed).unwrap(),
            b"hunter2"
        );
    }

    #[test]
    fn open_rejects_another_aad() {
        let key = SecretKey::generate().unwrap();
        let sealed = seal(&key, "host:1:password", b"hunter2").unwrap();
        unreadable(open(&key, "host:2:password", &sealed));
    }

    #[test]
    fn open_rejects_a_flipped_byte() {
        let key = SecretKey::generate().unwrap();
        let mut sealed = seal(&key, "a", b"hunter2").unwrap();
        *sealed.last_mut().unwrap() ^= 1;
        unreadable(open(&key, "a", &sealed));
    }

    #[test]
    fn open_rejects_short_input() {
        let key = SecretKey::generate().unwrap();
        unreadable(open(&key, "a", &[0; 10]));
    }

    #[test]
    fn sealing_twice_differs() {
        let key = SecretKey::generate().unwrap();
        assert_ne!(
            seal(&key, "a", b"x").unwrap(),
            seal(&key, "a", b"x").unwrap()
        );
    }
}
