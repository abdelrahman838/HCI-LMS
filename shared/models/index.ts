// Shared interfaces and data transfer objects (DTOs) between client and server

export type UserRole = 'student' | 'instructor' | 'admin';
export type AccountStatus = 'pending' | 'active' | 'deactivated';
export type CourseStatus = 'active' | 'archived';
export type SubmissionStatus = 'submitted' | 'graded';
export type AllowedFileType = 'PDF' | 'DOCX' | 'PPTX' | 'ZIP';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface ApiResponse<T = any> {
  status: 'ok' | 'error';
  data?: T;
  message?: string;
}

export interface UserDTO {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseDTO {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string;
  instructorId: string | null;
  instructorName: string | null;
  capacity: number;
  enrolledCount: number;
  startDate: string;
  endDate: string;
  status: CourseStatus;
  coverTheme: string | null;
}

export interface StudentCourseCardDTO {
  id: string;
  code: string;
  title: string;
  description: string | null;
  category: string;
  status: CourseStatus;
  coverTheme: string | null;
  instructorName: string | null;
  lessonCount: number;
  totalDurationMinutes: number;
  progressPercentage: number;
  lastOpenedAt: string;
}

export interface LessonDTO {
  id: string;
  courseId: string;
  title: string;
  content: string | null;
  materialUrl: string | null;
  fileType: AllowedFileType | null;
  fileSizeBytes: number | null;
  durationMinutes: number;
  orderIndex: number;
  isCompleted?: boolean;
}

export interface AssignmentDTO {
  id: string;
  courseId: string;
  courseCode?: string;
  title: string;
  description: string | null;
  dueDate: string;
  maxScore: number;
}

export interface SubmissionDTO {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  fileUrl: string;
  fileName: string;
  fileType: AllowedFileType;
  fileSizeBytes: number;
  status: SubmissionStatus;
  score: number | null;
  feedback: string | null;
  gradedBy: string | null;
  submittedAt: string;
  gradedAt: string | null;
}

export interface QuizDTO {
  id: string;
  courseId: string;
  title: string;
  dueDate: string;
  timeLimitMinutes: number;
  maxScore: number;
}

export interface QuizQuestionDTO {
  id: string;
  quizId: string;
  questionText: string;
  options: string[];
  correctOptionIndex?: number; // Omit when sending to students before submission
  points: number;
  orderIndex: number;
}

export interface QuizAttemptDTO {
  id: string;
  quizId: string;
  studentId: string;
  answers: Record<string, number>;
  score: number;
  submittedAt: string;
}