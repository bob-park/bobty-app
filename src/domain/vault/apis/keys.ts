import type { Key, KeyImport } from '@/domain/vault/apis/keys.dto';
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

export async function renameKey({ id, name }: { id: string; name: string }) {
  return call<void>('rename_key', { id, name });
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
