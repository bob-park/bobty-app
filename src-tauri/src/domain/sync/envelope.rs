//! The file in the Gist: a readable header and the whole vault encrypted with a key made from the
//! user's passphrase. Not even the number of servers shows.

use crate::domain::vault::document::Document;
use crate::shared::crypto::{self, SecretKey};
use crate::shared::error::{AppError, AppResult};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

pub const FILE: &str = "bobty-vault.json";
const FORMAT: u32 = 2;
const OLDEST: u32 = 1;
const MIN_PASSPHRASE: usize = 12;

const MEMORY_KIB: u32 = 64 * 1024;
const ITERATIONS: u32 = 3;
const PARALLELISM: u32 = 1;

/// The key and the salt it was made with. A file with another salt needs another passphrase.
#[derive(Clone)]
pub struct FileKey {
    pub key: SecretKey,
    pub salt: [u8; 16],
}

#[derive(Deserialize)]
struct Format {
    format: u32,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    format: u32,
    kdf: Kdf,
    salt: String,
    data: String,
}

#[derive(PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kdf {
    name: String,
    #[serde(rename = "memoryKiB")]
    memory_kib: u32,
    iterations: u32,
    parallelism: u32,
}

impl Kdf {
    /// The only settings of formats 1 and 2.
    fn current() -> Self {
        Self {
            name: "argon2id".into(),
            memory_kib: MEMORY_KIB,
            iterations: ITERATIONS,
            parallelism: PARALLELISM,
        }
    }
}

/// Ties the header to the encrypted part, so a changed header doesn't open either.
fn aad(format: u32, salt: &[u8; 16]) -> String {
    format!(
        "bobty-vault:{format}:argon2id:{MEMORY_KIB}:{ITERATIONS}:{PARALLELISM}:{}",
        BASE64.encode(salt)
    )
}

/// macOS and Windows type the same Hangul in different forms; both must give the same key.
fn normalized(passphrase: &str) -> Zeroizing<String> {
    let nfc = icu_normalizer::ComposingNormalizerBorrowed::new_nfc();
    Zeroizing::new(nfc.normalize(passphrase).into_owned())
}

/// Slow on purpose. Call it where blocking is fine.
pub fn derive(passphrase: &str, salt: [u8; 16]) -> AppResult<FileKey> {
    let params =
        Params::new(MEMORY_KIB, ITERATIONS, PARALLELISM, Some(32)).expect("the settings are valid");
    let mut key = Zeroizing::new([0; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(normalized(passphrase).as_bytes(), &salt, &mut *key)
        .map_err(|e| AppError::InvalidInput(format!("passphrase: {e}")))?;
    Ok(FileKey {
        key: SecretKey::from_slice(&*key)?,
        salt,
    })
}

pub fn new_key(passphrase: &str) -> AppResult<FileKey> {
    if normalized(passphrase).chars().count() < MIN_PASSPHRASE {
        return Err(AppError::InvalidInput("passphrase too short".into()));
    }
    let mut salt = [0; 16];
    crypto::fill_random(&mut salt)?;
    derive(passphrase, salt)
}

fn parse(file: &str) -> AppResult<(Envelope, [u8; 16])> {
    let damaged = |_| AppError::SyncDamaged;
    let Format { format } = serde_json::from_str(file).map_err(damaged)?;
    if format > FORMAT {
        return Err(AppError::SyncTooNew);
    }
    let envelope: Envelope = serde_json::from_str(file).map_err(damaged)?;
    let salt = BASE64.decode(&envelope.salt).ok();
    match salt.and_then(|s| s.try_into().ok()) {
        // Other settings could ask for gigabytes of memory.
        Some(salt) if (OLDEST..=FORMAT).contains(&format) && envelope.kdf == Kdf::current() => {
            Ok((envelope, salt))
        }
        _ => Err(AppError::SyncDamaged),
    }
}

pub fn salt_of(file: &str) -> AppResult<[u8; 16]> {
    Ok(parse(file)?.1)
}

pub fn seal(doc: &Document, key: &FileKey) -> AppResult<String> {
    let plain = Zeroizing::new(serde_json::to_vec(doc).expect("plain data serializes"));
    seal_as(FORMAT, &plain, key)
}

/// `seal` with a chosen format number. Tests write older files with it.
pub(super) fn seal_as(format: u32, plain: &[u8], key: &FileKey) -> AppResult<String> {
    let envelope = Envelope {
        format,
        kdf: Kdf::current(),
        salt: BASE64.encode(key.salt),
        data: BASE64.encode(crypto::seal(&key.key, &aad(format, &key.salt), plain)?),
    };
    Ok(serde_json::to_string(&envelope).expect("plain data serializes"))
}

pub fn open(file: &str, key: &FileKey) -> AppResult<Document> {
    let (envelope, salt) = parse(file)?;
    let sealed = BASE64
        .decode(&envelope.data)
        .map_err(|_| AppError::SyncDamaged)?;
    let plain = crypto::open(&key.key, &aad(envelope.format, &salt), &sealed)
        .map_err(|_| AppError::SyncPassphraseWrong)?;
    serde_json::from_slice(&plain).map_err(|_| AppError::SyncDamaged)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::domain::vault::document::{Item, SnippetContent};
    use serde_json::{Value, json};
    use std::sync::OnceLock;

    /// Deriving is slow, so tests share one key.
    pub fn key() -> FileKey {
        static KEY: OnceLock<FileKey> = OnceLock::new();
        KEY.get_or_init(|| new_key("correct horse battery").unwrap())
            .clone()
    }

    fn doc() -> Document {
        Document {
            snippets: vec![Item {
                id: "1".into(),
                created_at: 1,
                updated_at: 2,
                seen: [1].into(),
                content: Some(SnippetContent {
                    name: "secret-name".into(),
                    command: "ls".into(),
                }),
            }],
            ..Default::default()
        }
    }

    fn changed(change: impl FnOnce(&mut Value)) -> AppResult<Document> {
        let mut file: Value = serde_json::from_str(&seal(&doc(), &key()).unwrap()).unwrap();
        change(&mut file);
        open(&file.to_string(), &key())
    }

    fn code<T>(r: AppResult<T>) -> &'static str {
        r.err().map_or("opened", |e| e.code())
    }

    #[test]
    fn seal_open_round_trips() {
        let file = seal(&doc(), &key()).unwrap();
        assert!(open(&file, &key()).unwrap() == doc());
        assert_eq!(salt_of(&file).unwrap(), key().salt);
        assert_ne!(file, seal(&doc(), &key()).unwrap(), "a new nonce each time");
        // The passphrase alone is enough on another device.
        let again = derive("correct horse battery", key().salt).unwrap();
        assert!(open(&file, &again).unwrap() == doc());
    }

    #[test]
    fn a_wrong_passphrase_is_told_apart() {
        let file = seal(&doc(), &key()).unwrap();
        let wrong = derive("wrong horse battery", key().salt).unwrap();
        assert_eq!(code(open(&file, &wrong)), "SYNC_PASSPHRASE_WRONG");
    }

    #[test]
    fn a_changed_header_or_byte_is_rejected() {
        let salt = BASE64.encode([7; 16]);
        assert_eq!(
            code(changed(|f| f["salt"] = json!(salt))),
            "SYNC_PASSPHRASE_WRONG"
        );
        let flip = |f: &mut Value| {
            let mut data = BASE64.decode(f["data"].as_str().unwrap()).unwrap();
            data[30] ^= 1;
            f["data"] = json!(BASE64.encode(data));
        };
        assert_eq!(code(changed(flip)), "SYNC_PASSPHRASE_WRONG");
    }

    #[test]
    fn a_file_of_the_first_version_opens() {
        let old = r#"{"groups":[{"id":"g","created_at":1,"updated_at":2,"seen":[],
            "content":{"name":"prod"}}],"hosts":[],"keys":[],"snippets":[],"known_hosts":[]}"#;
        let file = seal_as(1, old.as_bytes(), &key()).unwrap();
        let doc = open(&file, &key()).unwrap();
        let group = doc.groups[0].content.as_ref().unwrap();
        assert_eq!(
            (group.name.as_str(), group.parent_id.as_ref()),
            ("prod", None)
        );
    }

    #[test]
    fn writes_format_2_and_binds_it() {
        let file: Value = serde_json::from_str(&seal(&doc(), &key()).unwrap()).unwrap();
        assert_eq!(file["format"], 2);
        assert_eq!(
            code(changed(|f| f["format"] = json!(1))),
            "SYNC_PASSPHRASE_WRONG"
        );
    }

    #[test]
    fn a_newer_format_is_not_opened() {
        assert_eq!(
            code(changed(|f| *f = json!({"format": 3, "other": 1}))),
            "SYNC_TOO_NEW"
        );
        assert_eq!(code(changed(|f| f["format"] = json!(0))), "SYNC_DAMAGED");
    }

    #[test]
    fn odd_kdf_values_are_rejected() {
        let huge = changed(|f| f["kdf"]["memoryKiB"] = json!(4_194_304));
        assert_eq!(code(huge), "SYNC_DAMAGED");
        assert_eq!(
            code(changed(|f| f["kdf"]["name"] = json!("none"))),
            "SYNC_DAMAGED"
        );
    }

    #[test]
    fn not_json_and_cut_off_are_damaged() {
        let file = seal(&doc(), &key()).unwrap();
        for bad in ["", "hello", "{}", &file[..file.len() / 2]] {
            assert_eq!(code(open(bad, &key())), "SYNC_DAMAGED", "{bad}");
        }
        assert_eq!(code(changed(|f| f["data"] = json!("%"))), "SYNC_DAMAGED");
        assert_eq!(code(changed(|f| f["salt"] = json!("AAAA"))), "SYNC_DAMAGED");
    }

    #[test]
    fn nothing_readable_in_the_file() {
        let file = seal(&doc(), &key()).unwrap();
        let keys: Vec<String> = serde_json::from_str::<serde_json::Map<_, _>>(&file)
            .unwrap()
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        assert_eq!(keys, ["data", "format", "kdf", "salt"]);
        assert!(!file.contains("secret-name") && !file.contains("snippets"));
    }

    #[test]
    fn decomposed_hangul_opens_it() {
        let composed = "비밀번호는열두글자이상이다";
        let decomposed: String = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
            .normalize(composed)
            .into();
        assert_ne!(composed, decomposed);
        let a = new_key(composed).unwrap();
        let b = derive(&decomposed, a.salt).unwrap();
        assert_eq!(a.key.as_bytes(), b.key.as_bytes());
        // Eleven letters are eleven, however they are typed.
        let short: String = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
            .normalize("열한글자짜리암호입니다")
            .into();
        assert_eq!(code(new_key(&short)), "INVALID_INPUT");
    }

    #[test]
    fn eleven_characters_are_too_short() {
        assert_eq!(code(new_key("12345678901")), "INVALID_INPUT");
        assert!(new_key("123456789012").is_ok());
    }
}
