import { Directive, ElementRef, OnDestroy, OnInit, inject, output } from '@angular/core';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Overlays currently open, top-most last. Only the top one reacts to Esc / Tab. */
const stack: OverlayDirective[] = [];

/**
 * Shared behaviour for modals and drawers:
 * - Esc requests close (only for the top-most overlay)
 * - focus is moved inside on open, trapped while open and restored on close
 * - body scroll is locked while any overlay is open
 */
@Directive({
  selector: '[appOverlay]',
  standalone: true,
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class OverlayDirective implements OnInit, OnDestroy {
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private previouslyFocused: HTMLElement | null = null;

  /** Emitted on Esc. */
  dismiss = output<void>();

  ngOnInit(): void {
    this.previouslyFocused = document.activeElement as HTMLElement | null;
    stack.push(this);
    document.body.style.overflow = 'hidden';
    queueMicrotask(() => {
      const el = this.host.nativeElement;
      const autofocus = el.querySelector<HTMLElement>('[autofocus]');
      (autofocus ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    });
  }

  ngOnDestroy(): void {
    stack.splice(stack.indexOf(this), 1);
    if (!stack.length) document.body.style.overflow = '';
    this.previouslyFocused?.focus?.();
  }

  onKeydown(event: KeyboardEvent): void {
    if (stack[stack.length - 1] !== this) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismiss.emit();
    } else if (event.key === 'Tab') {
      this.trapFocus(event);
    }
  }

  private trapFocus(event: KeyboardEvent): void {
    const nodes = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (n) => n.offsetParent !== null,
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !this.host.nativeElement.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
