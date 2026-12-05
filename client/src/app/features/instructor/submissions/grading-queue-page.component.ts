import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import { InstructorCourse, SubmissionQueueItem } from '../../../core/models/instructor.models';
import { InstructorEventsService } from '../../../core/services/instructor-events.service';
import { ToastService } from '../../../core/services/toast.service';
import { SUBMISSION_STATUS } from '../../../core/utils/status';
import { RelativeTimePipe } from '../../../shared/pipes/relative-time.pipe';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination/pagination.component';

type QueueTab = 'needs_grading' | 'graded' | 'all';

@Component({
  selector: 'app-grading-queue-page',
  standalone: true,
  imports: [RouterLink, AvatarComponent, BadgeComponent, IconComponent, PaginationComponent, RelativeTimePipe],
  templateUrl: './grading-queue-page.component.html',
  styleUrl: './grading-queue-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GradingQueuePageComponent implements OnInit {
  private api = inject(InstructorApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(InstructorEventsService);
  private destroyRef = inject(DestroyRef);

  readonly limit = 20;
  readonly statusBadge = SUBMISSION_STATUS;

  filters = signal({ status: 'needs_grading' as QueueTab, courseId: '', assessmentId: '', q: '', page: 1 });
  searchText = signal('');
  courses = signal<InstructorCourse[]>([]);
  items = signal<SubmissionQueueItem[]>([]);
  counts = signal({ needsGrading: 0, graded: 0, all: 0 });
  total = signal(0);
  loading = signal(true);
  error = signal<string | null>(null);
  selected = signal<Set<string>>(new Set());
  bulkBusy = signal(false);

  allSelected = computed(() => this.items().length > 0 && this.items().every((i) => this.selected().has(i.id)));
  someSelected = computed(() => this.selected().size > 0 && !this.allSelected());

  selectedItems = computed(() => this.items().filter((i) => this.selected().has(i.id)));
  releasableIds = computed(() => this.selectedItems().filter((i) => i.status === 'graded' && !i.isReleased).map((i) => i.id));
  downloadableIds = computed(() => this.selectedItems().filter((i) => i.type === 'assignment').map((i) => i.id));

  private searchInput = new Subject<string>();

  ngOnInit(): void {
    this.api.listCourses({ limit: 100 }).subscribe({
      next: (res) => this.courses.set(res.items),
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const s = qp.get('status');
      const status: QueueTab = s === 'graded' || s === 'all' ? s : 'needs_grading';
      const next = {
        status,
        courseId: qp.get('courseId') ?? '',
        assessmentId: qp.get('assessmentId') ?? '',
        q: qp.get('q') ?? '',
        page: Math.max(1, Number(qp.get('page')) || 1),
      };
      this.filters.set(next);
      this.searchText.set(next.q);
      this.selected.set(new Set());
      this.load(next);
    });

    this.searchInput
      .pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.setParams({ q, page: 1 }));
  }

  onSearch(value: string): void {
    this.searchText.set(value);
    this.searchInput.next(value.trim());
  }

  setParams(patch: Partial<{ status: QueueTab; courseId: string; assessmentId: string; q: string; page: number }>): void {
    const merged = { ...this.filters(), ...patch };
    const queryParams: Record<string, string | number | null> = {
      status: merged.status === 'needs_grading' ? null : merged.status,
      courseId: merged.courseId || null,
      assessmentId: merged.assessmentId || null,
      q: merged.q || null,
      page: merged.page > 1 ? merged.page : null,
    };
    this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge' });
  }

  toggleRow(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  toggleAll(): void {
    if (this.allSelected()) this.selected.set(new Set());
    else this.selected.set(new Set(this.items().map((i) => i.id)));
  }

  clearSelection(): void {
    this.selected.set(new Set());
  }

  releaseSelected(): void {
    const ids = this.releasableIds();
    if (!ids.length) return;
    this.bulkBusy.set(true);
    this.api.releaseGrades(ids).subscribe({
      next: (res) => {
        this.bulkBusy.set(false);
        this.selected.set(new Set());
        this.toast.success(`Released ${res.released} grade${res.released === 1 ? '' : 's'}.`);
        this.load(this.filters());
      },
      error: (err) => {
        this.bulkBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  downloadSelected(): void {
    const ids = this.downloadableIds();
    if (!ids.length) return;
    this.bulkBusy.set(true);
    this.api.downloadSubmissionsZip(ids).subscribe({
      next: (blob) => {
        this.bulkBusy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `submissions-${Date.now()}.zip`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.bulkBusy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  private load(f: { status: QueueTab; courseId: string; assessmentId: string; q: string; page: number }): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listSubmissions({ ...f, limit: this.limit }).subscribe({
      next: (res) => {
        this.items.set(res.items);
        this.counts.set(res.counts);
        this.total.set(res.total);
        this.loading.set(false);
        this.events.refreshToGradeCount();
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
