import { Router } from 'express';
import healthRoutes from './health.routes';
import authRoutes from './auth.routes';
import { requireAuth, requireRole } from '../middlewares/auth';
import { asyncHandler as h } from '../utils/http';
import * as student from '../controllers/student.controller';
import * as course from '../controllers/course.controller';
import * as assessment from '../controllers/assessment.controller';
import * as instructor from '../controllers/instructor.controller';
import * as admin from '../controllers/admin.controller';
import * as notifications from '../controllers/notification.controller';
import { upload, uploadMiddleware } from '../controllers/upload.controller';

const router = Router();

// Public
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);

// Everything below needs a logged-in, active account
const any = [requireAuth, requireRole('student', 'instructor', 'admin')];
const studentOnly = [requireAuth, requireRole('student')];
const staff = [requireAuth, requireRole('instructor', 'admin')];
const instructorOnly = [requireAuth, requireRole('instructor')];
const adminOnly = [requireAuth, requireRole('admin')];

// ── Student (S1, S2, S5, S8) ──────────────────────────────────────────────
router.get('/student/dashboard', studentOnly, h(student.dashboard));
router.get('/student/courses', studentOnly, h(student.myCourses));
router.get('/student/courses/:id/grades', studentOnly, h(student.courseGrades));
router.get('/student/assessments', studentOnly, h(student.myAssessments));
router.get('/student/progress', studentOnly, h(student.myProgress));

// ── Courses, modules & materials (S3, S4 read · I2, I3 manage) ───────────
router.post('/courses', instructorOnly, h(course.createCourse));
router.get('/courses/:id', any, h(course.getCourse));
router.patch('/courses/:id', staff, h(course.updateCourseDetails));
router.get('/courses/:id/modules', any, h(course.getModules));
router.post('/courses/:id/modules', staff, h(course.createModule));
router.post('/courses/:id/publish', staff, h(course.publishCourse));
router.post('/courses/:id/unpublish', staff, h(course.unpublishCourse));
router.post('/courses/:id/duplicate', staff, h(course.duplicate));
router.post('/courses/:id/assessments', staff, h(assessment.createAssessment));

router.patch('/modules/reorder', staff, h(course.reorderModules));
router.patch('/modules/:id', staff, h(course.updateModule));
router.delete('/modules/:id', staff, h(course.deleteModule));
router.post('/modules/:id/materials', staff, h(course.createMaterial));

router.patch('/materials/reorder', staff, h(course.reorderMaterials));
router.get('/materials/:id', any, h(course.getMaterial));
router.patch('/materials/:id', staff, h(course.updateMaterial));
router.delete('/materials/:id', staff, h(course.deleteMaterial));

router.patch('/enrollments/:id/progress', studentOnly, h(course.updateProgress));

// ── Uploads ───────────────────────────────────────────────────────────────
router.post('/uploads', any, uploadMiddleware, h(upload));

// ── Assessments (S6, S7 · I4) ─────────────────────────────────────────────
router.get('/assessments/:id', any, h(assessment.getAssessment));
router.put('/assessments/:id', staff, h(assessment.updateAssessment));
router.delete('/assessments/:id', staff, h(assessment.deleteAssessment));
router.post('/assessments/:id/publish', staff, h(assessment.publishAssessment));
router.post('/assessments/:id/questions', staff, h(assessment.addQuestion));
router.patch('/assessments/:id/questions/reorder', staff, h(assessment.reorderQuestions));
router.patch('/questions/:questionId', staff, h(assessment.updateQuestion));
router.delete('/questions/:questionId', staff, h(assessment.deleteQuestion));

router.get('/assessments/:id/submissions/me', studentOnly, h(assessment.mySubmission));
router.post('/assessments/:id/submissions', studentOnly, h(assessment.submitAssignment));
router.post('/assessments/:id/attempts', studentOnly, h(assessment.startAttempt));
router.get('/attempts/:id', studentOnly, h(assessment.getAttempt));
router.put('/attempts/:id/answers/:questionId', studentOnly, h(assessment.saveAnswer));
router.post('/attempts/:id/submit', studentOnly, h(assessment.submitAttempt));

// ── Instructor (I1, I2, I5, I6, I7) ───────────────────────────────────────
router.get('/instructor/dashboard', instructorOnly, h(instructor.dashboard));
router.get('/instructor/courses', instructorOnly, h(instructor.myCourses));
router.get('/instructor/submissions', staff, h(instructor.submissions));
router.post('/instructor/submissions/release', staff, h(instructor.releaseGrades));
router.get('/instructor/submissions/download', staff, h(instructor.downloadZip));
router.get('/instructor/courses/:id/progress', staff, h(instructor.courseProgress));
router.get('/instructor/courses/:id/students/:studentId', staff, h(instructor.studentDetail));
router.get('/submissions/:id', staff, h(instructor.getSubmission));
router.put('/submissions/:id/grade', staff, h(instructor.gradeSubmission));

// ── Admin (AD1–AD6) ───────────────────────────────────────────────────────
router.get('/admin/dashboard', adminOnly, h(admin.dashboard));
router.get('/admin/users', adminOnly, h(admin.listUsers));
router.post('/admin/users', adminOnly, h(admin.createUser));
router.post('/admin/users/bulk', adminOnly, h(admin.bulkUsers));
router.get('/admin/users/:id', adminOnly, h(admin.getUser));
router.patch('/admin/users/:id', adminOnly, h(admin.updateUser));
router.delete('/admin/users/:id', adminOnly, h(admin.deleteUser));
router.post('/admin/users/:id/reset-password', adminOnly, h(admin.sendPasswordReset));

router.get('/admin/courses', adminOnly, h(admin.listCourses));
router.post('/admin/courses', adminOnly, h(admin.createCourse));
router.get('/admin/courses/:id', adminOnly, h(admin.getCourse));
router.put('/admin/courses/:id', adminOnly, h(admin.updateCourseAdmin));
router.delete('/admin/courses/:id', adminOnly, h(admin.deleteCourse));
router.post('/admin/courses/:id/archive', adminOnly, h(admin.archiveCourse));
router.post('/admin/courses/:id/restore', adminOnly, h(admin.restoreCourse));
router.post('/admin/courses/:id/duplicate', adminOnly, h(admin.duplicate));
router.get('/admin/courses/:id/enrollments', adminOnly, h(admin.listEnrollments));
router.post('/admin/courses/:id/enrollments', adminOnly, h(admin.enroll));
router.post('/admin/courses/:id/enrollments/import', adminOnly, h(admin.importPreview));
router.delete('/admin/courses/:id/enrollments/:studentId', adminOnly, h(admin.unenroll));

// ── Notifications ─────────────────────────────────────────────────────────
router.get('/notifications', any, h(notifications.list));
router.post('/notifications/read-all', any, h(notifications.markAllRead));
router.patch('/notifications/:id/read', any, h(notifications.markRead));

// Unknown /api routes → JSON 404
router.use((req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', message: `No endpoint ${req.method} /api${req.path}` });
});

export default router;
