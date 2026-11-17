import { environment } from '../../../environments/environment';

const base = `${environment.apiUrl}/admin`;

/**
 * Every admin endpoint in one place. When the backend is ready, adjust the paths
 * here (if they differ from the spec) and set `useMockApi: false` in the environment.
 */
export const ADMIN_ENDPOINTS = {
  // AD1 · Dashboard
  dashboard: () => `${base}/dashboard`,

  // AD2 / AD3 · Users
  users: () => `${base}/users`,
  user: (id: string) => `${base}/users/${id}`,
  resetPassword: (id: string) => `${base}/users/${id}/reset-password`,

  // AD4 / AD5 · Courses
  courses: () => `${base}/courses`,
  course: (id: string) => `${base}/courses/${id}`,
  archiveCourse: (id: string) => `${base}/courses/${id}/archive`,
  restoreCourse: (id: string) => `${base}/courses/${id}/restore`,
  duplicateCourse: (id: string) => `${base}/courses/${id}/duplicate`,

  // AD6 · Enrollments
  enrollments: (courseId: string) => `${base}/courses/${courseId}/enrollments`,
  enrollment: (courseId: string, studentId: string) => `${base}/courses/${courseId}/enrollments/${studentId}`,
  importPreview: (courseId: string) => `${base}/courses/${courseId}/enrollments/import-preview`,
} as const;
