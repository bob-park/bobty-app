//! Reads and makes SSH keys.

use crate::shared::error::{AppError, AppResult};
use russh::keys::ssh_key::LineEnding;
use russh::keys::ssh_key::private::Ed25519Keypair;
use russh::keys::{self, HashAlg, PrivateKey, PublicKey};
use zeroize::Zeroizing;

#[derive(Debug, PartialEq)]
pub struct KeyInfo {
    pub algorithm: String,
    /// `<algorithm> <base64>`, without a comment.
    pub public_key: String,
    pub fingerprint: String,
}

pub fn inspect(pem: &str, passphrase: Option<&str>) -> AppResult<KeyInfo> {
    info(decode(pem, passphrase)?.public_key())
}

pub(super) fn decode(pem: &str, passphrase: Option<&str>) -> AppResult<PrivateKey> {
    let pem = pem.trim();
    let error = match keys::decode_secret_key(pem, None) {
        Ok(key) => return Ok(key),
        Err(e) => e,
    };
    // PuTTY files report encryption differently, but say so in a header.
    let encrypted = matches!(error, keys::Error::KeyIsEncrypted)
        || (pem.starts_with("PuTTY-User-Key-File-") && !pem.contains("\nEncryption: none"));
    if !encrypted {
        return Err(AppError::KeyInvalid);
    }
    match passphrase {
        None | Some("") => Err(AppError::KeyPassphraseRequired),
        some => keys::decode_secret_key(pem, some).map_err(|_| AppError::KeyPassphraseWrong),
    }
}

pub fn generate_ed25519(comment: &str) -> AppResult<(Zeroizing<String>, KeyInfo)> {
    let mut seed = Zeroizing::new([0; 32]);
    getrandom::fill(&mut *seed).map_err(|e| std::io::Error::other(e.to_string()))?;
    let mut key = PrivateKey::from(Ed25519Keypair::from_seed(&seed));
    key.set_comment(comment);
    let pem = key
        .to_openssh(LineEnding::LF)
        .map_err(|_| AppError::KeyInvalid)?;
    let info = info(key.public_key())?;
    Ok((pem, info))
}

/// `None` when the text isn't an OpenSSH public key.
pub fn fingerprint(public_key: &str) -> Option<String> {
    let key = PublicKey::from_openssh(public_key).ok()?;
    Some(key.fingerprint(HashAlg::Sha256).to_string())
}

pub(super) fn info(key: &PublicKey) -> AppResult<KeyInfo> {
    let mut key = key.clone();
    key.set_comment("");
    Ok(KeyInfo {
        algorithm: key.algorithm().to_string(),
        public_key: key.to_openssh().map_err(|_| AppError::KeyInvalid)?,
        fingerprint: key.fingerprint(HashAlg::Sha256).to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ED25519: &str = include_str!("fixtures/ed25519_encrypted.pem");
    const RSA: &str = include_str!("fixtures/rsa_pem.pem");
    const RSA_ENCRYPTED: &str = include_str!("fixtures/rsa_pem_encrypted.pem");
    const ECDSA: &str = include_str!("fixtures/ecdsa.pem");

    fn code<T>(r: AppResult<T>) -> &'static str {
        r.err().map_or("OK", |e| e.code())
    }

    #[test]
    fn inspects_every_fixture() {
        for (pem, public, passphrase) in [
            (
                ED25519,
                include_str!("fixtures/ed25519_encrypted.pem.pub"),
                Some("secret"),
            ),
            (RSA, include_str!("fixtures/rsa_pem.pem.pub"), None),
            (
                RSA_ENCRYPTED,
                include_str!("fixtures/rsa_pem_encrypted.pem.pub"),
                Some("secret"),
            ),
            (ECDSA, include_str!("fixtures/ecdsa.pem.pub"), None),
        ] {
            let info = inspect(pem, passphrase).unwrap();
            let expected: Vec<&str> = public.split(' ').take(2).collect();
            assert_eq!(info.public_key, expected.join(" "));
            assert_eq!(info.algorithm, expected[0]);
            assert!(info.fingerprint.starts_with("SHA256:"));
        }
    }

    #[test]
    fn asks_for_a_missing_or_wrong_passphrase() {
        for pem in [ED25519, RSA_ENCRYPTED] {
            assert_eq!(code(inspect(pem, None)), "KEY_PASSPHRASE_REQUIRED");
            assert_eq!(code(inspect(pem, Some(""))), "KEY_PASSPHRASE_REQUIRED");
            assert_eq!(code(inspect(pem, Some("wrong"))), "KEY_PASSPHRASE_WRONG");
        }
    }

    #[test]
    fn tolerates_surrounding_space_and_windows_line_ends() {
        let pasted = format!("\n  {}\r\n\r\n", RSA.replace('\n', "\r\n"));
        assert!(inspect(&pasted, None).is_ok());
    }

    #[test]
    fn rejects_what_is_not_a_private_key() {
        for text in ["nope", "", include_str!("fixtures/ecdsa.pem.pub")] {
            assert_eq!(code(inspect(text, None)), "KEY_INVALID");
            assert_eq!(code(inspect(text, Some("x"))), "KEY_INVALID");
        }
    }

    #[test]
    fn generated_key_can_be_read_back() {
        let (pem, info) = generate_ed25519("bobty").unwrap();
        let read = inspect(&pem, None).unwrap();
        assert_eq!(read, info);
        assert_eq!(info.algorithm, "ssh-ed25519");
        assert_eq!(
            fingerprint(&info.public_key).as_deref(),
            Some(info.fingerprint.as_str())
        );
    }
}
