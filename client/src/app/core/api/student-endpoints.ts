import { environment } from '../../../environments/environment';

const api = environment.apiUrl;
const base = `${api}/student`;

export const STUDENT_ENDPOINTS = {
  dashboard: () => `${base}/dashboard`,
  courses: () => `${base}/courses`,
  progress: () => `${base}/progress`,
  assessments: () => `${base}/assessments`,
  course: (id: string) => `${api}/courses/${id}`,
  courseModules: (id: string) => `${api}/courses/${id}/modules`,
  courseGrades: (id: string) => `${base}/courses/${id}/grades`,
  material: (id: string) => `${api}/materials/${id}`,
  enrollmentProgress: (id: string) => `${api}/enrollments/${id}/progress`,
  assessment: (id: string) => `${api}/assessments/${id}`,
  mySubmission: (id: string) => `${api}/assessments/${id}/submissions/me`,
  submitAssignment: (id: string) => `${api}/assessments/${id}/submissions`,
  uploads: () => `${api}/uploads`,
  startAttempt: (id: string) => `${api}/assessments/${id}/attempts`,
  attempt: (id: string) => `${api}/attempts/${id}`,
  saveAnswer: (attemptId: string, questionId: string) => `${api}/attempts/${attemptId}/answers/${questionId}`,
  submitAttempt: (id: string) => `${api}/attempts/${id}/submit`,
} as const;
