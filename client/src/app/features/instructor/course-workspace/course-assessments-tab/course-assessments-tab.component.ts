import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { InstructorApi } from '../../../../core/api/instructor-api';
import { AssessmentSummary, AssessmentType, CourseModule } from '../../../../core/models/instructor.models';
import { ToastService } from '../../../../core/services/toast.service';
import { BadgeComponent } from '../../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { AssessmentDrawerComponent } from '../assessment-drawer/assessment-drawer.component';

interface AssessmentRow extends AssessmentSummary {
  moduleTitle: string;
}

@Component({
  selector: 'app-course-assessments-tab',
  standalone: true,
  imports: [DatePipe, RouterLink, BadgeComponent, IconComponent, ConfirmDialogComponent, AssessmentDrawerComponent],
  template: `
    <div class="assess-wrap">
      <div class="toolbar">
        <p class="text-secondary">Create assignments with rubrics or timed quizzes with auto-graded questions.</p>
        <span class="spacer"></span>
        <button type="button" class="btn btn-secondary" (click)="drawer.set({ id: null, type: 'quiz' })">
          <app-icon name="plus" [size]="16" /> New quiz
        </button>
        <button type="button" class="btn btn-primary" (click)="drawer.set({ id: null, type: 'assignment' })">
          <app-icon name="plus" [size]="16" /> New assignment
        </button>
      </div>

      <div class="table-card">
        <div class="table-scroll">
          <table class="table">
            <caption class="sr-only">Course assessments</caption>
            <thead>
              <tr>
                <th scope="col">Assessment</th>
                <th scope="col">Type</th>
                <th scope="col">Module</th>
                <th scope="col">Due date</th>
                <th scope="col">Max score</th>
                <th scope="col">Submissions</th>
                <th scope="col">Status</th>
                <th scope="col" class="col-actions"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (a of allAssessments(); track a.id) {
                <tr>
                  <td class="text-strong">{{ a.title }}</td>
                  <td>
                    <app-badge [tone]="a.type === 'quiz' ? 'violet' : 'brand'">
                      {{ a.type === 'quiz' ? 'Quiz' : 'Assignment' }}
                    </app-badge>
                  </td>
                  <td class="text-secondary">{{ a.moduleTitle }}</td>
                  <td class="text-secondary">{{ a.dueDate | date: 'MMM d, y · HH:mm' }}</td>
                  <td>{{ a.maxScore }} pts</td>
                  <td>
                    <a [routerLink]="['/instructor/submissions']" [queryParams]="{ courseId: courseId(), assessmentId: a.id }" class="link">
                      {{ a.submissionCount ?? 0 }} submissions
                    </a>
                  </td>
                  <td>
                    <app-badge [tone]="a.isPublished ? 'success' : 'warning'" [dot]="true">
                      {{ a.isPublished ? 'Published' : 'Draft' }}
                    </app-badge>
                  </td>
                  <td class="col-actions">
                    <div class="row-actions">
                      @if (!a.isPublished) {
                        <button type="button" class="btn btn-primary btn-sm" (click)="publish(a)">Publish</button>
                      }
                      <button type="button" class="btn btn-secondary btn-sm" (click)="drawer.set({ id: a.id, type: a.type })">Edit</button>
                      <button type="button" class="icon-btn" [disabled]="(a.submissionCount ?? 0) > 0" [title]="(a.submissionCount ?? 0) > 0 ? 'Cannot delete an assessment with submissions' : 'Delete'" aria-label="Delete assessment" (click)="deleting.set(a)">
                        <app-icon name="trash" [size]="16" />
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="empty-state">
                      <p class="h4">No assessments yet</p>
                      <p>Create an assignment or quiz for this course using the buttons above.</p>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    @if (drawer(); as d) {
      <app-assessment-drawer
        [courseId]="courseId()"
        [modules]="modules()"
        [assessmentId]="d.id"
        [initialType]="d.type"
        (closed)="drawer.set(null)"
        (saved)="onSaved($event)"
      />
    }

    @if (deleting(); as a) {
      <app-confirm-dialog
        title="Delete assessment?"
        [message]="'Permanently remove ' + a.title + '?'"
        confirmLabel="Delete"
        tone="danger"
        icon="trash"
        [busy]="busy()"
        (cancel)="deleting.set(null)"
        (confirm)="confirmDelete()"
      />
    }
  `,
  styles: `
    .assess-wrap { display: flex; flex-direction: column; gap: 16px; }
    .row-actions { display: inline-flex; align-items: center; gap: 6px; }
    .link { font-weight: 500; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CourseAssessmentsTabComponent {
  private api = inject(InstructorApi);
  private toast = inject(ToastService);

  courseId = input.required<string>();
  modules = input.required<CourseModule[]>();
  unassigned = input.required<AssessmentSummary[]>();
  changed = output<void>();

  drawer = signal<{ id: string | null; type: AssessmentType } | null>(null);
  deleting = signal<AssessmentRow | null>(null);
  busy = signal(false);

  allAssessments = computed<AssessmentRow[]>(() => {
    const fromMods = this.modules().flatMap((m) => m.assessments.map((a) => ({ ...a, moduleTitle: m.title })));
    const extra = this.unassigned().map((a) => ({ ...a, moduleTitle: 'Unassigned' }));
    return [...fromMods, ...extra].sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
  });

  publish(a: AssessmentRow): void {
    this.api.publishAssessment(a.id).subscribe({
      next: () => {
        this.toast.success(`"${a.title}" is now published.`);
        this.changed.emit();
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  confirmDelete(): void {
    const a = this.deleting();
    if (!a) return;
    this.busy.set(true);
    this.api.deleteAssessment(a.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.deleting.set(null);
        this.toast.success(`Deleted "${a.title}".`);
        this.changed.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  onSaved(keepOpen = false): void {
    if (!keepOpen) this.drawer.set(null);
    this.changed.emit();
  }
}
