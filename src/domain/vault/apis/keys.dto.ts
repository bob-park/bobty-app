export interface Key {
  id: string;
  name: string;
  algorithm: string;
  publicKey: string;
  fingerprint: string;
  /** False after the saved secrets were cleared: import it again. */
  hasPrivateKey: boolean;
}

/** From pasted text (`pem`) or a file picked before (`path`). */
export interface KeyImport {
  name: string;
  pem?: string;
  path?: string;
  passphrase?: string;
}
