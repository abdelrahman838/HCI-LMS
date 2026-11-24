import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Status badge. Mapping (from the design system):
 * success → Active, Approved, Published · warning → Pending, Draft ·
 * danger → Rejected, Deactivated · neutral → Archived · brand → In progress ·
 * violet / accent → categories & roles.
 */
export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'brand' | 'violet' | 'accent';

@Component({
  selector: 'app-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"badge tone-" + tone()' },
  template: `@if (dot()) {<span class="dot"></span>}<ng-content></ng-content>`,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      padding: 0 10px;
      border-radius: var(--radius-pill);
      font-size: 12px;
      line-height: 16px;
      font-weight: 500;
      white-space: nowrap;
    }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    :host(.tone-success) { background: var(--status-success-subtle); color: var(--green-700); }
    :host(.tone-success) .dot { background: var(--status-success); }
    :host(.tone-warning) { background: var(--status-warning-subtle); color: var(--status-warning-text); }
    :host(.tone-warning) .dot { background: var(--status-warning); }
    :host(.tone-danger) { background: var(--status-danger-subtle); color: var(--red-700); }
    :host(.tone-danger) .dot { background: var(--status-danger); }
    :host(.tone-neutral) { background: #ebe8e8; color: var(--text-secondary); }
    :host(.tone-neutral) .dot { background: var(--text-tertiary); }
    :host(.tone-brand) { background: var(--brand-primary-subtle); color: var(--blue-700); }
    :host(.tone-violet) { background: var(--brand-secondary-subtle); color: var(--violet-700); }
    :host(.tone-accent) { background: var(--brand-accent-subtle); color: var(--orange-700); }
  `,
})
export class BadgeComponent {
  tone = input<BadgeTone>('neutral');
  dot = input(false);
}
