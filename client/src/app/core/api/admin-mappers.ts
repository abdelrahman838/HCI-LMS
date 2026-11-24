import { environment } from '../../../environments/environment';
import {
  ActivityItem,
  ActivityType,
  AdminUser,
  AttentionCourse,
  AttentionReason,
  Course,
  CourseCounts,
  DashboardData,
  Enrollment,
  ImportPreview,
  Paginated,
  UserCounts,
  UserDetail,
  UserRole,
  UserStatus,
} from '../models/admin.models';

// Backend payloads and their conversion to the models used by the pages.

export interface ApiUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  lastActiveAt: string | null;
  enrollmentCount: number;
  courseCount: number;
}

export interface ApiActivity {
  id?: string;
  actorName?: string | null;
  action: string;
  targetLabel: string | null;
  details?: { count?: number };
  createdAt: string;
}

export interface ApiUserDetail extends ApiUser {
  enrollments: { courseId: string; code: string | null; title: string; enrolledAt: string }[];
  teaching: { courseId: string; code: string | null; title: string }[];
  activity: ApiActivity[];
}

export interface ApiCourse {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  category: string | null;
  instructorId: string | null;
  instructorName: string | null;
  capacity: number;
  startDate: string | null;
  endDate: string | null;
  status: 'draft' | 'active' | 'archived';
  coverUrl: string | null;
  updatedAt: string;
  enrolledCount: number;
  hasOpenAssessment?: boolean;
}

export type ApiUserList = Paginated<ApiUser> & { counts: UserCounts };
export type ApiCourseList = Paginated<ApiCourse> & { counts: CourseCounts; categories: string[] };

type ApiIssue = 'no_instructor' | 'near_capacity' | 'starts_soon_unpublished' | 'no_content';

export interface ApiDashboard {
  stats: {
    totalUsers: number;
    newUsers: number;
    pendingApprovals: number;
    activeCourses: number;
    totalEnrollments: number;
    newEnrollments: number;
  };
  pendingUsers: ApiUser[];
  usersByRole: Record<UserRole, number>;
  recentActivity: ApiActivity[];
  coursesNeedingAttention: (ApiCourse & { issue: ApiIssue })[];
}

export interface ApiEnrolledStudent {
  studentId: string;
  fullName: string;
  email: string;
  enrolledAt: string;
}

export interface ApiImportPreview {
  rows: {
    value: string;
    result: 'matched' | 'already_enrolled' | 'not_found' | 'not_eligible';
    user?: { id: string; email: string; fullName: string };
  }[];
}

export function toUser(u: ApiUser): AdminUser {
  const courses = u.role === 'student' ? u.enrollmentCount : u.courseCount;
  return {
    id: u.id,
    name: u.fullName,
    email: u.email,
    role: u.role,
    status: u.status,
    coursesCount: u.role === 'admin' || u.status === 'pending' ? null : courses,
    joinedAt: u.createdAt,
    lastActiveAt: u.lastActiveAt,
  };
}

export function toUserDetail(u: ApiUserDetail): UserDetail {
  const courses = u.role === 'instructor' ? u.teaching.map((c) => ({ ...c, enrolledAt: '' })) : u.enrollments;
  return {
    ...toUser(u),
    enrollments: courses.map((c) => ({ courseId: c.courseId, code: c.code ?? '', title: c.title, enrolledAt: c.enrolledAt })),
    activity: u.activity.map(toActivity),
  };
}

const ACTIVITY: Record<string, { type: ActivityType; text: (target: string, count: number) => string }> = {
  'user.created': { type: 'user_approved', text: (t) => `added the account of ${t}` },
  'user.updated': { type: 'other', text: (t) => `edited the account of ${t}` },
  'user.approved': { type: 'user_approved', text: (t) => `approved ${t}` },
  'user.reactivated': { type: 'user_reactivated', text: (t) => `reactivated ${t}` },
  'user.rejected': { type: 'user_rejected', text: (t) => `rejected ${t}` },
  'user.deactivated': { type: 'user_deactivated', text: (t) => `deactivated ${t}` },
  'user.deleted': { type: 'user_deleted', text: (t) => `deleted the account of ${t}` },
  'user.password_reset_sent': { type: 'other', text: (t) => `sent a password reset to ${t}` },
  'course.created': { type: 'course_created', text: (t) => `created the course ${t}` },
  'course.duplicated': { type: 'course_created', text: (t) => `duplicated the course ${t}` },
  'course.updated': { type: 'course_updated', text: (t) => `updated the course ${t}` },
  'course.published': { type: 'course_updated', text: (t) => `published the course ${t}` },
  'course.unpublished': { type: 'course_updated', text: (t) => `unpublished the course ${t}` },
  'course.restored': { type: 'course_updated', text: (t) => `restored the course ${t}` },
  'course.archived': { type: 'course_archived', text: (t) => `archived the course ${t}` },
  'course.deleted': { type: 'course_archived', text: (t) => `deleted the course ${t}` },
  'enrollment.created': { type: 'enrolled', text: (t, n) => `enrolled ${n} ${n === 1 ? 'student' : 'students'} in ${t}` },
  'enrollment.removed': { type: 'unenrolled', text: (t) => `removed a student from ${t}` },
  'assessment.published': { type: 'course_updated', text: (t) => `published ${t}` },
  'submission.graded': { type: 'other', text: (t) => `graded ${t}` },
};

export function toActivity(a: ApiActivity, index: number): ActivityItem {
  const known = ACTIVITY[a.action];
  const target = a.targetLabel ?? '';
  const actor = a.actorName ?? '';
  const what = known ? known.text(target, a.details?.count ?? 1) : `${a.action.replace(/[._]/g, ' ')} ${target}`;
  const message = `${actor} ${what}`.trim();
  return {
    id: a.id ?? `${a.createdAt}-${index}`,
    type: known?.type ?? 'other',
    actorName: actor,
    message: message.charAt(0).toUpperCase() + message.slice(1),
    createdAt: a.createdAt,
  };
}

/** Uploaded files are served by the API host, outside /api. */
function fileUrl(path: string | null): string | null {
  return path ? new URL(path, new URL(environment.apiUrl, location.origin)).href : null;
}

export function toCourse(c: ApiCourse): Course {
  return {
    id: c.id,
    title: c.title,
    code: c.code ?? '',
    category: c.category ?? '',
    instructor: c.instructorId ? { id: c.instructorId, name: c.instructorName ?? '' } : null,
    description: c.description ?? '',
    startDate: c.startDate ?? '',
    endDate: c.endDate ?? '',
    capacity: c.capacity,
    enrolledCount: c.enrolledCount,
    status: c.status === 'active' ? 'published' : c.status,
    coverImageUrl: fileUrl(c.coverUrl),
    hasOpenAssessment: c.hasOpenAssessment ?? false,
    updatedAt: c.updatedAt,
    updatedBy: null,
  };
}

const ISSUE: Record<ApiIssue, { reason: AttentionReason; detail: (c: ApiCourse) => string }> = {
  no_instructor: { reason: 'needs_instructor', detail: () => 'No instructor assigned' },
  near_capacity: { reason: 'almost_full', detail: (c) => `${c.enrolledCount} / ${c.capacity} seats used` },
  starts_soon_unpublished: { reason: 'draft', detail: () => 'Not published and starting soon' },
  no_content: { reason: 'no_content', detail: () => 'Published without any materials' },
};

export function toDashboard(d: ApiDashboard): DashboardData {
  return {
    stats: {
      totalUsers: d.stats.totalUsers,
      totalUsersDelta: d.stats.newUsers,
      pendingApprovals: d.stats.pendingApprovals,
      activeCourses: d.stats.activeCourses,
      enrollments: d.stats.totalEnrollments,
      enrollmentsDelta: d.stats.newEnrollments,
    },
    pendingUsers: d.pendingUsers.map(toUser),
    usersByRole: { students: d.usersByRole.student, instructors: d.usersByRole.instructor, admins: d.usersByRole.admin },
    recentActivity: d.recentActivity.map(toActivity),
    coursesNeedingAttention: d.coursesNeedingAttention.map(
      (c): AttentionCourse => ({ id: c.id, title: c.title, detail: ISSUE[c.issue].detail(c), reason: ISSUE[c.issue].reason }),
    ),
  };
}

export function toEnrollment(s: ApiEnrolledStudent): Enrollment {
  return { studentId: s.studentId, name: s.fullName, email: s.email, enrolledAt: s.enrolledAt };
}

export function toImportPreview(res: ApiImportPreview): ImportPreview {
  const people = (result: string) => {
    const unique = new Map<string, ImportPreview['matched'][number]>();
    for (const row of res.rows) {
      if (row.result === result && row.user) unique.set(row.user.id, { id: row.user.id, name: row.user.fullName, email: row.user.email });
    }
    return [...unique.values()];
  };
  return {
    matched: people('matched'),
    alreadyEnrolled: people('already_enrolled'),
    notFound: res.rows.filter((r) => r.result === 'not_found' || r.result === 'not_eligible').map((r) => r.value),
  };
}
