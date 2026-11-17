import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack" aria-live="polite" aria-atomic="false">
      @for (toast of toasts.toasts(); track toast.id) {
        <div class="toast" [class]="toast.tone" [attr.role]="toast.tone === 'error' ? 'alert' : 'status'">
          <app-icon [name]="toast.tone === 'success' ? 'check-circle' : toast.tone === 'error' ? 'alert-triangle' : 'info'" />
          <span class="msg">{{ toast.message }}</span>
          <button type="button" class="close" aria-label="Dismiss notification" (click)="toasts.dismiss(toast.id)">
            <app-icon name="x" [size]="16" />
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .stack {
      position: fixed;
      right: 24px;
      bottom: 24px;
      z-index: 200;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: min(420px, calc(100vw - 32px));
    }
    .toast {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 12px 12px 16px;
      border-radius: 12px;
      background: var(--bg-inverse);
      color: var(--text-inverse);
      box-shadow: var(--elevation-3);
      animation: in 0.2s ease-out;
    }
    .toast.success app-icon:first-child { color: #4ade80; }
    .toast.error app-icon:first-child { color: #f87171; }
    .toast.info app-icon:first-child { color: #a5b4fc; }
    .msg { flex: 1; }
    .close {
      display: inline-grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      opacity: 0.7;
      cursor: pointer;
    }
    .close:hover { opacity: 1; background: rgba(255, 255, 255, 0.1); }
    @keyframes in { from { opacity: 0; transform: translateY(8px); } }
    @media (max-width: 560px) { .stack { right: 16px; bottom: 16px; } }
  `,
})
export class ToastContainerComponent {
  toasts = inject(ToastService);
}
