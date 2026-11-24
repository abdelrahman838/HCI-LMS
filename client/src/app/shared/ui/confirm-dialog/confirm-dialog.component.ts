import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { IconComponent, IconName } from '../icon/icon.component';
import { ModalComponent } from '../modal/modal.component';

export type ConfirmTone = 'danger' | 'warning' | 'primary';

/**
 * Reusable confirmation modal (spec X1).
 * - `reasonLabel` adds an optional free-text reason (e.g. rejecting an account).
 * - `blockedReason` explains why the action can't happen and disables the confirm button.
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [ModalComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [title]="title()" [description]="message()" (closed)="cancel.emit()">
      <span modal-icon class="tone-icon" [class]="tone()"><app-icon [name]="icon()" /></span>

      @if (blockedReason()) {
        <div class="alert alert-danger" role="alert">
          <app-icon name="alert-triangle" [size]="18" />
          <div><strong>Can't do this yet</strong>{{ blockedReason() }}</div>
        </div>
      }

      @if (reasonLabel()) {
        <label class="field">
          <span class="field-label">{{ reasonLabel() }} <span class="text-tertiary">(optional)</span></span>
          <textarea
            class="textarea"
            rows="3"
            maxlength="500"
            [value]="reason()"
            (input)="reason.set($any($event.target).value)"
          ></textarea>
        </label>
      }

      <ng-content></ng-content>

      <ng-container modal-footer>
        <button type="button" class="btn btn-secondary" (click)="cancel.emit()">Cancel</button>
        <button
          type="button"
          class="btn"
          [class.btn-danger]="tone() === 'danger'"
          [class.btn-primary]="tone() !== 'danger'"
          [disabled]="busy() || !!blockedReason()"
          (click)="confirm.emit(reason().trim())"
        >
          {{ busy() ? busyLabel() : confirmLabel() }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .tone-icon { display: inline-grid; place-items: center; width: 48px; height: 48px; border-radius: 12px; flex-shrink: 0; }
    .tone-icon.danger { background: var(--status-danger-subtle); color: var(--status-danger); }
    .tone-icon.warning { background: var(--status-warning-subtle); color: var(--status-warning-text); }
    .tone-icon.primary { background: var(--brand-primary-subtle); color: var(--brand-primary); }
  `,
})
export class ConfirmDialogComponent {
  title = input.required<string>();
  message = input('');
  confirmLabel = input('Confirm');
  busyLabel = input('Working…');
  tone = input<ConfirmTone>('primary');
  icon = input<IconName>('alert-triangle');
  busy = input(false);
  reasonLabel = input('');
  blockedReason = input<string | null>(null);

  confirm = output<string>();
  cancel = output<void>();

  reason = signal('');
}
