import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, delay, of, switchMap, throwError, timer } from 'rxjs';
import { AdminApi } from '../admin-api';
import { CURRENT_ADMIN_ID, MockDb, createMockDb, recountUserCourses } from './mock-db';
import {
  ActivityItem,
  ActivityType,
  AdminUser,
  AttentionCourse,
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
} from '../../models/admin.models';

const LATENCY = 350;
const DAY = 24 * 60 * 60 * 1000;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function paginate<T>(items: T[], page = 1, limit = 10): Paginated<T> {
  const start = (page - 1) * limit;
  return { items: items.slice(start, start + limit), total: items.length, page, limit };
}

function matches(q: string | undefined, ...fields: (string | null | undefined)[]): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(needle));
}

/**
 * In-memory implementation of AdminApi used while the backend is not ready.
 * It enforces the same rules described in the Figma dev specs so the UI's
 * error states can be exercised.
 */
@Injectable()
export class MockAdminApi extends AdminApi {
  private db: MockDb = createMockDb();
  private seq = 1;

  // -------------------------------------------------------------------------
  // helpers
  // -------------------------------------------------------------------------
  private ok<T>(value: T): Observable<T> {
    return of(clone(value)).pipe(delay(LATENCY));
  }

  private fail(status: number, message: string, field?: string): Observable<never> {
    return timer(LATENCY).pipe(
      switchMap(() => throwError(() => new HttpErrorResponse({ status, statusText: 'Mock error', error: { message, field } }))),
    );
  }

  private findUser(id: string) {
    return this.db.users.find((u) => u.id === id);
  }

  private findCourse(id: string) {
    return this.db.courses.find((c) => c.id === id);
  }

  private me() {
    return this.findUser(CURRENT_ADMIN_ID)!;
  }

  private log(type: ActivityType, message: string) {
    const entry: ActivityItem = { id: `act-${Date.now()}-${this.seq++}`, type, actorName: this.me().name, message, createdAt: new Date().toISOString() };
    this.db.activity.unshift(entry);
  }

  private nextId(prefix: string) {
    return `${prefix}-${Date.now().toString(36)}${this.seq++}`;
  }

  // -------------------------------------------------------------------------
  // AD1 · Dashboard
  // -------------------------------------------------------------------------
  getDashboard(): Observable<DashboardData> {
    const { users, courses, enrollments, activity } = this.db;
    const visible = users.filter((u) => u.status !== 'rejected');
    const monthAgo = Date.now() - 30 * DAY;
    const pending = visible.filter((u) => u.status === 'pending').sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));

    const attention: AttentionCourse[] = [];
    for (const c of courses) {
      if (c.status === 'archived') continue;
      if (!c.instructor) attention.push({ id: c.id, title: c.title, detail: 'No instructor assigned', reason: 'needs_instructor' });
      else if (c.status === 'draft') attention.push({ id: c.id, title: c.title, detail: 'Draft · no materials published', reason: 'draft' });
      else if (c.enrolledCount / c.capacity >= 0.95) attention.push({ id: c.id, title: c.title, detail: `${c.enrolledCount} / ${c.capacity} seats used`, reason: 'almost_full' });
    }

    return this.ok<DashboardData>({
      stats: {
        totalUsers: visible.length,
        totalUsersDelta: visible.filter((u) => Date.parse(u.joinedAt) > monthAgo).length,
        pendingApprovals: pending.length,
        activeCourses: courses.filter((c) => c.status === 'published').length,
        enrollments: enrollments.length,
        enrollmentsDelta: enrollments.filter((e) => Date.parse(e.enrolledAt) > monthAgo).length,
      },
      pendingUsers: pending.slice(0, 4),
      usersByRole: {
        students: visible.filter((u) => u.role === 'student').length,
        instructors: visible.filter((u) => u.role === 'instructor').length,
        admins: visible.filter((u) => u.role === 'admin').length,
      },
      recentActivity: activity.slice(0, 4),
      coursesNeedingAttention: attention.slice(0, 3),
    });
  }

  // -------------------------------------------------------------------------
  // AD2 · Users
  // -------------------------------------------------------------------------
  listUsers(query: UserQuery): Observable<UserListResponse> {
    const all = this.db.users.filter((u) => (query.status === 'rejected' ? true : u.status !== 'rejected'));
    const joinedDays = { '7d': 7, '30d': 30, '365d': 365 } as const;
    const enrolledIds = query.notEnrolledIn
      ? new Set(this.db.enrollments.filter((e) => e.courseId === query.notEnrolledIn).map((e) => e.studentId))
      : null;

    const filtered = all
      .filter((u) => !query.role || u.role === query.role)
      .filter((u) => !query.status || u.status === query.status)
      .filter((u) => matches(query.q, u.name, u.email, u.id))
      .filter((u) => !query.joined || query.joined === 'any' || Date.parse(u.joinedAt) > Date.now() - joinedDays[query.joined] * DAY)
      .filter((u) => !query.year || u.year === Number(query.year))
      .filter((u) => !query.program || u.program === query.program)
      .filter((u) => !enrolledIds || !enrolledIds.has(u.id))
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (b.status === 'pending' && a.status !== 'pending') return 1;
        return a.name.localeCompare(b.name);
      });

    const visible = this.db.users.filter((u) => u.status !== 'rejected');
    return this.ok<UserListResponse>({
      ...paginate(filtered, query.page, query.limit),
      counts: {
        all: visible.length,
        student: visible.filter((u) => u.role === 'student').length,
        instructor: visible.filter((u) => u.role === 'instructor').length,
        admin: visible.filter((u) => u.role === 'admin').length,
        pending: visible.filter((u) => u.status === 'pending').length,
        deactivated: visible.filter((u) => u.status === 'deactivated').length,
      },
    });
  }

  getUser(id: string): Observable<UserDetail> {
    const user = this.findUser(id);
    if (!user) return this.fail(404, 'User not found.');
    const enrollments = this.db.enrollments
      .filter((e) => e.studentId === id)
      .map((e) => {
        const c = this.findCourse(e.courseId)!;
        return { courseId: c.id, code: c.code, title: c.title, enrolledAt: e.enrolledAt };
      });
    const teaching = this.db.courses
      .filter((c) => c.instructor?.id === id)
      .map((c) => ({ courseId: c.id, code: c.code, title: c.title, enrolledAt: c.updatedAt }));
    const firstName = user.name.replace(/^(Dr|Eng|Ms)\.\s*/, '').split(' ')[0];
    const activity = this.db.activity.filter((a) => a.message.includes(firstName)).slice(0, 5);
    return this.ok<UserDetail>({ ...user, enrollments: user.role === 'instructor' ? teaching : enrollments, activity });
  }

  createUser(payload: CreateUserPayload): Observable<AdminUser> {
    const email = payload.email.trim().toLowerCase();
    if (this.db.users.some((u) => u.email.toLowerCase() === email)) {
      return this.fail(409, 'An account with this email already exists.', 'email');
    }
    const user: AdminUser = {
      id: this.nextId(payload.role === 'student' ? 's' : payload.role === 'instructor' ? 'i' : 'a'),
      name: payload.name.trim(), email, role: payload.role,
      status: 'active', // admin-created accounts are active immediately (spec AD2)
      coursesCount: payload.role === 'admin' ? null : 0,
      joinedAt: new Date().toISOString(), lastActiveAt: null,
      year: payload.role === 'student' ? 1 : null, program: null,
    };
    this.db.users.push(user);
    return this.ok(user);
  }

  updateUser(id: string, payload: UpdateUserPayload): Observable<AdminUser> {
    const user = this.findUser(id);
    if (!user) return this.fail(404, 'User not found.');
    if (payload.email) {
      const email = payload.email.trim().toLowerCase();
      if (this.db.users.some((u) => u.id !== id && u.email.toLowerCase() === email)) {
        return this.fail(409, 'An account with this email already exists.', 'email');
      }
      user.email = email;
    }
    if (payload.role && payload.role !== user.role) {
      if (id === CURRENT_ADMIN_ID) return this.fail(403, "You can't change your own role.", 'role');
      if (user.role === 'admin' && this.activeAdminCount() <= 1) return this.fail(409, 'The last active admin cannot be removed.', 'role');
      user.role = payload.role;
    }
    if (payload.name) user.name = payload.name.trim();
    recountUserCourses(this.db);
    return this.ok(user);
  }

  private activeAdminCount() {
    return this.db.users.filter((u) => u.role === 'admin' && u.status === 'active').length;
  }

  setUserStatus(id: string, status: UserStatus, reason?: string): Observable<AdminUser> {
    const user = this.findUser(id);
    if (!user) return this.fail(404, 'User not found.');
    if (status === 'deactivated') {
      if (id === CURRENT_ADMIN_ID) return this.fail(403, "You can't deactivate your own account.");
      if (user.role === 'admin' && this.activeAdminCount() <= 1) return this.fail(409, 'The last active admin cannot be deactivated.');
    }
    const prev = user.status;
    user.status = status;
    const verbs: Partial<Record<UserStatus, [ActivityType, string]>> = {
      active: prev === 'pending' ? ['user_approved', 'approved'] : ['user_reactivated', 'reactivated'],
      rejected: ['user_rejected', 'rejected'],
      deactivated: ['user_deactivated', 'deactivated'],
    };
    const verb = verbs[status];
    if (verb) this.log(verb[0], `${user.name}'s account was ${verb[1]} by ${this.me().name}${reason ? ` — "${reason}"` : ''}`);
    recountUserCourses(this.db);
    return this.ok(user);
  }

  resetPassword(id: string): Observable<void> {
    if (!this.findUser(id)) return this.fail(404, 'User not found.');
    return this.ok(undefined);
  }

  // -------------------------------------------------------------------------
  // AD3 · Delete user
  // -------------------------------------------------------------------------
  deleteUser(id: string): Observable<void> {
    const user = this.findUser(id);
    if (!user) return this.fail(404, 'User not found.');
    if (id === CURRENT_ADMIN_ID) return this.fail(403, "You can't delete your own account.");
    if (user.role === 'admin' && this.activeAdminCount() <= 1) return this.fail(409, 'The last active admin cannot be deleted.');
    this.db.users = this.db.users.filter((u) => u.id !== id);
    this.db.enrollments = this.db.enrollments.filter((e) => e.studentId !== id);
    for (const c of this.db.courses) if (c.instructor?.id === id) c.instructor = null;
    this.log('user_deleted', `${user.name}'s account was deleted by ${this.me().name}`);
    recountUserCourses(this.db);
    return this.ok(undefined);
  }

  // -------------------------------------------------------------------------
  // AD4 / AD5 · Courses
  // -------------------------------------------------------------------------
  listCourses(query: CourseQuery): Observable<CourseListResponse> {
    const all = this.db.courses;
    const filtered = all
      .filter((c) => !query.status || c.status === query.status)
      .filter((c) => matches(query.q, c.title, c.code, c.instructor?.name))
      .filter((c) => !query.category || c.category === query.category)
      .filter((c) => !query.instructorId || c.instructor?.id === query.instructorId);
    return this.ok<CourseListResponse>({
      ...paginate(filtered, query.page, query.limit),
      counts: {
        all: all.length,
        published: all.filter((c) => c.status === 'published').length,
        draft: all.filter((c) => c.status === 'draft').length,
        archived: all.filter((c) => c.status === 'archived').length,
      },
    });
  }

  getCourse(id: string): Observable<Course> {
    const course = this.findCourse(id);
    return course ? this.ok(course) : this.fail(404, 'Course not found.');
  }

  private validateCourse(payload: CoursePayload, id?: string): Observable<never> | null {
    const code = payload.code.trim().toUpperCase();
    if (this.db.courses.some((c) => c.id !== id && c.code.toUpperCase() === code)) {
      return this.fail(409, `Course code ${code} is already used.`, 'code');
    }
    if (payload.status === 'published' && !payload.instructorId) {
      return this.fail(422, 'Assign an instructor before publishing.', 'instructorId');
    }
    const existing = id ? this.findCourse(id) : undefined;
    if (existing && payload.capacity < existing.enrolledCount) {
      return this.fail(422, `Capacity can't be lower than the ${existing.enrolledCount} enrolled students.`, 'capacity');
    }
    if (existing && payload.status === 'archived' && existing.status !== 'archived' && existing.hasOpenAssessment) {
      return this.fail(409, "This course has an open assessment, so it can't be archived yet.", 'status');
    }
    return null;
  }

  private applyPayload(course: Course, payload: CoursePayload) {
    const instructor = payload.instructorId ? this.findUser(payload.instructorId) : undefined;
    course.title = payload.title.trim();
    course.code = payload.code.trim().toUpperCase();
    course.category = payload.category;
    course.instructor = instructor ? { id: instructor.id, name: instructor.name } : null;
    course.description = payload.description.trim();
    course.startDate = payload.startDate;
    course.endDate = payload.endDate;
    course.capacity = Number(payload.capacity);
    course.status = payload.status;
    if (payload.coverImage) course.coverImageUrl = URL.createObjectURL(payload.coverImage);
    course.updatedAt = new Date().toISOString();
    course.updatedBy = this.me().name;
  }

  createCourse(payload: CoursePayload): Observable<Course> {
    const error = this.validateCourse(payload);
    if (error) return error;
    const course: Course = {
      id: this.nextId('c'), title: '', code: '', category: '', instructor: null, description: '',
      startDate: '', endDate: '', capacity: 0, enrolledCount: 0, status: 'draft', coverImageUrl: null,
      hasOpenAssessment: false, updatedAt: '', updatedBy: null,
    };
    this.applyPayload(course, payload);
    this.db.courses.unshift(course);
    this.log('course_created', `${this.me().name} created the course "${course.title}"`);
    recountUserCourses(this.db);
    return this.ok(course);
  }

  updateCourse(id: string, payload: CoursePayload): Observable<Course> {
    const course = this.findCourse(id);
    if (!course) return this.fail(404, 'Course not found.');
    const error = this.validateCourse(payload, id);
    if (error) return error;
    this.applyPayload(course, payload);
    this.log('course_updated', `${this.me().name} updated the course "${course.title}"`);
    recountUserCourses(this.db);
    return this.ok(course);
  }

  archiveCourse(id: string): Observable<Course> {
    const course = this.findCourse(id);
    if (!course) return this.fail(404, 'Course not found.');
    if (course.hasOpenAssessment) return this.fail(409, "This course has an open assessment, so it can't be archived yet.");
    course.status = 'archived';
    this.log('course_archived', `Course "${course.title}" was archived`);
    recountUserCourses(this.db);
    return this.ok(course);
  }

  restoreCourse(id: string): Observable<Course> {
    const course = this.findCourse(id);
    if (!course) return this.fail(404, 'Course not found.');
    course.status = course.instructor ? 'published' : 'draft';
    recountUserCourses(this.db);
    return this.ok(course);
  }

  duplicateCourse(id: string): Observable<Course> {
    const source = this.findCourse(id);
    if (!source) return this.fail(404, 'Course not found.');
    let code = `${source.code}-COPY`;
    for (let i = 2; this.db.courses.some((c) => c.code === code); i++) code = `${source.code}-COPY${i}`;
    const copy: Course = {
      ...clone(source), id: this.nextId('c'), title: `${source.title} (copy)`, code, status: 'draft',
      enrolledCount: 0, hasOpenAssessment: false, updatedAt: new Date().toISOString(), updatedBy: this.me().name,
    };
    const index = this.db.courses.indexOf(source);
    this.db.courses.splice(index + 1, 0, copy);
    return this.ok(copy);
  }

  deleteCourse(id: string): Observable<void> {
    const course = this.findCourse(id);
    if (!course) return this.fail(404, 'Course not found.');
    if (course.enrolledCount > 0) return this.fail(409, 'Only courses without enrollments can be deleted. Archive it instead.');
    this.db.courses = this.db.courses.filter((c) => c.id !== id);
    recountUserCourses(this.db);
    return this.ok(undefined);
  }

  // -------------------------------------------------------------------------
  // AD6 · Enrollments
  // -------------------------------------------------------------------------
  listEnrollments(courseId: string, query: EnrollmentQuery): Observable<Paginated<Enrollment>> {
    if (!this.findCourse(courseId)) return this.fail(404, 'Course not found.');
    const rows: Enrollment[] = this.db.enrollments
      .filter((e) => e.courseId === courseId)
      .map((e) => {
        const u = this.findUser(e.studentId)!;
        return { studentId: u.id, name: u.name, email: u.email, enrolledAt: e.enrolledAt };
      })
      .filter((e) => matches(query.q, e.name, e.email, e.studentId))
      .sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt));
    return this.ok(paginate(rows, query.page, query.limit));
  }

  enrollStudents(courseId: string, studentIds: string[]): Observable<EnrollResult> {
    const course = this.findCourse(courseId);
    if (!course) return this.fail(404, 'Course not found.');
    if (course.status === 'archived') return this.fail(409, "Archived courses can't receive new enrollments.");
    const already = new Set(this.db.enrollments.filter((e) => e.courseId === courseId).map((e) => e.studentId));
    const toAdd = [...new Set(studentIds)].filter((id) => !already.has(id));
    const invalid = toAdd.filter((id) => {
      const u = this.findUser(id);
      return !u || u.role !== 'student' || u.status !== 'active';
    });
    if (invalid.length) return this.fail(422, 'Only active students can be enrolled.');
    const seatsLeft = course.capacity - course.enrolledCount;
    if (toAdd.length > seatsLeft) return this.fail(409, `Only ${seatsLeft} seats left in ${course.code}.`);
    const now = new Date().toISOString();
    for (const studentId of toAdd) this.db.enrollments.push({ courseId, studentId, enrolledAt: now });
    this.log('enrolled', `You enrolled ${toAdd.length} student${toAdd.length === 1 ? '' : 's'} in ${course.code} · ${course.title}`);
    recountUserCourses(this.db);
    return this.ok({ enrolled: toAdd.length, course });
  }

  removeEnrollment(courseId: string, studentId: string): Observable<void> {
    const course = this.findCourse(courseId);
    if (!course) return this.fail(404, 'Course not found.');
    this.db.enrollments = this.db.enrollments.filter((e) => !(e.courseId === courseId && e.studentId === studentId));
    const user = this.findUser(studentId);
    this.log('unenrolled', `${user?.name ?? 'A student'} was removed from ${course.code}`);
    recountUserCourses(this.db);
    return this.ok(undefined);
  }

  previewImport(courseId: string, identifiers: string[]): Observable<ImportPreview> {
    if (!this.findCourse(courseId)) return this.fail(404, 'Course not found.');
    const enrolled = new Set(this.db.enrollments.filter((e) => e.courseId === courseId).map((e) => e.studentId));
    const result: ImportPreview = { matched: [], alreadyEnrolled: [], notFound: [] };
    const seen = new Set<string>();
    for (const raw of identifiers) {
      const key = raw.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const user = this.db.users.find((u) => u.role === 'student' && u.status === 'active' && (u.email.toLowerCase() === key || u.id.toLowerCase() === key));
      if (!user) result.notFound.push(raw.trim());
      else if (enrolled.has(user.id)) result.alreadyEnrolled.push(user);
      else result.matched.push(user);
    }
    return this.ok(result);
  }
}
