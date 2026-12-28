import { ChangeDetectionStrategy, Component, ElementRef, output, signal, viewChild } from '@angular/core';
import { Icon, IconName } from '../../ui/icon';

export interface MenuItem<T extends string = string> {
  id: T;
  label: string;
  icon?: IconName;
  /** Shown at the right: «F2», «Ctrl+X». */
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  /** One of several choices (sorting). */
  checked?: boolean;
  /** A line above it. */
  separated?: boolean;
}

/** A menu at a point of the screen: right click, «⋯», sorting. Closes on a click outside (native popover). */
@Component({
  selector: 'app-explorer-menu',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #pop popover class="menu" role="menu" tabindex="-1" [attr.aria-label]="label()" (toggle)="onToggle($event)" (keydown)="onKey($event)" (contextmenu)="$event.preventDefault()">
      @for (it of items(); track it.id) {
        @if (it.separated) {
          <div class="line" role="separator"></div>
        }
        <button
          type="button"
          class="item"
          tabindex="-1"
          [class.item--danger]="it.danger"
          [attr.role]="it.checked === undefined ? 'menuitem' : 'menuitemradio'"
          [attr.aria-checked]="it.checked ?? null"
          [attr.aria-disabled]="it.disabled ? true : null"
          (click)="choose(it)"
        >
          <span class="ico">
            @if (it.checked) {
              <app-icon name="check" [size]="18" />
            } @else if (it.icon) {
              <app-icon [name]="it.icon" [size]="18" />
            }
          </span>
          <span class="text">{{ it.label }}</span>
          @if (it.keys) {
            <kbd aria-hidden="true">{{ it.keys }}</kbd>
          }
        </button>
      }
    </div>
  `,
  styles: `
    .menu {
      position: fixed; inset: auto; margin: 0; min-width: 230px; max-width: calc(100vw - 16px); max-height: calc(100dvh - 16px); overflow: auto; padding: var(--s-1);
      border: 1px solid var(--shade-3); border-radius: var(--r-md); background: var(--white); color: var(--body); box-shadow: var(--shadow-2);
    }
    .item {
      display: flex; align-items: center; gap: var(--s-2); width: 100%; min-height: 34px; padding: 0 var(--s-3) 0 var(--s-2);
      border: 0; border-radius: var(--r-sm); background: none; font-size: var(--fs-small); text-align: left; cursor: pointer;
    }
    .item:hover, .item:focus { outline: none; background: var(--accent-tint-strong); box-shadow: none; }
    .item:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
    .item--danger { color: var(--notice-dark); }
    .item[aria-disabled] { color: var(--shade-5); cursor: default; }
    .item[aria-disabled]:hover { background: none; }
    .ico { flex: none; width: 18px; height: 18px; }
    .text { flex: 1; }
    kbd { font: 400 var(--fs-tiny)/1 var(--font); color: var(--secondary); }
    .line { height: 1px; margin: var(--s-1) var(--s-2); background: var(--shade-3); }
    @media (pointer: coarse) { .item { min-height: 44px; } kbd { display: none; } }
  `,
})
export class ExplorerMenu {
  private readonly pop = viewChild.required<ElementRef<HTMLElement>>('pop');
  readonly chosen = output<string>();

  protected readonly items = signal<MenuItem[]>([]);
  protected readonly label = signal('');
  private back: HTMLElement | null = null;
  private picked = false;

  show(x: number, y: number, label: string, items: MenuItem[]): void {
    const el = this.pop().nativeElement;
    if (el.matches(':popover-open')) el.hidePopover();
    this.back = document.activeElement as HTMLElement | null;
    this.picked = false;
    this.items.set(items);
    this.label.set(label);
    // The items must be there to be measured and focused.
    setTimeout(() => {
      el.style.left = el.style.top = '0px';
      el.showPopover();
      const box = el.getBoundingClientRect();
      el.style.left = `${Math.max(8, Math.min(x, document.documentElement.clientWidth - box.width - 8))}px`;
      el.style.top = `${Math.max(8, y + box.height > innerHeight - 8 ? Math.min(y - box.height, innerHeight - box.height - 8) : y)}px`;
      this.buttons()[0]?.focus();
    });
  }

  protected choose(it: MenuItem): void {
    if (it.disabled) return;
    this.picked = true;
    this.pop().nativeElement.hidePopover();
    // First the focus goes back, then the command may move it (name field, dialog).
    this.back?.focus();
    this.chosen.emit(it.id);
  }

  protected onToggle(event: Event): void {
    if ((event as ToggleEvent).newState === 'closed' && !this.picked && document.activeElement === document.body) this.back?.focus();
  }

  protected onKey(event: KeyboardEvent): void {
    event.stopPropagation();
    const all = this.buttons();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      all[to]?.focus();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      this.pop().nativeElement.hidePopover();
      this.back?.focus();
    }
  }

  private buttons(): HTMLElement[] {
    return [...this.pop().nativeElement.querySelectorAll<HTMLElement>('.item')];
  }
}
