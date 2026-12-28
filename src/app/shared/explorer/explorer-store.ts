import { Injectable, Signal, computed, signal } from '@angular/core';
import { dragMode, fold, indexFolders, pathOf, sortEntries, transferProblem, treeRows } from './explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerItem, ExplorerSort, ExplorerTransfer, ExplorerView, TransferMode } from './explorer-models';

/** The inline editor of a name: an existing folder, or one that does not exist yet. */
export interface NameEdit {
  /** null: a new folder. */
  key: string | null;
  value: string;
  /** Which part shows the field: a folder can be on screen in both. */
  where: 'list' | 'tree';
}

export interface ExplorerSource {
  folders: Signal<readonly ExplorerFolder[]>;
  current: Signal<string>;
  items?: Signal<readonly ExplorerItem[]>;
  results?: Signal<readonly ExplorerEntry[] | null>;
}

const VIEW_KEY = 'ex.view';
const SORT_KEYS = ['name', 'type', 'number', 'modified'];

function saved<T>(key: string, ok: (v: unknown) => v is T): T | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}
function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the choice lasts as long as the page */
  }
}
const isView = (v: unknown): v is ExplorerView => v === 'details' || v === 'icons';
const isSort = (v: unknown): v is ExplorerSort =>
  typeof v === 'object' && v !== null && SORT_KEYS.includes((v as ExplorerSort).key) && Math.abs((v as ExplorerSort).dir) === 1;

/** The drag comes from outside the page and carries files. */
export const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');

/** State shared by the parts of one explorer (tree, list, toolbar). One instance per <app-file-explorer>. */
@Injectable()
export class ExplorerStore {
  private readonly source = signal<ExplorerSource | null>(null);

  /** The inputs of the component that owns the store. */
  connect(source: ExplorerSource): void {
    this.source.set(source);
  }

  readonly folders = computed(() => this.source()?.folders() ?? []);
  readonly items = computed(() => this.source()?.items?.() ?? []);
  readonly current = computed(() => this.source()?.current() ?? '');
  /** Search results; null when not searching. */
  readonly results = computed(() => this.source()?.results?.() ?? null);

  readonly index = computed(() => indexFolders(this.folders()));
  readonly folder = computed(() => this.index().get(this.current()) ?? null);
  readonly path = computed(() => pathOf(this.index(), this.current()));

  readonly view = signal<ExplorerView>(saved(VIEW_KEY, isView) ?? 'details');
  readonly sort = signal<ExplorerSort>(saved('ex.sort', isSort) ?? { key: 'name', dir: 1 });

  setView(v: ExplorerView): void {
    this.view.set(v);
    save(VIEW_KEY, v);
  }

  setSort(key: ExplorerSort['key']): void {
    this.sort.update((s) => ({ key, dir: s.key === key && s.dir === 1 ? -1 : 1 }));
    save('ex.sort', this.sort());
  }

  /** What the main area shows, in order. */
  readonly entries = computed<ExplorerEntry[]>(() => {
    const results = this.results();
    const here = this.current();
    return sortEntries(results ?? [...this.folders().filter((f) => f.parent === here), ...this.items()], this.sort());
  });

  /* ---------- selection ---------- */

  readonly selectedKeys = signal<ReadonlySet<string>>(new Set());
  /** The row with the keyboard focus, and where a Shift selection starts. */
  readonly active = signal<string | null>(null);
  private anchor: string | null = null;

  readonly selected = computed(() => this.entries().filter((e) => this.selectedKeys().has(e.key)));

  select(key: string, how: 'only' | 'toggle' | 'range' | 'focus' = 'only'): void {
    this.active.set(key);
    if (how === 'focus') return;
    if (how === 'range') {
      const keys = this.entries().map((e) => e.key);
      const from = Math.max(0, keys.indexOf(this.anchor ?? key));
      const to = keys.indexOf(key);
      this.selectedKeys.set(new Set(keys.slice(Math.min(from, to), Math.max(from, to) + 1)));
      return;
    }
    this.anchor = key;
    if (how === 'only') this.selectedKeys.set(new Set([key]));
    else {
      const next = new Set(this.selectedKeys());
      if (!next.delete(key)) next.add(key);
      this.selectedKeys.set(next);
    }
  }

  selectAll(): void {
    this.selectedKeys.set(new Set(this.entries().map((e) => e.key)));
  }

  clearSelection(): void {
    this.selectedKeys.set(new Set());
    this.anchor = null;
  }

  /** The next entry whose name starts with the typed letters, after the active one. */
  findByPrefix(text: string): string | null {
    const list = this.entries();
    const at = list.findIndex((e) => e.key === this.active());
    const from = text.length > 1 ? Math.max(0, at) : at + 1;
    const wanted = fold(text);
    for (let i = 0; i < list.length; i++) {
      const e = list[(from + i) % list.length];
      if (fold(e.name).startsWith(wanted)) return e.key;
    }
    return null;
  }

  /* ---------- tree ---------- */

  readonly open = signal<ReadonlySet<string>>(new Set());
  readonly rows = computed(() => treeRows(this.folders(), this.open()));

  setOpen(key: string, open: boolean): void {
    const next = new Set(this.open());
    if (open) next.add(key);
    else next.delete(key);
    this.open.set(next);
  }

  /** Opens the tree down to the current folder. */
  reveal(): void {
    const up = this.path().slice(0, -1).map((f) => f.key);
    if (up.some((k) => !this.open().has(k))) this.open.update((s) => new Set([...s, ...up]));
  }

  /* ---------- names ---------- */

  readonly naming = signal<NameEdit | null>(null);
  /** The folders beside the one being named: their names are taken. */
  readonly siblings = computed(() => {
    const own = this.naming()?.key ?? null;
    const parent = own === null ? this.current() : this.index().get(own)?.parent;
    return this.folders().filter((f) => f.parent === parent && f.key !== own).map((f) => f.name);
  });

  /* ---------- clipboard and dragging ---------- */

  readonly clipboard = signal<{ mode: TransferMode; entries: ExplorerEntry[] } | null>(null);
  readonly dragging = signal<readonly ExplorerEntry[]>([]);
  /** Files dragged in from outside the browser, when the host takes them; `folders`: how many were folders. */
  onFiles: ((files: File[], target: ExplorerFolder, folders: number) => void) | null = null;
  /** The folder under the pointer, while dragging. */
  readonly dropKey = signal<string | null>(null);

  isCut(key: string): boolean {
    const c = this.clipboard();
    return c?.mode === 'move' && c.entries.some((e) => e.key === key);
  }

  problem(entries: readonly ExplorerEntry[], target: ExplorerFolder, mode: TransferMode): string | null {
    return transferProblem(this.index(), entries, target, mode);
  }

  dragOver(event: DragEvent, target: ExplorerFolder | null): void {
    const entries = this.dragging();
    if (!target) return;
    if (!entries.length) {
      if (!this.onFiles || !hasFiles(event) || !target.can.addItems) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = 'copy';
      this.dropKey.set(target.key);
      return;
    }
    event.stopPropagation();
    const mode = dragMode(entries, event.ctrlKey);
    if (this.problem(entries, target, mode)) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      this.dropKey.set(null);
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = mode;
    this.dropKey.set(target.key);
  }

  /** The transfer a drop asks for, or null. */
  dropped(event: DragEvent, target: ExplorerFolder | null): ExplorerTransfer | null {
    const entries = [...this.dragging()];
    if (!target) return null;
    if (!entries.length) {
      if (!this.onFiles || !hasFiles(event) || !target.can.addItems) return null;
      event.preventDefault();
      event.stopPropagation();
      this.dropKey.set(null);
      // A dropped folder also comes as a «file», which cannot be read.
      const items = [...event.dataTransfer!.items].filter((i) => i.kind === 'file');
      const files = items.filter((i) => i.webkitGetAsEntry()?.isDirectory !== true).flatMap((i) => i.getAsFile() ?? []);
      this.onFiles(files, target, items.length - files.length);
      return null;
    }
    event.preventDefault();
    event.stopPropagation();
    this.endDrag();
    const mode = dragMode(entries, event.ctrlKey);
    return this.problem(entries, target, mode) ? null : { mode, entries, target };
  }

  startDrag(event: DragEvent, entries: ExplorerEntry[]): void {
    if (!event.dataTransfer || !entries.some((e) => e.can.move || e.can.copy)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'copyMove';
    event.dataTransfer.setData('text/plain', entries.map((e) => e.name).join('\n'));
    if (entries.length > 1) {
      const badge = document.createElement('div');
      badge.className = 'ex-drag';
      badge.textContent = `${entries.length} στοιχεία`;
      document.body.append(badge);
      event.dataTransfer.setDragImage(badge, -12, -12);
      setTimeout(() => badge.remove());
    }
    // After the browser has taken its picture of the row.
    setTimeout(() => this.dragging.set(entries));
  }

  endDrag(): void {
    this.dragging.set([]);
    this.dropKey.set(null);
  }
}
