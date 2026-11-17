import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

// Brand-colored placeholder covers (background, shape) used when a course has no image.
const PALETTES: [string, string][] = [
  ['#1900ff', '#e8821e'],
  ['#5409da', '#e8821e'],
  ['#040404', '#1900ff'],
  ['#e8821e', '#040404'],
  ['#e2dede', '#1900ff'],
  ['#1000a3', '#e8821e'],
];

@Component({
  selector: 'app-course-cover',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.background]': 'palette()[0]', '[style.--shape]': 'palette()[1]' },
  template: `
    @if (url()) {
      <img [src]="url()" alt="" />
    } @else {
      <span class="shape"></span><span class="lines"></span>
    }
  `,
  styles: `
    :host { position: relative; display: block; flex-shrink: 0; width: 56px; height: 36px; border-radius: 6px; overflow: hidden; }
    img { width: 100%; height: 100%; object-fit: cover; }
    .shape { position: absolute; left: 0; bottom: -14px; width: 42px; height: 42px; border-radius: 50%; background: var(--shape); }
    .lines { position: absolute; right: 8px; top: 7px; width: 16px; height: 2px; background: #fff; box-shadow: 0 5px 0 #fff; border-radius: 1px; }
  `,
})
export class CourseCoverComponent {
  seed = input.required<string>();
  url = input<string | null>(null);

  palette = computed(() => {
    let hash = 0;
    for (const ch of this.seed()) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
    return PALETTES[Math.abs(hash) % PALETTES.length];
  });
}
