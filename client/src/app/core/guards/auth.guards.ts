import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { SessionService } from '../services/session.service';

/** Only active admins may open /admin. */
export const adminGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session.restore().pipe(
    map((user) => {
      if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
      return user.role === 'admin' && user.status === 'active' ? true : router.createUrlTree(['/']);
    }),
  );
};

/** Only active instructors may open /instructor. */
export const instructorGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session.restore().pipe(
    map((user) => {
      if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
      return user.role === 'instructor' && user.status === 'active' ? true : router.createUrlTree(['/']);
    }),
  );
};

/** Signed-in admins and instructors skip guest auth pages. */
export const guestGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session.restore().pipe(
    map((user) => {
      if (user?.role === 'admin' && user.status === 'active') return router.createUrlTree(['/admin']);
      if (user?.role === 'instructor' && user.status === 'active') return router.createUrlTree(['/instructor']);
      return true;
    }),
  );
};
