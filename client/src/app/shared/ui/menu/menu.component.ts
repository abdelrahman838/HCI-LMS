import { ChangeDetectionStrategy, Component, ElementRef, input, signal, viewChild, viewChildren } from '@angular/core';
import { IconComponent, IconName } from '../icon/icon.component';

export interface MenuItem {
  label: string;
  icon?: IconName;
  tone?: 'default' | 'warning' | 'danger';
  disabled?: boolean;
  /** Shown as a tooltip — use it to explain why an item is disabled. */
  hint?: string;
  /** Draw a divider above this item. */
  divider?: boolean;
  action: () => void;
}

/** "More" button with a keyboard-accessible popup menu. Uses fixed positioning so it isn't clipped by scroll containers. */
@Component({
  selector: 'app-menu',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(window:resize)': 'close()',
    '(window:scroll)': 'close()',
  },
  template: `
    <button
      #trigger
      type="button"
      class="icon-btn"
      [class.bordered]="open()"
      [attr.aria-label]="label()"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
      (keydown.arrowDown)="openAndFocus($event, 0)"
    >
      <app-icon name="more" />
    </button>
    @if (open()) {
      <div class="menu" role="menu" [style.top.px]="pos().top" [style.left.px]="pos().left" (keydown)="onMenuKeydown($event)">
        @for (item of items(); track item.label) {
          @if (item.divider) {
            <div class="divider" role="separator"></div>
          }
          <button
            #itemEl
            type="button"
            role="menuitem"
            class="item"
            [class.warning]="item.tone === 'warning'"
            [class.danger]="item.tone === 'danger'"
            [disabled]="item.disabled"
            [attr.title]="item.hint ?? null"
            (click)="select(item)"
          >
            @if (item.icon) {
              <app-icon [name]="item.icon" [size]="18" />
            }
            {{ item.label }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host { display: inline-flex; }
    .menu {
      position: fixed;
      z-index: 80;
      width: 220px;
      padding: 6px;
      background: var(--bg-surface);
      border: 1px solid var(--border-default);
      border-radius: 12px;
      box-shadow: var(--elevation-2);
      display: flex;
      flex-direction: column;
      gap: 2px;
      animation: pop 0.12s ease-out;
    }
    .item {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      height: 40px;
      padding: 0 12px;
      border: 0;
      border-radius: var(--radius-sm);
      background: transparent;
      text-align: left;
      cursor: pointer;
      color: var(--text-primary);
    }
    .item app-icon { color: var(--text-secondary); }
    .item:not(:disabled):hover, .item:focus-visible { background: var(--bg-subtle); box-shadow: none; }
    .item:disabled { opacity: 0.45; cursor: not-allowed; }
    .item.warning, .item.warning app-icon { color: var(--status-warning-text); }
    .item.danger, .item.danger app-icon { color: var(--status-danger); }
    .divider { height: 1px; margin: 4px 6px; background: var(--border-default); }
    @keyframes pop { from { opacity: 0; transform: translateY(-4px); } }
  `,
})
export class MenuComponent {
  items = input.required<MenuItem[]>();
  label = input('More actions');

  open = signal(false);
  pos = signal({ top: 0, left: 0 });

  private host = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private itemEls = viewChildren<ElementRef<HTMLButtonElement>>('itemEl');

  toggle(): void {
    this.open() ? this.close() : this.show();
  }

  openAndFocus(event: Event, index: number): void {
    event.preventDefault();
    this.show();
    setTimeout(() => this.focusItem(index));
  }

  close(): void {
    this.open.set(false);
  }

  select(item: MenuItem): void {
    this.close();
    this.host().nativeElement.focus();
    item.action();
  }

  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    const target = event.target as Node;
    const trigger = this.host().nativeElement;
    const menu = trigger.parentElement?.querySelector('.menu');
    if (!trigger.contains(target) && !menu?.contains(target)) this.close();
  }

  onMenuKeydown(event: KeyboardEvent): void {
    const els = this.itemEls().map((e) => e.nativeElement).filter((e) => !e.disabled);
    const index = els.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      els[(index + 1) % els.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      els[(index - 1 + els.length) % els.length]?.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.host().nativeElement.focus();
    }
  }

  private show(): void {
    const rect = this.host().nativeElement.getBoundingClientRect();
    const menuWidth = 220;
    const estimatedHeight = this.items().length * 42 + 16;
    const below = rect.bottom + 6 + estimatedHeight < window.innerHeight;
    this.pos.set({
      top: below ? rect.bottom + 6 : Math.max(8, rect.top - estimatedHeight - 6),
      left: Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)),
    });
    this.open.set(true);
  }

  private focusItem(index: number): void {
    this.itemEls().map((e) => e.nativeElement).filter((e) => !e.disabled)[index]?.focus();
  }
}
