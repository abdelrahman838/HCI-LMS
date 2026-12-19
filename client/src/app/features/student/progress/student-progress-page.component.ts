import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api/api-error';
import { StudentApi } from '../../../core/api/student-api';
import { StudentCourseGrades, StudentCourseProgress } from '../../../core/models/student.models';

@Component({
  selector: 'app-student-progress-page',
  standalone: true,
  imports: [CommonModule, RouterLink, MatButtonModule, MatProgressBarModule],
  templateUrl: './student-progress-page.component.html',
  styleUrl: './student-progress-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentProgressPageComponent implements OnInit {
  private api = inject(StudentApi);
  data = signal<StudentCourseProgress | null>(null);
  selectedGrades = signal<StudentCourseGrades | null>(null);
  loading = signal(true);
  error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getCourseProgress().subscribe({
      next: (data) => {
        this.data.set(data);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  showGrades(courseId: string): void {
    this.api.getCourseGrades(courseId).subscribe({
      next: (grades) => this.selectedGrades.set(grades),
      error: (err) => this.error.set(apiErrorMessage(err)),
    });
  }

  activityHeight(minutes: number): number {
    const values = this.data()?.weeklyActivity.map((item) => item.minutes) ?? [];
    const max = Math.max(1, ...values);
    return minutes > 0 ? Math.max(8, Math.round((minutes / max) * 100)) : 3;
  }
}
