import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { UserRole, UserStatus } from '../models/admin.models';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  roleLabel: string;
  department?: string | null;
}

interface ApiUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  department?: string | null;
}

export interface LoginResult {
  user: SessionUser;
  redirectTo: string;
}

export interface RegisterPayload {
  role: 'student' | 'instructor';
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
  department?: string;
  acceptTerms: boolean;
}

const TOKEN_KEY = 'edura.token';
const ROLE_LABEL: Record<UserRole, string> = { student: 'Student', instructor: 'Instructor', admin: 'Administrator' };

function toSessionUser(u: ApiUser): SessionUser {
  return {
    id: u.id,
    name: u.fullName,
    email: u.email,
    role: u.role,
    status: u.status,
    roleLabel: ROLE_LABEL[u.role],
    department: u.department ?? null,
  };
}

/** Signed-in user and token. "Remember me" keeps the token across browser restarts. */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private http = inject(HttpClient);
  private base = `${environment.apiUrl}/auth`;
  private current = signal<SessionUser | null>(null);
  private pendingAccount = signal<SessionUser | null>(null);
  private tokenValue: string | null = localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);

  readonly user = this.current.asReadonly();
  readonly pendingUser = this.pendingAccount.asReadonly();

  get token(): string | null {
    return this.tokenValue;
  }

  login(email: string, password: string, rememberMe: boolean): Observable<LoginResult> {
    return this.http
      .post<{ token: string; user: ApiUser; redirectTo: string }>(`${this.base}/login`, { email, password, rememberMe })
      .pipe(
        map((res) => {
          const user = toSessionUser(res.user);
          // Pending / rejected accounts can't use the app yet, so don't keep a session for them.
          if (user.status === 'active') {
            this.clear();
            this.tokenValue = res.token;
            (rememberMe ? localStorage : sessionStorage).setItem(TOKEN_KEY, res.token);
            this.current.set(user);
          } else {
            this.pendingAccount.set(user);
          }
          return { user, redirectTo: res.redirectTo };
        }),
      );
  }

  register(payload: RegisterPayload): Observable<LoginResult> {
    return this.http
      .post<{ token: string; user: ApiUser; redirectTo: string }>(`${this.base}/register`, payload)
      .pipe(
        map((res) => {
          const user = toSessionUser(res.user);
          this.pendingAccount.set(user);
          return { user, redirectTo: res.redirectTo };
        }),
      );
  }

  /** Restores the user from a stored token. Emits null when there is no valid session. */
  restore(): Observable<SessionUser | null> {
    if (this.current()) return of(this.current());
    if (!this.tokenValue) return of(null);
    return this.http.get<ApiUser>(`${this.base}/me`).pipe(
      map(toSessionUser),
      tap((user) => this.current.set(user)),
      catchError(() => of(null)),
    );
  }

  logout(): void {
    if (this.tokenValue) this.http.post(`${this.base}/logout`, {}).pipe(catchError(() => of(null))).subscribe();
    this.clear();
  }

  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    this.tokenValue = null;
    this.current.set(null);
  }

  isSelf(userId: string): boolean {
    return this.current()?.id === userId;
  }
}
