import type { Answer, SessionEvent } from '@/domain/ssh/apis/terminal.dto';
import call from '@/shared/api';
import type { PaneTask } from '@/utils/workspace';

import { Channel } from '@tauri-apps/api/core';

interface OpenTerminal {
  hostId: string;
  task?: PaneTask;
  cols: number;
  rows: number;
  onData: (data: Uint8Array) => void;
  onEvent: (event: SessionEvent) => void;
}

/** Returns the session id at once; progress arrives through `onEvent`, in order with the output. */
export async function openTerminal({ hostId, task, cols, rows, onData, onEvent }: OpenTerminal) {
  const onOutput = new Channel<ArrayBuffer | SessionEvent>((message) =>
    message instanceof ArrayBuffer ? onData(new Uint8Array(message)) : onEvent(message),
  );

  return call<number>('open_terminal', { hostId, task, cols, rows, onOutput });
}

export async function answerPrompt(promptId: number, answer: Answer) {
  return call<void>('answer_prompt', { promptId, answer });
}

export async function writeTerminal(sessionId: number, data: string) {
  return call<void>('write_terminal', { sessionId, data });
}

export async function resizeTerminal(sessionId: number, cols: number, rows: number) {
  return call<void>('resize_terminal', { sessionId, cols, rows });
}

export async function ackTerminal(sessionId: number, bytes: number) {
  return call<void>('ack_terminal', { sessionId, bytes });
}

export async function closeTerminal(sessionId: number) {
  return call<void>('close_terminal', { sessionId });
}

export async function closeAllTerminals() {
  return call<void>('close_all_terminals');
}
