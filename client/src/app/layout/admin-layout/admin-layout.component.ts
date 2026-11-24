import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AdminEventsService } from '../../core/services/admin-events.service';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { AvatarComponent } from '../../shared/ui/avatar/avatar.component';
import { IconComponent, IconName } from '../../shared/ui/icon/icon.component';
import { ToastContainerComponent } from '../../shared/ui/toast/toast-container.component';

interface NavLink {
  label: string;
  icon: IconName;
  route: string;
  exact?: boolean;
  badge?: 'pending';
}

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, AvatarComponent, ToastContainerComponent],
  templateUrl: './admin-layout.component.html',
  styleUrl: './admin-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayoutComponent implements OnInit {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private toast = inject(ToastService);
  readonly events = inject(AdminEventsService);
  readonly session = inject(SessionService);

  readonly menu: NavLink[] = [
    { label: 'Dashboard', icon: 'layout-grid', route: '/admin', exact: true },
    { label: 'Users', icon: 'users', route: '/admin/users', badge: 'pending' },
    { label: 'Courses', icon: 'book', route: '/admin/courses' },
    { label: 'Enrollments', icon: 'user-check', route: '/admin/enrollments' },
  ];

  title = signal('');
  crumbs = signal<string[]>([]);
  sidebarOpen = signal(false);

  ngOnInit(): void {
    this.updateHeader();
    this.events.refreshPendingCount();
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.updateHeader();
        this.sidebarOpen.set(false);
      });
  }

  search(value: string): void {
    const q = value.trim();
    if (q) this.router.navigate(['/admin/users'], { queryParams: { q } });
  }

  logout(): void {
    this.session.logout();
    this.router.navigate(['/login']);
  }

  notYetAvailable(feature: string): void {
    this.toast.info(`${feature} isn't available yet.`);
  }

  private updateHeader(): void {
    let snapshot = this.route.snapshot;
    while (snapshot.firstChild) snapshot = snapshot.firstChild;
    // Use the closest route that declares a title (drawer child routes inherit the page header).
    let current: typeof snapshot | null = snapshot;
    while (current && !current.data['title']) current = current.parent;
    const data = current?.data ?? {};
    this.title.set(data['title'] ?? '');
    this.crumbs.set(['Home', ...(data['crumb'] ? [data['crumb'] as string] : [])]);
  }
}
