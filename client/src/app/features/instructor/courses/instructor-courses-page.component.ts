import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterOutlet } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, merge } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import { CourseStatus } from '../../../core/models/admin.models';
import { InstructorCourse, InstructorCourseCounts } from '../../../core/models/instructor.models';
import { InstructorEventsService } from '../../../core/services/instructor-events.service';
import { ToastService } from '../../../core/services/toast.service';
import { dateRange, plural } from '../../../core/utils/format';
import { COURSE_STATUS } from '../../../core/utils/status';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { MenuComponent, MenuItem } from '../../../shared/ui/menu/menu.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';
import { StatCardComponent } from '../../../shared/ui/stat-card/stat-card.component';
import { CourseCoverComponent } from '../../admin/courses/course-cover/course-cover.component';

interface Segment {
  label: string;
  status: CourseStatus | '';
  count: keyof InstructorCourseCounts;
}

@Component({
  selector: 'app-instructor-courses-page',
  standalone: true,
  imports: [
    RouterLink,
    RouterOutlet,
    StatCardComponent,
    BadgeComponent,
    IconComponent,
    MenuComponent,
    PaginationComponent,
    ConfirmDialogComponent,
    CourseCoverComponent,
  ],
  templateUrl: './instructor-courses-page.component.html',
  styleUrl: './instructor-courses-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstructorCoursesPageComponent implements OnInit {
  private api = inject(InstructorApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(InstructorEventsService);
  private destroyRef = inject(DestroyRef);

  readonly limit = 10;
  readonly statusBadge = COURSE_STATUS;
  readonly dateRange = dateRange;
  readonly plural = plural;
  readonly segments: Segment[] = [
    { label: 'All', status: '', count: 'all' },
    { label: 'Published', status: 'published', count: 'published' },
    { label: 'Drafts', status: 'draft', count: 'draft' },
    { label: 'Archived', status: 'archived', count: 'archived' },
  ];

  filters = signal({ status: '' as CourseStatus | '', q: '', page: 1 });
  searchText = signal('');
  courses = signal<InstructorCourse[]>([]);
  counts = signal<InstructorCourseCounts | null>(null);
  total = signal(0);
  loading = signal(true);
  error = signal<string | null>(null);
  busy = signal(false);
  unpublishing = signal<{ course: InstructorCourse; enrolledCount: number } | null>(null);

  hasFilters = computed(() => {
    const f = this.filters();
    return !!(f.status || f.q);
  });

  private searchInput = new Subject<string>();
  private refresh = new Subject<void>();

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const next = {
        status: (qp.get('status') as CourseStatus) || '',
        q: qp.get('q') ?? '',
        page: Math.max(1, Number(qp.get('page')) || 1),
      };
      this.filters.set(next);
      this.searchText.set(next.q);
      this.load(next);
    });

    this.searchInput
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.setParams({ q, page: 1 }));

    merge(this.refresh, this.events.coursesChanged)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load(this.filters()));
  }

  onSearch(value: string): void {
    this.searchText.set(value);
    this.searchInput.next(value.trim());
  }

  setParams(patch: Partial<{ status: CourseStatus | ''; q: string; page: number }>): void {
    const merged = { ...this.filters(), ...patch };
    const queryParams: Record<string, string | number | null> = {
      status: merged.status || null,
      q: merged.q || null,
      page: merged.page > 1 ? merged.page : null,
    };
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }

  clearFilters(): void {
    this.searchText.set('');
    this.router.navigate([], { relativeTo: this.route });
  }

  addCourse(): void {
    this.router.navigate(['new'], { relativeTo: this.route });
  }

  editCourse(course: InstructorCourse): void {
    this.router.navigate([course.id, 'edit'], { relativeTo: this.route });
  }

  menuItems(c: InstructorCourse): MenuItem[] {
    const items: MenuItem[] = [
      { label: 'Open workspace', icon: 'book', action: () => this.router.navigate(['/instructor/courses', c.id]) },
      { label: 'Edit details', icon: 'pencil', action: () => this.editCourse(c) },
      { label: 'Student progress', icon: 'bar-chart', action: () => this.router.navigate(['/instructor/progress'], { queryParams: { courseId: c.id } }) },
    ];
    if (c.status === 'draft') {
      items.push({ label: 'Publish course', icon: 'check-circle', divider: true, action: () => this.publish(c) });
    } else if (c.status === 'published') {
      items.push({ label: 'Unpublish to draft', icon: 'archive', tone: 'warning', divider: true, action: () => this.unpublish(c, false) });
    }
    items.push({ label: 'Duplicate as draft', icon: 'copy', action: () => this.duplicate(c) });
    return items;
  }

  publish(course: InstructorCourse): void {
    this.api.publishCourse(course.id).subscribe({
      next: () => {
        this.toast.success(`"${course.title}" is now published.`);
        this.refresh.next();
      },
      error: (err) => {
        const missing = (err?.error?.details?.missing as string[] | undefined) ?? [];
        if (missing.length) {
          this.toast.error(`Cannot publish yet — missing: ${missing.join(', ').replace(/_/g, ' ')}.`);
        } else {
          this.toast.error(apiErrorMessage(err));
        }
      },
    });
  }

  unpublish(course: InstructorCourse, confirm: boolean): void {
    this.busy.set(true);
    this.api.unpublishCourse(course.id, confirm).subscribe({
      next: () => {
        this.busy.set(false);
        this.unpublishing.set(null);
        this.toast.success(`"${course.title}" moved back to draft.`);
        this.refresh.next();
      },
      error: (err) => {
        this.busy.set(false);
        if (err?.status === 409 && err?.error?.code === 'CONFIRMATION_REQUIRED') {
          this.unpublishing.set({ course, enrolledCount: err.error?.details?.enrolledCount ?? course.enrolledCount });
        } else {
          this.unpublishing.set(null);
          this.toast.error(apiErrorMessage(err));
        }
      },
    });
  }

  duplicate(course: InstructorCourse): void {
    this.api.duplicateCourse(course.id).subscribe({
      next: (copy) => {
        this.toast.success(`Duplicated as "${copy.title}".`);
        this.refresh.next();
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  private load(f: { status: CourseStatus | ''; q: string; page: number }): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listCourses({ ...f, limit: this.limit }).subscribe({
      next: (res) => {
        this.courses.set(res.items);
        this.counts.set(res.counts);
        this.total.set(res.total);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
