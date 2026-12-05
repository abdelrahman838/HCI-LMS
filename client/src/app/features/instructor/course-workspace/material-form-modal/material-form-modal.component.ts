import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { InstructorApi } from '../../../../core/api/instructor-api';
import { CourseMaterial, MaterialPayload, MaterialType } from '../../../../core/models/instructor.models';
import { ToastService } from '../../../../core/services/toast.service';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

const ALLOWED_MATERIAL_EXT = ['.pdf', '.docx', '.pptx', '.zip'];
const MAX_MATERIAL_BYTES = 25 * 1024 * 1024;

@Component({
  selector: 'app-material-form-modal',
  standalone: true,
  imports: [ModalComponent, ReactiveFormsModule, IconComponent],
  template: `
    <app-modal [title]="material() ? 'Edit material' : 'Add material'" [description]="'Module: ' + moduleTitle()" [width]="560" (closed)="closed.emit()">
      <form id="material-form" class="form" [formGroup]="form" (ngSubmit)="save()" novalidate>
        @if (error()) {
          <div class="alert alert-danger" role="alert">
            <app-icon name="alert-triangle" [size]="18" />
            <div>{{ error() }}</div>
          </div>
        }

        <div class="field">
          <span class="field-label">Material type</span>
          <div class="type-grid" role="group" aria-label="Material type">
            @for (t of types; track t.value) {
              <button type="button" [class.active]="form.controls.type.value === t.value" (click)="setType(t.value)">
                <app-icon [name]="t.icon" [size]="16" />
                <span>{{ t.label }}</span>
              </button>
            }
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="mat-title">Title</label>
          <input id="mat-title" class="input" formControlName="title" maxlength="200" placeholder="e.g. Lecture 1: Trees & Graphs" [class.invalid]="invalid('title')" />
          @if (invalid('title')) {
            <span class="field-error">Enter a material title (max 200 characters).</span>
          }
        </div>

        @if (form.controls.type.value === 'reading') {
          <div class="field">
            <label class="field-label" for="mat-body">Reading content</label>
            <textarea id="mat-body" class="textarea" formControlName="body" rows="6" placeholder="Write lecture notes or reading instructions…" [class.invalid]="invalid('body')"></textarea>
            @if (invalid('body')) {
              <span class="field-error">Reading content is required.</span>
            }
          </div>
        }

        @if (form.controls.type.value === 'video' || form.controls.type.value === 'link') {
          <div class="field">
            <label class="field-label" for="mat-url">{{ form.controls.type.value === 'video' ? 'Video URL' : 'External link URL' }}</label>
            <input id="mat-url" class="input" type="url" formControlName="url" placeholder="https://…" [class.invalid]="invalid('url')" />
            @if (invalid('url')) {
              <span class="field-error">Enter a valid URL starting with http:// or https://.</span>
            }
          </div>
        }

        @if (form.controls.type.value === 'file') {
          <div class="field">
            <span class="field-label">Upload file (PDF, DOCX, PPTX, ZIP · max 25 MB)</span>
            <input #fileEl type="file" accept=".pdf,.docx,.pptx,.zip" class="sr-only" (change)="onFileSelected($event)" />
            <div class="file-row">
              <button type="button" class="btn btn-secondary" (click)="fileEl.click()">
                <app-icon name="upload" [size]="16" /> {{ selectedFile() ? 'Replace file' : material()?.fileUrl ? 'Upload new file' : 'Choose file' }}
              </button>
              <span class="text-s text-secondary file-name">
                {{ selectedFile()?.name || (material()?.fileUrl ? 'Current ' + (material()?.fileType || 'file') + ' attached' : 'No file selected') }}
              </span>
            </div>
            @if (fileError()) {
              <span class="field-error">{{ fileError() }}</span>
            }
          </div>
        }

        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="mat-dur">Estimated duration (min)</label>
            <input id="mat-dur" type="number" min="0" step="1" class="input" formControlName="durationMin" [class.invalid]="invalid('durationMin')" />
            @if (invalid('durationMin')) {
              <span class="field-error">Enter 0 or more minutes.</span>
            }
          </div>
          <div class="field publish-field">
            <span class="field-label">Visibility</span>
            <label class="check-row">
              <input type="checkbox" class="checkbox" formControlName="isPublished" />
              <span>Published to students</span>
            </label>
          </div>
        </div>
      </form>

      <ng-container modal-footer>
        <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        <button type="submit" form="material-form" class="btn btn-primary" [disabled]="saving()">
          {{ saving() ? 'Saving…' : material() ? 'Save material' : 'Add material' }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .form { display: flex; flex-direction: column; gap: 16px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .type-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    .type-grid button {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      height: 38px; border: 1px solid var(--border-default); border-radius: var(--radius-sm);
      background: var(--bg-surface); font-weight: 500; cursor: pointer;
    }
    .type-grid button.active { background: var(--brand-primary); border-color: var(--brand-primary); color: var(--text-inverse); }
    .file-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .file-name { word-break: break-all; }
    .check-row { display: flex; align-items: center; gap: 10px; height: 44px; cursor: pointer; }
    @media (max-width: 520px) { .type-grid { grid-template-columns: repeat(2, 1fr); } .grid-2 { grid-template-columns: 1fr; } }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MaterialFormModalComponent implements OnInit {
  private api = inject(InstructorApi);
  private toast = inject(ToastService);

  moduleId = input.required<string>();
  moduleTitle = input.required<string>();
  material = input<CourseMaterial | null>(null);

  closed = output<void>();
  saved = output<CourseMaterial>();

  readonly types: { value: MaterialType; label: string; icon: 'video' | 'file-text' | 'file' | 'link' }[] = [
    { value: 'video', label: 'Video', icon: 'video' },
    { value: 'reading', label: 'Reading', icon: 'file-text' },
    { value: 'file', label: 'File', icon: 'file' },
    { value: 'link', label: 'Link', icon: 'link' },
  ];

  form = new FormGroup({
    type: new FormControl<MaterialType>('video', { nonNullable: true }),
    title: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
    body: new FormControl('', { nonNullable: true }),
    url: new FormControl('', { nonNullable: true }),
    durationMin: new FormControl<number>(10, { nonNullable: true, validators: [Validators.min(0)] }),
    isPublished: new FormControl(true, { nonNullable: true }),
  });

  submitted = signal(false);
  saving = signal(false);
  error = signal<string | null>(null);
  selectedFile = signal<File | null>(null);
  fileError = signal<string | null>(null);

  ngOnInit(): void {
    const m = this.material();
    if (m) {
      this.form.reset({
        type: m.type,
        title: m.title,
        body: m.body ?? '',
        url: m.url ?? '',
        durationMin: m.durationMin ?? 0,
        isPublished: m.isPublished,
      });
    }
    this.syncTypeValidators(this.form.controls.type.value);
  }

  setType(type: MaterialType): void {
    this.form.controls.type.setValue(type);
    this.fileError.set(null);
    this.syncTypeValidators(type);
  }

  invalid(field: 'title' | 'body' | 'url' | 'durationMin'): boolean {
    const c = this.form.controls[field];
    return c.invalid && (c.touched || this.submitted());
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.fileError.set(null);
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!ALLOWED_MATERIAL_EXT.some((ext) => lower.endsWith(ext))) {
      this.fileError.set('Only PDF, DOCX, PPTX, or ZIP files are allowed.');
      return;
    }
    if (file.size > MAX_MATERIAL_BYTES) {
      this.fileError.set('File must be 25 MB or smaller.');
      return;
    }
    this.selectedFile.set(file);
  }

  save(): void {
    this.submitted.set(true);
    this.error.set(null);
    this.fileError.set(null);
    this.form.markAllAsTouched();

    const v = this.form.getRawValue();
    if (v.type === 'file' && !this.selectedFile() && !this.material()?.fileUrl) {
      this.fileError.set('Choose a file to upload.');
      return;
    }
    if (this.form.invalid) return;

    const payload: MaterialPayload = {
      type: v.type,
      title: v.title.trim(),
      durationMin: Math.max(0, Math.round(Number(v.durationMin) || 0)),
      isPublished: v.isPublished,
      ...(v.type === 'reading' ? { body: v.body.trim() } : {}),
      ...(v.type === 'video' || v.type === 'link' ? { url: v.url.trim() } : {}),
      ...(v.type === 'file' && this.selectedFile() ? { file: this.selectedFile() } : {}),
    };

    const existing = this.material();
    this.saving.set(true);
    const req$ = existing
      ? this.api.updateMaterial(existing.id, payload)
      : this.api.createMaterial(this.moduleId(), payload);

    req$.subscribe({
      next: (res) => {
        this.toast.success(existing ? 'Material updated.' : 'Material added.');
        this.saved.emit(res);
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }

  private syncTypeValidators(type: MaterialType): void {
    const body = this.form.controls.body;
    const url = this.form.controls.url;
    body.clearValidators();
    url.clearValidators();
    if (type === 'reading') body.setValidators([Validators.required]);
    if (type === 'video' || type === 'link') {
      url.setValidators([Validators.required, Validators.pattern(/^(https?:\/\/|\/uploads\/).+/i)]);
    }
    body.updateValueAndValidity();
    url.updateValueAndValidity();
  }
}

