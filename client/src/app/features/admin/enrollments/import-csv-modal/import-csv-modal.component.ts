import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { AdminApi } from '../../../../core/api/admin-api';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { Course, EnrollResult, ImportPreview } from '../../../../core/models/admin.models';
import { ToastService } from '../../../../core/services/toast.service';
import { extractIdentifiers } from '../../../../core/utils/csv';
import { plural } from '../../../../core/utils/format';
import { AvatarComponent } from '../../../../shared/ui/avatar/avatar.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

/** Import CSV (columns: email or studentId) → preview matched / not found → confirm. */
@Component({
  selector: 'app-import-csv-modal',
  standalone: true,
  imports: [ModalComponent, IconComponent, AvatarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal
      [title]="'Import students into ' + (course().code || course().title)"
      description="Upload a CSV with an “email” or “studentId” column. You'll see who was matched before anything is saved."
      [width]="560"
      (closed)="closed.emit()"
    >
      @if (!preview()) {
        <input id="csv-file" class="sr-only" type="file" accept=".csv,text/csv" (change)="onFile($event)" />
        <label class="dropzone" for="csv-file" [class.over]="dragOver()" (dragover)="$event.preventDefault(); dragOver.set(true)" (dragleave)="dragOver.set(false)" (drop)="onDrop($event)">
          <span class="upload-icon"><app-icon name="upload" /></span>
          <span class="text-strong">{{ parsing() ? 'Reading file…' : 'Drop a CSV file here, or browse' }}</span>
          <span class="text-s text-tertiary">Example: email · omar.khaled&#64;uni.edu</span>
        </label>
        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }
      } @else {
        <p class="text-secondary">From <strong>{{ fileName() }}</strong></p>
        <div class="summary">
          <div class="pill ok"><strong>{{ preview()!.matched.length }}</strong> will be enrolled</div>
          <div class="pill muted"><strong>{{ preview()!.alreadyEnrolled.length }}</strong> already enrolled</div>
          <div class="pill bad"><strong>{{ preview()!.notFound.length }}</strong> not found</div>
        </div>

        @if (overCapacity()) {
          <div class="alert alert-danger" role="alert">
            <app-icon name="alert-triangle" [size]="18" />
            <div><strong>Not enough seats</strong>Only {{ seatsLeft() }} seats left in {{ course().code || course().title }}. Remove rows from the file or raise the capacity first.</div>
          </div>
        }

        @if (preview()!.matched.length) {
          <div class="list-box">
            <p class="overline">Matched students</p>
            <ul>
              @for (u of preview()!.matched; track u.id) {
                <li class="cell-person">
                  <app-avatar [name]="u.name" [size]="28" />
                  <span>{{ u.name }} <span class="text-tertiary">· {{ u.email }}</span></span>
                </li>
              }
            </ul>
          </div>
        }
        @if (preview()!.notFound.length) {
          <div class="list-box">
            <p class="overline">Not found or not an active student</p>
            <ul>
              @for (id of preview()!.notFound; track id) {
                <li class="text-danger">{{ id }}</li>
              }
            </ul>
          </div>
        }
        @if (error()) {
          <p class="field-error" role="alert">{{ error() }}</p>
        }
      }

      <ng-container modal-footer>
        @if (preview()) {
          <button type="button" class="btn btn-secondary" (click)="reset()">Choose another file</button>
        } @else {
          <button type="button" class="btn btn-secondary" (click)="closed.emit()">Cancel</button>
        }
        <button type="button" class="btn btn-primary" [disabled]="!canConfirm()" (click)="confirm()">
          {{ busy() ? 'Enrolling…' : 'Enroll ' + plural(preview()?.matched?.length ?? 0, 'student') }}
        </button>
      </ng-container>
    </app-modal>
  `,
  styles: `
    .dropzone {
      display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px;
      border: 1.5px dashed var(--border-strong); border-radius: 12px; background: var(--bg-subtle); text-align: center; cursor: pointer;
    }
    .dropzone:hover, .dropzone.over { border-color: var(--brand-primary); background: var(--brand-primary-subtle); }
    input:focus-visible + .dropzone { box-shadow: var(--focus-ring); }
    .upload-icon { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 10px; background: var(--bg-surface); color: var(--brand-primary); border: 1px solid var(--border-default); }
    .summary { display: flex; gap: 8px; flex-wrap: wrap; }
    .pill { padding: 8px 12px; border-radius: 10px; font-size: 13px; }
    .pill.ok { background: var(--status-success-subtle); color: var(--green-700); }
    .pill.muted { background: var(--bg-subtle); color: var(--text-secondary); }
    .pill.bad { background: var(--status-danger-subtle); color: var(--red-700); }
    .list-box { border: 1px solid var(--border-default); border-radius: 12px; padding: 12px 16px; }
    .list-box ul { list-style: none; margin: 8px 0 0; padding: 0; max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
  `,
})
export class ImportCsvModalComponent {
  private api = inject(AdminApi);
  private toast = inject(ToastService);

  course = input.required<Course>();
  closed = output<void>();
  enrolled = output<EnrollResult>();

  readonly plural = plural;
  preview = signal<ImportPreview | null>(null);
  fileName = signal('');
  parsing = signal(false);
  busy = signal(false);
  error = signal<string | null>(null);
  dragOver = signal(false);

  seatsLeft = computed(() => Math.max(0, this.course().capacity - this.course().enrolledCount));
  overCapacity = computed(() => (this.preview()?.matched.length ?? 0) > this.seatsLeft());
  canConfirm = computed(() => !!this.preview()?.matched.length && !this.overCapacity() && !this.busy());

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.read(file);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) this.read(file);
  }

  reset(): void {
    this.preview.set(null);
    this.error.set(null);
  }

  confirm(): void {
    const preview = this.preview();
    if (!preview || !this.canConfirm()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.enrollStudents(this.course().id, preview.matched.map((u) => u.id)).subscribe({
      next: (res) => {
        this.toast.success(`${plural(res.enrolled, 'student')} enrolled in ${this.course().code || this.course().title} and notified.`);
        this.enrolled.emit(res);
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(err));
      },
    });
  }

  private read(file: File): void {
    this.error.set(null);
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
      this.error.set('Please choose a .csv file.');
      return;
    }
    this.parsing.set(true);
    file.text().then((text) => {
      const ids = extractIdentifiers(text);
      if (!ids.length) {
        this.parsing.set(false);
        this.error.set('No emails or student IDs were found in this file.');
        return;
      }
      this.api.previewImport(this.course().id, ids).subscribe({
        next: (preview) => {
          this.parsing.set(false);
          this.fileName.set(file.name);
          this.preview.set(preview);
        },
        error: (err) => {
          this.parsing.set(false);
          this.error.set(apiErrorMessage(err));
        },
      });
    });
  }
}
