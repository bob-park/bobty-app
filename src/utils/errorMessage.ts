// Type-only import: erased at runtime, so node --test needs no alias resolution.
import type { AppError } from '@/shared/api/common.dto';

/** User-facing text for an `AppError`, keyed by its `code`. Unknown codes get the generic text. */
export function errorMessage(err: AppError, errors: Record<string, string> & { UNKNOWN: string }): string {
  return errors[err.code] ?? errors.UNKNOWN;
}
