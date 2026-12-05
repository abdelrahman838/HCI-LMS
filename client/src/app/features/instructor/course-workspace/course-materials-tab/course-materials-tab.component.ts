import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { apiErrorMessage } from '../../../../core/api/api-error';
import { InstructorApi } from '../../../../core/api/instructor-api';
import { CourseMaterial, CourseModule } from '../../../../core/models/instructor.models';
import { ToastService } from '../../../../core/services/toast.service';
import { MATERIAL_TYPE } from '../../../../core/utils/status';
import { DurationPipe } from '../../../../shared/pipes/duration.pipe';
import { FileSizePipe } from '../../../../shared/pipes/file-size.pipe';
import { BadgeComponent } from '../../../../shared/ui/badge/badge.component';
import { ConfirmDialogComponent } from '../../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { MaterialFormModalComponent } from '../material-form-modal/material-form-modal.component';

@Component({
  selector: 'app-course-materials-tab',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    IconComponent,
    BadgeComponent,
    ConfirmDialogComponent,
    MaterialFormModalComponent,
    DurationPipe,
    FileSizePipe,
  ],
  templateUrl: './course-materials-tab.component.html',
  styleUrl: './course-materials-tab.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CourseMaterialsTabComponent {
  private api = inject(InstructorApi);
  private toast = inject(ToastService);

  courseId = input.required<string>();
  modules = input.required<CourseModule[]>();
  changed = output<void>();

  readonly typeBadge = MATERIAL_TYPE;

  newModuleControl = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] });
  addingModule = signal(false);
  editingModuleId = signal<string | null>(null);
  editModuleControl = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] });

  materialDialog = signal<{ moduleId: string; moduleTitle: string; material: CourseMaterial | null } | null>(null);
  deletingModule = signal<CourseModule | null>(null);
  deletingMaterial = signal<CourseMaterial | null>(null);
  busy = signal(false);

  addModule(): void {
    const title = this.newModuleControl.value.trim();
    if (!title) return;
    this.addingModule.set(true);
    this.api.createModule(this.courseId(), title).subscribe({
      next: () => {
        this.newModuleControl.reset('');
        this.addingModule.set(false);
        this.toast.success('Module created.');
        this.changed.emit();
      },
      error: (err) => {
        this.addingModule.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  startRename(mod: CourseModule): void {
    this.editingModuleId.set(mod.id);
    this.editModuleControl.setValue(mod.title);
  }

  saveRename(mod: CourseModule): void {
    const title = this.editModuleControl.value.trim();
    if (!title || title === mod.title) {
      this.editingModuleId.set(null);
      return;
    }
    this.api.updateModule(mod.id, title).subscribe({
      next: () => {
        this.editingModuleId.set(null);
        this.toast.success('Module renamed.');
        this.changed.emit();
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  moveModule(index: number, delta: -1 | 1): void {
    const list = [...this.modules()];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.api.reorderModules(this.courseId(), list.map((m) => m.id)).subscribe({
      next: () => this.changed.emit(),
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  confirmDeleteModule(): void {
    const mod = this.deletingModule();
    if (!mod) return;
    this.busy.set(true);
    this.api.deleteModule(mod.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.deletingModule.set(null);
        this.toast.success(`Module "${mod.title}" deleted.`);
        this.changed.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  toggleMaterialPublish(mat: CourseMaterial): void {
    this.api.updateMaterial(mat.id, { isPublished: !mat.isPublished }).subscribe({
      next: () => {
        this.toast.success(mat.isPublished ? 'Material moved to draft.' : 'Material published.');
        this.changed.emit();
      },
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  moveMaterial(mod: CourseModule, index: number, delta: -1 | 1): void {
    const list = [...mod.materials];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.api.reorderMaterials(mod.id, list.map((m) => m.id)).subscribe({
      next: () => this.changed.emit(),
      error: (err) => this.toast.error(apiErrorMessage(err)),
    });
  }

  confirmDeleteMaterial(): void {
    const mat = this.deletingMaterial();
    if (!mat) return;
    this.busy.set(true);
    this.api.deleteMaterial(mat.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.deletingMaterial.set(null);
        this.toast.success(`Deleted "${mat.title}".`);
        this.changed.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.toast.error(apiErrorMessage(err));
      },
    });
  }

  onMaterialSaved(): void {
    this.materialDialog.set(null);
    this.changed.emit();
  }
}
