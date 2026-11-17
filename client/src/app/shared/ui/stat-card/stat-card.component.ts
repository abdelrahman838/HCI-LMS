import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent, IconName } from '../icon/icon.component';

@Component({
  selector: 'app-stat-card',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="top">
      <span class="icon" [class]="tone()"><app-icon [name]="icon()" [size]="22" /></span>
      @if (delta()) {
        <span class="delta" [attr.aria-label]="'+' + delta() + ' in the last 30 days'">
          <app-icon name="trending-up" [size]="14" /> +{{ delta()!.toLocaleString() }}
        </span>
      }
    </div>
    @if (value() === null) {
      <span class="skeleton value-skeleton"></span>
    } @else {
      <p class="value">{{ value()!.toLocaleString() }}</p>
    }
    <p class="label">{{ label() }}</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      background: var(--bg-surface);
      border: 1px solid var(--border-default);
      border-radius: var(--radius-xl);
      padding: 20px;
    }
    .top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
    .icon { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 10px; }
    .icon.violet { background: var(--brand-secondary-subtle); color: var(--violet-500); }
    .icon.accent { background: var(--brand-accent-subtle); color: var(--brand-accent); }
    .icon.success { background: var(--status-success-subtle); color: var(--status-success); }
    .icon.brand { background: var(--brand-primary-subtle); color: var(--brand-primary); }
    .delta {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      padding: 0 8px;
      border-radius: var(--radius-pill);
      background: var(--status-success-subtle);
      color: var(--green-700);
      font-size: 12px;
      font-weight: 500;
    }
    .value { font-family: var(--font-display); font-weight: 700; font-size: 32px; line-height: 40px; letter-spacing: -0.02em; }
    .value-skeleton { width: 80px; height: 32px; margin: 4px 0; }
    .label { color: var(--text-secondary); margin-top: 4px; }
  `,
})
export class StatCardComponent {
  icon = input<IconName>('book');
  tone = input<'violet' | 'accent' | 'success' | 'brand'>('violet');
  /** null renders a loading skeleton. */
  value = input<number | null>(null);
  label = input.required<string>();
  delta = input<number | null>(null);
}
