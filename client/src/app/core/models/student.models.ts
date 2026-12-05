export type StudentAssessmentType = 'assignment' | 'quiz';
export type StudentAssessmentStatus =
  | 'not_started'
  | 'in_progress'
  | 'due_soon'
  | 'submitted'
  | 'late'
  | 'missing'
  | 'graded';

export interface StudentCourseCard {
  id: string;
  code: string | null;
  title: string;
  category: string | null;
  coverTheme: string | null;
  coverUrl: string | null;
  instructorName: string | null;
  lessonCount: number;
  totalDurationMinutes: number;
  completedMaterials: number;
  progressPct: number;
  isCompleted: boolean;
  lastOpenedAt: string;
  enrollmentId: string;
}

export interface StudentCourseList {
  counts: { all: number; inProgress: number; completed: number };
  courses: StudentCourseCard[];
}

export interface StudentAssessment {
  id: string;
  type: StudentAssessmentType;
  title: string;
  courseId: string;
  courseCode: string | null;
  courseTitle: string;
  dueDate: string;
  availableFrom: string | null;
  status: StudentAssessmentStatus;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  submittedAt: string | null;
  gradedAt: string | null;
  timeLimitMinutes: number | null;
}

export interface StudentDashboard {
  semesterProgress: { completedMaterials: number; totalMaterials: number; percentage: number };
  stats: {
    enrolledCourses: number;
    dueThisWeek: number;
    averageGrade: number | null;
    averageLetter: string | null;
    completedMaterials: number;
  };
  continueLearning: {
    courseId: string;
    code: string | null;
    title: string;
    coverTheme: string | null;
    coverUrl: string | null;
    instructorName: string | null;
    progressPct: number;
    lastMaterial: { materialId: string; title: string; type: string } | null;
  }[];
  deadlines: (StudentAssessment & { urgency: 'overdue' | 'due_soon' | 'upcoming' })[];
  recentGrades: StudentAssessment[];
}

export interface StudentAssessmentList {
  items: StudentAssessment[];
  total: number;
  page: number;
  limit: number;
  counts: Record<string, number>;
}

export interface StudentCourseProgress {
  stats: {
    averageGrade: number | null;
    averageLetter: string | null;
    completedCourses: number;
    inProgressCourses: number;
    completedMaterials: number;
    submittedAssessments: number;
    totalLearningMinutes: number;
  };
  weeklyActivity: { label: string; weekStart: string; minutes: number }[];
  courses: {
    courseId: string;
    code: string | null;
    title: string;
    instructorName: string | null;
    progressPct: number;
    completedMaterials: number;
    totalMaterials: number;
    gradePct: number | null;
    letter: string | null;
    status: 'completed' | 'in_progress' | 'not_started';
  }[];
}

export interface StudentCourse {
  id: string;
  code: string | null;
  title: string;
  description: string | null;
  category: string | null;
  instructorName: string | null;
  coverTheme: string | null;
  coverUrl: string | null;
  enrollmentId: string;
  progress: { progressPct: number; completedMaterials: number; totalMaterials: number };
}

export interface StudentMaterial {
  id: string;
  courseId: string;
  moduleId: string | null;
  type: 'video' | 'reading' | 'file' | 'link';
  title: string;
  body: string | null;
  url: string | null;
  fileUrl: string | null;
  fileType: string | null;
  fileSizeBytes: number | null;
  durationMin: number;
  orderIndex: number;
  isPublished: boolean;
  isCompleted: boolean;
  isAvailable: boolean;
  positionSeconds: number;
  prev: { id: string; title: string; type: string; moduleId: string | null } | null;
  next: { id: string; title: string; type: string; moduleId: string | null } | null;
}

export interface StudentCourseModule {
  id: string;
  title: string;
  orderIndex: number;
  materials: (StudentMaterial & { isCompleted: boolean })[];
  assessments: {
    id: string;
    type: StudentAssessmentType;
    title: string;
    moduleId: string | null;
    orderIndex: number;
    dueDate: string;
    status: StudentAssessmentStatus;
    score: number | null;
    maxScore: number;
    timeLimitMinutes: number | null;
  }[];
  materialCount: number;
  completedCount: number;
  durationMin: number;
}

export interface StudentCourseModules {
  courseId: string;
  modules: StudentCourseModule[];
  unassignedAssessments: StudentCourseModule['assessments'];
}

export interface StudentAssessmentDetail extends StudentAssessment {
  description?: string | null;
  isAvailable?: boolean;
  isClosed?: boolean;
  questionCount?: number;
  attemptsUsed?: number;
  attemptsLeft?: number;
  inProgressAttemptId?: string | null;
  allowedFileTypes?: string[];
  maxFileSizeMb?: number;
  questions?: { id: string; type: 'mcq' | 'true_false' | 'short_answer'; questionText: string; options: string[]; points: number; orderIndex: number }[];
  totalPoints?: number;
}

export interface StudentUploadedFile {
  fileId: string;
  fileName: string;
  fileType: string;
  fileSizeBytes: number;
  url: string;
}

export interface StudentAssignmentState {
  submission: {
    id: string;
    status: string;
    attemptCount: number;
    isLate: boolean;
    submittedAt: string;
    isReleased: boolean;
    score: number | null;
    feedback: string | null;
    files: { fileId?: string; fileName: string; fileType: string; fileSizeBytes: number; url: string }[];
  } | null;
  attemptsUsed: number;
  attemptsLeft: number;
  canSubmit: boolean;
  closedReason: string | null;
  willBeLate: boolean;
  latePenaltyPct: number;
}

export interface StudentQuizAttempt {
  attemptId: string;
  quizId: string;
  status: string;
  answers: Record<string, number | string>;
  endsAt: string;
  questions: NonNullable<StudentAssessmentDetail['questions']>;
}

export interface StudentCourseGrades {
  courseId: string;
  code: string | null;
  title: string;
  gradePct: number | null;
  letter: string | null;
  items: (StudentAssessment & { weight: number; feedback: string | null })[];
}
