import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { apiErrorMessage } from '../../../core/api/api-error';
import { StudentApi } from '../../../core/api/student-api';
import { StudentCourse, StudentCourseModules, StudentMaterial } from '../../../core/models/student.models';
import { ToastService } from '../../../core/services/toast.service';
import { videoEmbedUrl } from '../../../core/utils/video';
import { environment } from '../../../../environments/environment';

@Component({
  selector: 'app-student-course-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './student-course-detail.component.html',
  styleUrl: './student-course-detail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentCourseDetailComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private api = inject(StudentApi);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);
  private sanitizer = inject(DomSanitizer);

  course = signal<StudentCourse | null>(null);
  content = signal<StudentCourseModules | null>(null);
  material = signal<StudentMaterial | null>(null);
  /** Player URL for YouTube / Vimeo links; null for direct video files. */
  embedUrl = computed(() => {
    const url = videoEmbedUrl(this.material()?.url);
    // Safe to trust: videoEmbedUrl only returns fixed player hosts with a validated video id.
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });
  loading = signal(true);
  busy = signal(false);
  error = signal<string | null>(null);
  gradesOpen = signal(false);
  gradeData = signal<{ gradePct: number | null; letter: string | null; items: { id: string; title: string; type: string; score: number | null; maxScore: number }[] } | null>(null);

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('courseId');
      if (id) {
        this.material.set(null);
        this.load(id);
      }
    });
  }

  load(courseId: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.getCourse(courseId).subscribe({
      next: (course) => {
        this.course.set(course);
        this.api.getCourseModules(courseId).subscribe({
          next: (content) => {
            this.content.set(content);
            this.loading.set(false);
            if (!this.material()) {
              const first = content.modules.flatMap((module) => module.materials).find((item) => !item.isCompleted)
                ?? content.modules.flatMap((module) => module.materials)[0];
              if (first) this.openMaterial(first.id);
            }

          },
          error: (err) => {
            this.error.set(apiErrorMessage(err));
            this.loading.set(false);
          },
        });
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  retry(): void {
    const courseId = this.route.snapshot.paramMap.get('courseId');
    if (courseId) this.load(courseId);
  }

  openMaterial(id: string): void {
    this.material.set(null);
    this.api.getMaterial(id).subscribe({
      next: (material) => this.material.set(material),
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  markComplete(): void {
    const course = this.course();
    const material = this.material();
    if (!course || !material || this.busy()) return;
    this.busy.set(true);
    this.api.updateProgress(course.enrollmentId, material.id, !material.isCompleted).subscribe({
      next: () => {
        this.material.update((current) => current ? { ...current, isCompleted: !current.isCompleted } : current);
        this.toast.success(material.isCompleted ? 'Material marked as incomplete.' : 'Material marked as complete.');
        this.load(course.id);
      },
      error: (err) => {
        this.toast.error(apiErrorMessage(err));
        this.busy.set(false);
      },
      complete: () => this.busy.set(false),
    });
  }

  toggleGrades(): void {
    const courseId = this.course()?.id;
    if (!courseId) return;
    if (this.gradeData()) {
      this.gradesOpen.update((open) => !open);
      return;
    }
    this.api.getCourseGrades(courseId).subscribe({
      next: (grades) => {
        this.gradeData.set(grades);
        this.gradesOpen.set(true);
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  fileUrl(path: string | null): string | null {
    if (!path) return null;
    return /^https?:\/\//i.test(path) ? path : new URL(path, new URL(environment.apiUrl, location.origin)).href;
  }
}
