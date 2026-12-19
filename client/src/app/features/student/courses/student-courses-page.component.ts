import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api/api-error';
import { StudentApi } from '../../../core/api/student-api';
import { StudentCourseCard } from '../../../core/models/student.models';

@Component({
  selector: 'app-student-courses-page',
  standalone: true,
  imports: [RouterLink, MatButtonModule, MatProgressBarModule],
  templateUrl: './student-courses-page.component.html',
  styleUrl: './student-courses-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentCoursesPageComponent implements OnInit {
  private api = inject(StudentApi);
  courses = signal<StudentCourseCard[]>([]);
  counts = signal({ all: 0, inProgress: 0, completed: 0 });
  status = signal('all');
  search = signal('');
  loading = signal(true);
  error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listCourses({ status: this.status(), q: this.search() }).subscribe({
      next: (result) => {
        this.courses.set(result.courses);
        this.counts.set(result.counts);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  updateSearch(value: string): void {
    this.search.set(value);
    this.load();
  }

  updateStatus(value: string): void {
    this.status.set(value);
    this.load();
  }
}
