import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { AdminApi } from './admin-api';
import { ADMIN_ENDPOINTS as API } from './admin-endpoints';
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

/** Builds query params, skipping empty values. */
function toParams(query: object): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === 'any') continue;
    params = params.set(key, String(value));
  }
  return params;
}

/** Sends JSON normally, or multipart/form-data when a cover image file is attached. */
function coursePayloadBody(payload: CoursePayload): FormData | Omit<CoursePayload, 'coverImage'> {
  const { coverImage, ...rest } = payload;
  if (!coverImage) return rest;
  const form = new FormData();
  for (const [key, value] of Object.entries(rest)) {
    if (value !== null && value !== undefined) form.append(key, String(value));
  }
  form.append('coverImage', coverImage);
  return form;
}

@Injectable()
export class HttpAdminApi extends AdminApi {
  private http = inject(HttpClient);

  // AD1
  getDashboard(): Observable<DashboardData> {
    return this.http.get<DashboardData>(API.dashboard());
  }

  // AD2
  listUsers(query: UserQuery): Observable<UserListResponse> {
    return this.http.get<UserListResponse>(API.users(), { params: toParams(query) });
  }

  getUser(id: string): Observable<UserDetail> {
    return this.http.get<UserDetail>(API.user(id));
  }

  createUser(payload: CreateUserPayload): Observable<AdminUser> {
    return this.http.post<AdminUser>(API.users(), payload);
  }

  updateUser(id: string, payload: UpdateUserPayload): Observable<AdminUser> {
    return this.http.patch<AdminUser>(API.user(id), payload);
  }

  setUserStatus(id: string, status: UserStatus, reason?: string): Observable<AdminUser> {
    return this.http.patch<AdminUser>(API.user(id), reason ? { status, reason } : { status });
  }

  resetPassword(id: string): Observable<void> {
    return this.http.post<void>(API.resetPassword(id), {});
  }

  // AD3
  deleteUser(id: string): Observable<void> {
    return this.http.delete<void>(API.user(id));
  }

  // AD4 / AD5
  listCourses(query: CourseQuery): Observable<CourseListResponse> {
    return this.http.get<CourseListResponse>(API.courses(), { params: toParams(query) });
  }

  getCourse(id: string): Observable<Course> {
    return this.http.get<Course>(API.course(id));
  }

  createCourse(payload: CoursePayload): Observable<Course> {
    return this.http.post<Course>(API.courses(), coursePayloadBody(payload));
  }

  updateCourse(id: string, payload: CoursePayload): Observable<Course> {
    return this.http.put<Course>(API.course(id), coursePayloadBody(payload));
  }

  archiveCourse(id: string): Observable<Course> {
    return this.http.post<Course>(API.archiveCourse(id), {});
  }

  restoreCourse(id: string): Observable<Course> {
    return this.http.post<Course>(API.restoreCourse(id), {});
  }

  duplicateCourse(id: string): Observable<Course> {
    return this.http.post<Course>(API.duplicateCourse(id), {});
  }

  deleteCourse(id: string): Observable<void> {
    return this.http.delete<void>(API.course(id));
  }

  // AD6
  listEnrollments(courseId: string, query: EnrollmentQuery): Observable<Paginated<Enrollment>> {
    return this.http.get<Paginated<Enrollment>>(API.enrollments(courseId), { params: toParams(query) });
  }

  enrollStudents(courseId: string, studentIds: string[]): Observable<EnrollResult> {
    return this.http.post<EnrollResult>(API.enrollments(courseId), { studentIds });
  }

  removeEnrollment(courseId: string, studentId: string): Observable<void> {
    return this.http.delete<void>(API.enrollment(courseId, studentId));
  }

  previewImport(courseId: string, identifiers: string[]): Observable<ImportPreview> {
    return this.http
      .post<ImportPreview>(API.importPreview(courseId), { identifiers })
      .pipe(map((res) => ({ matched: res.matched ?? [], alreadyEnrolled: res.alreadyEnrolled ?? [], notFound: res.notFound ?? [] })));
  }
}
