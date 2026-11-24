import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { AdminApi } from '../../../../core/api/admin-api';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { AdminUser } from '../../../../core/models/admin.models';
import { ToastService } from '../../../../core/services/toast.service';
import { plural } from '../../../../core/utils/format';
import { USER_ROLE } from '../../../../core/utils/status';
import { AvatarComponent } from '../../../../shared/ui/avatar/avatar.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

/** AD3 · Permanent delete. The button stays disabled until the typed email matches exactly. */
@Component({
  selector: 'app-delete-user-modal',
  standalone: true,
  imports: [ModalComponent, AvatarComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal
      [title]="'Delete ' + user().name + '’s account?'"
      description="This permanently deletes the account, enrollments, submissions and grades. This action cannot be undone."
      [width]="460"
      (closed)="closed.emit()"
    >
      <span modal-icon class="danger-icon"><app-icon name="trash" /></span>

      <div class="cell-person">
        <app-avatar [name]="user().name" [size]="36" />
        <div>
          <p class="name">{{ user().name }}</p>
          <p class="sub">{{ user().email }} · {{ roles[user().role].label }}{{ coursesLabel() }}</p>
        </div>
      </div>

      <label class="field">
        <span class="field-label">Type <strong>{{ user().email }}</strong> to confirm</span>
        <input
          class="input"
          type="text"
          autocomplete="off"
          spellcheck="false"
          autofocus
          [placeholder]="user().email"
          [value]="typed()"
          (input)="typed.set($any($event.target).value)"
          (keydown.enter)="matches() && remove()"
        />
      </label>

      <div class="alert alert-warning">
        <app-icon name="alert-triangle" [size]="18" />
        <div>
          <strong>Only need to block access?</strong>
          @if (user().status === 'active') {
            <button type="button" class="link-btn" (click)="deactivateInstead.emit()">Deactivate the account instead</button> —
          } @else {
            Deactivate the account instead —
          }
          data is kept and it can be restored.
        </div>
      </div>

      @if (error()) {
        <p class="field-error" role="alert">{{ error() }}</p>
      }

      <ng-container modal-footer>
        <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        <button type="button" class="btn btn-danger" [disabled]="!matches() || busy()" (click)="remove()">
          {{ busy() ? 'Deleting…' : 'Delete permanently' }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .danger-icon { display: inline-grid; place-items: center; width: 48px; height: 48px; border-radius: 12px; flex-shrink: 0; background: var(--status-danger-subtle); color: var(--status-danger); }
    .link-btn { padding: 0; border: 0; background: none; color: var(--text-brand); text-decoration: underline; cursor: pointer; }
  `,
})
export class DeleteUserModalComponent {
  private api = inject(AdminApi);
  private toast = inject(ToastService);

  user = input.required<AdminUser>();
  closed = output<void>();
  deleted = output<void>();
  deactivateInstead = output<void>();

  readonly roles = USER_ROLE;
  typed = signal('');
  busy = signal(false);
  error = signal<string | null>(null);

  matches = computed(() => this.typed().trim() === this.user().email);
  coursesLabel = computed(() => {
    const count = this.user().coursesCount;
    return count === null ? '' : ` · ${plural(count, 'course')}`;
  });

  remove(): void {
    if (!this.matches() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.deleteUser(this.user().id, this.typed().trim()).subscribe({
      next: () => {
        this.toast.success('User deleted.');
        this.deleted.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }
}
