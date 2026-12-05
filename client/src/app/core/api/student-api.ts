import { Observable } from 'rxjs';
import {
  StudentAssessmentDetail,
  StudentAssessmentList,
  StudentAssignmentState,
  StudentCourse,
  StudentCourseGrades,
  StudentCourseList,
  StudentCourseModules,
  StudentCourseProgress,
  StudentDashboard,
  StudentMaterial,
  StudentQuizAttempt,
  StudentUploadedFile,
} from '../models/student.models';

export abstract class StudentApi {
  abstract getDashboard(): Observable<StudentDashboard>;
  abstract listCourses(query?: { status?: string; q?: string; sort?: string }): Observable<StudentCourseList>;
  abstract getCourseProgress(courseId?: string): Observable<StudentCourseProgress>;
  abstract getCourse(courseId: string): Observable<StudentCourse>;
  abstract getCourseModules(courseId: string): Observable<StudentCourseModules>;
  abstract getMaterial(materialId: string): Observable<StudentMaterial>;
  abstract updateProgress(enrollmentId: string, materialId: string, completed: boolean): Observable<unknown>;
  abstract listAssessments(query?: { status?: string; courseId?: string; type?: string }): Observable<StudentAssessmentList>;
  abstract getAssessment(id: string): Observable<StudentAssessmentDetail>;
  abstract getAssignmentState(id: string): Observable<StudentAssignmentState>;
  abstract uploadFile(file: File): Observable<StudentUploadedFile>;
  abstract submitAssignment(id: string, fileIds: string[], comment: string): Observable<unknown>;
  abstract startAttempt(id: string): Observable<StudentQuizAttempt>;
  abstract saveAnswer(attemptId: string, questionId: string, answer: number | string): Observable<unknown>;
  abstract submitAttempt(attemptId: string): Observable<{ message: string; score: number | null; maxScore: number }>;
  abstract getCourseGrades(courseId: string): Observable<StudentCourseGrades>;
}
