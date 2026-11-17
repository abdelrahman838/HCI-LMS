import { HttpErrorResponse } from '@angular/common/http';

export interface ApiErrorBody {
  message: string;
  /** Form field the error belongs to (e.g. "code" for a duplicate course code). */
  field?: string;
}

export function apiErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiErrorBody> | null;
    if (body && typeof body.message === 'string') return body.message;
    if (err.status === 0) return 'Cannot reach the server. Check your connection.';
  }
  return fallback;
}

export function apiErrorField(err: unknown): string | undefined {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiErrorBody> | null;
    return body?.field;
  }
  return undefined;
}
