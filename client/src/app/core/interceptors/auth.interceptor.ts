import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SessionService } from '../services/session.service';

/** Adds the token to API calls and returns to /login when the session is no longer valid. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const injector = inject(Injector);
  const session = injector.get(SessionService);
  const token = req.url.startsWith(environment.apiUrl) ? session.token : null;
  const request = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(request).pipe(
    catchError((err: HttpErrorResponse) => {
      const expired = err.status === 401 || err.error?.code === 'ACCOUNT_DEACTIVATED';
      // Ignore failed login attempts and answers that belong to an older session.
      if (token && expired && session.token === token && !req.url.endsWith('/auth/login')) {
        session.clear();
        const router = injector.get(Router);
        const returnUrl =
          router.url.startsWith('/admin') || router.url.startsWith('/instructor') ? router.url : undefined;
        router.navigate(['/login'], { queryParams: { returnUrl } });
      }
      return throwError(() => err);
    }),
  );
};
