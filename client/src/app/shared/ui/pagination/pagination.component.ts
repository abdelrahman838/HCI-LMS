import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IconComponent } from '../icon/icon.component';

type PageItem = number | 'gap';

/** "Showing 1–10 of 1,284" + page buttons with ellipsis. */
@Component({
  selector: 'app-pagination',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p>{{ summary() }}</p>
    @if (pageCount() > 1) {
      <nav class="pages" aria-label="Pagination">
        <button type="button" class="pg" aria-label="Previous page" [disabled]="page() <= 1" (click)="go(page() - 1)">
          <app-icon name="chevron-left" [size]="16" />
        </button>
        @for (item of items(); track $index) {
          @if (item === 'gap') {
            <span class="pg gap" aria-hidden="true">…</span>
          } @else {
            <button
              type="button"
              class="pg"
              [class.current]="item === page()"
              [attr.aria-current]="item === page() ? 'page' : null"
              [attr.aria-label]="'Page ' + item"
              (click)="go(item)"
            >
              {{ item }}
            </button>
          }
        }
        <button type="button" class="pg" aria-label="Next page" [disabled]="page() >= pageCount()" (click)="go(page() + 1)">
          <app-icon name="chevron-right" [size]="16" />
        </button>
      </nav>
    }
  `,
  styles: `
    :host { display: contents; }
    .pages { display: flex; gap: 6px; flex-wrap: wrap; }
    .pg {
      display: inline-grid;
      place-items: center;
      min-width: 36px;
      height: 36px;
      padding: 0 8px;
      border: 1px solid var(--border-default);
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-weight: 500;
      cursor: pointer;
    }
    .pg:not(:disabled):not(.current):not(.gap):hover { background: var(--bg-subtle); }
    .pg:disabled { opacity: 0.4; cursor: not-allowed; }
    .pg.current { background: var(--bg-inverse); border-color: var(--bg-inverse); color: var(--text-inverse); }
    .pg.gap { cursor: default; }
  `,
})
export class PaginationComponent {
  page = input.required<number>();
  limit = input.required<number>();
  total = input.required<number>();
  pageChange = output<number>();

  pageCount = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  summary = computed(() => {
    const total = this.total();
    if (!total) return 'No results';
    const start = (this.page() - 1) * this.limit() + 1;
    const end = Math.min(total, this.page() * this.limit());
    return `Showing ${start}–${end} of ${total.toLocaleString()}`;
  });

  items = computed<PageItem[]>(() => {
    const count = this.pageCount();
    const current = this.page();
    if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
    const pages = new Set([1, 2, current - 1, current, current + 1, count]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= count).sort((a, b) => a - b);
    const result: PageItem[] = [];
    sorted.forEach((p, i) => {
      if (i > 0 && p - sorted[i - 1] > 1) result.push('gap');
      result.push(p);
    });
    return result;
  });

  go(page: number): void {
    if (page >= 1 && page <= this.pageCount() && page !== this.page()) this.pageChange.emit(page);
  }
}
