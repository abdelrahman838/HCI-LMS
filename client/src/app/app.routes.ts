import { Routes } from '@angular/router';
import { adminGuard, guestGuard } from './core/guards/auth.guards';
import { HomeComponent } from './features/home/home.component';

export const routes: Routes = [
  { path: '', component: HomeComponent },
  {
    path: 'login',
    title: 'Log in · Edura',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login/login.component').then((m) => m.LoginComponent),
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
  { path: '**', redirectTo: '' }
];
