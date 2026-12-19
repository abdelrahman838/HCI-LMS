import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { errorInterceptor } from './core/interceptors/error.interceptor';
import { AdminApi } from './core/api/admin-api';
import { HttpAdminApi } from './core/api/http-admin-api';
import { InstructorApi } from './core/api/instructor-api';
import { HttpInstructorApi } from './core/api/http-instructor-api';
import { StudentApi } from './core/api/student-api';
import { HttpStudentApi } from './core/api/http-student-api';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideAnimationsAsync(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])),
    { provide: AdminApi, useClass: HttpAdminApi },
    { provide: InstructorApi, useClass: HttpInstructorApi },
    { provide: StudentApi, useClass: HttpStudentApi },
  ]
};
