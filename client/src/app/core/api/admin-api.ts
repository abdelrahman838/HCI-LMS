import { Observable } from 'rxjs';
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

/**
 * The contract every admin page talks to.
 *
 * Implemented by HttpAdminApi. Errors are HttpErrorResponses whose body is
 * `{ code, message }` — read them with `apiErrorMessage()` and `apiErrorField()`.
 */
export abstract class AdminApi {
  // AD1 · Dashboard
  abstract getDashboard(): Observable<DashboardData>;

  // AD2 · Users
  abstract listUsers(query: UserQuery): Observable<UserListResponse>;
  abstract getUser(id: string): Observable<UserDetail>;
  abstract createUser(payload: CreateUserPayload): Observable<AdminUser>;
  abstract updateUser(id: string, payload: UpdateUserPayload): Observable<AdminUser>;
  /** PATCH /users/:id { status, reason? } — approve, reject, deactivate, reactivate. */
  abstract setUserStatus(id: string, status: UserStatus, reason?: string): Observable<AdminUser>;
  abstract resetPassword(id: string): Observable<void>;

  // AD3 · Delete
  abstract deleteUser(id: string, confirmEmail: string): Observable<void>;

  // AD4 / AD5 · Courses
  abstract listCourses(query: CourseQuery): Observable<CourseListResponse>;
  abstract getCourse(id: string): Observable<Course>;
  abstract createCourse(payload: CoursePayload): Observable<Course>;
  abstract updateCourse(id: string, payload: CoursePayload): Observable<Course>;
  abstract archiveCourse(id: string): Observable<Course>;
  abstract restoreCourse(id: string, publish: boolean): Observable<Course>;
  abstract duplicateCourse(id: string): Observable<Course>;
  abstract deleteCourse(id: string): Observable<void>;

  // AD6 · Enrollments
  abstract listEnrollments(courseId: string, query: EnrollmentQuery): Observable<Paginated<Enrollment>>;
  abstract enrollStudents(courseId: string, studentIds: string[]): Observable<EnrollResult>;
  abstract removeEnrollment(courseId: string, studentId: string): Observable<void>;
  /** Match CSV identifiers (emails or student ids) against active students. */
  abstract previewImport(courseId: string, identifiers: string[]): Observable<ImportPreview>;
}
