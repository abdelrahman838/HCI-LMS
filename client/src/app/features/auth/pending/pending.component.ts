import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionService } from '../../../core/services/session.service';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

/** A3 · Account waiting for administrator approval. */
@Component({
  selector: 'app-pending',
  standalone: true,
  imports: [RouterLink, IconComponent, BadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="pending-wrap">
      <section class="card pending-card">
        <span class="status-icon"><app-icon name="info" [size]="28" /></span>
        <app-badge tone="warning" [dot]="true">Pending approval</app-badge>
        <h1 class="h1">Your account is under review</h1>
        @if (pending(); as account) {
          <p class="text-secondary">
            Thanks, <strong>{{ account.name }}</strong>. Your {{ account.roleLabel.toLowerCase() }} registration for
            <strong>{{ account.email }}</strong> has been submitted and is waiting for an administrator to approve it.
          </p>
        } @else {
          <p class="text-secondary">
            Your registration has been submitted and is waiting for an administrator to approve your account before you can sign in.
          </p>
        }
        <div class="actions">
          <a routerLink="/login" class="btn btn-primary">Back to log in</a>
        </div>
      </section>
    </main>
  `,
  styles: `
    .pending-wrap { min-height: 100vh; display: grid; place-items: center; padding: 24px; }
    .pending-card { max-width: 480px; width: 100%; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 36px 28px; }
    .status-icon { display: inline-grid; place-items: center; width: 56px; height: 56px; border-radius: 14px; background: var(--status-warning-subtle); color: var(--status-warning); }
    .actions { margin-top: 8px; }
  `,
})
export class PendingComponent {
  pending = inject(SessionService).pendingUser;
}
