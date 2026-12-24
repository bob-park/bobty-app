// Type-only imports: erased at runtime, so node --test needs no alias resolution.
import type { SecretInput } from '@/domain/vault/apis/hosts.dto';
import type { Key, KeySource, KeyUpdate } from '@/domain/vault/apis/keys.dto';

import { passwordToSave } from './passwordInput.ts';

export interface KeyForm {
  name: string;
  privateKey: SecretInput;
  /** A picked file. It replaces the private key field. */
  path?: string;
  passphrase: SecretInput;
}

export interface KeyFormResult {
  update: KeyUpdate;
  /** Nothing but the name can change, so the public key stays. */
  nameOnly: boolean;
  /** Fields that stop saving. */
  missing: ('name' | 'privateKey')[];
  /** The passphrase field is shown: there is a private key, saved or new. */
  asksPassphrase: boolean;
}

/** What saving the key editor sends. */
export function keyUpdate(
  key: Pick<Key, 'id' | 'updatedAt' | 'hasPrivateKey' | 'hasPassphrase'>,
  form: KeyForm,
): KeyFormResult {
  // Emptying a saved private key reads as "clear", which a key can't do.
  const typed = passwordToSave(key.hasPrivateKey, form.privateKey);
  const privateKey: KeySource = form.path
    ? { action: 'file', value: form.path }
    : typed.action === 'set'
      ? typed
      : { action: 'keep' };
  const asksPassphrase = key.hasPrivateKey || privateKey.action !== 'keep';
  const passphrase: SecretInput = asksPassphrase
    ? passwordToSave(key.hasPassphrase, form.passphrase)
    : { action: 'keep' };
  const missing: KeyFormResult['missing'] = [];

  if (!form.name.trim()) {
    missing.push('name');
  }

  if (!form.path && typed.action === 'clear') {
    missing.push('privateKey');
  }

  return {
    update: {
      id: key.id,
      basedOn: key.updatedAt,
      name: form.name,
      privateKey,
      // Missing keeps it, empty says there is none.
      passphrase: passphrase.action === 'set' ? passphrase.value : passphrase.action === 'clear' ? '' : undefined,
    },
    nameOnly: privateKey.action === 'keep' && passphrase.action === 'keep',
    missing,
    asksPassphrase,
  };
}
