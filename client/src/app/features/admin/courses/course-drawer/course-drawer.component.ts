import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { startWith } from 'rxjs';
import { AdminApi } from '../../../../core/api/admin-api';
import { apiErrorField, apiErrorMessage } from '../../../../core/api/api-error';
import { AdminUser, COURSE_CATEGORIES, Course, CoursePayload, CourseStatus } from '../../../../core/models/admin.models';
import { AdminEventsService } from '../../../../core/services/admin-events.service';
import { ToastService } from '../../../../core/services/toast.service';
import { formatShortDate } from '../../../../core/utils/format';
import { ConfirmDialogComponent } from '../../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { DrawerComponent } from '../../../../shared/ui/drawer/drawer.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const COVER_TYPES = ['image/jpeg', 'image/png'];

/** End date must be after the start date. */
const dateOrder: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const start = group.get('startDate')?.value as string;
  const end = group.get('endDate')?.value as string;
  return start && end && end <= start ? { dateOrder: true } : null;
};

/** Publishing requires an instructor. */
const instructorToPublish: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const status = group.get('status')?.value as CourseStatus;
  const instructor = group.get('instructorId')?.value as string;
  return status === 'published' && !instructor ? { instructorRequired: true } : null;
};

type Field = 'title' | 'code' | 'category' | 'instructorId' | 'description' | 'startDate' | 'endDate' | 'capacity' | 'status';

/** AD5 · Right-side drawer to create or edit a course. Routed at /admin/courses/new and /admin/courses/:id/edit. */
@Component({
  selector: 'app-course-drawer',
  standalone: true,
  imports: [DrawerComponent, ReactiveFormsModule, IconComponent, ConfirmDialogComponent],
  templateUrl: './course-drawer.component.html',
  styleUrl: './course-drawer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CourseDrawerComponent implements OnInit {
  private api = inject(AdminApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(AdminEventsService);

  /** Route param (bound via withComponentInputBinding). Undefined → create mode. */
  id = input<string>();

  course = signal<Course | null>(null);
  categories = computed(() => [...new Set([...COURSE_CATEGORIES, ...(this.course()?.category ? [this.course()!.category] : [])])]);
  instructors = signal<AdminUser[]>([]);
  loading = signal(false);
  loadError = signal<string | null>(null);
  saving = signal(false);
  submitted = signal(false);
  formError = signal<string | null>(null);
  confirmDiscard = signal(false);
  coverFile = signal<File | null>(null);
  coverPreview = signal<string | null>(null);
  coverError = signal<string | null>(null);
  dragOver = signal(false);

  form = new FormGroup(
    {
      title: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(80)] }),
      code: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.pattern(/^[A-Za-z0-9]{2,20}$/)],
      }),
      category: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      instructorId: new FormControl('', { nonNullable: true }),
      description: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(1000)] }),
      startDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      endDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      capacity: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(1), Validators.max(1000), Validators.pattern(/^\d+$/)] }),
      status: new FormControl<CourseStatus>('draft', { nonNullable: true }),
    },
    { validators: [dateOrder, instructorToPublish] },
  );

  private descriptionValue = toSignal(this.form.controls.description.valueChanges.pipe(startWith(this.form.controls.description.value)), { initialValue: '' });
  descriptionLength = computed(() => this.descriptionValue().length);

  isEdit = computed(() => !!this.id());
  title = computed(() => (this.isEdit() ? 'Edit course' : 'New course'));
  subtitle = computed(() => {
    const c = this.course();
    if (!c) return this.isEdit() ? '' : 'Fill in the details below. You can save it as a draft.';
    return `${c.code || 'No code'} · last edited ${formatShortDate(c.updatedAt)}${c.updatedBy ? ` by ${c.updatedBy}` : ''}`;
  });

  ngOnInit(): void {
    this.api.listUsers({ role: 'instructor', status: 'active', limit: 200 }).subscribe({
      next: (res) => this.instructors.set(res.items),
    });

    const id = this.id();
    if (!id) return;
    this.loading.set(true);
    this.api.getCourse(id).subscribe({
      next: (course) => {
        this.course.set(course);
        this.form.reset({
          title: course.title,
          code: course.code,
          category: course.category,
          instructorId: course.instructor?.id ?? '',
          description: course.description,
          startDate: course.startDate,
          endDate: course.endDate,
          capacity: course.capacity,
          status: course.status,
        });
        this.coverPreview.set(course.coverImageUrl);
        this.loading.set(false);
      },
      error: (err) => {
        this.loadError.set(apiErrorMessage(err, "We couldn't load this course."));
        this.loading.set(false);
      },
    });
  }

  /** Instructor list, keeping the current (possibly inactive) instructor selectable. */
  instructorOptions = computed(() => {
    const list = this.instructors();
    const current = this.course()?.instructor;
    return current && !list.some((i) => i.id === current.id) ? [{ id: current.id, name: current.name }, ...list] : list;
  });

  show(field: Field): boolean {
    const c = this.form.controls[field];
    return c.invalid && (c.touched || this.submitted());
  }

  errorFor(field: Field): string {
    const errors = this.form.controls[field].errors ?? {};
    if (errors['server']) return errors['server'];
    switch (field) {
      case 'title':
        return errors['maxlength'] ? 'Keep the title under 80 characters.' : 'Enter a course title.';
      case 'code':
        return errors['required'] ? 'Enter a course code.' : 'Use 2–20 letters and numbers, e.g. CS201.';
      case 'category':
        return 'Choose a category.';
      case 'description':
        return errors['maxlength'] ? 'Keep the description under 1000 characters.' : 'Add a short description.';
      case 'startDate':
        return 'Choose a start date.';
      case 'endDate':
        return 'Choose an end date.';
      case 'capacity':
        return 'Enter a whole number between 1 and 1000.';
      default:
        return 'Check this field.';
    }
  }

  showGroupError(key: 'dateOrder' | 'instructorRequired'): boolean {
    if (!this.form.hasError(key)) return false;
    const field = key === 'dateOrder' ? this.form.controls.endDate : this.form.controls.instructorId;
    return field.touched || this.form.controls.status.touched || this.submitted();
  }

  // --- cover image ------------------------------------------------------------
  onFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.setCover(input.files?.[0] ?? null);
    input.value = '';
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    this.setCover(event.dataTransfer?.files?.[0] ?? null);
  }

  removeCover(): void {
    this.coverFile.set(null);
    this.coverPreview.set(this.course()?.coverImageUrl ?? null);
    this.coverError.set(null);
  }

  private setCover(file: File | null): void {
    this.coverError.set(null);
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) {
      this.coverError.set('Use a JPG or PNG image.');
      return;
    }
    if (file.size > MAX_COVER_BYTES) {
      this.coverError.set('The image must be 5 MB or smaller.');
      return;
    }
    this.coverFile.set(file);
    this.form.markAsDirty();
    const reader = new FileReader();
    reader.onload = () => this.coverPreview.set(reader.result as string);
    reader.readAsDataURL(file);
  }

  // --- save / close -----------------------------------------------------------
  save(): void {
    this.submitted.set(true);
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.focusFirstInvalid();
      return;
    }

    const v = this.form.getRawValue();
    const payload: CoursePayload = {
      title: v.title.trim(),
      code: v.code.trim().toUpperCase(),
      category: v.category,
      instructorId: v.instructorId || null,
      description: v.description.trim(),
      startDate: v.startDate,
      endDate: v.endDate,
      capacity: Number(v.capacity),
      status: v.status,
      coverImage: this.coverFile(),
    };

    const id = this.id();
    this.saving.set(true);
    (id ? this.api.updateCourse(id, payload) : this.api.createCourse(payload)).subscribe({
      next: (course) => {
        this.toast.success(id ? 'Course updated.' : `"${course.title}" was created.`);
        this.events.coursesChanged.next();
        this.form.markAsPristine();
        this.navigateBack();
      },
      error: (err) => {
        this.saving.set(false);
        const field = apiErrorField(err) as Field | undefined;
        const message = apiErrorMessage(err);
        if (field && field in this.form.controls) {
          this.form.controls[field].setErrors({ server: message });
          this.form.controls[field].markAsTouched();
          this.focusFirstInvalid();
        } else {
          this.formError.set(message);
        }
      },
    });
  }

  requestClose(): void {
    if (this.form.dirty && !this.saving()) this.confirmDiscard.set(true);
    else this.navigateBack();
  }

  discard(): void {
    this.confirmDiscard.set(false);
    this.navigateBack();
  }

  private navigateBack(): void {
    this.router.navigate([this.isEdit() ? '../..' : '..'], { relativeTo: this.route, queryParamsHandling: 'preserve' });
  }

  private focusFirstInvalid(): void {
    setTimeout(() => document.querySelector<HTMLElement>('app-course-drawer .invalid')?.focus());
  }
}
