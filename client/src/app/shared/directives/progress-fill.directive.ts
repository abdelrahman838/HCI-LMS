import { Directive, ElementRef, effect, inject, input } from '@angular/core';

/** Applies width percentage and tone color to a progress bar fill element. */
@Directive({
  selector: '[appProgressFill]',
  standalone: true,
})
export class ProgressFillDirective {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  percentage = input.required<number>({ alias: 'appProgressFill' });
  progressTone = input<'brand' | 'success' | 'warning' | 'danger' | 'neutral'>('brand');

  constructor() {
    effect(() => {
      const pct = Math.max(0, Math.min(100, this.percentage() ?? 0));
      const node = this.el.nativeElement;
      node.style.width = `${pct}%`;
      node.style.backgroundColor = this.colorFor(this.progressTone());
    });
  }

  private colorFor(tone: 'brand' | 'success' | 'warning' | 'danger' | 'neutral'): string {
    switch (tone) {
      case 'success':
        return 'var(--status-success)';
      case 'warning':
        return 'var(--status-warning)';
      case 'danger':
        return 'var(--status-danger)';
      case 'neutral':
        return 'var(--text-tertiary)';
      default:
        return 'var(--brand-primary)';
    }
  }
}
