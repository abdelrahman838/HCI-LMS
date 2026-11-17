import { Routes } from '@angular/router';
import { HomeComponent } from './features/home/home.component';

export const routes: Routes = [
  { path: '', component: HomeComponent },
  {
    path: 'admin',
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
    ],
  },
  { path: '**', redirectTo: '' }
];
