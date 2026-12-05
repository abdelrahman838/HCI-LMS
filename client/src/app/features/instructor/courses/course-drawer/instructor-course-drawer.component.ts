import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { startWith } from 'rxjs';
import { apiErrorField, apiErrorMessage } from '../../../../core/api/api-error';
import { InstructorApi } from '../../../../core/api/instructor-api';
import { COURSE_CATEGORIES } from '../../../../core/models/admin.models';
import { InstructorCourse, InstructorCoursePayload } from '../../../../core/models/instructor.models';
import { InstructorEventsService } from '../../../../core/services/instructor-events.service';
import { ToastService } from '../../../../core/services/toast.service';
import { formatShortDate } from '../../../../core/utils/format';
import { ConfirmDialogComponent } from '../../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { DrawerComponent } from '../../../../shared/ui/drawer/drawer.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';

const MAX_COVER_BYTES = 5 * 1024 * 1024;
const COVER_TYPES = ['image/jpeg', 'image/png'];

const dateOrder: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const start = group.get('startDate')?.value as string;
  const end = group.get('endDate')?.value as string;
  return start && end && end <= start ? { dateOrder: true } : null;
};

type Field = 'title' | 'code' | 'category' | 'description' | 'syllabus' | 'schedule' | 'startDate' | 'endDate' | 'latePenaltyPct';

@Component({
  selector: 'app-instructor-course-drawer',
  standalone: true,
  imports: [DrawerComponent, ReactiveFormsModule, IconComponent, ConfirmDialogComponent],
  templateUrl: './instructor-course-drawer.component.html',
  styleUrl: './instructor-course-drawer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstructorCourseDrawerComponent implements OnInit {
  private api = inject(InstructorApi);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private events = inject(InstructorEventsService);

  id = input<string>();

  course = signal<InstructorCourse | null>(null);
  categories = computed(() => [...new Set([...COURSE_CATEGORIES, ...(this.course()?.category ? [this.course()!.category] : [])])]);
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
      description: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(1000)] }),
      syllabus: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(4000)] }),
      schedule: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
      startDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      endDate: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      latePenaltyPct: new FormControl<number>(10, {
        nonNullable: true,
        validators: [Validators.required, Validators.min(0), Validators.max(100)],
      }),
    },
    { validators: [dateOrder] },
  );

  private descVal = toSignal(this.form.controls.description.valueChanges.pipe(startWith(this.form.controls.description.value)), {
    initialValue: '',
  });
  descriptionLength = computed(() => this.descVal().length);

  isEdit = computed(() => !!this.id());
  title = computed(() => (this.isEdit() ? 'Edit course details' : 'New course'));
  subtitle = computed(() => {
    const c = this.course();
    if (!c) return 'Courses start as drafts until you add published materials and publish them.';
    return `${c.code || 'No code'} · last edited ${formatShortDate(c.updatedAt)}`;
  });

  ngOnInit(): void {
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
          description: course.description,
          syllabus: course.syllabus,
          schedule: course.schedule,
          startDate: course.startDate,
          endDate: course.endDate,
          latePenaltyPct: course.latePenaltyPct ?? 10,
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
      case 'latePenaltyPct':
        return 'Enter a percentage from 0 to 100.';
      default:
        return 'Check this field.';
    }
  }

  showDateOrderError(): boolean {
    return this.form.hasError('dateOrder') && (this.form.controls.endDate.touched || this.submitted());
  }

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

  save(): void {
    this.submitted.set(true);
    this.formError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      setTimeout(() => document.querySelector<HTMLElement>('app-instructor-course-drawer .invalid')?.focus());
      return;
    }

    const v = this.form.getRawValue();
    const payload: InstructorCoursePayload = {
      title: v.title.trim(),
      code: v.code.trim().toUpperCase(),
      category: v.category,
      description: v.description.trim(),
      syllabus: v.syllabus.trim(),
      schedule: v.schedule.trim(),
      startDate: v.startDate,
      endDate: v.endDate,
      latePenaltyPct: Number(v.latePenaltyPct),
      coverImage: this.coverFile(),
    };

    const id = this.id();
    this.saving.set(true);
    (id ? this.api.updateCourse(id, payload) : this.api.createCourse(payload)).subscribe({
      next: (course) => {
        this.toast.success(id ? 'Course details updated.' : `"${course.title}" created as draft.`);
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
}
