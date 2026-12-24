// Type-only import: erased at runtime, so node --test needs no alias resolution.
import type { SecretInput } from '@/domain/vault/apis/hosts.dto';

/**
 * What the password field of a server's editor means. An empty one clears a password that was
 * there. When there was none, it may only be missing on this device: clearing it would reach the
 * other devices, while "keep" lets sync bring it back.
 */
export function passwordToSave(hadPassword: boolean, input: SecretInput): SecretInput {
  if (input.action === 'set' && !input.value) {
    return { action: hadPassword ? 'clear' : 'keep' };
  }

  return input;
}
