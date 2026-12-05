import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import { StudentProgressDetail } from '../../../core/models/instructor.models';
import { ENGAGEMENT_STATUS } from '../../../core/utils/status';
import { ProgressFillDirective } from '../../../shared/directives/progress-fill.directive';
import { DurationPipe } from '../../../shared/pipes/duration.pipe';
import { RelativeTimePipe } from '../../../shared/pipes/relative-time.pipe';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { DrawerComponent } from '../../../shared/ui/drawer/drawer.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-student-progress-drawer',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    DrawerComponent,
    AvatarComponent,
    BadgeComponent,
    IconComponent,
    ProgressFillDirective,
    RelativeTimePipe,
    DurationPipe,
  ],
  template: `
    <app-drawer [title]="detail()?.student?.fullName || 'Student details'" [subtitle]="detail()?.student?.email || ''" [width]="580" (closed)="closed.emit()">
      @if (error()) {
        <div class="alert alert-danger" role="alert">
          <app-icon name="alert-triangle" [size]="18" />
          <div>{{ error() }}</div>
        </div>
      } @else if (loading()) {
        <div class="loading">
          <span class="skeleton" style="height: 60px"></span>
          <span class="skeleton" style="height: 120px"></span>
        </div>
      } @else {
        @if (detail(); as d) {
          <div class="drawer-body">
          <section class="summary-banner">
            <app-avatar [name]="d.student.fullName" [size]="44" />
            <div class="grow">
              <p class="text-strong">{{ d.summary.progressPct }}% course completion</p>
              <p class="text-s text-secondary">
                Grade avg: {{ d.summary.gradePct !== null ? (d.summary.gradePct | number: '1.0-1') + '% (' + d.summary.letter + ')' : 'Not graded yet' }}
                · Last active: {{ d.summary.lastActiveAt | relativeTime: 'active' }}
              </p>
            </div>
            <app-badge [tone]="engagementStatus[d.summary.status].tone" [dot]="true">{{ engagementStatus[d.summary.status].label }}</app-badge>
          </section>

          <section class="section">
            <h3 class="h4">Module progress</h3>
            @for (m of d.modules; track m.id) {
              <div class="mod-row">
                <div class="mod-top text-s">
                  <span class="text-strong">{{ m.title }}</span>
                  <span class="text-secondary">{{ m.completedMaterials }}/{{ m.totalMaterials }} ({{ m.progressPct }}%)</span>
                </div>
                <div class="track"><div class="fill" [appProgressFill]="m.progressPct" [progressTone]="m.progressPct === 100 ? 'success' : 'brand'"></div></div>
              </div>
            } @empty {
              <p class="text-s text-tertiary">No modules in this course.</p>
            }
          </section>

          <section class="section">
            <h3 class="h4">Assessments</h3>
            <ul class="list" role="list">
              @for (s of d.submissions; track s.assessmentId) {
                <li class="list-row">
                  <div class="grow">
                    <p class="text-strong">{{ s.title }}</p>
                    <p class="text-s text-tertiary">
                      {{ s.type === 'quiz' ? 'Quiz' : 'Assignment' }} · Due {{ s.dueDate | date: 'MMM d' }}
                      @if (s.isLate) { · Late }
                    </p>
                  </div>
                  <div class="right-col">
                    @if (s.score !== null) {
                      <span class="text-strong">{{ s.score }} / {{ s.maxScore }}</span>
                    } @else {
                      <span class="text-s text-tertiary">{{ s.status ? 'Submitted' : 'Pending' }}</span>
                    }
                    @if (s.submissionId) {
                      <a [routerLink]="['/instructor/submissions', s.submissionId]" class="text-s link">Open</a>
                    }
                  </div>
                </li>
              } @empty {
                <p class="text-s text-tertiary">No published assessments yet.</p>
              }
            </ul>
          </section>

          <section class="section">
            <h3 class="h4">Recent activity</h3>
            <ul class="list" role="list">
              @for (a of d.activity; track $index) {
                <li class="list-row">
                  <span class="grow text-s">{{ a.type.replace('_', ' ') }} @if (a.minutes > 0) { ({{ a.minutes | duration }}) }</span>
                  <span class="text-s text-tertiary">{{ a.createdAt | relativeTime }}</span>
                </li>
              } @empty {
                <p class="text-s text-tertiary">No recorded learning activity yet.</p>
              }
            </ul>
          </section>
        </div>
        }
      }
    </app-drawer>
  `,
  styles: `
    .loading { display: flex; flex-direction: column; gap: 12px; }
    .drawer-body { display: flex; flex-direction: column; gap: 22px; }
    .summary-banner { display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: var(--radius-lg); background: var(--bg-subtle); }
    .grow { flex: 1; min-width: 0; }
    .section { display: flex; flex-direction: column; gap: 10px; }
    .mod-row { display: flex; flex-direction: column; gap: 6px; }
    .mod-top { display: flex; justify-content: space-between; gap: 8px; }
    .track { height: 6px; border-radius: 3px; background: var(--border-default); overflow: hidden; }
    .fill { height: 100%; border-radius: 3px; }
    .list { list-style: none; margin: 0; padding: 0; }
    .list-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border-default); }
    .list-row:last-child { border-bottom: 0; }
    .right-col { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; }
    .link { color: var(--text-brand); font-weight: 500; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentProgressDrawerComponent implements OnInit {
  private api = inject(InstructorApi);

  courseId = input.required<string>();
  studentId = input.required<string>();
  closed = output<void>();

  readonly engagementStatus = ENGAGEMENT_STATUS;

  detail = signal<StudentProgressDetail | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);

  ngOnInit(): void {
    this.api.getStudentDetail(this.courseId(), this.studentId()).subscribe({
      next: (res) => {
        this.detail.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }
}
