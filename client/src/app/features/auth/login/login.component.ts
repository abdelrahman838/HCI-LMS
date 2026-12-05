import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api/api-error';
import { SessionService } from '../../../core/services/session.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

/** A1 · Single login for every role — the role is read from the account. */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private session = inject(SessionService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private timer: ReturnType<typeof setInterval> | undefined;

  form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    rememberMe: new FormControl(true, { nonNullable: true }),
  });

  busy = signal(false);
  submitted = signal(false);
  showPassword = signal(false);
  error = signal<string | null>(null);
  notice = signal<string | null>(null);
  /** Seconds left while the form is locked after too many failed attempts. */
  locked = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  invalid(name: 'email' | 'password'): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || this.submitted());
  }

  notYetAvailable(feature: string): void {
    this.error.set(null);
    this.notice.set(`${feature} isn't available yet. Contact the administrator.`);
  }

  submit(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.busy() || this.locked()) return;
    const { email, password, rememberMe } = this.form.getRawValue();
    this.error.set(null);
    this.notice.set(null);
    this.busy.set(true);
    this.form.disable();

    this.session.login(email.trim(), password, rememberMe).subscribe({
      next: ({ user, redirectTo }) => {
        this.unlock();
        if (user.status !== 'active') {
          if (user.status === 'rejected') this.error.set('Your registration was declined. Contact the administrator.');
          else this.notice.set('Your account is waiting for administrator approval.');
          return;
        }
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
        const allowedReturn =
          !!returnUrl &&
          ((user.role === 'admin' && /^\/admin(?:[/?]|$)/.test(returnUrl)) ||
            (user.role === 'instructor' && /^\/instructor(?:[/?]|$)/.test(returnUrl)) ||
           (user.role === 'student' && /^\/student(?:[/?]|$)/.test(returnUrl)));
        this.router.navigateByUrl(allowedReturn ? returnUrl : redirectTo).then(() => {
          // Roles without pages yet end up back here.
          if (this.router.url.startsWith('/login')) {
            this.form.controls.password.reset();
            this.submitted.set(false);
            this.notice.set(`You're logged in, but the ${user.role} dashboard isn't available yet.`);
          }
        });
      },
      error: (err) => {
        this.unlock();
        this.form.controls.password.reset();
        this.submitted.set(false);
        this.error.set(apiErrorMessage(err));
        if (err instanceof HttpErrorResponse && err.status === 429) this.lock(err.error?.details?.retryAfter ?? 60);
      },
    });
  }

  private unlock(): void {
    this.busy.set(false);
    this.form.enable();
  }

  private lock(seconds: number): void {
    clearInterval(this.timer);
    this.locked.set(seconds);
    this.timer = setInterval(() => {
      this.locked.update((s) => Math.max(0, s - 1));
      if (!this.locked()) {
        clearInterval(this.timer);
        this.error.set(null);
      }
    }, 1000);
  }
}
