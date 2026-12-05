import { BadgeTone } from '../../shared/ui/badge/badge.component';
import { CourseStatus, UserRole, UserStatus } from '../models/admin.models';
import { EngagementStatus, MaterialType, SubmissionQueueStatus } from '../models/instructor.models';

export const USER_STATUS: Record<UserStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Pending', tone: 'warning' },
  active: { label: 'Active', tone: 'success' },
  deactivated: { label: 'Deactivated', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

export const COURSE_STATUS: Record<CourseStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'warning' },
  published: { label: 'Published', tone: 'success' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export const USER_ROLE: Record<UserRole, { label: string; tone: BadgeTone }> = {
  student: { label: 'Student', tone: 'violet' },
  instructor: { label: 'Instructor', tone: 'violet' },
  admin: { label: 'Admin', tone: 'accent' },
};

export const ENGAGEMENT_STATUS: Record<EngagementStatus, { label: string; tone: BadgeTone }> = {
  on_track: { label: 'On track', tone: 'success' },
  watch: { label: 'Watch', tone: 'warning' },
  at_risk: { label: 'At risk', tone: 'danger' },
  inactive: { label: 'Inactive', tone: 'neutral' },
};

export const SUBMISSION_STATUS: Record<SubmissionQueueStatus, { label: string; tone: BadgeTone }> = {
  needs_grading: { label: 'Needs grading', tone: 'warning' },
  graded: { label: 'Graded', tone: 'success' },
};

export const MATERIAL_TYPE: Record<MaterialType, { label: string; tone: BadgeTone }> = {
  video: { label: 'Video', tone: 'brand' },
  reading: { label: 'Reading', tone: 'violet' },
  file: { label: 'File', tone: 'accent' },
  link: { label: 'Link', tone: 'neutral' },
};
