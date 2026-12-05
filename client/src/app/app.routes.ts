import { Routes } from '@angular/router';
import { adminGuard, guestGuard, instructorGuard } from './core/guards/auth.guards';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  {
    path: 'login',
    title: 'Log in · Edura',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    title: 'Create account · Edura',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/register/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'pending',
    title: 'Pending approval · Edura',
    loadComponent: () => import('./features/auth/pending/pending.component').then((m) => m.PendingComponent),
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./layout/admin-layout/admin-layout.component').then((m) => m.AdminLayoutComponent),
    children: [
      {
        path: '',
        title: 'Admin overview · Edura',
        data: { title: 'Admin overview' },
        loadComponent: () => import('./features/admin/dashboard/admin-dashboard.component').then((m) => m.AdminDashboardComponent),
      },
      {
        path: 'users',
        title: 'User management · Edura',
        data: { title: 'User management', crumb: 'Users' },
        loadComponent: () => import('./features/admin/users/users-page.component').then((m) => m.UsersPageComponent),
      },
      {
        path: 'courses',
        title: 'Course management · Edura',
        data: { title: 'Course management', crumb: 'Courses' },
        loadComponent: () => import('./features/admin/courses/courses-page.component').then((m) => m.CoursesPageComponent),
        children: [
          {
            path: 'new',
            title: 'New course · Edura',
            loadComponent: () => import('./features/admin/courses/course-drawer/course-drawer.component').then((m) => m.CourseDrawerComponent),
          },
          {
            path: ':id/edit',
            title: 'Edit course · Edura',
            loadComponent: () => import('./features/admin/courses/course-drawer/course-drawer.component').then((m) => m.CourseDrawerComponent),
          },
        ],
      },
      {
        path: 'enrollments',
        title: 'Enrollments · Edura',
        data: { title: 'Enrollments', crumb: 'Enrollments' },
        loadComponent: () => import('./features/admin/enrollments/enrollments-page.component').then((m) => m.EnrollmentsPageComponent),
      },
    ],
  },
  {
    path: 'instructor',
    canActivate: [instructorGuard],
    loadComponent: () => import('./layout/instructor-layout/instructor-layout.component').then((m) => m.InstructorLayoutComponent),
    children: [
      {
        path: '',
        title: 'Instructor overview · Edura',
        data: { title: 'Instructor overview' },
        loadComponent: () =>
          import('./features/instructor/dashboard/instructor-dashboard.component').then((m) => m.InstructorDashboardComponent),
      },
      {
        path: 'courses',
        title: 'My courses · Edura',
        data: { title: 'My courses', crumb: 'My Courses' },
        loadComponent: () =>
          import('./features/instructor/courses/instructor-courses-page.component').then((m) => m.InstructorCoursesPageComponent),
        children: [
          {
            path: 'new',
            title: 'New course · Edura',
            loadComponent: () =>
              import('./features/instructor/courses/course-drawer/instructor-course-drawer.component').then(
                (m) => m.InstructorCourseDrawerComponent,
              ),
          },
          {
            path: ':id/edit',
            title: 'Edit course · Edura',
            loadComponent: () =>
              import('./features/instructor/courses/course-drawer/instructor-course-drawer.component').then(
                (m) => m.InstructorCourseDrawerComponent,
              ),
          },
        ],
      },
      {
        path: 'courses/:courseId',
        title: 'Course workspace · Edura',
        data: { title: 'Course workspace', crumb: 'Course Workspace' },
        loadComponent: () =>
          import('./features/instructor/course-workspace/course-workspace.component').then((m) => m.CourseWorkspaceComponent),
      },
      {
        path: 'submissions',
        title: 'Grading queue · Edura',
        data: { title: 'Grading queue', crumb: 'Grading Queue' },
        loadComponent: () =>
          import('./features/instructor/submissions/grading-queue-page.component').then((m) => m.GradingQueuePageComponent),
      },
      {
        path: 'submissions/:submissionId',
        title: 'Grade submission · Edura',
        data: { title: 'Grade submission', crumb: 'Grade Submission' },
        loadComponent: () =>
          import('./features/instructor/submissions/grade-submission-page.component').then((m) => m.GradeSubmissionPageComponent),
      },
      {
        path: 'progress',
        title: 'Student progress · Edura',
        data: { title: 'Student progress', crumb: 'Student Progress' },
        loadComponent: () =>
          import('./features/instructor/progress/student-progress-page.component').then((m) => m.StudentProgressPageComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'login' }
];
