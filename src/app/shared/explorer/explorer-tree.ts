import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Icon } from '../../ui/icon';
import { TreeRow } from './explorer-logic';
import { ExplorerFolder, ExplorerTransfer } from './explorer-models';
import { ExplorerStore } from './explorer-store';
import { NameEditor } from './name-editor';

/** The navigation pane: every folder the user can see, as one ARIA tree. Folders and items can be dropped on it. */
@Component({
  selector: 'app-explorer-tree',
  imports: [Icon, NameEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="tree" role="tree" [attr.aria-label]="label()">
      @for (r of store.rows(); track r.folder.key) {
        <li
          role="treeitem"
          class="row"
          [class.row--root]="r.folder.root"
          [class.is-current]="r.folder.key === store.current()"
          [class.is-drop]="r.folder.key === store.dropKey()"
          [class.is-cut]="store.isCut(r.folder.key)"
          [style.--level]="r.level - 1"
          [attr.data-key]="r.folder.key"
          [attr.aria-level]="r.level"
          [attr.aria-expanded]="r.hasChildren ? r.open : null"
          [attr.aria-selected]="r.folder.key === store.current()"
          [attr.aria-label]="r.folder.name"
          [attr.tabindex]="r.folder.key === tabKey() ? 0 : -1"
          [draggable]="!plain() && !r.folder.root && !!r.folder.can.move && !renaming(r.folder)"
          (click)="go.emit(r.folder.key)"
          (keydown)="onKey($event, r)"
          (focus)="focused.set(r.folder.key)"
          (contextmenu)="context($event, r.folder)"
          (dragstart)="store.startDrag($event, [r.folder])"
          (dragend)="store.endDrag()"
          (dragover)="over($event, r)"
          (dragleave)="store.dropKey.set(null)"
          (drop)="drop($event, r.folder)"
        >
          <!-- For the mouse only: with the keyboard, ← and → open and close. -->
          <span class="twisty" role="presentation" (mousedown)="toggle($event, r)">
            @if (r.hasChildren) {
              <app-icon [name]="r.open ? 'chevron-down' : 'chevron-right'" [size]="16" />
            }
          </span>
          <app-icon [class]="r.folder.root ? 'root' : 'ex-folder'" [name]="r.folder.icon ?? (r.open ? 'folder-open' : 'folder')" [size]="18" />
          @if (renaming(r.folder)) {
            <app-name-edit [value]="r.folder.name" [siblings]="store.siblings()" (done)="named.emit($event)" (cancelled)="store.naming.set(null); focus(r)" />
          } @else {
            <span class="name" [attr.title]="r.folder.name">{{ r.folder.name }}</span>
          }
          @if (r.folder.shared) {
            <app-icon class="mark" name="users" [size]="14" />
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; overflow: auto; padding: var(--s-2); }
    .tree { list-style: none; margin: 0; padding: 0; }
    .row {
      display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 var(--s-2) 0 calc(var(--level) * 16px);
      border-radius: var(--r-sm); font-size: var(--fs-small); cursor: pointer; user-select: none; outline: none;
    }
    .row:hover { background: var(--hover); }
    .row--root { font-weight: 550; }
    .row--root:not(:first-child) { margin-top: var(--s-2); }
    .is-current { background: var(--accent-tint-strong); color: var(--accent-darker); }
    .is-drop { background: var(--accent-tint-strong); box-shadow: inset 0 0 0 2px var(--accent); }
    .is-cut { opacity: 0.55; }
    .row:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }
    .twisty { flex: none; display: grid; place-items: center; width: 24px; height: 28px; margin-right: -4px; color: var(--shade-6); }
    .root { color: var(--accent-dark); }
    .mark { color: var(--secondary); }
    /* The accent of a Greek capital hangs out on the left; without the padding it is cut. */
    .name { margin-left: -3px; padding-left: 3px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @media (pointer: coarse) { .row { min-height: 44px; } .twisty { width: 36px; height: 44px; } }
  `,
})
export class ExplorerTree {
  protected readonly store = inject(ExplorerStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Only to choose a folder: no dragging, no menu, no commands. */
  readonly plain = input(false);
  readonly label = input('Φάκελοι');

  readonly go = output<string>();
  readonly transfer = output<ExplorerTransfer>();
  readonly menu = output<{ x: number; y: number; folder: ExplorerFolder }>();
  readonly named = output<string>();
  /** F2, Delete, Ctrl+X, … on a folder of the tree. */
  readonly shortcut = output<{ event: KeyboardEvent; folder: ExplorerFolder }>();

  protected readonly focused = signal<string | null>(null);
  /** One tab stop: the row last focused, else the current folder, else the first. */
  protected readonly tabKey = computed(() => {
    const keys = this.store.rows().map((r) => r.folder.key);
    return [this.focused(), this.store.current()].find((k) => k !== null && keys.includes(k)) ?? keys[0];
  });

  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private hoverKey: string | null = null;

  constructor() {
    effect(() => {
      this.store.current();
      this.store.index();
      untracked(() => {
        this.store.reveal();
        this.focused.set(null);
      });
    });
  }

  protected renaming(f: ExplorerFolder): boolean {
    const n = this.store.naming();
    return n?.where === 'tree' && n.key === f.key;
  }

  protected context(event: MouseEvent, folder: ExplorerFolder): void {
    if (this.plain() || this.renaming(folder)) return;
    event.preventDefault();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const byKey = event.clientX === 0 && event.clientY === 0;
    this.menu.emit({ x: byKey ? box.left + 40 : event.clientX, y: byKey ? box.bottom : event.clientY, folder });
  }

  protected toggle(event: MouseEvent, r: TreeRow): void {
    if (!r.hasChildren || event.button !== 0) return;
    event.preventDefault();
    // The click that follows would also open the folder.
    this.host.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true });
    this.store.setOpen(r.folder.key, !r.open);
  }

  protected over(event: DragEvent, r: TreeRow): void {
    this.store.dragOver(event, r.folder);
    // Staying over a closed folder opens it, as in Windows.
    if (this.hoverKey === r.folder.key) return;
    clearTimeout(this.hoverTimer);
    this.hoverKey = r.folder.key;
    if (r.hasChildren && !r.open)
      this.hoverTimer = setTimeout(() => {
        if ((this.store.dragging().length || this.store.dropKey() === r.folder.key) && this.hoverKey === r.folder.key) this.store.setOpen(r.folder.key, true);
      }, 700);
  }

  protected drop(event: DragEvent, folder: ExplorerFolder): void {
    this.hoverKey = null;
    const t = this.store.dropped(event, folder);
    if (t) this.transfer.emit(t);
  }

  protected onKey(event: KeyboardEvent, r: TreeRow): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.key === 'F2' || event.key === 'Delete') {
      if (!this.plain()) this.shortcut.emit({ event, folder: r.folder });
      return;
    }
    const rows = this.store.rows();
    const at = rows.indexOf(r);
    switch (event.key) {
      case 'ArrowDown': this.focus(rows[at + 1]); break;
      case 'ArrowUp': this.focus(rows[at - 1]); break;
      case 'Home': this.focus(rows[0]); break;
      case 'End': this.focus(rows.at(-1)); break;
      case 'ArrowRight':
        if (r.hasChildren && !r.open) this.store.setOpen(r.folder.key, true);
        else if (r.open) this.focus(rows[at + 1]);
        break;
      case 'ArrowLeft':
        if (r.open) this.store.setOpen(r.folder.key, false);
        else this.focus(rows.find((x) => x.folder.key === r.folder.parent));
        break;
      case 'Enter':
      case ' ': this.go.emit(r.folder.key); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  protected focus(r: TreeRow | undefined): void {
    if (!r) return;
    this.focused.set(r.folder.key);
    this.host.querySelector<HTMLElement>(`[data-key="${CSS.escape(r.folder.key)}"]`)?.focus();
  }
}
