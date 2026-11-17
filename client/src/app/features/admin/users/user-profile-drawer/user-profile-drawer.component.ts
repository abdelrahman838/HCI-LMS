import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminApi } from '../../../../core/api/admin-api';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { UserDetail } from '../../../../core/models/admin.models';
import { formatDate, lastActive, relativeTime } from '../../../../core/utils/format';
import { USER_ROLE, USER_STATUS } from '../../../../core/utils/status';
import { AvatarComponent } from '../../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../../shared/ui/badge/badge.component';
import { DrawerComponent } from '../../../../shared/ui/drawer/drawer.component';

/** "View profile" → details, enrollments and activity. */
@Component({
  selector: 'app-user-profile-drawer',
  standalone: true,
  imports: [DrawerComponent, AvatarComponent, BadgeComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-drawer title="User profile" [width]="480" (closed)="closed.emit()">
      @if (error()) {
        <p class="field-error" role="alert">{{ error() }}</p>
      } @else if (!user()) {
        <span class="skeleton" style="width: 60%; height: 20px"></span>
      } @else {
        <div class="hero">
          <app-avatar [name]="user()!.name" [size]="64" />
          <div>
            <p class="h3">{{ user()!.name }}</p>
            <p class="text-secondary">{{ user()!.email }}</p>
            <div class="badges">
              <app-badge [tone]="roles[user()!.role].tone">{{ roles[user()!.role].label }}</app-badge>
              <app-badge [tone]="statuses[user()!.status].tone" [dot]="true">{{ statuses[user()!.status].label }}</app-badge>
            </div>
          </div>
        </div>

        <dl class="facts">
          <div><dt class="overline">User ID</dt><dd>{{ user()!.id }}</dd></div>
          <div><dt class="overline">Joined</dt><dd>{{ formatDate(user()!.joinedAt) }}</dd></div>
          <div><dt class="overline">Last active</dt><dd>{{ lastActive(user()!.lastActiveAt) }}</dd></div>
          @if (user()!.program) {
            <div><dt class="overline">Program</dt><dd>{{ user()!.program }} · Year {{ user()!.year }}</dd></div>
          }
        </dl>

        @if (user()!.role !== 'admin') {
          <section class="section">
            <h3 class="h4">{{ user()!.role === 'instructor' ? 'Teaching' : 'Enrollments' }} ({{ user()!.enrollments.length }})</h3>
            <ul class="rows">
              @for (e of user()!.enrollments; track e.courseId) {
                <li>
                  <span><strong>{{ e.code }}</strong> · {{ e.title }}</span>
                  @if (user()!.role === 'student') {
                    <span class="text-s text-tertiary">Since {{ formatDate(e.enrolledAt) }}</span>
                  }
                </li>
              } @empty {
                <li class="text-tertiary">No courses yet.</li>
              }
            </ul>
          </section>
        }

        <section class="section">
          <h3 class="h4">Recent activity</h3>
          <ul class="rows">
            @for (a of user()!.activity; track a.id) {
              <li><span>{{ a.message }}</span><span class="text-s text-tertiary">{{ relativeTime(a.createdAt) }}</span></li>
            } @empty {
              <li class="text-tertiary">No recorded activity.</li>
            }
          </ul>
        </section>
      }

      <ng-container drawer-footer>
        @if (user()?.role === 'student') {
          <a class="btn btn-secondary" routerLink="/admin/enrollments" [queryParams]="{ studentId: userId() }">Manage enrollments</a>
        }
        <button type="button" class="btn btn-primary" [disabled]="!user()" (click)="edit.emit()">Edit details</button>
      </ng-container>
    </app-drawer>
  `,
  styles: `
    .hero { display: flex; gap: 16px; align-items: center; margin-bottom: 24px; }
    .badges { display: flex; gap: 8px; margin-top: 8px; }
    .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0 0 24px; padding: 16px; border-radius: var(--radius-md); background: var(--bg-subtle); }
    .facts dd { margin: 4px 0 0; }
    .section { margin-bottom: 24px; }
    .section .h4 { margin-bottom: 8px; }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border-default); }
    .rows li:last-child { border-bottom: 0; }
  `,
})
export class UserProfileDrawerComponent implements OnInit {
  private api = inject(AdminApi);

  userId = input.required<string>();
  closed = output<void>();
  edit = output<void>();

  readonly roles = USER_ROLE;
  readonly statuses = USER_STATUS;
  readonly formatDate = formatDate;
  readonly lastActive = lastActive;
  readonly relativeTime = relativeTime;

  user = signal<UserDetail | null>(null);
  error = signal<string | null>(null);

  ngOnInit(): void {
    this.api.getUser(this.userId()).subscribe({
      next: (user) => this.user.set(user),
      error: (err) => this.error.set(apiErrorMessage(err)),
    });
  }
}
