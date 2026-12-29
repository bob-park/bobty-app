export type AuthKind = 'password' | 'key';

export interface Host {
  id: string;
  name: string;
  address: string;
  port: number;
  username: string;
  authKind: AuthKind;
  hasPassword: boolean;
  /** It had one that this device can't read any more. A sync may bring it back. */
  passwordLost: boolean;
  keyId?: string;
  groupId?: string;
  tags: string[];
  /** ID of its system, e.g. `ubuntu`. Unknown before the first login. */
  os?: string;
  createdAt: number;
  updatedAt: number;
}

/** What to do with a stored secret when saving. The current value comes only from `revealPassword`. */
export type SecretInput =
  | { action: 'keep' }
  | { action: 'clear' }
  | { action: 'set'; value: string }
  /** The password of the host with this id. */
  | { action: 'copy'; value: string };

export interface HostInput {
  /** Empty adds a host. */
  id?: string;
  /** `updatedAt` of the version that was edited. Saving fails when sync brought another one. */
  basedOn?: number;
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
