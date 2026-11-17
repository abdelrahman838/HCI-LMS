import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { AdminApi } from '../api/admin-api';

/** Cross-page notifications for the admin area (e.g. refresh the sidebar's pending count). */
@Injectable({ providedIn: 'root' })
export class AdminEventsService {
  private api = inject(AdminApi);

  /** Fired after a course is created / updated from the drawer. */
  readonly coursesChanged = new Subject<void>();

  /** Pending-approval count shown in the sidebar badge. */
  readonly pendingCount = signal<number | null>(null);

  refreshPendingCount(): void {
    this.api.listUsers({ status: 'pending', limit: 1 }).subscribe({
      next: (res) => this.pendingCount.set(res.counts.pending),
      error: () => this.pendingCount.set(null),
    });
  }
}
