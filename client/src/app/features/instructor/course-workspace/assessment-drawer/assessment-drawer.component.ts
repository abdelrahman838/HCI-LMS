import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { InstructorApi } from '../../../../core/api/instructor-api';
import {
  AssessmentDetail,
  AssessmentPayload,
  AssessmentType,
  CourseModule,
  QuestionPayload,
  QuestionType,
  QuizQuestion,
} from '../../../../core/models/instructor.models';
import { ToastService } from '../../../../core/services/toast.service';
import { BadgeComponent } from '../../../../shared/ui/badge/badge.component';
import { DrawerComponent } from '../../../../shared/ui/drawer/drawer.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';

const FILE_TYPES = ['PDF', 'DOCX', 'PPTX', 'ZIP'] as const;

const dueAfterAvailable: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const from = group.get('availableFrom')?.value as string;
  const due = group.get('dueDate')?.value as string;
  return from && due && new Date(due) <= new Date(from) ? { dateOrder: true } : null;
};

function toLocalDatetimeInput(iso: string | null | undefined, fallbackOffsetDays = 7): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + fallbackOffsetDays * 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component({
  selector: 'app-assessment-drawer',
  standalone: true,
  imports: [DrawerComponent, ReactiveFormsModule, IconComponent, BadgeComponent],
  templateUrl: './assessment-drawer.component.html',
  styleUrl: './assessment-drawer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssessmentDrawerComponent implements OnInit {
  private api = inject(InstructorApi);
  private toast = inject(ToastService);

  courseId = input.required<string>();
  modules = input.required<CourseModule[]>();
  assessmentId = input<string | null>(null);
  initialType = input<AssessmentType>('assignment');

  closed = output<void>();
  saved = output<boolean>();

  readonly fileTypes = FILE_TYPES;

  detail = signal<AssessmentDetail | null>(null);
  type = signal<AssessmentType>('assignment');
  loading = signal(false);
  saving = signal(false);
  submitted = signal(false);
  error = signal<string | null>(null);

  allowedTypes = signal<string[]>(['PDF', 'DOCX', 'PPTX', 'ZIP']);
  questions = signal<QuizQuestion[]>([]);
  addingQuestion = signal(false);

  form = new FormGroup(
    {
      title: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
      description: new FormControl('', { nonNullable: true }),
      moduleId: new FormControl('', { nonNullable: true }),
      availableFrom: new FormControl('', { nonNullable: true }),
      dueDate: new FormControl(toLocalDatetimeInput(null, 7), { nonNullable: true, validators: [Validators.required] }),
      weight: new FormControl<number>(1, { nonNullable: true, validators: [Validators.min(0), Validators.max(1000)] }),
      maxAttempts: new FormControl<number>(2, { nonNullable: true, validators: [Validators.required, Validators.min(1), Validators.max(5)] }),
      maxScore: new FormControl<number>(100, { nonNullable: true, validators: [Validators.required, Validators.min(0.5)] }),
      maxFileSizeMb: new FormControl<number>(25, { nonNullable: true, validators: [Validators.required, Validators.min(1), Validators.max(25)] }),
      timeLimitMinutes: new FormControl<number>(30, { nonNullable: true, validators: [Validators.required, Validators.min(1), Validators.max(300)] }),
      rubric: new FormArray<
        FormGroup<{
          id: FormControl<string>;
          criterion: FormControl<string>;
          points: FormControl<number>;
          description: FormControl<string>;
        }>
      >([]),
    },
    { validators: [dueAfterAvailable] },
  );

  questionForm = new FormGroup({
    type: new FormControl<QuestionType>('mcq', { nonNullable: true }),
    questionText: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(2000)] }),
    points: new FormControl<number>(1, { nonNullable: true, validators: [Validators.required, Validators.min(0.5)] }),
    optionA: new FormControl('', { nonNullable: true }),
    optionB: new FormControl('', { nonNullable: true }),
    optionC: new FormControl('', { nonNullable: true }),
    optionD: new FormControl('', { nonNullable: true }),
    correctOptionIndex: new FormControl<number>(0, { nonNullable: true }),
  });

  drawerTitle = computed(() => {
    const label = this.type() === 'quiz' ? 'quiz' : 'assignment';
    return this.detail() ? `Edit ${label}` : `New ${label}`;
  });

  rubricTotal = computed(() =>
    this.form.controls.rubric.controls.reduce((sum, g) => sum + (Number(g.controls.points.value) || 0), 0),
  );

  ngOnInit(): void {
    this.type.set(this.initialType());
    const id = this.assessmentId();
    if (!id) {
      if (this.type() === 'quiz') this.form.controls.maxAttempts.setValue(1);
      return;
    }

    this.loading.set(true);
    this.api.getAssessment(id).subscribe({
      next: (a) => {
        this.detail.set(a);
        this.type.set(a.type);
        this.allowedTypes.set(a.allowedFileTypes?.length ? a.allowedFileTypes : ['PDF']);
        this.questions.set(a.questions ?? []);
        this.form.patchValue({
          title: a.title,
          description: a.description ?? '',
          moduleId: a.moduleId ?? '',
          availableFrom: a.availableFrom ? toLocalDatetimeInput(a.availableFrom) : '',
          dueDate: toLocalDatetimeInput(a.dueDate),
          weight: a.weight ?? 1,
          maxAttempts: a.maxAttempts ?? 1,
          maxScore: a.maxScore ?? 100,
          maxFileSizeMb: a.maxFileSizeMb ?? 25,
          timeLimitMinutes: a.timeLimitMinutes ?? 30,
        });
        this.form.controls.rubric.clear();
        for (const r of a.rubric ?? []) {
          this.addRubricRow(r.criterion, r.points, r.description ?? '', r.id);
        }
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  toggleFileType(ft: string): void {
    const current = this.allowedTypes();
    if (current.includes(ft)) {
      if (current.length > 1) this.allowedTypes.set(current.filter((x) => x !== ft));
    } else {
      this.allowedTypes.set([...current, ft]);
    }
  }

  addRubricRow(criterion = '', points = 10, description = '', id = ''): void {
    this.form.controls.rubric.push(
      new FormGroup({
        id: new FormControl(id || `c${this.form.controls.rubric.length + 1}`, { nonNullable: true }),
        criterion: new FormControl(criterion, { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
        points: new FormControl<number>(points, { nonNullable: true, validators: [Validators.required, Validators.min(0.5)] }),
        description: new FormControl(description, { nonNullable: true }),
      }),
    );
  }

  removeRubricRow(index: number): void {
    this.form.controls.rubric.removeAt(index);
  }

  save(publishAfter = false): void {
    this.submitted.set(true);
    this.error.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const v = this.form.getRawValue();
    const isQuiz = this.type() === 'quiz';
    const rubric = !isQuiz
      ? v.rubric.map((r, i) => ({
          id: r.id || `c${i + 1}`,
          criterion: r.criterion.trim(),
          points: Number(r.points),
          description: r.description.trim() || null,
        }))
      : undefined;

    const payload: AssessmentPayload = {
      ...(this.detail() ? {} : { type: this.type() }),
      title: v.title.trim(),
      description: v.description.trim() || null,
      moduleId: v.moduleId || null,
      availableFrom: v.availableFrom ? new Date(v.availableFrom).toISOString() : null,
      dueDate: new Date(v.dueDate).toISOString(),
      weight: Number(v.weight) || 1,
      maxAttempts: Math.round(Number(v.maxAttempts) || 1),
      ...(isQuiz
        ? { timeLimitMinutes: Math.round(Number(v.timeLimitMinutes) || 30) }
        : {
            allowedFileTypes: this.allowedTypes(),
            maxFileSizeMb: Math.round(Number(v.maxFileSizeMb) || 25),
            rubric,
            maxScore: rubric && rubric.length > 0 ? rubric.reduce((s, r) => s + r.points, 0) : Number(v.maxScore),
          }),
    };

    const existing = this.detail();
    this.saving.set(true);
    const req$ = existing
      ? this.api.updateAssessment(existing.id, payload)
      : this.api.createAssessment(this.courseId(), payload);

    req$.subscribe({
      next: (saved) => {
        this.detail.set(saved);
        if (publishAfter && !saved.isPublished) {
          this.api.publishAssessment(saved.id).subscribe({
            next: () => {
              this.saving.set(false);
              this.toast.success(`"${saved.title}" saved and published.`);
              this.saved.emit(false);
            },
            error: (err) => {
              this.saving.set(false);
              this.error.set(apiErrorMessage(err));
              this.saved.emit(true);
            },
          });
          return;
        }
        this.saving.set(false);
        this.toast.success(existing ? 'Assessment updated.' : isQuiz ? 'Quiz draft created. Add questions below.' : 'Assignment draft created.');
        this.saved.emit(isQuiz && !existing);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }

  addQuestion(): void {
    const quiz = this.detail();
    if (!quiz) return;
    this.questionForm.markAllAsTouched();
    if (this.questionForm.invalid) return;

    const q = this.questionForm.getRawValue();
    let payload: QuestionPayload;
    if (q.type === 'short_answer') {
      payload = { type: 'short_answer', questionText: q.questionText.trim(), points: Number(q.points) };
    } else if (q.type === 'true_false') {
      payload = {
        type: 'true_false',
        questionText: q.questionText.trim(),
        options: ['True', 'False'],
        correctOptionIndex: Math.min(1, Math.max(0, Number(q.correctOptionIndex))),
        points: Number(q.points),
      };
    } else {
      const options = [q.optionA, q.optionB, q.optionC, q.optionD].map((s) => s.trim()).filter(Boolean);
      if (options.length < 2) {
        this.error.set('Multiple-choice questions require at least 2 options.');
        return;
      }
      const correct = Math.min(options.length - 1, Math.max(0, Number(q.correctOptionIndex)));
      payload = {
        type: 'mcq',
        questionText: q.questionText.trim(),
        options,
        correctOptionIndex: correct,
        points: Number(q.points),
      };
    }

    this.error.set(null);
    this.addingQuestion.set(true);
    this.api.addQuestion(quiz.id, payload).subscribe({
      next: (created) => {
        this.questions.update((list) => [...list, created]);
        this.questionForm.reset({
          type: q.type,
          questionText: '',
          points: 1,
          optionA: '',
          optionB: '',
          optionC: '',
          optionD: '',
          correctOptionIndex: 0,
        });
        this.addingQuestion.set(false);
        this.toast.success('Question added.');
      },
      error: (err) => {
        this.addingQuestion.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }

  removeQuestion(q: QuizQuestion): void {
    this.api.deleteQuestion(q.id).subscribe({
      next: () => {
        this.questions.update((list) => list.filter((x) => x.id !== q.id));
        this.toast.success('Question removed.');
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  publishNow(): void {
    const a = this.detail();
    if (!a) return;
    this.saving.set(true);
    this.api.publishAssessment(a.id).subscribe({
      next: (pub) => {
        this.detail.set(pub);
        this.saving.set(false);
        this.toast.success(`"${pub.title}" published to students.`);
        this.saved.emit(false);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }
}
