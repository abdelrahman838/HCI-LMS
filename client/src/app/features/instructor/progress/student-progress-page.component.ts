import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import {
  CourseProgressQuery,
  CourseProgressResponse,
  EngagementStatus,
  InstructorCourse,
} from '../../../core/models/instructor.models';
import { ToastService } from '../../../core/services/toast.service';
import { ENGAGEMENT_STATUS } from '../../../core/utils/status';
import { ProgressFillDirective } from '../../../shared/directives/progress-fill.directive';
import { RelativeTimePipe } from '../../../shared/pipes/relative-time.pipe';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';
import { StatCardComponent } from '../../../shared/ui/stat-card/stat-card.component';
import { StudentProgressDrawerComponent } from './student-progress-drawer.component';

type Segment = 'all' | EngagementStatus;
type SortField = NonNullable<CourseProgressQuery['sort']>;

@Component({
  selector: 'app-student-progress-page',
  standalone: true,
  imports: [
    DecimalPipe,
    StatCardComponent,
    AvatarComponent,
    BadgeComponent,
    IconComponent,
    PaginationComponent,
    ProgressFillDirective,
    RelativeTimePipe,
    StudentProgressDrawerComponent,
  ],
  templateUrl: './student-progress-page.component.html',
  styleUrl: './student-progress-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentProgressPageComponent implements OnInit {
  private api = inject(InstructorApi);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);

  readonly limit = 20;
  readonly statusBadge = ENGAGEMENT_STATUS;
  readonly segments: { label: string; value: Segment }[] = [
    { label: 'All', value: 'all' },
    { label: 'On track', value: 'on_track' },
    { label: 'Watch', value: 'watch' },
    { label: 'At risk', value: 'at_risk' },
    { label: 'Inactive', value: 'inactive' },
  ];

  courses = signal<InstructorCourse[]>([]);
  selectedCourseId = signal('');
  filters = signal<{ segment: Segment; sort: SortField; q: string; page: number }>({
    segment: 'all',
    sort: 'name',
    q: '',
    page: 1,
  });
  searchText = signal('');

  data = signal<CourseProgressResponse | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);
  exporting = signal(false);
  selectedStudentId = signal<string | null>(null);

  atRiskTotal = computed(() => {
    const s = this.data()?.stats;
    return s ? s.atRisk + s.inactive : null;
  });

  maxGradeBucket = computed(() => {
    const dist = this.data()?.gradeDistribution ?? [];
    return Math.max(1, ...dist.map((d) => d.count));
  });

  private searchInput = new Subject<string>();

  ngOnInit(): void {
    this.api.listCourses({ limit: 100 }).subscribe({
      next: (res) => {
        this.courses.set(res.items);
        const paramCourse = this.route.snapshot.queryParamMap.get('courseId');
        const initial =
          paramCourse && res.items.some((c) => c.id === paramCourse)
            ? paramCourse
            : res.items.find((c) => c.status === 'published')?.id ?? res.items[0]?.id ?? '';
        if (initial && !paramCourse) {
          this.router.navigate([], { relativeTo: this.route, queryParams: { courseId: initial }, queryParamsHandling: 'merge', replaceUrl: true });
        } else if (!initial) {
          this.loading.set(false);
        }
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const courseId = qp.get('courseId') ?? '';
      const seg = (qp.get('segment') as Segment) || 'all';
      const sort = (qp.get('sort') as SortField) || 'name';
      const q = qp.get('q') ?? '';
      const page = Math.max(1, Number(qp.get('page')) || 1);
      this.selectedCourseId.set(courseId);
      this.filters.set({ segment: seg, sort, q, page });
      this.searchText.set(q);
      if (courseId) this.load(courseId, { segment: seg, sort, q, page });
    });

    this.searchInput
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.setParams({ q, page: 1 }));
  }

  onSearch(value: string): void {
    this.searchText.set(value);
    this.searchInput.next(value.trim());
  }

  selectCourse(courseId: string): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { courseId, page: null },
      queryParamsHandling: 'merge',
    });
  }

  setParams(patch: Partial<{ segment: Segment; sort: SortField; q: string; page: number }>): void {
    const merged = { ...this.filters(), ...patch };
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        segment: merged.segment === 'all' ? null : merged.segment,
        sort: merged.sort === 'name' ? null : merged.sort,
        q: merged.q || null,
        page: merged.page > 1 ? merged.page : null,
      },
      queryParamsHandling: 'merge',
    });
  }

  progressTone(pct: number): 'success' | 'brand' | 'warning' | 'danger' {
    if (pct >= 75) return 'success';
    if (pct >= 40) return 'brand';
    if (pct >= 20) return 'warning';
    return 'danger';
  }

  exportCsv(): void {
    const courseId = this.selectedCourseId();
    if (!courseId) return;
    this.exporting.set(true);
    this.api.exportCourseProgressCsv(courseId, this.filters()).subscribe({
      next: (blob) => {
        this.exporting.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${this.data()?.course.code || 'course'}-progress.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.exporting.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  private load(courseId: string, f: { segment: Segment; sort: SortField; q: string; page: number }): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getCourseProgress(courseId, { ...f, limit: this.limit }).subscribe({
      next: (res) => {
        this.data.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
