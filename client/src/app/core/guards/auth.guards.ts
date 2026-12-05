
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
      if (!user) {
        return router.createUrlTree(['/login'], {
          queryParams: { returnUrl: state.url },
        });
      }

      return user.role === 'admin' && user.status === 'active'
        ? true
        : router.createUrlTree(['/']);
    }),
  );
};

/** Only active instructors may open /instructor. */
export const instructorGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);

  return session.restore().pipe(
    map((user) => {
      if (!user) {
        return router.createUrlTree(['/login'], {
          queryParams: { returnUrl: state.url },
        });
      }

      return user.role === 'instructor' && user.status === 'active'
        ? true
        : router.createUrlTree(['/']);
    }),
  );
};

/** Only active students may open /student. */
export const studentGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);

  return session.restore().pipe(
    map((user) => {
      if (!user) {
        return router.createUrlTree(['/login'], {
          queryParams: { returnUrl: state.url },
        });
      }

      return user.role === 'student' && user.status === 'active'
        ? true
        : router.createUrlTree(['/']);
    }),
  );
};

/** Signed-in active users skip guest authentication pages. */
export const guestGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  const router = inject(Router);

  return session.restore().pipe(
    map((user) => {
      if (user?.status !== 'active') return true;

      if (user.role === 'admin') return router.createUrlTree(['/admin']);
      if (user.role === 'instructor') return router.createUrlTree(['/instructor']);
      if (user.role === 'student') return router.createUrlTree(['/student']);

      return true;
    }),
  );
};
