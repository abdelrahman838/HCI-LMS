import { BadgeTone } from '../../shared/ui/badge/badge.component';
import { CourseStatus, UserRole, UserStatus } from '../models/admin.models';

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
