import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminApi } from '../../../core/api/admin-api';
import { apiErrorMessage } from '../../../core/api/api-error';
import { ActivityType, AdminUser, AttentionReason, DashboardData } from '../../../core/models/admin.models';
import { AdminEventsService } from '../../../core/services/admin-events.service';
import { ToastService } from '../../../core/services/toast.service';
import { relativeTime } from '../../../core/utils/format';
import { USER_ROLE } from '../../../core/utils/status';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent, BadgeTone } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent, IconName } from '../../../shared/ui/icon/icon.component';
import { StatCardComponent } from '../../../shared/ui/stat-card/stat-card.component';

const ACTIVITY_ICON: Record<ActivityType, { icon: IconName; tone: string }> = {
  course_created: { icon: 'book', tone: 'violet' },
  course_updated: { icon: 'pencil', tone: 'violet' },
  course_archived: { icon: 'archive', tone: 'violet' },
  enrolled: { icon: 'user-plus', tone: 'success' },
  unenrolled: { icon: 'user-x', tone: 'accent' },
  user_approved: { icon: 'user-check', tone: 'success' },
  user_rejected: { icon: 'user-x', tone: 'danger' },
  user_deactivated: { icon: 'user-x', tone: 'accent' },
  user_reactivated: { icon: 'user-check', tone: 'success' },
  user_deleted: { icon: 'trash', tone: 'danger' },
  other: { icon: 'info', tone: 'violet' },
};

const ATTENTION: Record<AttentionReason, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'warning' },
  almost_full: { label: 'Almost full', tone: 'danger' },
  needs_instructor: { label: 'Needs instructor', tone: 'danger' },
  no_content: { label: 'No content', tone: 'warning' },
};

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [RouterLink, StatCardComponent, AvatarComponent, BadgeComponent, IconComponent, ConfirmDialogComponent],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDashboardComponent implements OnInit {
  private api = inject(AdminApi);
  private toast = inject(ToastService);
  private events = inject(AdminEventsService);

  readonly roles = USER_ROLE;
  readonly activityIcon = ACTIVITY_ICON;
  readonly attention = ATTENTION;
  readonly relativeTime = relativeTime;

  data = signal<DashboardData | null>(null);
  error = signal<string | null>(null);
  busyIds = signal<ReadonlySet<string>>(new Set());
  rejecting = signal<AdminUser | null>(null);
  rejectBusy = signal(false);

  roleBars = computed(() => {
    const roles = this.data()?.usersByRole;
    if (!roles) return [];
    const total = roles.students + roles.instructors + roles.admins || 1;
    return [
      { label: 'Students', value: roles.students, role: 'student' },
      { label: 'Instructors', value: roles.instructors, role: 'instructor' },
      { label: 'Admins', value: roles.admins, role: 'admin' },
    ].map((bar) => {
      const pct = (bar.value / total) * 100;
      return { ...bar, pct, rounded: Math.round(pct) };
    });
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set(null);
    this.api.getDashboard().subscribe({
      next: (data) => this.data.set(data),
      error: (err) => this.error.set(apiErrorMessage(err, "We couldn't load the dashboard.")),
    });
  }

  isBusy(id: string): boolean {
    return this.busyIds().has(id);
  }

  approve(user: AdminUser): void {
    this.setBusy(user.id, true);
    this.api.setUserStatus(user.id, 'active').subscribe({
      next: () => {
        this.toast.success(`${user.name}'s account approved — user notified by email.`);
        this.afterChange(user.id);
      },
      error: (err) => {
        this.setBusy(user.id, false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  confirmReject(reason: string): void {
    const user = this.rejecting();
    if (!user) return;
    this.rejectBusy.set(true);
    this.api.setUserStatus(user.id, 'rejected', reason || undefined).subscribe({
      next: () => {
        this.toast.success(`${user.name}'s account was rejected.`);
        this.rejectBusy.set(false);
        this.rejecting.set(null);
        this.afterChange(user.id);
      },
      error: (err) => {
        this.rejectBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  private afterChange(id: string): void {
    // Optimistically drop the row, then refresh the numbers.
    this.data.update((d) => (d ? { ...d, pendingUsers: d.pendingUsers.filter((u) => u.id !== id) } : d));
    this.setBusy(id, false);
    this.events.refreshPendingCount();
    this.load();
  }

  private setBusy(id: string, busy: boolean): void {
    this.busyIds.update((set) => {
      const next = new Set(set);
      busy ? next.add(id) : next.delete(id);
      return next;
    });
  }
}
