import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { initials } from '../../../core/utils/format';

const TONES = ['violet', 'accent', 'success', 'brand'] as const;

@Component({
  selector: 'app-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class]': '"tone-" + tone()',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.font-size.px]': 'size() * 0.36',
    '[attr.aria-hidden]': 'true',
  },
  template: `{{ letters() }}`,
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex-shrink: 0;
      border-radius: 50%;
      font-weight: 600;
      letter-spacing: 0.02em;
      user-select: none;
    }
    :host(.tone-violet) { background: var(--brand-secondary-subtle); color: var(--violet-700); }
    :host(.tone-accent) { background: var(--brand-accent-subtle); color: var(--orange-700); }
    :host(.tone-success) { background: var(--status-success-subtle); color: var(--green-700); }
    :host(.tone-brand) { background: var(--brand-primary-subtle); color: var(--blue-700); }
  `,
})
export class AvatarComponent {
  name = input.required<string>();
  size = input(40);

  letters = computed(() => initials(this.name()));
  tone = computed(() => {
    let hash = 0;
    for (const ch of this.name()) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
    return TONES[Math.abs(hash) % TONES.length];
  });
}
