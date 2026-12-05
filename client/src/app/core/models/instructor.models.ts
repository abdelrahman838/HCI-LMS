import { CourseStatus, Paginated } from './admin.models';

export type MaterialType = 'video' | 'reading' | 'file' | 'link';
export type AssessmentType = 'assignment' | 'quiz';
export type QuestionType = 'mcq' | 'true_false' | 'short_answer';
export type EngagementStatus = 'on_track' | 'watch' | 'at_risk' | 'inactive';
export type SubmissionQueueStatus = 'needs_grading' | 'graded';

export interface UploadedFile {
  fileId: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  url: string;
  createdAt?: string;
}

export interface InstructorCourse {
  id: string;
  code: string;
  title: string;
  description: string;
  category: string;
  syllabus: string;
  schedule: string;
  instructorId: string | null;
  instructorName: string | null;
  capacity: number;
  startDate: string;
  endDate: string;
  status: CourseStatus;
  coverTheme: string | null;
  coverImageUrl: string | null;
  latePenaltyPct: number;
  enrolledCount: number;
  moduleCount: number;
  materialCount: number;
  assessmentCount?: number;
  pendingCount?: number;
  avgProgress?: number;
  updatedAt: string;
}

export interface InstructorCourseCounts {
  all: number;
  draft: number;
  published: number;
  archived: number;
}

export interface InstructorCourseList extends Paginated<InstructorCourse> {
  counts: InstructorCourseCounts;
}

export interface InstructorCourseQuery {
  status?: CourseStatus | '';
  q?: string;
  page?: number;
  limit?: number;
}

export interface InstructorCoursePayload {
  title: string;
  code: string;
  category: string;
  description: string;
  syllabus?: string;
  schedule?: string;
  startDate: string;
  endDate: string;
  latePenaltyPct: number;
  coverImage?: File | null;
}

export interface CourseMaterial {
  id: string;
  courseId: string;
  moduleId: string | null;
  type: MaterialType;
  title: string;
  body: string | null;
  url: string | null;
  fileUrl: string | null;
  fileType: string | null;
  fileSizeBytes: number | null;
  durationMin: number;
  orderIndex: number;
  isPublished: boolean;
}

export interface MaterialPayload {
  type: MaterialType;
  title: string;
  durationMin: number;
  isPublished: boolean;
  body?: string;
  url?: string;
  file?: File | null;
  fileId?: string;
}

export interface RubricCriterion {
  id: string;
  criterion: string;
  points: number;
  description?: string | null;
}

export interface QuizQuestion {
  id: string;
  quizId?: string;
  type: QuestionType;
  questionText: string;
  options: string[];
  correctOptionIndex: number | null;
  points: number;
  orderIndex: number;
}

export interface QuestionPayload {
  type: QuestionType;
  questionText: string;
  options?: string[];
  correctOptionIndex?: number | null;
  points: number;
}

export interface AssessmentSummary {
  id: string;
  type: AssessmentType;
  title: string;
  moduleId: string | null;
  orderIndex: number;
  dueDate: string;
  availableFrom: string | null;
  isPublished: boolean;
  maxScore: number;
  weight: number;
  timeLimitMinutes: number | null;
  submissionCount?: number;
}

export interface AssessmentDetail extends AssessmentSummary {
  courseId: string;
  courseCode: string | null;
  courseTitle: string;
  description: string | null;
  maxAttempts: number;
  allowedFileTypes?: string[];
  maxFileSizeMb?: number;
  rubric?: RubricCriterion[];
  latePenaltyPct?: number;
  questions?: QuizQuestion[];
  questionCount?: number;
}

export interface AssessmentPayload {
  type?: AssessmentType;
  title: string;
  description?: string | null;
  moduleId?: string | null;
  availableFrom?: string | null;
  dueDate: string;
  weight?: number;
  maxAttempts?: number;
  maxScore?: number;
  allowedFileTypes?: string[];
  maxFileSizeMb?: number;
  rubric?: { id?: string; criterion: string; points: number; description?: string | null }[];
  timeLimitMinutes?: number;
}

export interface CourseModule {
  id: string;
  courseId?: string;
  title: string;
  orderIndex: number;
  materials: CourseMaterial[];
  assessments: AssessmentSummary[];
  materialCount: number;
  durationMin: number;
}

export interface CourseModulesResponse {
  courseId: string;
  modules: CourseModule[];
  unassignedAssessments: AssessmentSummary[];
}

export interface SubmissionQueueItem {
  id: string;
  type: AssessmentType;
  assessmentId: string;
  assessmentTitle: string;
  courseId: string;
  courseCode: string | null;
  courseTitle: string;
  studentId: string | null;
  studentName: string;
  studentEmail: string | null;
  submittedAt: string;
  isLate: boolean;
  status: SubmissionQueueStatus;
  score: number | null;
  maxScore: number;
  isReleased: boolean;
  attempt: number;
  gradedAt: string | null;
}

export interface SubmissionQueueResponse extends Paginated<SubmissionQueueItem> {
  counts: { needsGrading: number; graded: number; all: number };
}

export interface SubmissionQueueQuery {
  status?: 'needs_grading' | 'graded' | 'all';
  courseId?: string;
  assessmentId?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface SubmissionFile {
  fileId?: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  url: string;
  previewType: 'pdf' | 'image' | 'archive' | 'download';
}

export interface SubmissionQuestionView extends QuizQuestion {
  answer: number | string | null;
  awardedPoints: number | null;
  needsGrading: boolean;
}

export interface SubmissionDetail {
  id: string;
  type: AssessmentType;
  comment?: string | null;
  attempt: number;
  submittedAt: string;
  isLate: boolean;
  status: SubmissionQueueStatus;
  score: number | null;
  feedback: string | null;
  rubricScores?: { criterionId: string; points: number }[];
  overrideReason?: string | null;
  isReleased: boolean;
  gradedAt: string | null;
  previousGrade?: { score: number; gradedAt: string } | null;
  assessment: {
    id: string;
    title: string;
    maxScore: number;
    dueDate: string;
    rubric?: RubricCriterion[];
    maxAttempts?: number;
  };
  course: {
    id: string;
    code: string | null;
    title: string;
    latePenaltyPct?: number;
  };
  student: {
    id: string | null;
    fullName: string;
    email: string | null;
    avatarUrl?: string | null;
  };
  files?: SubmissionFile[];
  questions?: SubmissionQuestionView[];
  nextSubmissionId: string | null;
}

export interface GradeSubmissionPayload {
  rubricScores?: { criterionId: string; points: number }[];
  score?: number;
  overrideReason?: string;
  questionScores?: Record<string, number>;
  feedback?: string;
  release: boolean;
}

export interface GradeSaveResult {
  id: string;
  score: number;
  maxScore: number;
  percentage: number;
  latePenaltyApplied: number;
  isReleased: boolean;
  feedbackRecommended: boolean;
  nextSubmissionId: string | null;
  message: string;
}

export interface StudentProgressRow {
  studentId: string;
  fullName: string;
  email: string;
  enrolledAt: string;
  progressPct: number;
  completedMaterials: number;
  totalMaterials: number;
  gradePct: number | null;
  letter: string | null;
  submittedCount: number;
  missingCount: number;
  lastActiveAt: string | null;
  daysInactive: number | null;
  status: EngagementStatus;
}

export interface CourseProgressQuery {
  segment?: 'all' | EngagementStatus;
  sort?: 'name' | 'progress' | 'grade' | 'last_active' | 'status';
  q?: string;
  page?: number;
  limit?: number;
}

export interface CourseProgressResponse {
  course: { id: string; code: string | null; title: string };
  stats: {
    enrolled: number;
    avgProgress: number;
    avgGrade: number | null;
    onTrack: number;
    watch: number;
    atRisk: number;
    inactive: number;
  };
  moduleCompletion: { moduleId: string; title: string; completionPct: number }[];
  gradeDistribution: { letter: string; count: number }[];
  students: StudentProgressRow[];
  total: number;
  page: number;
  limit: number;
}

export interface StudentProgressDetail {
  student: { id: string; fullName: string; email: string; avatarUrl: string | null; enrolledAt: string };
  summary: StudentProgressRow;
  modules: { id: string; title: string; totalMaterials: number; completedMaterials: number; progressPct: number }[];
  submissions: {
    assessmentId: string;
    type: AssessmentType;
    title: string;
    dueDate: string;
    maxScore: number;
    submissionId: string | null;
    status: string | null;
    score: number | null;
    isReleased: boolean | null;
    submittedAt: string | null;
    isLate: boolean | null;
  }[];
  activity: { type: string; minutes: number; createdAt: string }[];
}

export interface InstructorDashboardData {
  stats: {
    activeCourses: number;
    totalStudents: number;
    toGradeCount: number;
    avgCompletion: number;
    atRiskCount: number;
  };
  weeklyActive: { weekStart: string; activeStudents: number }[];
  toGrade: SubmissionQueueItem[];
  courses: InstructorCourse[];
  atRisk: (StudentProgressRow & { courseId: string; courseCode: string | null; courseTitle: string })[];
  deadlines: {
    id: string;
    type: AssessmentType;
    title: string;
    dueDate: string;
    courseId: string;
    courseCode: string | null;
    submittedCount: number;
    enrolledCount: number;
  }[];
}
