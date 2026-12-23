/** Base dictionary. Every other locale is typed `Dict`, so a missing key fails `yarn typecheck`. */
export const en = {
  app: { name: 'Bobty' },
  main: {
    vault: 'Vault',
    tabs: 'Tabs',
    closeTab: (name: string) => `Close ${name}`,
    splitRight: 'Split right',
    splitDown: 'Split down',
  },
  terminal: {
    deletedHost: 'Deleted server',
  },
  settings: {
    title: 'Settings',
    tabs: { general: 'General', updates: 'Updates' },
    theme: 'Theme',
    language: 'Language',
    launchAtLogin: 'Launch at login',
    system: 'System',
    light: 'Light',
    dark: 'Dark',
  },
  updates: {
    title: 'Updates',
    version: (v: string) => `Version ${v}`,
    check: 'Check for Updates',
    restart: 'Restart to Update',
    auto: 'Automatically check for updates',
    idle: 'Not checked yet',
    checking: 'Checking…',
    upToDate: 'Up to date',
    ready: (v: string) => `Version ${v} is ready`,
    failed: 'Update check failed',
  },
  /** Keyed by `AppError.code` (src-tauri/src/shared/error.rs). */
  errors: {
    INVALID_INPUT: "That value isn't allowed.",
    DB: "Couldn't save to the database.",
    IO: "Couldn't read or write a file.",
    SCHEMA_TOO_NEW: 'This data was created by a newer version of the app. Please update the app.',
    KEYCHAIN: "Couldn't open the system keychain. Allow access and try again.",
    SECRET_UNREADABLE: "Saved passwords and keys can't be read on this device.",
    KEY_INVALID: "This isn't a private key Bobty can read.",
    KEY_PASSPHRASE_REQUIRED: 'This key is protected. Enter its passphrase.',
    KEY_PASSPHRASE_WRONG: "The passphrase doesn't match this key.",
    HOST_KEY_CHANGED: "This server's host key has changed, so Bobty didn't connect.",
    CONNECT_FAILED: "Couldn't reach the server. Check the address, port and network.",
    CONNECT_TIMEOUT: "The server didn't answer in time.",
    AUTH_FAILED: 'The server rejected the login. Check the username, password or key.',
    UNSUPPORTED_SERVER: "This server only supports old, unsafe encryption, so Bobty can't connect.",
    DISCONNECTED: 'The connection was lost.',
    CANCELLED: 'Connecting was cancelled.',
    UNKNOWN: 'Something went wrong.',
    dismiss: 'Dismiss',
  },
};

export type Dict = typeof en;
