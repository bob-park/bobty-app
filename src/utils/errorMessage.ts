// Type-only import: erased at runtime, so node --test needs no alias resolution.
import type { AppError } from '@/shared/api/common.dto';

/** User-facing text for an `AppError`, keyed by its `code`. Unknown codes get the generic text. */
export function errorMessage(err: AppError, errors: Record<string, string> & { UNKNOWN: string }): string {
  const text = errors[err.code] ?? errors.UNKNOWN;

  // Docker says best what it doesn't like.
  return err.code === 'DOCKER_FAILED' ? `${text} ${err.message}`.trim() : text;
}
