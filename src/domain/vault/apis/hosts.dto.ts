export type AuthKind = 'password' | 'key';

export interface Host {
  id: string;
  name: string;
  address: string;
  port: number;
  username: string;
  authKind: AuthKind;
  hasPassword: boolean;
  keyId?: string;
  groupId?: string;
  tags: string[];
  /** ID of its system, e.g. `ubuntu`. Unknown before the first login. */
  os?: string;
  createdAt: number;
}

/** What to do with a stored secret when saving. The current value never leaves Rust. */
export type SecretInput = { action: 'keep' } | { action: 'clear' } | { action: 'set'; value: string };

export interface HostInput {
  /** Empty adds a host. */
  id?: string;
  name: string;
  address: string;
  port: number;
  username: string;
  authKind: AuthKind;
  password: SecretInput;
  keyId?: string;
  groupId?: string;
  tags: string[];
}
