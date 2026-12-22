import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { Icon } from '../ui/icon';

export interface GroupOption {
  Id: number;
  GroupName?: string | null;
}

/** Greek-friendly match: no accents, no case («υπηρεσια» finds «Υπηρεσία»). */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('el');

/**
 * The group (υπηρεσία) the user works in: a button with its name and a searchable list
 * (WAI-ARIA combobox + listbox in a popover). Replaces a native <select>, which had no search
 * and cut long names on phones.
 */
@Component({
  selector: 'app-group-picker',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #trigger
      type="button"
      class="gp-btn"
      popovertarget="group-picker"
      aria-haspopup="listbox"
      [attr.aria-label]="'Υπηρεσία: ' + currentName()"
      [attr.data-tip]="compact() ? 'Υπηρεσία: ' + currentName() : null"
    >
      <app-icon name="users" [size]="18" class="gp-icon" />
      <span class="gp-name">{{ currentName() }}</span>
      <app-icon name="chevron-down" [size]="16" class="gp-chev" />
    </button>
    <div #pop id="group-picker" popover class="gp-pop" (toggle)="onToggle($event)">
      <div class="gp-find">
        <app-icon name="search" [size]="16" />
        <input
          #find
          type="text"
          class="gp-input"
          role="combobox"
          aria-label="Αναζήτηση υπηρεσίας"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="group-picker-list"
          [attr.aria-activedescendant]="activeId()"
          placeholder="Αναζήτηση υπηρεσίας…"
          [value]="query()"
          (input)="setQuery($any($event.target).value)"
          (keydown)="onKey($event)"
        />
      </div>
      <ul id="group-picker-list" role="listbox" aria-label="Υπηρεσίες" class="gp-list">
        @for (g of filtered(); track g.Id; let i = $index) {
          <!-- Options are reached with the arrows from the search box (aria-activedescendant); the click is for the mouse. -->
          <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
          <li
            role="option"
            [id]="'gp-opt-' + g.Id"
            class="gp-opt"
            [class.is-active]="i === active()"
            [attr.aria-selected]="g.Id === current()"
            (click)="pick(g.Id)"
            (pointermove)="active.set(i)"
          >
            <span>{{ g.GroupName }}</span>
            @if (g.Id === current()) {
              <app-icon name="check" [size]="16" />
            }
          </li>
        } @empty {
          <li class="gp-empty" role="presentation">Καμία υπηρεσία για «{{ query() }}».</li>
        }
      </ul>
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .gp-btn {
      display: flex; align-items: center; gap: var(--s-2); width: 100%; min-height: 36px; padding: 0 var(--s-3);
      border: 1px solid transparent; border-radius: var(--r-md); background: var(--shade-1); color: var(--body);
      font: inherit; font-size: var(--fs-body); cursor: pointer; text-align: left;
    }
    .gp-btn:hover { border-color: var(--shade-4); }
    .gp-btn:focus-visible { outline: none; box-shadow: var(--focus); }
    .gp-icon, .gp-chev { flex: none; color: var(--secondary); }
    .gp-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    :host(.compact) .gp-btn { width: auto; padding: 0 var(--s-2); background: transparent; }
    :host(.compact) .gp-name, :host(.compact) .gp-chev { display: none; }
    .gp-pop {
      position: fixed; inset: auto; margin: 0; width: min(420px, calc(100vw - 16px)); max-height: min(70dvh, 480px);
      padding: 0; overflow: hidden; display: none; flex-direction: column;
      border: 1px solid var(--shade-3); border-radius: var(--r-lg); background: var(--white); box-shadow: var(--shadow-2);
    }
    .gp-pop:popover-open { display: flex; }
    .gp-find { display: flex; align-items: center; gap: var(--s-2); padding: var(--s-2) var(--s-3); border-bottom: 1px solid var(--shade-2); color: var(--secondary); }
    .gp-input { flex: 1; min-width: 0; height: 32px; border: 0; background: transparent; font: inherit; color: var(--body); }
    .gp-input:focus { outline: none; }
    .gp-list { margin: 0; padding: var(--s-1); list-style: none; overflow: auto; }
    .gp-opt {
      display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
      padding: var(--s-2) var(--s-3); border-radius: var(--r-md); font-size: var(--fs-small); cursor: pointer;
    }
    .gp-opt.is-active { background: var(--hover); box-shadow: inset 2px 0 0 var(--accent); }
    .gp-opt[aria-selected='true'] { color: var(--accent-darker); font-weight: 600; }
    .gp-empty { padding: var(--s-3); font-size: var(--fs-small); color: var(--secondary); }
  `,
  host: { '[class.compact]': 'compact()' },
})
export class GroupPicker {
  readonly groups = input.required<readonly GroupOption[]>();
  readonly current = input<number | null>(null);
  /** Icon only (phones): the name is in the tooltip and the list. */
  readonly compact = input(false);
  readonly picked = output<number>();

  protected readonly query = signal('');
  protected readonly active = signal(0);
  private readonly pop = viewChild.required<ElementRef<HTMLElement>>('pop');
  private readonly trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');
  private readonly find = viewChild.required<ElementRef<HTMLInputElement>>('find');

  protected readonly currentName = computed(
    () => this.groups().find((g) => g.Id === this.current())?.GroupName ?? 'Επιλογή υπηρεσίας',
  );
  protected readonly filtered = computed(() => {
    const q = fold(this.query().trim());
    return q ? this.groups().filter((g) => fold(g.GroupName ?? '').includes(q)) : this.groups();
  });
  protected readonly activeId = computed(() => {
    const g = this.filtered()[this.active()];
    return g ? `gp-opt-${g.Id}` : null;
  });

  protected setQuery(v: string): void {
    this.query.set(v);
    this.active.set(0);
  }

  protected onToggle(event: Event): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    this.query.set('');
    this.active.set(Math.max(0, this.groups().findIndex((g) => g.Id === this.current())));
    const pop = this.pop().nativeElement;
    const r = this.trigger().nativeElement.getBoundingClientRect();
    const w = pop.offsetWidth;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    pop.style.left = `${left}px`;
    pop.style.top = `${r.bottom + 6}px`;
    queueMicrotask(() => {
      this.find().nativeElement.focus();
      this.scrollActive();
    });
  }

  protected onKey(event: KeyboardEvent): void {
    const n = this.filtered().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!n) return;
      this.active.set((this.active() + (event.key === 'ArrowDown' ? 1 : -1) + n) % n);
      this.scrollActive();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const g = this.filtered()[this.active()];
      if (g) this.pick(g.Id);
    }
  }

  protected pick(id: number): void {
    this.pop().nativeElement.hidePopover();
    this.trigger().nativeElement.focus();
    if (id !== this.current()) this.picked.emit(id);
  }

  private scrollActive(): void {
    queueMicrotask(() => this.pop().nativeElement.querySelector('.gp-opt.is-active')?.scrollIntoView({ block: 'nearest' }));
  }
}
