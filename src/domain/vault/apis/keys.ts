import type { Key, KeyImport, KeySecret, KeyUpdate } from '@/domain/vault/apis/keys.dto';
import call from '@/shared/api';

export async function getKeys() {
  return call<Key[]>('get_keys');
}

/** The picked path, or nothing when cancelled. Rust reads the file. */
export async function pickKeyFile() {
  return (await call<string | undefined>('pick_key_file')) ?? undefined;
}

export async function importKey({ name, pem, path, passphrase }: KeyImport) {
  return path === undefined
    ? call<Key>('import_key', { name, pem, passphrase })
    : call<Key>('import_key_file', { name, path, passphrase });
}

export async function generateKey(name: string) {
  return call<Key>('generate_key', { name });
}

export async function updateKey(input: KeyUpdate) {
  return call<Key>('update_key', { input });
}

/** Whether saving would change the public key. Saves nothing. */
export async function checkKeyUpdate(input: KeyUpdate) {
  return call<boolean>('check_key_update', { input });
}

/** Keep the answer in the component that shows it: not in a query, not in the store. */
export async function revealKeySecret(id: string, secret: KeySecret) {
  return call<string | null>('reveal_key_secret', { id, secret });
}

/** Rust asks where and writes the file. False when cancelled. */
export async function exportKey(id: string) {
  return call<boolean>('export_key', { id });
}

export async function deleteKey(id: string) {
  return call<void>('delete_key', { id });
}

export async function copyText(text: string) {
  return call<void>('copy_text', { text });
}

export async function readClipboard() {
  return call<string>('read_clipboard');
}
