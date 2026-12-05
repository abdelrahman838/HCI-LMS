import { environment } from '../../../environments/environment';

const api = environment.apiUrl;
const base = `${api}/instructor`;

export const INSTRUCTOR_ENDPOINTS = {
  dashboard: () => `${base}/dashboard`,
  courses: () => `${base}/courses`,
  createCourse: () => `${api}/courses`,
  course: (id: string) => `${api}/courses/${id}`,
  publishCourse: (id: string) => `${api}/courses/${id}/publish`,
  unpublishCourse: (id: string) => `${api}/courses/${id}/unpublish`,
  duplicateCourse: (id: string) => `${api}/courses/${id}/duplicate`,

  courseModules: (courseId: string) => `${api}/courses/${courseId}/modules`,
  module: (id: string) => `${api}/modules/${id}`,
  reorderModules: () => `${api}/modules/reorder`,
  moduleMaterials: (moduleId: string) => `${api}/modules/${moduleId}/materials`,
  material: (id: string) => `${api}/materials/${id}`,
  reorderMaterials: () => `${api}/materials/reorder`,
  uploads: () => `${api}/uploads`,

  courseAssessments: (courseId: string) => `${api}/courses/${courseId}/assessments`,
  assessment: (id: string) => `${api}/assessments/${id}`,
  publishAssessment: (id: string) => `${api}/assessments/${id}/publish`,
  assessmentQuestions: (id: string) => `${api}/assessments/${id}/questions`,
  question: (questionId: string) => `${api}/questions/${questionId}`,

  submissions: () => `${base}/submissions`,
  releaseGrades: () => `${base}/submissions/release`,
  downloadSubmissions: () => `${base}/submissions/download`,
  submission: (id: string) => `${api}/submissions/${id}`,
  gradeSubmission: (id: string) => `${api}/submissions/${id}/grade`,

  courseProgress: (courseId: string) => `${base}/courses/${courseId}/progress`,
  studentDetail: (courseId: string, studentId: string) => `${base}/courses/${courseId}/students/${studentId}`,
} as const;
