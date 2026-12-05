import { HttpErrorResponse } from '@angular/common/http';

export interface ApiErrorBody {
  code: string;
  message: string;
}

/** Form field each backend error code belongs to. */
const FIELD_BY_CODE: Record<string, string> = {
  DUPLICATE_EMAIL: 'email',
  INVALID_EMAIL: 'email',
  WEAK_PASSWORD: 'password',
  PASSWORD_MISMATCH: 'confirmPassword',
  TERMS_REQUIRED: 'acceptTerms',
  SELF_ACTION_FORBIDDEN: 'role',
  LAST_ADMIN: 'role',
  DUPLICATE_COURSE_CODE: 'code',
  INVALID_COURSE_CODE: 'code',
  PUBLISH_CHECKLIST_FAILED: 'instructorId',
  INVALID_DATES: 'endDate',
  ASSESSMENT_OPEN: 'status',
};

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
    return body?.code ? FIELD_BY_CODE[body.code] : undefined;
  }
  return undefined;
}
