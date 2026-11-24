import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminApi } from '../../../../core/api/admin-api';
import { apiErrorField, apiErrorMessage } from '../../../../core/api/api-error';
import { AdminUser, UserRole } from '../../../../core/models/admin.models';
import { SessionService } from '../../../../core/services/session.service';
import { ToastService } from '../../../../core/services/toast.service';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

/** Add user (admin-created accounts are active immediately + invite email) or edit name / email / role. */
@Component({
  selector: 'app-user-form-modal',
  standalone: true,
  imports: [ModalComponent, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal
      [title]="user() ? 'Edit details' : 'Add user'"
      [description]="user() ? '' : 'The account is active immediately and the user gets an invite email to set a password.'"
      [width]="480"
      (closed)="closed.emit()"
    >
      <form id="user-form" class="form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <label class="field">
          <span class="field-label">Full name</span>
          <input class="input" formControlName="name" autocomplete="off" autofocus [class.invalid]="showError('name')" aria-describedby="name-err" />
          @if (showError('name')) {
            <span class="field-error" id="name-err">{{ form.controls.name.errors?.['server'] ?? 'Enter a name (3–60 characters).' }}</span>
          }
        </label>

        <label class="field">
          <span class="field-label">Email</span>
          <input class="input" type="email" formControlName="email" autocomplete="off" [class.invalid]="showError('email')" aria-describedby="email-err" />
          @if (showError('email')) {
            <span class="field-error" id="email-err">{{ form.controls.email.errors?.['server'] ?? 'Enter a valid email address.' }}</span>
          }
        </label>

        <label class="field">
          <span class="field-label">Role</span>
          <select class="select" formControlName="role" [class.invalid]="showError('role')">
            <option value="student">Student</option>
            <option value="instructor">Instructor</option>
            <option value="admin">Admin</option>
          </select>
          @if (isSelf()) {
            <span class="field-hint">You can't change your own role.</span>
          }
          @if (showError('role')) {
            <span class="field-error">{{ form.controls.role.errors?.['server'] }}</span>
          }
        </label>

        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }
      </form>

      <ng-container modal-footer>
        <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="user-form" class="btn btn-primary" [disabled]="busy()">
          {{ busy() ? 'Saving…' : user() ? 'Save changes' : 'Add user' }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `.form { display: flex; flex-direction: column; gap: 16px; }`,
})
export class UserFormModalComponent implements OnInit {
  private api = inject(AdminApi);
  private toast = inject(ToastService);
  private session = inject(SessionService);

  /** null → create mode. */
  user = input<AdminUser | null>(null);
  closed = output<void>();
  saved = output<AdminUser>();

  busy = signal(false);
  error = signal<string | null>(null);
  submitted = signal(false);
  isSelf = computed(() => !!this.user() && this.session.isSelf(this.user()!.id));

  form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(3), Validators.maxLength(60)] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    role: new FormControl<UserRole>('student', { nonNullable: true }),
  });

  ngOnInit(): void {
    const user = this.user();
    if (user) this.form.setValue({ name: user.name, email: user.email, role: user.role });
    if (this.isSelf()) this.form.controls.role.disable();
  }

  showError(name: 'name' | 'email' | 'role'): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || this.submitted());
  }

  submit(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid) return;

    const value = this.form.getRawValue();
    const payload = { name: value.name.trim(), email: value.email.trim(), role: value.role };
    const user = this.user();
    const request = user ? this.api.updateUser(user.id, payload) : this.api.createUser(payload);

    this.busy.set(true);
    request.subscribe({
      next: (saved) => {
        this.toast.success(user ? 'User details updated.' : `${saved.name} was added — invite email sent.`);
        this.saved.emit(saved);
      },
      error: (err) => {
        this.busy.set(false);
        const field = apiErrorField(err) as 'name' | 'email' | 'role' | undefined;
        const message = apiErrorMessage(err);
        if (field && this.form.controls[field]) {
          this.form.controls[field].setErrors({ server: message });
          this.form.controls[field].markAsTouched();
        } else {
          this.error.set(message);
        }
      },
    });
  }
}
