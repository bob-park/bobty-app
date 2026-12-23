export interface Question {
  text: string;
  /** False for secret input. */
  echo: boolean;
}

/** Something only the user can decide while connecting. */
export type Prompt =
  | { kind: 'hostKey'; address: string; port: number; algorithm: string; fingerprint: string }
  | { kind: 'password'; username: string; address: string; retry: boolean }
  | {
      kind: 'questions';
      username: string;
      address: string;
      /** For one more connection to a server that is already connected. */
      extra: boolean;
      name: string;
      instructions: string;
      questions: Question[];
    };

export type SessionEvent =
  | { type: 'connecting' }
  | { type: 'prompt'; promptId: number; prompt: Prompt }
  | { type: 'connected' }
  /** `code` is an `AppError` code, missing when the shell exited by itself. */
  | { type: 'closed'; code?: string };

export type Answer = { action: 'accept' } | { action: 'cancel' } | { action: 'text'; value: string[] };
