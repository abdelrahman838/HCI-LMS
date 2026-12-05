import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { InstructorApi } from '../../../core/api/instructor-api';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorDashboardData } from '../../../core/models/instructor.models';
import { COURSE_STATUS, ENGAGEMENT_STATUS } from '../../../core/utils/status';
import { ProgressFillDirective } from '../../../shared/directives/progress-fill.directive';
import { RelativeTimePipe } from '../../../shared/pipes/relative-time.pipe';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { StatCardComponent } from '../../../shared/ui/stat-card/stat-card.component';
import { CourseCoverComponent } from '../../admin/courses/course-cover/course-cover.component';

@Component({
  selector: 'app-instructor-dashboard',
  standalone: true,
  imports: [
    RouterLink,
    DatePipe,
    StatCardComponent,
    AvatarComponent,
    BadgeComponent,
    IconComponent,
    CourseCoverComponent,
    RelativeTimePipe,
    ProgressFillDirective,
  ],
  templateUrl: './instructor-dashboard.component.html',
  styleUrl: './instructor-dashboard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstructorDashboardComponent implements OnInit {
  private api = inject(InstructorApi);

  readonly courseStatus = COURSE_STATUS;
  readonly engagementStatus = ENGAGEMENT_STATUS;

  data = signal<InstructorDashboardData | null>(null);
  error = signal<string | null>(null);

  weeklyBars = computed(() => {
    const weeks = this.data()?.weeklyActive ?? [];
    const max = Math.max(1, ...weeks.map((w) => w.activeStudents));
    return weeks.map((w, idx) => ({
      label: `W${idx + 1}`,
      weekStart: w.weekStart,
      activeStudents: w.activeStudents,
      pct: Math.round((w.activeStudents / max) * 100),
    }));
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set(null);
    this.api.getDashboard().subscribe({
      next: (res) => this.data.set(res),
      error: (err) => this.error.set(apiErrorMessage(err)),
    });
  }
}
