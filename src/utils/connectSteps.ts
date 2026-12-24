// Type-only imports: erased at runtime, so node --test needs no alias resolution.
import type { ConnectStep } from '@/domain/ssh/apis/terminal.dto';
import type { PaneStatus } from '@/utils/workspace';

export type StepState = 'done' | 'active' | 'failed' | 'waiting';

const STEPS: ConnectStep[] = ['tcp', 'handshake', 'auth', 'shell'];

/** Every step of a connection that has reached `current`, in order. */
export function connectSteps(current: ConnectStep, hasFailed: boolean): { step: ConnectStep; state: StepState }[] {
  const at = STEPS.indexOf(current);

  return STEPS.map((step, i) => ({
    step,
    state: i < at ? 'done' : i > at ? 'waiting' : hasFailed ? 'failed' : 'active',
  }));
}

/** The steps cover the terminal; a pane that has old output shows a failure below it instead. */
export function showsSteps(status: PaneStatus, wasConnected: boolean): boolean {
  return status === 'connecting' || (status === 'closed' && !wasConnected);
}
