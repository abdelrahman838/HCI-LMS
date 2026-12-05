import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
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
import { StudentApi } from './student-api';
import { STUDENT_ENDPOINTS as API } from './student-endpoints';

function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      params = params.set(key, String(value));
    }
  }
  return params;
}

@Injectable()
export class HttpStudentApi extends StudentApi {
  private http = inject(HttpClient);

  getDashboard(): Observable<StudentDashboard> {
    return this.http.get<StudentDashboard>(API.dashboard());
  }

  listCourses(query: { status?: string; q?: string; sort?: string } = {}): Observable<StudentCourseList> {
    return this.http.get<StudentCourseList>(API.courses(), { params: toParams(query) });
  }

  getCourseProgress(courseId?: string): Observable<StudentCourseProgress> {
    return this.http.get<StudentCourseProgress>(API.progress(), { params: toParams({ courseId }) });
  }

  getCourse(courseId: string): Observable<StudentCourse> {
    return this.http.get<StudentCourse>(API.course(courseId));
  }

  getCourseModules(courseId: string): Observable<StudentCourseModules> {
    return this.http.get<StudentCourseModules>(API.courseModules(courseId));
  }

  getMaterial(materialId: string): Observable<StudentMaterial> {
    return this.http.get<StudentMaterial>(API.material(materialId));
  }

  updateProgress(enrollmentId: string, materialId: string, completed: boolean): Observable<unknown> {
    return this.http.patch(API.enrollmentProgress(enrollmentId), { materialId, completed });
  }

  listAssessments(query: { status?: string; courseId?: string; type?: string } = {}): Observable<StudentAssessmentList> {
    return this.http.get<StudentAssessmentList>(API.assessments(), { params: toParams(query) });
  }

  getAssessment(id: string): Observable<StudentAssessmentDetail> {
    return this.http.get<StudentAssessmentDetail>(API.assessment(id));
  }

  getAssignmentState(id: string): Observable<StudentAssignmentState> {
    return this.http.get<StudentAssignmentState>(API.mySubmission(id));
  }

  uploadFile(file: File): Observable<StudentUploadedFile> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<StudentUploadedFile>(API.uploads(), body);
  }

  submitAssignment(id: string, fileIds: string[], comment: string): Observable<unknown> {
    return this.http.post(API.submitAssignment(id), { fileIds, comment, confirmOwnWork: true });
  }

  startAttempt(id: string): Observable<StudentQuizAttempt> {
    return this.http.post<StudentQuizAttempt>(API.startAttempt(id), {});
  }

  saveAnswer(attemptId: string, questionId: string, answer: number | string): Observable<unknown> {
    return this.http.put(API.saveAnswer(attemptId, questionId), { answer });
  }

  submitAttempt(attemptId: string): Observable<{ message: string; score: number | null; maxScore: number }> {
    return this.http.post<{ message: string; score: number | null; maxScore: number }>(API.submitAttempt(attemptId), {});
  }

  getCourseGrades(courseId: string): Observable<StudentCourseGrades> {
    return this.http.get<StudentCourseGrades>(API.courseGrades(courseId));
  }
}
