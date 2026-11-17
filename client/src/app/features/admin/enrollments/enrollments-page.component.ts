import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, of, switchMap, tap } from 'rxjs';
import { AdminApi } from '../../../core/api/admin-api';
import { apiErrorMessage } from '../../../core/api/api-error';
import { AdminUser, Course, EnrollResult, Enrollment, STUDENT_PROGRAMS, UserDetail } from '../../../core/models/admin.models';
import { ToastService } from '../../../core/services/toast.service';
import { downloadCsv } from '../../../core/utils/csv';
import { formatShortDate, plural } from '../../../core/utils/format';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';
import { ImportCsvModalComponent } from './import-csv-modal/import-csv-modal.component';

const AVAILABLE_PAGE = 8;
const ENROLLED_PAGE = 8;

interface AvailableFilters {
  q: string;
  year: number | null;
  program: string;
  page: number;
}

@Component({
  selector: 'app-enrollments-page',
  standalone: true,
  imports: [RouterLink, AvatarComponent, BadgeComponent, IconComponent, PaginationComponent, ConfirmDialogComponent, ImportCsvModalComponent],
  templateUrl: './enrollments-page.component.html',
  styleUrl: './enrollments-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EnrollmentsPageComponent {
  private api = inject(AdminApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);

  readonly programs = STUDENT_PROGRAMS;
  readonly availablePageSize = AVAILABLE_PAGE;
  readonly formatShortDate = formatShortDate;
  readonly plural = plural;

  // --- course -----------------------------------------------------------------
  courses = signal<Course[]>([]);
  courseId = signal<string>('');
  course = computed(() => this.courses().find((c) => c.id === this.courseId()) ?? null);
  seatsLeft = computed(() => {
    const c = this.course();
    return c ? Math.max(0, c.capacity - c.enrolledCount) : 0;
  });
  fillPct = computed(() => {
    const c = this.course();
    return c && c.capacity ? Math.min(100, (c.enrolledCount / c.capacity) * 100) : 0;
  });
  coursesError = signal<string | null>(null);

  // --- student focus (from "Manage enrollments" in the users table) ------------
  focusStudent = signal<UserDetail | null>(null);
  focusBusy = signal(false);
  focusEnrolledHere = computed(() => {
    const s = this.focusStudent();
    return !!s && s.enrollments.some((e) => e.courseId === this.courseId());
  });

  // --- available students ------------------------------------------------------
  availableFilters = signal<AvailableFilters>({ q: '', year: null, program: '', page: 1 });
  available = signal<AdminUser[]>([]);
  availableTotal = signal(0);
  availableLoading = signal(false);
  availableError = signal<string | null>(null);
  selected = signal<ReadonlyMap<string, AdminUser>>(new Map());
  allOnPageSelected = computed(() => this.available().length > 0 && this.available().every((u) => this.selected().has(u.id)));
  someOnPageSelected = computed(() => this.available().some((u) => this.selected().has(u.id)) && !this.allOnPageSelected());
  overCapacity = computed(() => this.selected().size > this.seatsLeft());
  archived = computed(() => this.course()?.status === 'archived');
  canEnroll = computed(() => this.selected().size > 0 && !this.overCapacity() && !this.archived() && !this.enrolling());
  enrolling = signal(false);

  // --- enrolled students -------------------------------------------------------
  enrolledQuery = signal('');
  enrolled = signal<Enrollment[]>([]);
  enrolledTotal = signal(0);
  enrolledPage = signal(1);
  enrolledLoading = signal(false);
  hasMoreEnrolled = computed(() => this.enrolled().length < this.enrolledTotal());

  removing = signal<Enrollment | null>(null);
  removeBusy = signal(false);
  importOpen = signal(false);
  exporting = signal(false);

  private available$ = new Subject<void>();
  private enrolled$ = new Subject<{ append: boolean }>();
  private availableSearch$ = new Subject<string>();
  private enrolledSearch$ = new Subject<string>();

  constructor() {
    // Available students: active students not in the course.
    this.available$
      .pipe(
        tap(() => {
          this.availableLoading.set(true);
          this.availableError.set(null);
        }),
        switchMap(() => {
          const f = this.availableFilters();
          return this.api
            .listUsers({ role: 'student', status: 'active', notEnrolledIn: this.courseId(), q: f.q, year: f.year, program: f.program, page: f.page, limit: AVAILABLE_PAGE })
            .pipe(
              catchError((err) => {
                this.availableError.set(apiErrorMessage(err, "We couldn't load students."));
                return of(null);
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.availableLoading.set(false);
        if (!res) return;
        if (!res.items.length && res.page > 1) {
          this.setAvailable({ page: res.page - 1 });
          return;
        }
        this.available.set(res.items);
        this.availableTotal.set(res.total);
      });

    // Enrolled students: paged with "load more".
    this.enrolled$
      .pipe(
        tap(() => this.enrolledLoading.set(true)),
        switchMap(({ append }) =>
          this.api.listEnrollments(this.courseId(), { q: this.enrolledQuery(), page: this.enrolledPage(), limit: ENROLLED_PAGE }).pipe(
            catchError((err) => {
              this.toast.error(apiErrorMessage(err, "We couldn't load enrolled students."));
              return of(null);
            }),
            tap((res) => res && (append ? this.enrolled.update((list) => [...list, ...res.items]) : this.enrolled.set(res.items))),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.enrolledLoading.set(false);
        if (res) this.enrolledTotal.set(res.total);
      });

    this.availableSearch$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((q) => this.setAvailable({ q: q.trim(), page: 1 }));
    this.enrolledSearch$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((q) => {
      this.enrolledQuery.set(q.trim());
      this.reloadEnrolled();
    });

    this.loadCourses();

    const studentId = this.route.snapshot.queryParamMap.get('studentId');
    if (studentId) this.loadFocusStudent(studentId);
  }

  // --- course selection ----------------------------------------------------------
  private loadCourses(): void {
    this.api.listCourses({ limit: 500 }).subscribe({
      next: (res) => {
        this.courses.set(res.items);
        const requested = this.route.snapshot.queryParamMap.get('courseId');
        const initial = res.items.find((c) => c.id === requested) ?? res.items.find((c) => c.status !== 'archived') ?? res.items[0];
        if (initial) this.selectCourse(initial.id, false);
      },
      error: (err) => this.coursesError.set(apiErrorMessage(err, "We couldn't load courses.")),
    });
  }

  selectCourse(id: string, updateUrl = true): void {
    this.courseId.set(id);
    this.selected.set(new Map());
    this.availableFilters.update((f) => ({ ...f, page: 1 }));
    this.enrolledQuery.set('');
    if (updateUrl) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { courseId: id }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    this.available$.next();
    this.reloadEnrolled();
  }

  private refreshCourse(updated?: Course): void {
    if (updated) {
      this.courses.update((list) => list.map((c) => (c.id === updated.id ? updated : c)));
      return;
    }
    this.api.getCourse(this.courseId()).subscribe((c) => this.refreshCourse(c));
  }

  // --- available ----------------------------------------------------------------
  setAvailable(patch: Partial<AvailableFilters>): void {
    this.availableFilters.update((f) => ({ ...f, ...patch }));
    this.available$.next();
  }

  onAvailableSearch(value: string): void {
    this.availableSearch$.next(value);
  }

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

  togglePage(): void {
    const all = this.allOnPageSelected();
    this.selected.update((sel) => {
      const next = new Map(sel);
      this.available().forEach((u) => (all ? next.delete(u.id) : next.set(u.id, u)));
      return next;
    });
  }

  clearSelection(): void {
    this.selected.set(new Map());
  }

  enrollSelected(): void {
    if (!this.canEnroll()) return;
    const ids = [...this.selected().keys()];
    const course = this.course()!;
    this.enrolling.set(true);
    this.api.enrollStudents(course.id, ids).subscribe({
      next: (res) => {
        this.toast.success(`${plural(res.enrolled, 'student')} enrolled in ${course.code} and notified by email.`);
        this.enrolling.set(false);
        this.afterEnroll(res);
      },
      error: (err) => {
        this.enrolling.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  afterEnroll(res: EnrollResult): void {
    this.importOpen.set(false);
    this.selected.set(new Map());
    this.refreshCourse(res.course);
    this.available$.next();
    this.reloadEnrolled();
    this.reloadFocusStudent();
  }

  // --- enrolled -----------------------------------------------------------------
  onEnrolledSearch(value: string): void {
    this.enrolledSearch$.next(value);
  }

  reloadEnrolled(): void {
    this.enrolledPage.set(1);
    this.enrolled$.next({ append: false });
  }

  loadMoreEnrolled(): void {
    this.enrolledPage.update((p) => p + 1);
    this.enrolled$.next({ append: true });
  }

  confirmRemove(): void {
    const row = this.removing();
    const course = this.course();
    if (!row || !course) return;
    this.removeBusy.set(true);
    this.api.removeEnrollment(course.id, row.studentId).subscribe({
      next: () => {
        this.toast.success(`${row.name} was removed from ${course.code}.`);
        this.removeBusy.set(false);
        this.removing.set(null);
        this.refreshCourse();
        this.available$.next();
        this.reloadEnrolled();
        this.reloadFocusStudent();
      },
      error: (err) => {
        this.removeBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  exportEnrolled(): void {
    const course = this.course();
    if (!course) return;
    this.exporting.set(true);
    this.api.listEnrollments(course.id, { page: 1, limit: Math.max(this.enrolledTotal(), 1) }).subscribe({
      next: (res) => {
        downloadCsv(
          `${course.code}-enrollments.csv`,
          ['Student ID', 'Name', 'Email', 'Enrolled at'],
          res.items.map((e) => [e.studentId, e.name, e.email, e.enrolledAt.slice(0, 10)]),
        );
        this.exporting.set(false);
      },
      error: (err) => {
        this.exporting.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  // --- student focus -------------------------------------------------------------
  private loadFocusStudent(id: string): void {
    this.api.getUser(id).subscribe({
      next: (user) => this.focusStudent.set(user.role === 'student' ? user : null),
      error: () => this.focusStudent.set(null),
    });
  }

  private reloadFocusStudent(): void {
    const s = this.focusStudent();
    if (s) this.loadFocusStudent(s.id);
  }

  enrollFocusStudent(): void {
    const s = this.focusStudent();
    const course = this.course();
    if (!s || !course) return;
    this.focusBusy.set(true);
    this.api.enrollStudents(course.id, [s.id]).subscribe({
      next: (res) => {
        this.focusBusy.set(false);
        this.toast.success(`${s.name} was enrolled in ${course.code}.`);
        this.afterEnroll(res);
      },
      error: (err) => {
        this.focusBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  removeFocusFrom(courseId: string): void {
    const s = this.focusStudent();
    if (!s) return;
    if (courseId !== this.courseId()) this.selectCourse(courseId);
    this.removing.set({ studentId: s.id, name: s.name, email: s.email, enrolledAt: '' });
  }

  clearFocus(): void {
    this.focusStudent.set(null);
    this.router.navigate([], { relativeTo: this.route, queryParams: { studentId: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
