import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, of, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CourseStatus } from '../models/admin.models';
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
import { InstructorApi } from './instructor-api';
import { INSTRUCTOR_ENDPOINTS as API } from './instructor-endpoints';

interface ApiInstructorCourse {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  category: string | null;
  syllabus: string | null;
  schedule: string | null;
  instructorId: string | null;
  instructorName: string | null;
  capacity: number;
  startDate: string | null;
  endDate: string | null;
  status: 'draft' | 'active' | 'archived';
  coverTheme: string | null;
  coverUrl: string | null;
  latePenaltyPct: number;
  enrolledCount: number;
  moduleCount: number;
  materialCount: number;
  assessmentCount?: number;
  pendingCount?: number;
  avgProgress?: number;
  updatedAt: string;
}

function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue;
    params = params.set(key, String(value));
  }
  return params;
}

export function resolveFileUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return new URL(path, new URL(environment.apiUrl, location.origin)).href;
}

function mapStatus(s: 'draft' | 'active' | 'archived'): CourseStatus {
  return s === 'active' ? 'published' : s;
}

function toCourse(c: ApiInstructorCourse): InstructorCourse {
  return {
    id: c.id,
    code: c.code ?? '',
    title: c.title,
    description: c.description ?? '',
    category: c.category ?? '',
    syllabus: c.syllabus ?? '',
    schedule: c.schedule ?? '',
    instructorId: c.instructorId,
    instructorName: c.instructorName,
    capacity: c.capacity,
    startDate: c.startDate ?? '',
    endDate: c.endDate ?? '',
    status: mapStatus(c.status),
    coverTheme: c.coverTheme,
    coverImageUrl: resolveFileUrl(c.coverUrl),
    latePenaltyPct: c.latePenaltyPct ?? 10,
    enrolledCount: c.enrolledCount ?? 0,
    moduleCount: c.moduleCount ?? 0,
    materialCount: c.materialCount ?? 0,
    assessmentCount: c.assessmentCount,
    pendingCount: c.pendingCount,
    avgProgress: c.avgProgress,
    updatedAt: c.updatedAt,
  };
}

function toMaterial(m: CourseMaterial): CourseMaterial {
  return {
    ...m,
    fileUrl: resolveFileUrl(m.fileUrl),
    url: m.url && m.url.startsWith('/uploads/') ? resolveFileUrl(m.url) : m.url,
  };
}

@Injectable()
export class HttpInstructorApi extends InstructorApi {
  private http = inject(HttpClient);

  getDashboard(): Observable<InstructorDashboardData> {
    return this.http
      .get<Omit<InstructorDashboardData, 'courses'> & { courses: ApiInstructorCourse[] }>(API.dashboard())
      .pipe(map((res) => ({ ...res, courses: res.courses.map(toCourse) })));
  }

  listCourses(query: InstructorCourseQuery): Observable<InstructorCourseList> {
    const params = toParams({
      ...query,
      status: query.status === 'published' ? 'active' : query.status,
    });
    return this.http
      .get<Omit<InstructorCourseList, 'items'> & { items: ApiInstructorCourse[] }>(API.courses(), { params })
      .pipe(map((res) => ({ ...res, items: res.items.map(toCourse) })));
  }

  getCourse(id: string): Observable<InstructorCourse> {
    return this.http.get<ApiInstructorCourse>(API.course(id)).pipe(map(toCourse));
  }

  createCourse(payload: InstructorCoursePayload): Observable<InstructorCourse> {
    return this.http.post<ApiInstructorCourse>(API.createCourse(), { title: payload.title }).pipe(
      switchMap((created) => this.updateCourse(created.id, payload)),
    );
  }

  updateCourse(id: string, payload: InstructorCoursePayload): Observable<InstructorCourse> {
    const { coverImage, ...rest } = payload;
    const upload$: Observable<string | undefined> = coverImage
      ? this.uploadFile(coverImage).pipe(map((u) => u.fileId))
      : of(undefined);
    return upload$.pipe(
      switchMap((coverFileId) => {
        const body = coverFileId ? { ...rest, coverFileId } : rest;
        return this.http.patch<ApiInstructorCourse>(API.course(id), body);
      }),
      map(toCourse),
    );
  }

  publishCourse(id: string): Observable<InstructorCourse> {
    return this.http.post<ApiInstructorCourse>(API.publishCourse(id), {}).pipe(map(toCourse));
  }

  unpublishCourse(id: string, confirm = false): Observable<InstructorCourse> {
    return this.http.post<ApiInstructorCourse>(API.unpublishCourse(id), { confirm }).pipe(map(toCourse));
  }

  duplicateCourse(id: string): Observable<InstructorCourse> {
    return this.http.post<ApiInstructorCourse>(API.duplicateCourse(id), {}).pipe(map(toCourse));
  }

  getCourseModules(courseId: string): Observable<CourseModulesResponse> {
    return this.http.get<CourseModulesResponse>(API.courseModules(courseId)).pipe(
      map((res) => ({
        ...res,
        modules: res.modules.map((mod) => ({
          ...mod,
          materials: mod.materials.map(toMaterial),
        })),
      })),
    );
  }

  createModule(courseId: string, title: string): Observable<CourseModule> {
    return this.http.post<CourseModule>(API.courseModules(courseId), { title });
  }

  updateModule(moduleId: string, title: string): Observable<CourseModule> {
    return this.http.patch<CourseModule>(API.module(moduleId), { title });
  }

  deleteModule(moduleId: string): Observable<void> {
    return this.http.delete(API.module(moduleId)).pipe(map(() => undefined));
  }

  reorderModules(courseId: string, moduleIds: string[]): Observable<void> {
    return this.http.patch(API.reorderModules(), { courseId, moduleIds }).pipe(map(() => undefined));
  }

  createMaterial(moduleId: string, payload: MaterialPayload): Observable<CourseMaterial> {
    return this.materialBody(payload).pipe(
      switchMap((body) => this.http.post<CourseMaterial>(API.moduleMaterials(moduleId), body)),
      map(toMaterial),
    );
  }

  updateMaterial(materialId: string, payload: Partial<MaterialPayload>): Observable<CourseMaterial> {
    return this.materialBody(payload).pipe(
      switchMap((body) => this.http.patch<CourseMaterial>(API.material(materialId), body)),
      map(toMaterial),
    );
  }

  deleteMaterial(materialId: string): Observable<void> {
    return this.http.delete(API.material(materialId)).pipe(map(() => undefined));
  }

  reorderMaterials(moduleId: string, materialIds: string[]): Observable<void> {
    return this.http.patch(API.reorderMaterials(), { moduleId, materialIds }).pipe(map(() => undefined));
  }

  uploadFile(file: File): Observable<UploadedFile> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<UploadedFile>(API.uploads(), form);
  }

  createAssessment(courseId: string, payload: AssessmentPayload): Observable<AssessmentDetail> {
    return this.http.post<AssessmentDetail>(API.courseAssessments(courseId), payload);
  }

  getAssessment(id: string): Observable<AssessmentDetail> {
    return this.http.get<AssessmentDetail>(API.assessment(id));
  }

  updateAssessment(id: string, payload: Partial<AssessmentPayload>): Observable<AssessmentDetail> {
    return this.http.put<AssessmentDetail>(API.assessment(id), payload);
  }

  deleteAssessment(id: string): Observable<void> {
    return this.http.delete(API.assessment(id)).pipe(map(() => undefined));
  }

  publishAssessment(id: string): Observable<AssessmentDetail> {
    return this.http.post<AssessmentDetail>(API.publishAssessment(id), {});
  }

  addQuestion(assessmentId: string, payload: QuestionPayload): Observable<QuizQuestion> {
    return this.http.post<QuizQuestion>(API.assessmentQuestions(assessmentId), payload);
  }

  updateQuestion(questionId: string, payload: Partial<QuestionPayload>): Observable<QuizQuestion> {
    return this.http.patch<QuizQuestion>(API.question(questionId), payload);
  }

  deleteQuestion(questionId: string): Observable<void> {
    return this.http.delete(API.question(questionId)).pipe(map(() => undefined));
  }

  listSubmissions(query: SubmissionQueueQuery): Observable<SubmissionQueueResponse> {
    let params = new HttpParams();
    if (query.status) params = params.set('status', query.status);
    if (query.courseId) params = params.set('courseId', query.courseId);
    if (query.assessmentId) params = params.set('assessmentId', query.assessmentId);
    if (query.q) params = params.set('q', query.q);
    if (query.page) params = params.set('page', String(query.page));
    if (query.limit) params = params.set('limit', String(query.limit));
    return this.http.get<SubmissionQueueResponse>(API.submissions(), { params });
  }

  getSubmission(id: string, context?: { courseId?: string; assessmentId?: string }): Observable<SubmissionDetail> {
    const params = toParams(context ?? {});
    return this.http.get<SubmissionDetail>(API.submission(id), { params }).pipe(
      map((res) => ({
        ...res,
        files: res.files?.map((f) => ({ ...f, url: resolveFileUrl(f.url) ?? f.url })),
      })),
    );
  }

  gradeSubmission(
    id: string,
    payload: GradeSubmissionPayload,
    context?: { courseId?: string; assessmentId?: string },
  ): Observable<GradeSaveResult> {
    const params = toParams(context ?? {});
    return this.http.put<GradeSaveResult>(API.gradeSubmission(id), payload, { params });
  }

  releaseGrades(submissionIds: string[]): Observable<{ released: number; skippedNotGraded: number }> {
    return this.http.post<{ released: number; skippedNotGraded: number }>(API.releaseGrades(), { submissionIds });
  }

  downloadSubmissionsZip(ids: string[]): Observable<Blob> {
    return this.http.get(API.downloadSubmissions(), {
      params: new HttpParams().set('ids', ids.join(',')),
      responseType: 'blob',
    });
  }

  getCourseProgress(courseId: string, query: CourseProgressQuery): Observable<CourseProgressResponse> {
    return this.http.get<CourseProgressResponse>(API.courseProgress(courseId), { params: toParams(query) });
  }

  exportCourseProgressCsv(courseId: string, query: CourseProgressQuery): Observable<Blob> {
    const params = toParams({ ...query, format: 'csv' });
    return this.http.get(API.courseProgress(courseId), { params, responseType: 'blob' });
  }

  getStudentDetail(courseId: string, studentId: string): Observable<StudentProgressDetail> {
    return this.http.get<StudentProgressDetail>(API.studentDetail(courseId, studentId));
  }

  private materialBody({ file, ...payload }: Partial<MaterialPayload>): Observable<object> {
    if (!file) return of(payload);
    return this.uploadFile(file).pipe(map((up) => ({ ...payload, fileId: up.fileId })));
  }
}
