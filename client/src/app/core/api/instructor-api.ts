import { Observable } from 'rxjs';
import {
  AssessmentDetail,
  AssessmentPayload,
  CourseMaterial,
  CourseModule,
  CourseModulesResponse,
  CourseProgressQuery,
  CourseProgressResponse,
  GradeSaveResult,
  GradeSubmissionPayload,
  InstructorCourse,
  InstructorCourseList,
  InstructorCoursePayload,
  InstructorCourseQuery,
  InstructorDashboardData,
  MaterialPayload,
  QuestionPayload,
  QuizQuestion,
  StudentProgressDetail,
  SubmissionDetail,
  SubmissionQueueQuery,
  SubmissionQueueResponse,
  UploadedFile,
} from '../models/instructor.models';

/** Contract every instructor view talks to. Implemented by HttpInstructorApi. */
export abstract class InstructorApi {
  // Dashboard & Courses
  abstract getDashboard(): Observable<InstructorDashboardData>;
  abstract listCourses(query: InstructorCourseQuery): Observable<InstructorCourseList>;
  abstract getCourse(id: string): Observable<InstructorCourse>;
  abstract createCourse(payload: InstructorCoursePayload): Observable<InstructorCourse>;
  abstract updateCourse(id: string, payload: InstructorCoursePayload): Observable<InstructorCourse>;
  abstract publishCourse(id: string): Observable<InstructorCourse>;
  abstract unpublishCourse(id: string, confirm?: boolean): Observable<InstructorCourse>;
  abstract duplicateCourse(id: string): Observable<InstructorCourse>;

  // Modules & Materials
  abstract getCourseModules(courseId: string): Observable<CourseModulesResponse>;
  abstract createModule(courseId: string, title: string): Observable<CourseModule>;
  abstract updateModule(moduleId: string, title: string): Observable<CourseModule>;
  abstract deleteModule(moduleId: string): Observable<void>;
  abstract reorderModules(courseId: string, moduleIds: string[]): Observable<void>;

  abstract createMaterial(moduleId: string, payload: MaterialPayload): Observable<CourseMaterial>;
  abstract updateMaterial(materialId: string, payload: Partial<MaterialPayload>): Observable<CourseMaterial>;
  abstract deleteMaterial(materialId: string): Observable<void>;
  abstract reorderMaterials(moduleId: string, materialIds: string[]): Observable<void>;
  abstract uploadFile(file: File): Observable<UploadedFile>;

  // Assessments & Questions
  abstract createAssessment(courseId: string, payload: AssessmentPayload): Observable<AssessmentDetail>;
  abstract getAssessment(id: string): Observable<AssessmentDetail>;
  abstract updateAssessment(id: string, payload: Partial<AssessmentPayload>): Observable<AssessmentDetail>;
  abstract deleteAssessment(id: string): Observable<void>;
  abstract publishAssessment(id: string): Observable<AssessmentDetail>;
  abstract addQuestion(assessmentId: string, payload: QuestionPayload): Observable<QuizQuestion>;
  abstract updateQuestion(questionId: string, payload: Partial<QuestionPayload>): Observable<QuizQuestion>;
  abstract deleteQuestion(questionId: string): Observable<void>;

  // Submissions & Grading
  abstract listSubmissions(query: SubmissionQueueQuery): Observable<SubmissionQueueResponse>;
  abstract getSubmission(id: string, context?: { courseId?: string; assessmentId?: string }): Observable<SubmissionDetail>;
  abstract gradeSubmission(
    id: string,
    payload: GradeSubmissionPayload,
    context?: { courseId?: string; assessmentId?: string },
  ): Observable<GradeSaveResult>;
  abstract releaseGrades(submissionIds: string[]): Observable<{ released: number; skippedNotGraded: number }>;
  abstract downloadSubmissionsZip(ids: string[]): Observable<Blob>;

  // Progress & Engagement
  abstract getCourseProgress(courseId: string, query: CourseProgressQuery): Observable<CourseProgressResponse>;
  abstract exportCourseProgressCsv(courseId: string, query: CourseProgressQuery): Observable<Blob>;
  abstract getStudentDetail(courseId: string, studentId: string): Observable<StudentProgressDetail>;
}
