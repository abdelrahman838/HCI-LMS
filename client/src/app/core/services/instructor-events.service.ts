import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { InstructorApi } from '../api/instructor-api';

/** Cross-page notifications for the instructor area (pending grading badge, course changes). */
@Injectable({ providedIn: 'root' })
export class InstructorEventsService {
  private api = inject(InstructorApi);

  readonly coursesChanged = new Subject<void>();
  readonly toGradeCount = signal<number | null>(null);

  refreshToGradeCount(): void {
    this.api.listSubmissions({ status: 'needs_grading', limit: 1 }).subscribe({
      next: (res) => this.toGradeCount.set(res.counts.needsGrading),
      error: () => this.toGradeCount.set(null),
    });
  }
}
