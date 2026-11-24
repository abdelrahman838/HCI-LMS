import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { BehaviorSubject, Observable, Subject, catchError, combineLatest, debounceTime, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { AdminApi } from '../../../core/api/admin-api';
import { apiErrorMessage } from '../../../core/api/api-error';
import { AdminUser, JoinedRange, UserCounts, UserQuery, UserRole, UserStatus } from '../../../core/models/admin.models';
import { AdminEventsService } from '../../../core/services/admin-events.service';
import { SessionService } from '../../../core/services/session.service';
import { ToastService } from '../../../core/services/toast.service';
import { downloadCsv } from '../../../core/utils/csv';
import { formatDate, lastActive, plural } from '../../../core/utils/format';
import { USER_ROLE, USER_STATUS } from '../../../core/utils/status';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { MenuComponent, MenuItem } from '../../../shared/ui/menu/menu.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';
import { DeleteUserModalComponent } from './delete-user-modal/delete-user-modal.component';
import { UserFormModalComponent } from './user-form-modal/user-form-modal.component';
import { UserProfileDrawerComponent } from './user-profile-drawer/user-profile-drawer.component';

const PAGE_SIZE = 10;

interface Filters {
  role: UserRole | '';
  status: UserStatus | '';
  q: string;
  joined: JoinedRange;
  page: number;
}

interface Tab {
  label: string;
  role: UserRole | '';
  status: UserStatus | '';
  count: keyof UserCounts;
}

type Dialog =
  | { kind: 'form'; user: AdminUser | null }
  | { kind: 'profile'; user: AdminUser }
  | { kind: 'delete'; user: AdminUser }
  | { kind: 'reject'; users: AdminUser[] }
  | { kind: 'deactivate'; users: AdminUser[] }
  | { kind: 'reactivate'; user: AdminUser }
  | { kind: 'reset'; user: AdminUser }
  | { kind: 'bulk-delete'; users: AdminUser[] };

function parseFilters(p: ParamMap): Filters {
  return {
    role: (p.get('role') as UserRole) ?? '',
    status: (p.get('status') as UserStatus) ?? '',
    q: p.get('q') ?? '',
    joined: (p.get('joined') as JoinedRange) ?? 'any',
    page: Math.max(1, Number(p.get('page')) || 1),
  };
}

@Component({
  selector: 'app-users-page',
  standalone: true,
  imports: [
    AvatarComponent,
    BadgeComponent,
    IconComponent,
    MenuComponent,
    PaginationComponent,
    ConfirmDialogComponent,
    DeleteUserModalComponent,
    UserFormModalComponent,
    UserProfileDrawerComponent,
  ],
  templateUrl: './users-page.component.html',
  styleUrl: './users-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsersPageComponent {
  private api = inject(AdminApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(AdminEventsService);
  readonly session = inject(SessionService);

  readonly roles = USER_ROLE;
  readonly statuses = USER_STATUS;
  readonly formatDate = formatDate;
  readonly lastActive = lastActive;
  readonly pageSize = PAGE_SIZE;

  readonly tabs: Tab[] = [
    { label: 'All users', role: '', status: '', count: 'all' },
    { label: 'Students', role: 'student', status: '', count: 'student' },
    { label: 'Instructors', role: 'instructor', status: '', count: 'instructor' },
    { label: 'Admins', role: 'admin', status: '', count: 'admin' },
    { label: 'Pending', role: '', status: 'pending', count: 'pending' },
    { label: 'Deactivated', role: '', status: 'deactivated', count: 'deactivated' },
  ];

  filters = signal<Filters>(parseFilters(this.route.snapshot.queryParamMap));
  users = signal<AdminUser[]>([]);
  total = signal(0);
  counts = signal<UserCounts | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);
  searchText = signal(this.filters().q);

  selected = signal<ReadonlyMap<string, AdminUser>>(new Map());
  dialog = signal<Dialog | null>(null);
  dialogBusy = signal(false);
  rowBusy = signal<ReadonlySet<string>>(new Set());
  exporting = signal(false);

  private reload$ = new BehaviorSubject<void>(undefined);
  private search$ = new Subject<string>();

  // --- selection --------------------------------------------------------
  selectedUsers = computed(() => [...this.selected().values()]);
  allSelected = computed(() => this.users().length > 0 && this.users().every((u) => this.selected().has(u.id)));
  someSelected = computed(() => this.selected().size > 0 && !this.allSelected());
  bulk = computed(() => {
    const users = this.selectedUsers();
    const notSelf = users.filter((u) => !this.session.isSelf(u.id));
    return {
      pending: users.filter((u) => u.status === 'pending'),
      deactivatable: notSelf.filter((u) => u.status === 'active'),
      deletable: notSelf,
    };
  });

  constructor() {
    combineLatest([this.route.queryParamMap, this.reload$])
      .pipe(
        map(([params]) => parseFilters(params)),
        tap((filters) => {
          if (filters.q !== this.filters().q || filters.role !== this.filters().role || filters.status !== this.filters().status) {
            this.selected.set(new Map());
          }
          this.filters.set(filters);
          this.searchText.set(filters.q);
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((f) =>
          this.api.listUsers({ ...f, limit: PAGE_SIZE }).pipe(
            catchError((err) => {
              this.error.set(apiErrorMessage(err, "We couldn't load users."));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (!res) return;
        // If the current page became empty (e.g. after deleting), step back one page.
        if (!res.items.length && res.page > 1) {
          this.setParams({ page: res.page - 1 });
          return;
        }
        this.users.set(res.items);
        this.total.set(res.total);
        this.counts.set(res.counts);
        // Keep selection objects fresh.
        this.selected.update((sel) => new Map([...sel].map(([id, u]) => [id, res.items.find((i) => i.id === id) ?? u])));
      });

    this.search$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((q) => this.setParams({ q: q.trim(), page: 1 }));
  }

  // --- filters ------------------------------------------------------------
  isTabActive(tab: Tab): boolean {
    const f = this.filters();
    return f.role === tab.role && f.status === tab.status;
  }

  selectTab(tab: Tab): void {
    this.setParams({ role: tab.role, status: tab.status, page: 1 });
  }

  onSearch(value: string): void {
    this.searchText.set(value);
    this.search$.next(value);
  }

  setParams(patch: Partial<Record<keyof Filters, string | number>>): void {
    const queryParams: Record<string, string | number | null> = {};
    for (const [key, value] of Object.entries(patch)) {
      queryParams[key] = value === '' || value === 'any' || (key === 'page' && value === 1) ? null : value;
    }
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  clearFilters(): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  hasFilters = computed(() => {
    const f = this.filters();
    return !!(f.q || f.role || f.status || f.joined !== 'any');
  });

  reload(): void {
    this.reload$.next();
    this.events.refreshPendingCount();
  }

  // --- selection ----------------------------------------------------------
  isSelected(id: string): boolean {
    return this.selected().has(id);
  }

  toggle(user: AdminUser): void {
    this.selected.update((sel) => {
      const next = new Map(sel);
      next.has(user.id) ? next.delete(user.id) : next.set(user.id, user);
      return next;
    });
  }

  toggleAll(): void {
    if (this.allSelected()) {
      this.selected.update((sel) => {
        const next = new Map(sel);
        this.users().forEach((u) => next.delete(u.id));
        return next;
      });
    } else {
      this.selected.update((sel) => new Map([...sel, ...this.users().map((u) => [u.id, u] as const)]));
    }
  }

  clearSelection(): void {
    this.selected.set(new Map());
  }

  // --- row actions --------------------------------------------------------
  menuFor(user: AdminUser): MenuItem[] {
    const self = this.session.isSelf(user.id);
    const items: MenuItem[] = [
      { label: 'View profile', icon: 'user', action: () => this.dialog.set({ kind: 'profile', user }) },
      { label: 'Edit details', icon: 'pencil', action: () => this.dialog.set({ kind: 'form', user }) },
      { label: 'Reset password', icon: 'lock', action: () => this.dialog.set({ kind: 'reset', user }) },
      {
        label: 'Manage enrollments',
        icon: 'book',
        disabled: user.role !== 'student',
        hint: user.role !== 'student' ? 'Only students can be enrolled in courses.' : undefined,
        action: () => this.router.navigate(['/admin/enrollments'], { queryParams: { studentId: user.id } }),
      },
    ];
    if (user.status === 'deactivated') {
      items.push({ label: 'Reactivate', icon: 'user-check', divider: true, action: () => this.dialog.set({ kind: 'reactivate', user }) });
    } else {
      items.push({
        label: 'Deactivate',
        icon: 'user-x',
        tone: 'warning',
        divider: true,
        disabled: self,
        hint: self ? "You can't deactivate your own account." : undefined,
        action: () => this.dialog.set({ kind: 'deactivate', users: [user] }),
      });
    }
    items.push({
      label: 'Delete user',
      icon: 'trash',
      tone: 'danger',
      disabled: self,
      hint: self ? "You can't delete your own account." : undefined,
      action: () => this.dialog.set({ kind: 'delete', user }),
    });
    return items;
  }

  isRowBusy(id: string): boolean {
    return this.rowBusy().has(id);
  }

  approve(users: AdminUser[]): void {
    this.markBusy(users, true);
    this.runBulk(users, (u) => this.api.setUserStatus(u.id, 'active'), {
      success: (n) => (n === 1 ? `${users[0].name}'s account approved — user notified by email.` : `${plural(n, 'account')} approved — users notified by email.`),
      done: () => this.markBusy(users, false),
    });
  }

  confirmReject(users: AdminUser[], reason: string): void {
    this.dialogBusy.set(true);
    this.runBulk(users, (u) => this.api.setUserStatus(u.id, 'rejected', reason || undefined), {
      success: (n) => `${plural(n, 'account')} rejected.`,
    });
  }

  confirmDeactivate(users: AdminUser[]): void {
    this.dialogBusy.set(true);
    this.runBulk(users, (u) => this.api.setUserStatus(u.id, 'deactivated'), {
      success: (n) => (n === 1 ? `${users[0].name} was deactivated.` : `${plural(n, 'user')} deactivated.`),
    });
  }

  confirmReactivate(user: AdminUser): void {
    this.dialogBusy.set(true);
    this.runBulk([user], (u) => this.api.setUserStatus(u.id, 'active'), { success: () => `${user.name} was reactivated.` });
  }

  confirmBulkDelete(users: AdminUser[]): void {
    this.dialogBusy.set(true);
    this.runBulk(users, (u) => this.api.deleteUser(u.id, u.email), { success: (n) => `${plural(n, 'user')} deleted.` });
  }

  confirmReset(user: AdminUser): void {
    this.dialogBusy.set(true);
    this.api.resetPassword(user.id).subscribe({
      next: () => {
        this.toast.success(`Password reset email sent to ${user.email}.`);
        this.closeDialog();
      },
      error: (err) => {
        this.dialogBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  onUserDeleted(): void {
    this.closeDialog();
    this.reload();
  }

  onUserSaved(): void {
    this.closeDialog();
    this.reload();
  }

  closeDialog(): void {
    this.dialog.set(null);
    this.dialogBusy.set(false);
  }

  /** Runs one request per user, reports successes / failures, then refreshes. */
  private runBulk(
    users: AdminUser[],
    request: (u: AdminUser) => Observable<unknown>,
    messages: { success: (count: number) => string; done?: () => void },
  ): void {
    forkJoin(
      users.map((u) =>
        request(u).pipe(
          map(() => ({ ok: true as const, user: u })),
          catchError((err) => of({ ok: false as const, user: u, message: apiErrorMessage(err) })),
        ),
      ),
    ).subscribe((results) => {
      const ok = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);
      if (ok.length) this.toast.success(messages.success(ok.length));
      if (failed.length) {
        const first = failed[0] as { message: string; user: AdminUser };
        this.toast.error(failed.length === 1 ? `${first.user.name}: ${first.message}` : `${failed.length} users couldn't be updated. ${first.message}`);
      }
      this.selected.update((sel) => {
        const next = new Map(sel);
        ok.forEach((r) => next.delete(r.user.id));
        return next;
      });
      messages.done?.();
      this.closeDialog();
      this.reload();
    });
  }

  private markBusy(users: AdminUser[], busy: boolean): void {
    this.rowBusy.update((set) => {
      const next = new Set(set);
      users.forEach((u) => (busy ? next.add(u.id) : next.delete(u.id)));
      return next;
    });
  }

  // --- export -------------------------------------------------------------
  exportCsv(): void {
    this.exporting.set(true);
    const f = this.filters();
    this.api.listUsers({ ...f, page: 1, limit: Math.max(this.total(), 1) }).subscribe({
      next: (res) => {
        downloadCsv(
          `users-${new Date().toISOString().slice(0, 10)}.csv`,
          ['ID', 'Name', 'Email', 'Role', 'Status', 'Courses', 'Joined', 'Last active'],
          res.items.map((u) => [u.id, u.name, u.email, u.role, u.status, u.coursesCount ?? '', u.joinedAt.slice(0, 10), u.lastActiveAt?.slice(0, 10) ?? '']),
        );
        this.toast.success(`Exported ${plural(res.items.length, 'user')}.`);
        this.exporting.set(false);
      },
      error: (err) => {
        this.toast.error(apiErrorMessage(err));
        this.exporting.set(false);
      },
    });
  }

  // --- template helpers ---------------------------------------------------
  names(users: AdminUser[]): string {
    return users.length === 1 ? users[0].name : plural(users.length, 'user');
  }
}
