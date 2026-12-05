import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { SessionService } from '../../core/services/session.service';
import { AvatarComponent } from '../../shared/ui/avatar/avatar.component';
import { IconComponent, IconName } from '../../shared/ui/icon/icon.component';
import { ToastContainerComponent } from '../../shared/ui/toast/toast-container.component';

interface NavLink {
  label: string;
  icon: IconName;
  route: string;
  exact?: boolean;
}

@Component({
  selector: 'app-student-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, AvatarComponent, ToastContainerComponent],
  templateUrl: './student-layout.component.html',
  styleUrl: './student-layout.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentLayoutComponent implements OnInit {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  readonly session = inject(SessionService);

  readonly menu: NavLink[] = [
    { label: 'Dashboard', icon: 'layout-grid', route: '/student', exact: true },
    { label: 'My Courses', icon: 'book', route: '/student/courses' },
    { label: 'Assessments', icon: 'clipboard-check', route: '/student/assessments' },
    { label: 'My Progress', icon: 'bar-chart', route: '/student/progress' },
  ];

  title = signal('My learning');
  crumbs = signal<string[]>(['Home']);
  sidebarOpen = signal(false);

  ngOnInit(): void {
    this.updateHeader();
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.updateHeader();
        this.sidebarOpen.set(false);
      });
  }

  logout(): void {
    this.session.logout();
    this.router.navigate(['/login']);
  }

  private updateHeader(): void {
    let snapshot = this.route.snapshot;
    while (snapshot.firstChild) snapshot = snapshot.firstChild;
    let current: typeof snapshot | null = snapshot;
    while (current && !current.data['title']) current = current.parent;
    const data = current?.data ?? {};
    this.title.set(data['title'] ?? 'My learning');
    this.crumbs.set(['Home', ...(data['crumb'] ? [data['crumb'] as string] : [])]);
  }
}