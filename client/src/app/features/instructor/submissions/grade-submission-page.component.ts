import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/api/api-error';
import { InstructorApi } from '../../../core/api/instructor-api';
import { GradeSubmissionPayload, SubmissionDetail } from '../../../core/models/instructor.models';
import { InstructorEventsService } from '../../../core/services/instructor-events.service';
import { ToastService } from '../../../core/services/toast.service';
import { SUBMISSION_STATUS } from '../../../core/utils/status';
import { FileSizePipe } from '../../../shared/pipes/file-size.pipe';
import { AvatarComponent } from '../../../shared/ui/avatar/avatar.component';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-grade-submission-page',
  standalone: true,
  imports: [RouterLink, DatePipe, ReactiveFormsModule, AvatarComponent, BadgeComponent, IconComponent, FileSizePipe],
  templateUrl: './grade-submission-page.component.html',
  styleUrl: './grade-submission-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GradeSubmissionPageComponent implements OnInit {
  private api = inject(InstructorApi);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toast = inject(ToastService);
  private events = inject(InstructorEventsService);

  submissionId = input.required<string>();

  readonly statusBadge = SUBMISSION_STATUS;

  submission = signal<SubmissionDetail | null>(null);
  loading = signal(true);
  saving = signal(false);
  error = signal<string | null>(null);
  saveError = signal<string | null>(null);

  rubricControls = new FormRecord<FormControl<number>>({});
  questionControls = new FormRecord<FormControl<number>>({});

  form = new FormGroup({
    score: new FormControl<number | null>(null),
    overrideReason: new FormControl('', { nonNullable: true }),
    feedback: new FormControl('', { nonNullable: true }),
    release: new FormControl(true, { nonNullable: true }),
    rubric: this.rubricControls,
    questions: this.questionControls,
  });

  hasRubric = computed(() => (this.submission()?.assessment.rubric?.length ?? 0) > 0);

  rubricCtrl(id: string): FormControl<number> | null {
    return this.rubricControls.controls[id] ?? null;
  }

  questionCtrl(id: string): FormControl<number> | null {
    return this.questionControls.controls[id] ?? null;
  }

  rubricSum = computed(() => {
    const sub = this.submission();
    if (!sub?.assessment.rubric?.length) return 0;
    return sub.assessment.rubric.reduce((s, c) => s + (Number(this.rubricControls.get(c.id)?.value) || 0), 0);
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((pm) => {
      const id = pm.get('submissionId') ?? this.submissionId();
      if (id) this.load(id);
    });
  }

  load(id: string): void {
    this.loading.set(true);
    this.error.set(null);
    this.saveError.set(null);
    const context = {
      courseId: this.route.snapshot.queryParamMap.get('courseId') ?? undefined,
      assessmentId: this.route.snapshot.queryParamMap.get('assessmentId') ?? undefined,
    };
    this.api.getSubmission(id, context).subscribe({
      next: (sub) => {
        this.submission.set(sub);
        this.rebuildForm(sub);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        this.loading.set(false);
      },
    });
  }

  save(release: boolean, goNext = false): void {
    const sub = this.submission();
    if (!sub) return;
    this.saveError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const v = this.form.getRawValue();
    const payload: GradeSubmissionPayload = {
      feedback: v.feedback.trim() || undefined,
      release,
    };

    if (sub.type === 'assignment') {
      const rubric = sub.assessment.rubric ?? [];
      if (rubric.length > 0) {
        payload.rubricScores = rubric.map((c) => ({
          criterionId: c.id,
          points: Number(this.rubricControls.get(c.id)?.value ?? 0),
        }));
        const sum = payload.rubricScores.reduce((s, r) => s + r.points, 0);
        if (v.score !== null && Number(v.score) !== sum) {
          if (!v.overrideReason.trim()) {
            this.form.controls.overrideReason.markAsTouched();
            this.saveError.set('Give a reason when overriding the rubric total.');
            return;
          }
          payload.score = Number(v.score);
          payload.overrideReason = v.overrideReason.trim();
        }
      } else {
        if (v.score === null || Number.isNaN(Number(v.score))) {
          this.saveError.set('Enter a score.');
          return;
        }
        payload.score = Number(v.score);
      }
    } else {
      const qScores: Record<string, number> = {};
      for (const q of sub.questions ?? []) {
        qScores[q.id] = Number(this.questionControls.get(q.id)?.value ?? 0);
      }
      payload.questionScores = qScores;
    }

    const context = {
      courseId: this.route.snapshot.queryParamMap.get('courseId') ?? undefined,
      assessmentId: this.route.snapshot.queryParamMap.get('assessmentId') ?? undefined,
    };

    this.saving.set(true);
    this.api.gradeSubmission(sub.id, payload, context).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.events.refreshToGradeCount();
        this.toast.success(release ? `Grade saved & released (${res.score}/${res.maxScore}).` : 'Grade saved as draft.');
        if (goNext && res.nextSubmissionId) {
          this.router.navigate(['/instructor/submissions', res.nextSubmissionId], { queryParamsHandling: 'preserve' });
        } else {
          this.load(sub.id);
        }
      },
      error: (err) => {
        this.saving.set(false);
        this.saveError.set(apiErrorMessage(err));
      },
    });
  }

  private rebuildForm(sub: SubmissionDetail): void {
    Object.keys(this.rubricControls.controls).forEach((k) => this.rubricControls.removeControl(k));
    Object.keys(this.questionControls.controls).forEach((k) => this.questionControls.removeControl(k));

    if (sub.type === 'assignment') {
      const rubric = sub.assessment.rubric ?? [];
      if (rubric.length > 0) {
        for (const c of rubric) {
          const existing = sub.rubricScores?.find((r) => r.criterionId === c.id)?.points ?? c.points;
          this.rubricControls.addControl(
            c.id,
            new FormControl(existing, { nonNullable: true, validators: [Validators.required, Validators.min(0), Validators.max(c.points)] }),
          );
        }
        this.form.controls.score.clearValidators();
        this.form.controls.score.setValue(sub.score);
      } else {
        this.form.controls.score.setValidators([Validators.required, Validators.min(0), Validators.max(sub.assessment.maxScore)]);
        this.form.controls.score.setValue(sub.score ?? null);
      }
      this.form.controls.score.updateValueAndValidity();
    } else {
      for (const q of sub.questions ?? []) {
        const val = q.awardedPoints ?? (q.type === 'short_answer' ? 0 : 0);
        this.questionControls.addControl(
          q.id,
          new FormControl(val, { nonNullable: true, validators: [Validators.required, Validators.min(0), Validators.max(q.points)] }),
        );
      }
    }

    this.form.controls.overrideReason.setValue(sub.overrideReason ?? '');
    this.form.controls.feedback.setValue(sub.feedback ?? '');
    this.form.controls.release.setValue(sub.isReleased || sub.status === 'needs_grading');
  }
}
