import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { errorInterceptor } from './core/interceptors/error.interceptor';
import { AdminApi } from './core/api/admin-api';
import { HttpAdminApi } from './core/api/http-admin-api';
import { MockAdminApi } from './core/api/mock/mock-admin-api';
import { environment } from '../environments/environment';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([errorInterceptor])),
    // Swap to the real backend by setting `useMockApi: false` in the environment files.
    { provide: AdminApi, useClass: environment.useMockApi ? MockAdminApi : HttpAdminApi }
  ]
};
