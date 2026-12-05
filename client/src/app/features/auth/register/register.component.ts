import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorField, apiErrorMessage } from '../../../core/api/api-error';
import { SessionService } from '../../../core/services/session.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

const passwordsMatch: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const pw = group.get('password')?.value as string;
  const confirm = group.get('confirmPassword')?.value as string;
  return pw && confirm && pw !== confirm ? { passwordMismatch: true } : null;
};

type RegisterField = 'fullName' | 'email' | 'department' | 'password' | 'confirmPassword' | 'acceptTerms';

/** A2 · Self-registration for students and instructors (accounts start as pending). */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './register.component.html',
  styleUrl: './register.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterComponent implements OnInit {
  private session = inject(SessionService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  form = new FormGroup(
    {
      role: new FormControl<'student' | 'instructor'>('instructor', { nonNullable: true }),
      fullName: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.minLength(3), Validators.maxLength(60)],
      }),
      email: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.email, Validators.maxLength(255)],
      }),
      department: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(120)],
      }),
      password: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.minLength(8), Validators.pattern(/\d/)],
      }),
      confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      acceptTerms: new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
    },
    { validators: [passwordsMatch] },
  );

  busy = signal(false);
  submitted = signal(false);
  showPassword = signal(false);
  error = signal<string | null>(null);
  serverErrors = signal<Partial<Record<RegisterField, string>>>({});

  ngOnInit(): void {
    const roleParam = this.route.snapshot.queryParamMap.get('role');
    if (roleParam === 'student' || roleParam === 'instructor') {
      this.setRole(roleParam);
    }
  }

  setRole(role: 'student' | 'instructor'): void {
    this.form.controls.role.setValue(role);
    const dept = this.form.controls.department;
    if (role === 'instructor') {
      dept.setValidators([Validators.required, Validators.maxLength(120)]);
    } else {
      dept.clearValidators();
      dept.setValue('');
    }
    dept.updateValueAndValidity();
  }

  isInstructor(): boolean {
    return this.form.controls.role.value === 'instructor';
  }

  invalid(name: RegisterField): boolean {
    if (this.serverErrors()[name]) return true;
    const control = this.form.controls[name];
    const groupMismatch = name === 'confirmPassword' && this.form.hasError('passwordMismatch') && (control.touched || this.submitted());
    return groupMismatch || (control.invalid && (control.touched || this.submitted()));
  }

  errorFor(name: RegisterField): string {
    const server = this.serverErrors()[name];
    if (server) return server;
    const c = this.form.controls[name];
    if (name === 'fullName') {
      if (c.hasError('required')) return 'Enter your full name.';
      if (c.hasError('minlength')) return 'Name must be at least 3 characters.';
      if (c.hasError('maxlength')) return 'Name must be 60 characters or fewer.';
    }
    if (name === 'email') return 'Enter a valid email address.';
    if (name === 'department') {
      if (c.hasError('required')) return 'Enter your academic department.';
      return 'Department must be 120 characters or fewer.';
    }
    if (name === 'password') {
      if (c.hasError('required')) return 'Create a password.';
      if (c.hasError('minlength')) return 'Use at least 8 characters.';
      if (c.hasError('pattern')) return 'Include at least one number.';
    }
    if (name === 'confirmPassword') {
      if (c.hasError('required')) return 'Confirm your password.';
      if (this.form.hasError('passwordMismatch')) return 'Passwords do not match.';
    }
    if (name === 'acceptTerms') return 'You must accept the terms to continue.';
    return 'Invalid value.';
  }

  submit(): void {
    this.submitted.set(true);
    this.serverErrors.set({});
    this.error.set(null);
    if (this.form.invalid || this.busy()) return;

    const raw = this.form.getRawValue();
    this.busy.set(true);
    this.form.disable();

    this.session
      .register({
        role: raw.role,
        fullName: raw.fullName.trim(),
        email: raw.email.trim(),
        password: raw.password,
        confirmPassword: raw.confirmPassword,
        department: raw.role === 'instructor' ? raw.department.trim() : undefined,
        acceptTerms: raw.acceptTerms,
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.form.enable();
          this.router.navigate(['/pending']);
        },
        error: (err) => {
          this.busy.set(false);
          this.form.enable();
          const field = apiErrorField(err) as RegisterField | undefined;
          const message = apiErrorMessage(err);
          if (field && field in this.form.controls) {
            this.serverErrors.set({ [field]: message });
          } else {
            this.error.set(message);
          }
        },
      });
  }
}
