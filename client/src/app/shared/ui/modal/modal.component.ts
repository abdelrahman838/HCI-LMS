import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';
import { OverlayDirective } from '../overlay/overlay';

let nextId = 0;

/**
 * Centered dialog. Render it inside an @if — it is open while it exists.
 * Slots: [modal-icon] (left of the title), default (body), [modal-footer].
 */
@Component({
  selector: 'app-modal',
  standalone: true,
  imports: [IconComponent, OverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <section
      class="dialog"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      [attr.aria-labelledby]="id + '-title'"
      [attr.aria-describedby]="description() ? id + '-desc' : null"
      [style.max-width.px]="width()"
      appOverlay
      (dismiss)="closed.emit()"
    >
      <header class="head">
        <ng-content select="[modal-icon]"></ng-content>
        <div class="titles">
          <h2 class="h3" [id]="id + '-title'">{{ title() }}</h2>
          @if (description()) {
            <p class="text-secondary" [id]="id + '-desc'">{{ description() }}</p>
          }
        </div>
        <button type="button" class="icon-btn close" aria-label="Close dialog" (click)="closed.emit()">
          <app-icon name="x" />
        </button>
      </header>
      <div class="body"><ng-content></ng-content></div>
      <footer class="foot"><ng-content select="[modal-footer]"></ng-content></footer>
    </section>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 16px; }
    .backdrop { position: absolute; inset: 0; background: rgba(4, 4, 4, 0.55); animation: fade 0.15s ease-out; }
    .dialog {
      position: relative;
      width: 100%;
      max-height: calc(100vh - 32px);
      overflow-y: auto;
      background: var(--bg-surface);
      border-radius: var(--radius-xl);
      box-shadow: var(--elevation-3);
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 20px;
      animation: pop 0.18s ease-out;
    }
    .dialog:focus { outline: none; }
    .head { display: flex; align-items: flex-start; gap: 14px; }
    .titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding-top: 4px; }
    .close { margin: -4px -8px 0 0; }
    .body { display: flex; flex-direction: column; gap: 16px; }
    .body:empty { display: none; }
    .foot { display: flex; justify-content: flex-end; gap: 12px; flex-wrap: wrap; }
    .foot:empty { display: none; }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
  `,
})
export class ModalComponent {
  readonly id = `modal-${nextId++}`;
  title = input.required<string>();
  description = input<string>('');
  width = input(440);
  closed = output<void>();
}
