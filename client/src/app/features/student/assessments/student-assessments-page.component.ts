import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../../core/api/api-error';
import { StudentApi } from '../../../core/api/student-api';
import {
  StudentAssessment,
  StudentAssessmentDetail,
  StudentAssignmentState,
  StudentQuizAttempt,
  StudentUploadedFile,
} from '../../../core/models/student.models';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-student-assessments-page',
  standalone: true,
  imports: [CommonModule, RouterLink, ReactiveFormsModule],
  templateUrl: './student-assessments-page.component.html',
  styleUrl: './student-assessments-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudentAssessmentsPageComponent implements OnInit {
  private api = inject(StudentApi);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  private destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setInterval> | undefined;

  items = signal<StudentAssessment[]>([]);
  selected = signal<StudentAssessment | null>(null);
  detail = signal<StudentAssessmentDetail | null>(null);
  assignment = signal<StudentAssignmentState | null>(null);
  attempt = signal<StudentQuizAttempt | null>(null);
  quizResult = signal<{ message: string; score: number | null; maxScore: number } | null>(null);
  remainingSeconds = signal<number | null>(null);
  fileError = signal<string | null>(null);

  submissionForm = new FormGroup({
    files: new FormControl<StudentUploadedFile[]>([], { nonNullable: true, validators: [Validators.required] }),
    comment: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
    ownWork: new FormControl(false, { nonNullable: true, validators: [Validators.requiredTrue] }),
  });

  filter = signal('to_do');
  loading = signal(true);
  busy = signal(false);
  error = signal<string | null>(null);

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
    const courseId = this.route.snapshot.queryParamMap.get('courseId') ?? undefined;
    this.load(courseId);
  }

  load(courseId?: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.listAssessments({ status: this.filter(), courseId }).subscribe({
      next: (res) => {
        this.items.set(res.items);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  setFilter(status: string): void {
    this.filter.set(status);
    this.selected.set(null);
    this.detail.set(null);
    this.load(this.route.snapshot.queryParamMap.get('courseId') ?? undefined);
  }

  select(item: StudentAssessment): void {
    clearInterval(this.timer);
    this.remainingSeconds.set(null);
    this.selected.set(item);
    this.detail.set(null);
    this.assignment.set(null);
    this.resetSubmission();
    this.attempt.set(null);
    this.quizResult.set(null);
    this.api.getAssessment(item.id).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        if (item.type === 'assignment') {
          this.api.getAssignmentState(item.id).subscribe({
            next: (state) => this.assignment.set(state),
            error: (err) => this.toast.error(apiErrorMessage(err)),
          });
        }
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  uploadFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const detail = this.detail();
    if (!detail || files.length === 0) return;
    const assessmentId = this.selected()?.id;
    this.fileError.set(null);

    const allowed = (detail.allowedFileTypes ?? []).map((type) => type.toUpperCase());
    const maxSize = (detail.maxFileSizeMb ?? 25) * 1024 * 1024;
    const invalid = files.find((file) => {
      const extension = file.name.split('.').pop()?.toUpperCase() ?? '';
      return (allowed.length > 0 && !allowed.includes(extension)) || file.size > maxSize;
    });
    if (invalid) {
      this.fileError.set(`"${invalid.name}" has an unsupported file type or is larger than ${detail.maxFileSizeMb ?? 25} MB.`);
      return;
    }

    this.busy.set(true);
    forkJoin(files.map((file) => this.api.uploadFile(file))).subscribe({
      next: (results) => {
        this.busy.set(false);
        // Ignore the result if the student switched to another assessment meanwhile.
        if (this.selected()?.id !== assessmentId) return;
        const control = this.submissionForm.controls.files;
        control.setValue([...control.value, ...results]);
        this.toast.success(`${results.length} file${results.length === 1 ? '' : 's'} uploaded.`);
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  removeFile(fileId: string): void {
    const control = this.submissionForm.controls.files;
    control.setValue(control.value.filter((file) => file.fileId !== fileId));
    control.markAsTouched();
  }

  showError(name: 'files' | 'comment' | 'ownWork'): boolean {
    const control = this.submissionForm.controls[name];
    return control.invalid && control.touched;
  }

  private resetSubmission(): void {
    this.submissionForm.reset();
    this.fileError.set(null);
  }

  submitAssignment(): void {
    const assessment = this.selected();
    const state = this.assignment();
    if (!assessment || !state?.canSubmit || this.busy()) return;
    this.submissionForm.markAllAsTouched();
    if (this.submissionForm.invalid) return;
    const { files, comment } = this.submissionForm.getRawValue();
    this.busy.set(true);
    this.api.submitAssignment(assessment.id, files.map((file) => file.fileId), comment.trim()).subscribe({
      next: () => {
        this.busy.set(false);
        this.resetSubmission();
        this.toast.success('Assignment submitted successfully.');
        this.api.getAssignmentState(assessment.id).subscribe({
          next: (result) => this.assignment.set(result),
          error: (err) => this.toast.error(apiErrorMessage(err)),
        });
        this.load(this.route.snapshot.queryParamMap.get('courseId') ?? undefined);
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  startQuiz(): void {
    const selected = this.selected();
    if (!selected || this.busy()) return;
    this.busy.set(true);
    this.api.startAttempt(selected.id).subscribe({
      next: (attempt) => {
        this.attempt.set(attempt);
        this.busy.set(false);
        this.startTimer(attempt.endsAt);
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  saveAnswer(questionId: string, value: string): void {
    const attempt = this.attempt();
    const question = attempt?.questions.find((item) => item.id === questionId);
    if (!attempt || !question) return;
    const answer: number | string = question.type === 'short_answer' ? value : Number(value);
    this.api.saveAnswer(attempt.attemptId, questionId, answer).subscribe({
      next: () => {
        this.attempt.update((current) => current
          ? { ...current, answers: { ...current.answers, [questionId]: answer } }
          : current);
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  submitQuiz(): void {
    const attempt = this.attempt();
    if (!attempt || this.busy()) return;
    this.busy.set(true);
    this.api.submitAttempt(attempt.attemptId).subscribe({
      next: (result) => {
        clearInterval(this.timer);
        this.remainingSeconds.set(null);
        this.quizResult.set(result);
        this.attempt.set(null);
        this.busy.set(false);
        this.toast.success(result.message);
        this.load(this.route.snapshot.queryParamMap.get('courseId') ?? undefined);
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  dueLabel(date: string): string {
    return new Date(date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  formatRemaining(): string {
    const seconds = this.remainingSeconds() ?? 0;
    return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
  }

  private startTimer(endsAt: string): void {
    clearInterval(this.timer);
    const update = () => {
      const remaining = Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 1000));
      this.remainingSeconds.set(remaining);
      if (remaining === 0) {
        clearInterval(this.timer);
        this.submitQuiz();
      }
    };
    update();
    this.timer = setInterval(update, 1000);
  }
}
