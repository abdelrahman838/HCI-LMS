import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AdminApi } from './admin-api';
import { ADMIN_ENDPOINTS as API } from './admin-endpoints';
import {
  ApiCourse,
  ApiCourseList,
  ApiDashboard,
  ApiEnrolledStudent,
  ApiImportPreview,
  ApiUser,
  ApiUserDetail,
  ApiUserList,
  toCourse,
  toDashboard,
  toEnrollment,
  toImportPreview,
  toUser,
  toUserDetail,
} from './admin-mappers';
import {
  AdminUser,
  Course,
  CourseListResponse,
  CoursePayload,
  CourseQuery,
  CreateUserPayload,
  DashboardData,
  EnrollResult,
  Enrollment,
  EnrollmentQuery,
  ImportPreview,
  Paginated,
  UpdateUserPayload,
  UserDetail,
  UserListResponse,
  UserQuery,
  UserStatus,
} from '../models/admin.models';

/** The server never returns more rows than this in one page. */
const MAX_PAGE = 100;

/** Builds query params, skipping empty values. */
function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === 'any') continue;
    params = params.set(key, String(value));
  }
  return params;
}

@Injectable()
export class HttpAdminApi extends AdminApi {
  private http = inject(HttpClient);

  // AD1
  getDashboard(): Observable<DashboardData> {
    return this.http.get<ApiDashboard>(API.dashboard()).pipe(map(toDashboard));
  }

  // AD2
  listUsers(query: UserQuery): Observable<UserListResponse> {
    return this.list<ApiUserList>(API.users(), query).pipe(map((res) => ({ ...res, items: res.items.map(toUser) })));
  }

  getUser(id: string): Observable<UserDetail> {
    return this.http.get<ApiUserDetail>(API.user(id)).pipe(map(toUserDetail));
  }

  createUser({ name, email, role }: CreateUserPayload): Observable<AdminUser> {
    return this.http.post<ApiUser>(API.users(), { fullName: name, email, role }).pipe(map(toUser));
  }

  updateUser(id: string, { name, ...rest }: UpdateUserPayload): Observable<AdminUser> {
    const body = name === undefined ? rest : { ...rest, fullName: name };
    return this.http.patch<{ user: ApiUser }>(API.user(id), body).pipe(map((res) => toUser(res.user)));
  }

  setUserStatus(id: string, status: UserStatus, reason?: string): Observable<AdminUser> {
    const body = reason ? { status, rejectionReason: reason } : { status };
    return this.http.patch<{ user: ApiUser }>(API.user(id), body).pipe(map((res) => toUser(res.user)));
  }

  resetPassword(id: string): Observable<void> {
    return this.http.post(API.resetPassword(id), {}).pipe(map(() => undefined));
  }

  // AD3
  deleteUser(id: string, confirmEmail: string): Observable<void> {
    return this.http.delete(API.user(id), { body: { confirmEmail } }).pipe(map(() => undefined));
  }

  // AD4 / AD5
  listCourses(query: CourseQuery): Observable<CourseListResponse> {
    return this.list<ApiCourseList>(API.courses(), query).pipe(map((res) => ({ ...res, items: res.items.map(toCourse) })));
  }

  getCourse(id: string): Observable<Course> {
    return this.http.get<ApiCourse>(API.course(id)).pipe(map(toCourse));
  }

  createCourse(payload: CoursePayload): Observable<Course> {
    return this.courseBody(payload).pipe(
      switchMap((body) => this.http.post<ApiCourse>(API.courses(), body)),
      map(toCourse),
    );
  }

  updateCourse(id: string, payload: CoursePayload): Observable<Course> {
    return this.courseBody(payload).pipe(
      switchMap((body) => this.http.put<{ course: ApiCourse }>(API.course(id), body)),
      map((res) => toCourse(res.course)),
    );
  }

  archiveCourse(id: string): Observable<Course> {
    return this.http.post<{ course: ApiCourse }>(API.archiveCourse(id), {}).pipe(map((res) => toCourse(res.course)));
  }

  restoreCourse(id: string, publish: boolean): Observable<Course> {
    return this.http
      .post<{ course: ApiCourse }>(API.restoreCourse(id), { status: publish ? 'published' : 'draft' })
      .pipe(map((res) => toCourse(res.course)));
  }

  duplicateCourse(id: string): Observable<Course> {
    return this.http.post<ApiCourse>(API.duplicateCourse(id), {}).pipe(map(toCourse));
  }

  deleteCourse(id: string): Observable<void> {
    return this.http.delete(API.course(id)).pipe(map(() => undefined));
  }

  // AD6
  listEnrollments(courseId: string, query: EnrollmentQuery): Observable<Paginated<Enrollment>> {
    // The server returns every enrolled student at once, so pages are cut here.
    const { q, page = 1, limit = MAX_PAGE } = query;
    return this.http.get<{ students: ApiEnrolledStudent[] }>(API.enrollments(courseId), { params: toParams({ q }) }).pipe(
      map(({ students }) => {
        const rows = students.map(toEnrollment).sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt));
        return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit };
      }),
    );
  }

  enrollStudents(courseId: string, studentIds: string[]): Observable<EnrollResult> {
    return this.http
      .post<{ enrolledCount: number }>(API.enrollments(courseId), { studentIds })
      .pipe(switchMap((res) => this.getCourse(courseId).pipe(map((course) => ({ enrolled: res.enrolledCount, course })))));
  }

  removeEnrollment(courseId: string, studentId: string): Observable<void> {
    return this.http.delete(API.enrollment(courseId, studentId)).pipe(map(() => undefined));
  }

  previewImport(courseId: string, identifiers: string[]): Observable<ImportPreview> {
    const csv = ['email', ...new Set(identifiers)].join('\n');
    return this.http.post<ApiImportPreview>(API.importPreview(courseId), { csv }).pipe(map(toImportPreview));
  }

  /** Fetches one page, or several in parallel when more rows than the server's page size are requested. */
  private list<T extends Paginated<unknown>>(url: string, query: { page?: number; limit?: number }): Observable<T> {
    const { limit = 10 } = query;
    const get = (page: number, size: number) => this.http.get<T>(url, { params: toParams({ ...query, page, limit: size }) });
    if (limit <= MAX_PAGE) return get(query.page ?? 1, limit);
    return get(1, MAX_PAGE).pipe(
      switchMap((first) => {
        const pages = Math.ceil(Math.min(first.total, limit) / MAX_PAGE);
        if (pages <= 1) return of(first);
        const rest = Array.from({ length: pages - 1 }, (_, i) => get(i + 2, MAX_PAGE));
        return forkJoin(rest).pipe(
          map((more) => ({ ...first, items: [first, ...more].flatMap((p) => p.items).slice(0, limit), limit })),
        );
      }),
    );
  }

  /** Uploads the cover first (when there is a new one), then returns the JSON body for the course. */
  private courseBody({ coverImage, ...payload }: CoursePayload): Observable<object> {
    if (!coverImage) return of(payload);
    const form = new FormData();
    form.append('file', coverImage);
    return this.http
      .post<{ fileId: string }>(`${environment.apiUrl}/uploads`, form)
      .pipe(map(({ fileId }) => ({ ...payload, coverFileId: fileId })));
  }
}
