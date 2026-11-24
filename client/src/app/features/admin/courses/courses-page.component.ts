import { ChangeDetectionStrategy, Component, inject, signal, computed } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router, RouterOutlet } from '@angular/router';
import { BehaviorSubject, Observable, Subject, catchError, combineLatest, debounceTime, map, merge, of, switchMap, tap } from 'rxjs';
import { AdminApi } from '../../../core/api/admin-api';
import { apiErrorMessage } from '../../../core/api/api-error';
import { AdminUser, COURSE_CATEGORIES, Course, CourseCounts, CourseStatus } from '../../../core/models/admin.models';
import { AdminEventsService } from '../../../core/services/admin-events.service';
import { ToastService } from '../../../core/services/toast.service';
import { dateRange } from '../../../core/utils/format';
import { COURSE_STATUS } from '../../../core/utils/status';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { MenuComponent, MenuItem } from '../../../shared/ui/menu/menu.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';
import { StatCardComponent } from '../../../shared/ui/stat-card/stat-card.component';
import { CourseCoverComponent } from './course-cover/course-cover.component';

const PAGE_SIZE = 8;

interface Filters {
  status: CourseStatus | '';
  q: string;
  category: string;
  instructorId: string;
  page: number;
}

type Dialog = { kind: 'archive'; course: Course } | { kind: 'restore'; course: Course } | { kind: 'delete'; course: Course };

function parseFilters(p: ParamMap): Filters {
  return {
    status: (p.get('status') as CourseStatus) ?? '',
    q: p.get('q') ?? '',
    category: p.get('category') ?? '',
    instructorId: p.get('instructorId') ?? '',
    page: Math.max(1, Number(p.get('page')) || 1),
  };
}

@Component({
  selector: 'app-courses-page',
  standalone: true,
  imports: [
    RouterOutlet,
    StatCardComponent,
    AvatarComponent,
    BadgeComponent,
    IconComponent,
    MenuComponent,
    PaginationComponent,
    ConfirmDialogComponent,
    CourseCoverComponent,
  ],
  templateUrl: './courses-page.component.html',
  styleUrl: './courses-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CoursesPageComponent {
  private api = inject(AdminApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(AdminEventsService);

  readonly statuses = COURSE_STATUS;
  readonly dateRange = dateRange;
  readonly pageSize = PAGE_SIZE;
  readonly segments: { label: string; status: CourseStatus | ''; count: keyof CourseCounts }[] = [
    { label: 'All', status: '', count: 'all' },
    { label: 'Published', status: 'published', count: 'published' },
    { label: 'Draft', status: 'draft', count: 'draft' },
    { label: 'Archived', status: 'archived', count: 'archived' },
  ];

  filters = signal<Filters>(parseFilters(this.route.snapshot.queryParamMap));
  courses = signal<Course[]>([]);
  total = signal(0);
  counts = signal<CourseCounts | null>(null);
  categories = signal<string[]>([...COURSE_CATEGORIES]);
  instructors = signal<AdminUser[]>([]);
  loading = signal(true);
  error = signal<string | null>(null);
  searchText = signal(this.filters().q);
  dialog = signal<Dialog | null>(null);
  dialogBusy = signal(false);

  hasFilters = computed(() => {
    const f = this.filters();
    return !!(f.q || f.status || f.category || f.instructorId);
  });

  private reload$ = new BehaviorSubject<void>(undefined);
  private search$ = new Subject<string>();

  constructor() {
    combineLatest([this.route.queryParamMap, merge(this.reload$, this.events.coursesChanged)])
      .pipe(
        map(([params]) => parseFilters(params)),
        tap((filters) => {
          this.filters.set(filters);
          this.searchText.set(filters.q);
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((f) =>
          this.api.listCourses({ ...f, limit: PAGE_SIZE }).pipe(
            catchError((err) => {
              this.error.set(apiErrorMessage(err, "We couldn't load courses."));
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.loading.set(false);
        if (!res) return;
        if (!res.items.length && res.page > 1) {
          this.setParams({ page: res.page - 1 });
          return;
        }
        this.courses.set(res.items);
        this.total.set(res.total);
        this.counts.set(res.counts);
        this.categories.set([...new Set([...COURSE_CATEGORIES, ...res.categories])]);
      });

    this.search$.pipe(debounceTime(300), takeUntilDestroyed()).subscribe((q) => this.setParams({ q: q.trim(), page: 1 }));

    this.api.listUsers({ role: 'instructor', status: 'active', limit: 200 }).subscribe({
      next: (res) => this.instructors.set(res.items),
    });
  }

  setParams(patch: Partial<Record<keyof Filters, string | number>>): void {
    const queryParams: Record<string, string | number | null> = {};
    for (const [key, value] of Object.entries(patch)) {
      queryParams[key] = value === '' || (key === 'page' && value === 1) ? null : value;
    }
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  clearFilters(): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  onSearch(value: string): void {
    this.searchText.set(value);
    this.search$.next(value);
  }

  // --- actions --------------------------------------------------------------
  addCourse(): void {
    this.router.navigate(['new'], { relativeTo: this.route, queryParamsHandling: 'preserve' });
  }

  edit(course: Course): void {
    this.router.navigate([course.id, 'edit'], { relativeTo: this.route, queryParamsHandling: 'preserve' });
  }

  enroll(course: Course): void {
    this.router.navigate(['/admin/enrollments'], { queryParams: { courseId: course.id } });
  }

  menuFor(course: Course): MenuItem[] {
    return [
      { label: 'Duplicate', icon: 'copy', action: () => this.duplicate(course) },
      {
        label: 'View as student',
        icon: 'eye',
        disabled: true,
        hint: 'Available once the student course pages are built.',
        action: () => undefined,
      },
      {
        label: 'Delete course',
        icon: 'trash',
        tone: 'danger',
        divider: true,
        disabled: course.enrolledCount > 0,
        hint: course.enrolledCount > 0 ? 'Only courses without enrollments can be deleted. Archive it instead.' : undefined,
        action: () => this.dialog.set({ kind: 'delete', course }),
      },
    ];
  }

  duplicate(course: Course): void {
    this.api.duplicateCourse(course.id).subscribe({
      next: (copy) => {
        this.toast.success(`Created "${copy.title}" as a draft.`);
        this.reload$.next();
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  confirmArchive(course: Course): void {
    this.run(this.api.archiveCourse(course.id), `"${course.title}" was archived.`);
  }

  confirmRestore(course: Course): void {
    this.run(this.api.restoreCourse(course.id, !!course.instructor), `"${course.title}" was restored.`);
  }

  confirmDelete(course: Course): void {
    this.run(this.api.deleteCourse(course.id), `"${course.title}" was deleted.`);
  }

  closeDialog(): void {
    this.dialog.set(null);
    this.dialogBusy.set(false);
  }

  private run(request: Observable<unknown>, success: string): void {
    this.dialogBusy.set(true);
    request.subscribe({
      next: () => {
        this.toast.success(success);
        this.closeDialog();
        this.reload$.next();
      },
      error: (err) => {
        this.dialogBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  fillPct(course: Course): number {
    return course.capacity ? Math.min(100, (course.enrolledCount / course.capacity) * 100) : 0;
  }
}
