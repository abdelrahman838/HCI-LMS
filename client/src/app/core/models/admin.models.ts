// Admin domain models. These mirror the payloads described in the Figma dev specs
// (AD1–AD6). When the backend lands, keep these in sync with its DTOs.

export type UserRole = 'student' | 'instructor' | 'admin';
export type UserStatus = 'pending' | 'active' | 'deactivated' | 'rejected';
export type CourseStatus = 'draft' | 'published' | 'archived';
export type JoinedRange = 'any' | '7d' | '30d' | '365d';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  /** Number of courses the user is enrolled in / teaches. null when not applicable. */
  coursesCount: number | null;
  joinedAt: string; // ISO date
  lastActiveAt: string | null; // ISO date
  /** Student-only academic info (used by the enrollment filters). */
  year?: number | null;
  program?: string | null;
}

export interface UserCounts {
  all: number;
  student: number;
  instructor: number;
  admin: number;
  pending: number;
  deactivated: number;
}

export interface UserQuery {
  role?: UserRole | '';
  status?: UserStatus | '';
  q?: string;
  joined?: JoinedRange;
  year?: number | null;
  program?: string;
  notEnrolledIn?: string;
  page?: number;
  limit?: number;
}

/** GET /api/admin/users → list + tab counts. */
export interface UserListResponse extends Paginated<AdminUser> {
  counts: UserCounts;
}

export interface UserEnrollmentSummary {
  courseId: string;
  code: string;
  title: string;
  enrolledAt: string;
}

export interface UserDetail extends AdminUser {
  enrollments: UserEnrollmentSummary[];
  activity: ActivityItem[];
}

export interface CreateUserPayload {
  name: string;
  email: string;
  role: UserRole;
}

export type UpdateUserPayload = Partial<CreateUserPayload>;

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export type ActivityType =
  | 'course_created'
  | 'course_updated'
  | 'course_archived'
  | 'enrolled'
  | 'unenrolled'
  | 'user_approved'
  | 'user_rejected'
  | 'user_deactivated'
  | 'user_reactivated'
  | 'user_deleted';

/** Audit log entry: who, action, target, timestamp. */
export interface ActivityItem {
  id: string;
  type: ActivityType;
  actorName: string;
  message: string;
  createdAt: string;
}

export type AttentionReason = 'draft' | 'almost_full' | 'needs_instructor';

export interface AttentionCourse {
  id: string;
  title: string;
  detail: string;
  reason: AttentionReason;
}

export interface DashboardStats {
  totalUsers: number;
  totalUsersDelta: number;
  pendingApprovals: number;
  activeCourses: number;
  enrollments: number;
  enrollmentsDelta: number;
}

export interface DashboardData {
  stats: DashboardStats;
  pendingUsers: AdminUser[];
  usersByRole: { students: number; instructors: number; admins: number };
  recentActivity: ActivityItem[];
  coursesNeedingAttention: AttentionCourse[];
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
export interface CourseInstructor {
  id: string;
  name: string;
}

export interface Course {
  id: string;
  title: string;
  code: string;
  category: string;
  instructor: CourseInstructor | null;
  description: string;
  startDate: string; // yyyy-mm-dd
  endDate: string; // yyyy-mm-dd
  capacity: number;
  enrolledCount: number;
  status: CourseStatus;
  coverImageUrl: string | null;
  /** True while any assessment is open — archive is blocked. */
  hasOpenAssessment: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export interface CourseCounts {
  all: number;
  published: number;
  draft: number;
  archived: number;
}

export interface CourseQuery {
  status?: CourseStatus | '';
  q?: string;
  category?: string;
  instructorId?: string;
  page?: number;
  limit?: number;
}

export interface CourseListResponse extends Paginated<Course> {
  counts: CourseCounts;
}

export interface CoursePayload {
  title: string;
  code: string;
  category: string;
  instructorId: string | null;
  description: string;
  startDate: string;
  endDate: string;
  capacity: number;
  status: CourseStatus;
  /** Optional new cover image. When present the request is sent as multipart/form-data. */
  coverImage?: File | null;
}

// ---------------------------------------------------------------------------
// Enrollments
// ---------------------------------------------------------------------------
export interface Enrollment {
  studentId: string;
  name: string;
  email: string;
  enrolledAt: string;
}

export interface EnrollmentQuery {
  q?: string;
  page?: number;
  limit?: number;
}

export interface EnrollResult {
  enrolled: number;
  course: Course;
}

export interface ImportPreview {
  matched: AdminUser[];
  /** Matched students that are already enrolled (skipped on confirm). */
  alreadyEnrolled: AdminUser[];
  notFound: string[];
}

export const COURSE_CATEGORIES = [
  'Computer Science',
  'Design',
  'Web Development',
  'Mathematics',
  'Humanities',
  'Business',
  'Engineering',
] as const;

export const STUDENT_PROGRAMS = ['Computer Science', 'Information Systems', 'Software Engineering', 'Design'] as const;
