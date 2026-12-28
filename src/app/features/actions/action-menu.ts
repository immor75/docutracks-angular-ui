import { ChangeDetectionStrategy, Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { UiAction } from '../../core/models';
import { Icon, IconName } from '../../ui/icon';
import { LICENSING, specFor } from './action-catalog';

const P = 'FoldersModule_Ui';

/** Shown as buttons, in this order, when they can run. The rest go in the menu. */
const PRIMARY = [P + 'Edit', P + 'Assign', P + 'Send', P + 'TakeOwnership', P + 'Return', P + 'Archive', P + 'UnArchive',
  LICENSING + 'Assign', LICENSING + 'Send', LICENSING + 'TakeControl'];

const ICON: Record<string, IconName> = {
  [P + 'Assign']: 'user-add',
  [P + 'Send']: 'send',
  [P + 'Return']: 'return',
  [P + 'TakeOwnership']: 'user-check',
  [P + 'Archive']: 'archive',
  [P + 'SendReplyToCitizen']: 'send',
  [P + 'RequestDikaiologitika']: 'send',
  [P + 'ReturnMyShare']: 'return',
  FoldersModule_NotifyOfFolderDocuments: 'share',
  [P + 'UnArchive']: 'undo',
  [P + 'Clone']: 'copy',
  [P + 'Delete']: 'trash',
  [P + 'Share']: 'share',
  [P + 'ChangeType']: 'exchange',
  [P + 'MassivePrint']: 'print',
  [P + 'ViewHist']: 'clock',
  [P + 'Edit']: 'edit',
  [P + 'New']: 'plus',
  [LICENSING + 'Assign']: 'user-add',
  [LICENSING + 'Send']: 'send',
  [LICENSING + 'SendForEvaluation']: 'send',
  [LICENSING + 'TakeControl']: 'user-check',
  [LICENSING + 'Archive']: 'archive',
  [LICENSING + 'UnArchive']: 'undo',
  [LICENSING + 'Activate']: 'undo',
  [LICENSING + 'Deactivate']: 'close',
  [LICENSING + 'Revoke']: 'close',
  [LICENSING + 'NewVersion']: 'copy',
  [LICENSING + 'Partition']: 'exchange',
  [LICENSING + 'Union']: 'plus',
};

/** Sections of the menu, in this order (as «Περισσότερα» of a document); classic-only actions last. */
type Section = 'move' | 'create' | 'state' | 'view' | 'other' | 'classic';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'move', label: 'Διακίνηση' },
  { key: 'create', label: 'Δημιουργία' },
  { key: 'state', label: 'Κατάσταση' },
  { key: 'view', label: 'Προβολή' },
  { key: 'other', label: 'Άλλες' },
  { key: 'classic', label: 'Στο κλασικό UI' },
];
const SECTION: Record<string, Section> = {
  Assign: 'move', Send: 'move', Return: 'move', TakeOwnership: 'move', Share: 'move', ShareUser: 'move', ReturnMyShare: 'move',
  SendReplyToCitizen: 'move', RequestDikaiologitika: 'move', NotifyOfFolderDocuments: 'move',
  New: 'create', Clone: 'create', ChangeType: 'create',
  SendForEvaluation: 'move', TakeControl: 'move', NewVersion: 'create', Partition: 'create', Union: 'create',
  Activate: 'state', Deactivate: 'state', Revoke: 'state',
  Archive: 'state', UnArchive: 'state', Delete: 'state',
  ViewHist: 'view', MassivePrint: 'view', Edit: 'view',
};

let seq = 0;

/**
 * The actions of one folder (or of a selection): the common ones as buttons, the rest in
 * a native popover menu. Actions this UI cannot run yet are marked and open the classic UI.
 */
@Component({
  selector: 'app-action-menu',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (a of inline(); track a.UiActionCode) {
      <button type="button" class="btn" (click)="run.emit(a)">
        <app-icon [name]="icon(a)" [size]="18" />
        <span [class.hide-sm]="compact()">{{ a.UiActionName }}</span>
      </button>
    }
    @if (rest().length) {
      <button
        #trigger
        type="button"
        class="btn"
        [class.btn--icon]="compact()"
        [attr.popovertarget]="menuId"
        aria-haspopup="menu"
        [attr.aria-label]="compact() ? 'Περισσότερες ενέργειες' : null"
        title="Περισσότερες ενέργειες"
      >
        <app-icon name="more" [size]="18" />
        @if (!compact()) {
          <span>Περισσότερα</span>
        }
      </button>
      <div #menu [id]="menuId" tabindex="-1" popover class="menu" (toggle)="onToggle($event)" (keydown)="menuKey($event)">
        @if (runnable().length > 9) {
          <div class="find-row">
            <app-icon name="search" [size]="16" />
            <input
              type="search"
              class="find"
              placeholder="Αναζήτηση ενέργειας…"
              aria-label="Αναζήτηση ενέργειας"
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              (keydown)="findKey($event)"
            />
          </div>
        }
        <div role="menu" aria-label="Ενέργειες">
          @for (g of groups(); track g.key) {
            <div role="group" [attr.aria-labelledby]="menuId + '-' + g.key">
              <p class="title" role="presentation" [id]="menuId + '-' + g.key">{{ g.label }}</p>
              @for (a of g.items; track a.UiActionCode) {
                <button type="button" role="menuitem" (click)="pick(a)">
                  <app-icon [name]="icon(a)" [size]="18" />
                  <span>{{ a.UiActionName }}</span>
                  @if (isClassic(a)) {
                    <app-icon name="external" [size]="14" class="ext" />
                    <span class="sr-only">(ανοίγει το κλασικό UI)</span>
                  }
                </button>
              }
            </div>
          }
          @if (off().length && !query()) {
            <div role="group" aria-label="Μη διαθέσιμες τώρα" class="off">
              <button type="button" role="menuitem" class="off__toggle" [attr.aria-expanded]="offOpen()" (click)="offOpen.set(!offOpen())">
                <span class="chev" aria-hidden="true"></span> Μη διαθέσιμες τώρα ({{ off().length }})
              </button>
              @for (a of off(); track a.UiActionCode) {
                <div role="menuitem" class="item--off" aria-disabled="true" tabindex="-1" [hidden]="!offOpen()">
                  <app-icon [name]="icon(a)" [size]="18" />
                  <span>
                    {{ a.UiActionName }}
                    <small>{{ a.ValidationMessage || 'Δεν είναι διαθέσιμη τώρα.' }}</small>
                  </span>
                </div>
              }
            </div>
          }
        </div>
        @if (query() && !groups().length) {
          <p class="empty" role="status">Καμία ενέργεια για «{{ query() }}».</p>
        }
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; gap: var(--s-2); }
    .menu {
      margin: 0; padding: var(--s-1); min-width: 240px; max-height: min(70dvh, 520px); overflow: auto;
      border: 1px solid var(--shade-3); border-radius: var(--r-md); background: var(--white); box-shadow: var(--shadow-2);
      position: fixed; inset: auto;
    }
    .menu button {
      display: flex; align-items: center; gap: var(--s-2); width: 100%; min-height: 36px; padding: 0 var(--s-3);
      border: 0; border-radius: var(--r-sm); background: transparent; text-align: left; font-size: var(--fs-small); cursor: pointer;
    }
    .menu button:hover, .menu button:focus-visible { background: var(--hover); box-shadow: none; }
    .menu button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .menu button span { flex: 1; }
    .title { margin: var(--s-2) var(--s-3) var(--s-1); font-size: var(--fs-tiny); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--secondary); }
    .find-row {
      position: sticky; top: calc(-1 * var(--s-1)); z-index: 1; display: flex; align-items: center; gap: var(--s-2);
      margin: calc(-1 * var(--s-1)) calc(-1 * var(--s-1)) var(--s-1); padding: var(--s-2) var(--s-3);
      border-bottom: 1px solid var(--shade-2); background: var(--white); color: var(--secondary);
    }
    .find { flex: 1; min-width: 0; height: 30px; border: 0; background: transparent; font: inherit; font-size: var(--fs-small); color: var(--body); }
    .find:focus { outline: none; }
    .empty { margin: var(--s-3); font-size: var(--fs-small); color: var(--secondary); }
    .off { margin-top: var(--s-1); border-top: 1px solid var(--shade-2); }
    .menu .off__toggle { font-size: var(--fs-tiny); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--secondary); }
    .chev { flex: none !important; width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform 0.12s; }
    .off__toggle[aria-expanded='true'] .chev { transform: rotate(45deg); }
    .item--off { display: flex; align-items: flex-start; gap: var(--s-2); padding: var(--s-2) var(--s-3); color: var(--shade-6); font-size: var(--fs-small); }
    .item--off app-icon { margin-top: 1px; }
    .item--off small { display: block; margin-top: 2px; font-size: var(--fs-tiny); color: var(--secondary); }
    .ext { color: var(--shade-6); }
    @media (max-width: 560px) { .hide-sm { display: none; } }
  `,
})
export class ActionMenu {
  readonly actions = input.required<UiAction[]>();
  /** How many common actions to show as buttons. */
  readonly inlineCount = input(3);
  readonly compact = input(false);
  readonly run = output<UiAction>();

  protected readonly menuId = `actions-menu-${++seq}`;
  private readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  private readonly usable = computed(() => this.actions().filter((a) => specFor(a.UiActionCode).kind !== 'hidden'));

  protected readonly inline = computed(() =>
    PRIMARY.map((code) => this.usable().find((a) => a.UiActionCode === code && a.CanExecute))
      .filter((a): a is UiAction => !!a)
      .slice(0, this.inlineCount()),
  );

  /** Everything else; runnable first, then the ones that cannot run now. */
  protected readonly rest = computed(() => {
    const shown = new Set(this.inline().map((a) => a.UiActionCode));
    const rest = this.usable().filter((a) => !shown.has(a.UiActionCode));
    return [...rest.filter((a) => a.CanExecute), ...rest.filter((a) => !a.CanExecute)];
  });
  protected readonly runnable = computed(() => this.rest().filter((a) => a.CanExecute));
  protected readonly off = computed(() => this.rest().filter((a) => !a.CanExecute));
  protected readonly query = signal('');
  protected readonly offOpen = signal(false);
  /** The runnable actions of the menu in sections, filtered by the search box. */
  protected readonly groups = computed(() => {
    const q = this.query().trim().toLocaleLowerCase('el');
    const items = this.runnable().filter((a) => !q || a.UiActionName.toLocaleLowerCase('el').includes(q));
    const sectionOf = (a: UiAction): Section =>
      this.isClassic(a) ? 'classic' : (SECTION[a.UiActionCode.replace(/^.*_(Ui)?/, '')] ?? 'other');
    return SECTIONS.map((s) => ({ ...s, items: items.filter((a) => sectionOf(a) === s.key) })).filter((g) => g.items.length);
  });

  /** In the search box: Enter runs the first match. */
  protected findKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    this.menu()?.nativeElement.querySelector<HTMLElement>('button[role=menuitem]:not(.off__toggle)')?.click();
  }

  protected icon(a: UiAction): IconName {
    return ICON[a.UiActionCode] ?? (this.isClassic(a) ? 'external' : 'folder');
  }

  protected isClassic(a: UiAction): boolean {
    return specFor(a.UiActionCode).kind === 'classic';
  }

  protected pick(a: UiAction): void {
    if (!a.CanExecute) return;
    this.menu()?.nativeElement.hidePopover();
    this.run.emit(a);
  }

  /** Places the menu under its button (kept inside the viewport) and focuses the first item. */
  protected onToggle(event: Event): void {
    const menu = this.menu()?.nativeElement;
    const btn = this.trigger()?.nativeElement;
    if (!menu || !btn || (event as ToggleEvent).newState !== 'open') return;
    const r = btn.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = r.left + w <= window.innerWidth - 8 ? r.left : Math.max(8, r.right - w);
    const below = r.bottom + 4 + h <= window.innerHeight - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`;
    this.query.set('');
    (menu.querySelector<HTMLElement>('.find') ?? menu.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled])'))?.focus();
  }

  protected menuKey(event: KeyboardEvent): void {
    if ((event.target as HTMLElement).classList.contains('find') && (event.key === 'Home' || event.key === 'End')) return;
    const items = [...(this.menu()?.nativeElement.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])].filter((el) => !el.hidden);
    const i = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }
}
