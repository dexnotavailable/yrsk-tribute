/*
  The one error type every failed call turns into, from either back (Supabase
  or the in-browser stand-in). docs/api.md, "Errors": the backend's
  `error.message` becomes `code`, `error.hint` (JSON text) becomes `details`,
  and `error.code` ("PT409") gives `status`. Screens look at `code` and show
  their own words for it; `message` is plain English for developers and logs.
*/
import type { ApiErrorCode } from './types';

export class ApiError extends Error {
  /** The HTTP status. 0 when no answer came back at all. */
  readonly status: number;
  readonly code: ApiErrorCode;
  /** Extra facts some codes carry, e.g. `seats` for seat_taken, `max` for too_many_seats, `field` for bad_request. */
  readonly details: Record<string, unknown>;

  constructor(status: number, code: ApiErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(value: unknown, code?: ApiErrorCode): value is ApiError {
  return value instanceof ApiError && (code === undefined || value.code === code);
}
