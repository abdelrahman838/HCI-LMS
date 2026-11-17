import { Injectable, signal } from '@angular/core';

export interface SessionUser {
  id: string;
  name: string;
  roleLabel: string;
}

/**
 * Placeholder for the signed-in user until auth exists.
 * The id matches the admin seeded in the mock API so "can't delete yourself" works.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  readonly user = signal<SessionUser>({ id: 'a-1', name: 'Nada Reda', roleLabel: 'Administrator' });

  isSelf(userId: string): boolean {
    return this.user().id === userId;
  }
}
