import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { formatDate } from '../format';
import { Icon } from '../../ui/icon';
import { ExplorerEntry, ExplorerFolder, ExplorerTransfer, SortKey } from './explorer-models';
import { ExplorerStore } from './explorer-store';
import { NameEditor } from './name-editor';
import { countLabel, pathOf } from './explorer-logic';

interface Column {
  key: SortKey;
  label: string;
}

/**
 * The content of a folder. One grid for both views (CSS turns the rows into tiles), so selection,
 * keyboard, dragging and renaming are the same in «Λεπτομέρειες» and «Εικονίδια».
 */
@Component({
  selector: 'app-explorer-list',
  imports: [Icon, NameEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './explorer-list.html',
  styleUrl: './explorer-list.css',
  host: { '[class.icons]': 'store.view() === "icons"' },
})
export class ExplorerList {
  protected readonly store = inject(ExplorerStore);
  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');

  readonly loading = input(false);

  readonly opened = output<ExplorerEntry>();
  readonly transfer = output<ExplorerTransfer>();
  readonly named = output<string>();
  /** Right click or the «⋯» of a row; null: on the empty area. */
  readonly menu = output<{ x: number; y: number; entry: ExplorerEntry | null }>();
  /** Keys that are commands of the explorer (Delete, F2, Ctrl+C, …). */
  readonly shortcut = output<KeyboardEvent>();

  protected readonly columns: Column[] = [
    { key: 'name', label: 'Όνομα' },
    { key: 'type', label: 'Τύπος' },
    { key: 'number', label: 'Αρ. πρωτοκόλλου' },
    { key: 'modified', label: 'Ημερομηνία' },
  ];

  /** One tab stop in the grid. */
  protected readonly tabKey = computed(() => {
    const list = this.store.entries();
    const active = this.store.active();
    return list.some((e) => e.key === active) ? active : list[0]?.key;
  });

  /** Set by the keyboard, so that the focus follows the active row; a mouse click leaves it where it is. */
  private readonly follow = signal(0);
  private typed = '';
  private typedAt = 0;

  constructor() {
    afterRenderEffect(() => {
      if (!this.follow()) return;
      const key = untracked(this.store.active);
      if (key) this.rowOf(key)?.focus();
    });
  }

  protected renaming(e: ExplorerEntry): boolean {
    const n = this.store.naming();
    return n?.where === 'list' && n.key === e.key;
  }

  protected isFolder(e: ExplorerEntry): e is ExplorerFolder {
    return e.kind === 'folder';
  }

  protected typeOf(e: ExplorerEntry): string {
    if (e.kind === 'item') return e.type;
    return e.count === undefined ? 'Φάκελος' : `Φάκελος · ${countLabel(e.count, 'έγγραφο', 'έγγραφα')}`;
  }

  protected date(e: ExplorerEntry): string {
    return e.modified ? formatDate(e.modified) : '';
  }

  /** Where a search result is. */
  protected place(e: ExplorerEntry): string {
    return pathOf(this.store.index(), e.parent).map((f) => f.name).join(' › ');
  }

  protected ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    const s = this.store.sort();
    return s.key !== key ? 'none' : s.dir === 1 ? 'ascending' : 'descending';
  }

  /** Moves the keyboard to the active row (or the first), e.g. after a folder opens. */
  focusList(): void {
    if (!this.store.active() || !this.store.entries().some((e) => e.key === this.store.active())) {
      const first = this.store.entries()[0];
      if (!first) {
        this.grid().nativeElement.focus();
        return;
      }
      this.store.select(first.key, 'focus');
    }
    this.follow.update((n) => n + 1);
  }

  /* ---------- mouse and touch ---------- */

  protected click(event: MouseEvent, e: ExplorerEntry): void {
    if (this.renaming(e)) return;
    const touch = (event as PointerEvent).pointerType === 'touch';
    // On touch there is no double click: a tap opens, or ticks while others are selected.
    if (touch) {
      if (this.store.selectedKeys().size) this.store.select(e.key, 'toggle');
      else this.opened.emit(e);
      return;
    }
    this.store.select(e.key, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'only');
  }

  protected tick(event: Event, e: ExplorerEntry): void {
    event.stopPropagation();
    this.store.select(e.key, 'toggle');
  }

  protected context(event: MouseEvent, entry: ExplorerEntry | null): void {
    if ((event.target as HTMLElement).closest('input:not([type=checkbox])')) return;
    event.preventDefault();
    event.stopPropagation();
    if (entry && !this.store.selectedKeys().has(entry.key)) this.store.select(entry.key);
    if (!entry) this.store.clearSelection();
    // From the keyboard (Shift+F10) the event has no useful point: use the row.
    const box = (event.target as HTMLElement).getBoundingClientRect();
    const byKey = event.clientX === 0 && event.clientY === 0;
    this.menu.emit({ x: byKey ? box.left + 40 : event.clientX, y: byKey ? box.top + 24 : event.clientY, entry });
  }

  protected more(event: MouseEvent, entry: ExplorerEntry): void {
    event.stopPropagation();
    if (!this.store.selectedKeys().has(entry.key)) this.store.select(entry.key);
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu.emit({ x: box.right - 200, y: box.bottom, entry });
  }

  protected dragStart(event: DragEvent, e: ExplorerEntry): void {
    if (!this.store.selectedKeys().has(e.key)) this.store.select(e.key);
    this.store.startDrag(event, this.store.selected());
  }

  protected drop(event: DragEvent, target: ExplorerFolder | null): void {
    const t = this.store.dropped(event, target);
    if (t) this.transfer.emit(t);
  }

  /** The folder a drop on this row goes to: the row itself, or (over an item) the folder on screen. */
  protected dropTarget(e: ExplorerEntry | null): ExplorerFolder | null {
    return e?.kind === 'folder' ? e : this.store.results() ? null : this.store.folder();
  }

  /* ---------- selection with a rectangle ---------- */

  protected readonly band = signal<{ left: number; top: number; width: number; height: number } | null>(null);

  protected startBand(event: PointerEvent): void {
    const grid = this.grid().nativeElement;
    if (event.button !== 0 || event.pointerType !== 'mouse' || (event.target as HTMLElement).closest('[data-key], .head, input, button')) return;
    // On the scrollbar.
    if (event.offsetX > grid.clientWidth) return;
    const box = grid.getBoundingClientRect();
    const at = (e: PointerEvent) => ({ x: e.clientX - box.left + grid.scrollLeft, y: e.clientY - box.top + grid.scrollTop });
    const start = at(event);
    const before = event.ctrlKey ? new Set(this.store.selectedKeys()) : new Set<string>();
    if (!event.ctrlKey) this.store.clearSelection();
    const rows = [...grid.querySelectorAll<HTMLElement>('[data-key]')].map((el) => ({ key: el.dataset['key']!, el }));

    const move = (e: PointerEvent) => {
      const p = at(e);
      const r = { left: Math.min(p.x, start.x), top: Math.min(p.y, start.y), width: Math.abs(p.x - start.x), height: Math.abs(p.y - start.y) };
      if (r.width + r.height < 6) return;
      this.band.set(r);
      const hit = rows.filter(
        ({ el }) => el.offsetLeft < r.left + r.width && el.offsetLeft + el.offsetWidth > r.left && el.offsetTop < r.top + r.height && el.offsetTop + el.offsetHeight > r.top,
      );
      this.store.selectedKeys.set(new Set([...before, ...hit.map((h) => h.key)]));
    };
    const end = () => {
      this.band.set(null);
      grid.removeEventListener('pointermove', move);
    };
    grid.setPointerCapture(event.pointerId);
    grid.addEventListener('pointermove', move);
    grid.addEventListener('lostpointercapture', end, { once: true });
  }

  /* ---------- keyboard ---------- */

  protected onKey(event: KeyboardEvent): void {
    if ((event.target as HTMLElement).closest('.head, .more')) return;
    const list = this.store.entries();
    const at = list.findIndex((e) => e.key === this.tabKey());
    const cols = this.store.view() === 'icons' ? this.tilesPerRow() : 1;
    const ctrl = event.ctrlKey || event.metaKey;

    let to: number | null = null;
    if (!event.altKey) {
      switch (event.key) {
        case 'ArrowDown': to = Math.min(list.length - 1, at + cols); break;
        case 'ArrowUp': to = Math.max(0, at - cols); break;
        case 'ArrowRight': if (cols > 1) to = Math.min(list.length - 1, at + 1); break;
        case 'ArrowLeft': if (cols > 1) to = Math.max(0, at - 1); break;
        case 'Home': to = 0; break;
        case 'End': to = list.length - 1; break;
      }
    }
    if (to !== null && list.length) {
      event.preventDefault();
      this.move(list[to].key, event.shiftKey ? 'range' : ctrl ? 'focus' : 'only');
      return;
    }
    const active = list[at];
    if (event.key === ' ' && active) {
      event.preventDefault();
      this.store.select(active.key, ctrl || this.store.selectedKeys().has(active.key) ? 'toggle' : 'only');
      return;
    }
    if (event.key === 'Enter' && active && !event.altKey && !ctrl) {
      event.preventDefault();
      this.opened.emit(active);
      return;
    }
    if (!ctrl && !event.altKey && event.key.length === 1 && event.key !== '?' && event.key !== '/') {
      // Letters typed quickly make one word.
      this.typed = event.timeStamp - this.typedAt < 800 ? this.typed + event.key : event.key;
      this.typedAt = event.timeStamp;
      const hit = this.store.findByPrefix(this.typed);
      if (hit) this.move(hit, 'only');
      return;
    }
    this.shortcut.emit(event);
  }

  private move(key: string, how: 'only' | 'range' | 'focus'): void {
    this.store.select(key, how);
    this.follow.update((n) => n + 1);
  }

  private rowOf(key: string): HTMLElement | null {
    return this.grid().nativeElement.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  }

  private tilesPerRow(): number {
    const tiles = [...this.grid().nativeElement.querySelectorAll<HTMLElement>('[data-key]')];
    const top = tiles[0]?.offsetTop;
    const n = tiles.findIndex((t) => t.offsetTop !== top);
    return n > 0 ? n : Math.max(1, tiles.length);
  }
}
