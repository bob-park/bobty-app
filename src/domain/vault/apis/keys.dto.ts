export interface Key {
  id: string;
  name: string;
  algorithm: string;
  publicKey: string;
  fingerprint: string;
  /** False after the saved secrets were cleared: import it again. */
  hasPrivateKey: boolean;
  hasPassphrase: boolean;
  updatedAt: number;
}

/** A stored secret of a key. */
export type KeySecret = 'privateKey' | 'passphrase';

/** Where a changed private key comes from. `file` is a path Rust reads. */
export type KeySource = { action: 'keep' } | { action: 'set'; value: string } | { action: 'file'; value: string };

export interface KeyUpdate {
  id: string;
  /** `updatedAt` of the version that was edited. Saving fails when sync brought another one. */
  basedOn: number;
  name: string;
  privateKey: KeySource;
  /** Opens the private key. Missing keeps it, empty means there is none. */
  passphrase?: string;
}

/** From pasted text (`pem`) or a file picked before (`path`). */
export interface KeyImport {
  name: string;
  pem?: string;
  path?: string;
  passphrase?: string;
}
