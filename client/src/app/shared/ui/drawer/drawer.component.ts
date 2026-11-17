import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';
import { OverlayDirective } from '../overlay/overlay';

let nextId = 0;

/**
 * Right-side panel (default width 560 per spec AD5). Render inside an @if.
 * Slots: [drawer-actions] (next to the close button), default (body), [drawer-footer].
 */
@Component({
  selector: 'app-drawer',
  standalone: true,
  imports: [IconComponent, OverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <aside
      class="panel"
      role="dialog"
      aria-modal="true"
      tabindex="-1"
      [attr.aria-labelledby]="id + '-title'"
      [style.max-width.px]="width()"
      appOverlay
      (dismiss)="closed.emit()"
    >
      <header class="head">
        <div class="titles">
          <h2 class="h1" [id]="id + '-title'">{{ title() }}</h2>
          @if (subtitle()) {
            <p class="text-s text-tertiary">{{ subtitle() }}</p>
          }
        </div>
        <ng-content select="[drawer-actions]"></ng-content>
        <button type="button" class="icon-btn" aria-label="Close panel" (click)="closed.emit()">
          <app-icon name="x" />
        </button>
      </header>
      <div class="body"><ng-content></ng-content></div>
      <footer class="foot"><ng-content select="[drawer-footer]"></ng-content></footer>
    </aside>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 90; display: flex; justify-content: flex-end; }
    .backdrop { position: absolute; inset: 0; background: rgba(4, 4, 4, 0.55); animation: fade 0.15s ease-out; }
    .panel {
      position: relative;
      width: 100%;
      height: 100%;
      background: var(--bg-surface);
      box-shadow: var(--elevation-3);
      display: flex;
      flex-direction: column;
      animation: slide 0.22s ease-out;
    }
    .panel:focus { outline: none; }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0 32px;
      padding: 32px 0 20px;
      border-bottom: 1px solid var(--border-default);
    }
    .titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .body { flex: 1; overflow-y: auto; padding: 24px 32px; }
    .foot {
      display: flex;
      justify-content: flex-end;
      gap: 12px;
      padding: 16px 32px;
      border-top: 1px solid var(--border-default);
      background: var(--bg-surface);
    }
    .foot:empty { display: none; }
    @media (max-width: 560px) {
      .head { margin: 0 16px; padding-top: 20px; }
      .body, .foot { padding-left: 16px; padding-right: 16px; }
    }
    @keyframes fade { from { opacity: 0; } }
    @keyframes slide { from { transform: translateX(40px); opacity: 0; } }
  `,
})
export class DrawerComponent {
  readonly id = `drawer-${nextId++}`;
  title = input.required<string>();
  subtitle = input<string>('');
  width = input(560);
  closed = output<void>();
}
