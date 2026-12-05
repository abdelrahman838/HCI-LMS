import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import { AssessmentSummary, CourseModule, InstructorCourse } from '../../../core/models/instructor.models';
import { ToastService } from '../../../core/services/toast.service';
import { dateRange, plural } from '../../../core/utils/format';
import { COURSE_STATUS } from '../../../core/utils/status';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { CourseCoverComponent } from '../../admin/courses/course-cover/course-cover.component';
import { CourseAssessmentsTabComponent } from './course-assessments-tab/course-assessments-tab.component';
import { CourseMaterialsTabComponent } from './course-materials-tab/course-materials-tab.component';

@Component({
  selector: 'app-course-workspace',
  standalone: true,
  imports: [
    RouterLink,
    BadgeComponent,
    IconComponent,
    ConfirmDialogComponent,
    CourseCoverComponent,
    CourseMaterialsTabComponent,
    CourseAssessmentsTabComponent,
  ],
  templateUrl: './course-workspace.component.html',
  styleUrl: './course-workspace.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CourseWorkspaceComponent implements OnInit {
  private api = inject(InstructorApi);
  private toast = inject(ToastService);

  courseId = input.required<string>();

  readonly statusBadge = COURSE_STATUS;
  readonly dateRange = dateRange;
  readonly plural = plural;

  course = signal<InstructorCourse | null>(null);
  modules = signal<CourseModule[]>([]);
  unassignedAssessments = signal<AssessmentSummary[]>([]);
  tab = signal<'materials' | 'assessments'>('materials');
  loading = signal(true);
  error = signal<string | null>(null);
  checklistError = signal<string[]>([]);
  confirmUnpublish = signal(false);
  busy = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      course: this.api.getCourse(this.courseId()),
      content: this.api.getCourseModules(this.courseId()),
    }).subscribe({
      next: ({ course, content }) => {
        this.course.set(course);
        this.modules.set(content.modules);
        this.unassignedAssessments.set(content.unassignedAssessments);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  publish(): void {
    const c = this.course();
    if (!c) return;
    this.busy.set(true);
    this.checklistError.set([]);
    this.api.publishCourse(c.id).subscribe({
      next: (updated) => {
        this.course.set(updated);
        this.busy.set(false);
        this.toast.success(`"${updated.title}" is now published.`);
      },
      error: (err) => {
        this.busy.set(false);
        const missing = (err?.error?.details?.missing as string[] | undefined) ?? [];
        if (missing.length) {
          this.checklistError.set(missing);
        } else {
          this.toast.error(apiErrorMessage(err));
        }
      },
    });
  }

  unpublish(confirm: boolean): void {
    const c = this.course();
    if (!c) return;
    this.busy.set(true);
    this.api.unpublishCourse(c.id, confirm).subscribe({
      next: (updated) => {
        this.course.set(updated);
        this.busy.set(false);
        this.confirmUnpublish.set(false);
        this.toast.success(`"${updated.title}" moved to draft.`);
      },
      error: (err) => {
        this.busy.set(false);
        if (err?.status === 409 && err?.error?.code === 'CONFIRMATION_REQUIRED') {
          this.confirmUnpublish.set(true);
        } else {
          this.toast.error(apiErrorMessage(err));
        }
      },
    });
  }

  formatChecklistItem(key: string): string {
    const labels: Record<string, string> = {
      title: 'Add a course title',
      description: 'Add a course description',
      instructor: 'Assign an instructor',
      module_with_published_material: 'Add at least 1 module containing a published material',
      valid_dates: 'Ensure end date is after start date',
    };
    return labels[key] ?? key.replace(/_/g, ' ');
  }
}
