import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Icon } from '../../ui/icon';
import { ExplorerList } from './explorer-list';
import { countLabel, freeName } from './explorer-logic';
import { ExplorerMenu, MenuItem } from './explorer-menu';
import { ExplorerAction, ExplorerEntry, ExplorerFolder, ExplorerItem, ExplorerTransfer, SortKey, TransferMode } from './explorer-models';
import { ExplorerStore, hasFiles } from './explorer-store';
import { ExplorerTree } from './explorer-tree';
import { FolderChooser } from './folder-chooser';

type Command =
  | 'open' | 'new' | 'add' | 'cut' | 'copy' | 'paste' | 'move-to' | 'copy-to' | 'rename' | 'share' | 'remove' | 'all' | 'refresh'
  | `sort:${SortKey}` | `x:${string}`;

/** What a command acts on: the entries, and the folder that receives (new folder, paste). */
interface Subject {
  entries: ExplorerEntry[];
  place: ExplorerFolder | null;
  where: 'list' | 'tree';
}

const PANE_KEY = 'ex.pane';

/**
 * A file explorer in the manner of Windows: tree on the left, content on the right, commands on top,
 * keyboard, right click, drag and drop. It shows what it is given and asks its host for everything
 * else, so it can be used for any hierarchy. Content marked `explorer-details` goes in the details
 * pane, `explorer-empty` in an empty folder.
 */
@Component({
  selector: 'app-file-explorer',
  imports: [Icon, ExplorerTree, ExplorerList, ExplorerMenu, FolderChooser],
  providers: [ExplorerStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-explorer.html',
  styleUrl: './file-explorer.css',
  host: { '(keydown)': 'onKey($event)', '(dragover)': 'outside($event)', '(drop)': 'outside($event)' },
})
export class FileExplorer {
  protected readonly store = inject(ExplorerStore);

  readonly folders = input.required<readonly ExplorerFolder[]>();
  readonly items = input<readonly ExplorerItem[]>([]);
  /** Key of the folder on screen. */
  readonly current = input.required<string>();
  /** Entries found by a search; null when not searching. */
  readonly results = input<readonly ExplorerEntry[] | null>(null);
  readonly query = input('');
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  /** A change is on its way: the commands wait. */
  readonly busy = input(false);
  readonly canBack = input(false);
  readonly canForward = input(false);
  readonly addLabel = input('Προσθήκη εγγράφων');
  /** Commands of the host. */
  readonly actions = input<readonly ExplorerAction[]>([]);
  /** Files can be dropped from the computer into folders that take items (`filesDropped`). */
  readonly acceptFiles = input(false);
  /** More items than were loaded. */
  readonly truncated = input(false);

  readonly navigated = output<string>();
  readonly opened = output<ExplorerItem>();
  readonly back = output<void>();
  readonly forward = output<void>();
  readonly refresh = output<void>();
  readonly searched = output<string>();
  readonly created = output<{ parent: ExplorerFolder; name: string }>();
  readonly renamed = output<{ folder: ExplorerFolder; name: string }>();
  readonly transfer = output<ExplorerTransfer>();
  readonly removed = output<ExplorerEntry[]>();
  readonly shared = output<ExplorerFolder>();
  readonly added = output<ExplorerFolder>();
  /** A folder whose subfolders are not known (`lazy`) was opened in the tree. */
  readonly expanded = output<ExplorerFolder>();
  readonly action = output<{ id: string; entries: ExplorerEntry[]; place: ExplorerFolder | null }>();
  readonly filesDropped = output<{ files: File[]; target: ExplorerFolder; folders: number }>();
  readonly selection = output<ExplorerEntry[]>();

  private readonly list = viewChild.required(ExplorerList);
  private readonly menu = viewChild.required(ExplorerMenu);
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  protected readonly treeOpen = signal(false);
  protected readonly pane = signal(this.savedPane());
  protected readonly choosing = signal<{ mode: TransferMode; entries: ExplorerEntry[] } | null>(null);
  private menuSubject: Subject | null = null;

  /** The folder just opened from the list: its row is gone, so the keyboard goes to the new content. */
  private readonly refocus = signal<string | null>(null);

  /** Selected as soon as it is in the list (a folder just made, the folder one came up from). */
  private readonly wanted = signal<{ key: string; focus: boolean } | null>(null);

  protected readonly parent = computed(() => this.store.path().at(-2) ?? null);
  /** The place on screen; none during a search. */
  private readonly place = computed(() => (this.store.results() ? null : this.store.folder()));
  private readonly subject = computed<Subject>(() => ({ entries: this.store.selected(), place: this.place(), where: 'list' }));

  /** The folder on screen belongs elsewhere: only the commands of the host apply. */
  protected readonly foreign = computed(() => !!this.store.folder()?.foreign);
  protected readonly own = computed(() => this.folders().filter((f) => !f.foreign));
  protected readonly bar = computed(() => {
    const { entries, place } = this.subject();
    return this.actions().filter((a) => !a.menuOnly && a.when(entries, place));
  });

  protected readonly status = computed(() => {
    const picked = this.store.selected().length;
    const total = countLabel(this.store.entries().length);
    return picked ? `${total} · ${picked} ${picked === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}` : total;
  });

  constructor() {
    this.store.connect({ folders: this.folders, current: this.current, items: this.items, results: this.results });

    // Another folder or another search: nothing stays selected.
    effect(() => {
      this.current();
      this.query();
      untracked(() => {
        this.store.clearSelection();
        this.store.active.set(null);
        this.store.naming.set(null);
        this.treeOpen.set(false);
      });
    });
    effect(() => {
      const w = this.wanted();
      if (!w || !this.store.entries().some((e) => e.key === w.key)) return;
      untracked(() => {
        this.wanted.set(null);
        this.store.select(w.key);
        if (w.focus) this.list().focusList();
      });
    });
    effect(() => {
      if (this.refocus() !== this.current() || this.loading()) return;
      untracked(() => {
        this.refocus.set(null);
        setTimeout(() => this.list().focusList());
      });
    });
    effect(() => this.selection.emit(this.store.selected()));
    effect(() => {
      this.store.onFiles = this.acceptFiles() ? (files, target, folders) => this.filesDropped.emit({ files, target, folders }) : null;
    });
    effect(() => {
      const open = this.store.open();
      const unread = this.folders().filter((f) => f.lazy && open.has(f.key));
      untracked(() => unread.forEach((f) => this.expanded.emit(f)));
    });
    // The first root is open from the start.
    effect(() => {
      const first = this.folders()[0]?.key;
      untracked(() => {
        if (first && !this.store.open().size) this.store.setOpen(first, true);
      });
    });
  }

  /** For the host: select this entry when it arrives. */
  show(key: string): void {
    this.wanted.set({ key, focus: true });
  }

  /** For the host, after a cut was carried out. */
  clearClipboard(): void {
    this.store.clipboard.set(null);
  }

  /* ---------- commands ---------- */

  protected can(cmd: Command, s: Subject = this.subject()): boolean {
    if (this.busy()) return false;
    const { entries, place } = s;
    const one = entries.length === 1 ? entries[0] : null;
    const every = (right: 'move' | 'copy' | 'remove') => entries.length > 0 && entries.every((e) => e.can[right]);
    switch (cmd) {
      case 'open': return !!one;
      case 'new': return !!place?.can.addFolders;
      case 'add': return !!place?.can.addItems;
      case 'cut':
      case 'move-to': return every('move');
      case 'copy':
      case 'copy-to': return every('copy');
      case 'paste': {
        const c = this.store.clipboard();
        return !!c && !!place && !this.store.problem(c.entries, place, c.mode);
      }
      case 'rename': return !!one?.can.rename;
      case 'share': return one?.kind === 'folder' && !!one.can.share;
      case 'remove': return every('remove');
      default: return !cmd.startsWith('x:') || this.actions().some((a) => a.id === cmd.slice(2) && a.when(entries, place));
    }
  }

  protected run(cmd: Command, s: Subject = this.subject()): void {
    if (!this.can(cmd, s)) return;
    const { entries, place } = s;
    switch (cmd) {
      case 'open': this.openEntry(entries[0]); break;
      case 'new': this.newFolder(place!); break;
      case 'add': this.added.emit(place!); break;
      case 'cut': this.store.clipboard.set({ mode: 'move', entries }); break;
      case 'copy': this.store.clipboard.set({ mode: 'copy', entries }); break;
      case 'paste': this.transfer.emit({ ...this.store.clipboard()!, target: place! }); break;
      case 'move-to': this.choosing.set({ mode: 'move', entries }); break;
      case 'copy-to': this.choosing.set({ mode: 'copy', entries }); break;
      case 'rename': this.store.naming.set({ key: entries[0].key, value: entries[0].name, where: s.where }); break;
      case 'share': this.shared.emit(entries[0] as ExplorerFolder); break;
      case 'remove': this.removed.emit(entries); break;
      case 'all': this.store.selectAll(); break;
      case 'refresh': this.refresh.emit(); break;
      default:
        if (cmd.startsWith('x:')) this.action.emit({ id: cmd.slice(2), entries, place });
        else this.store.setSort(cmd.slice(5) as SortKey);
    }
  }

  protected openEntry(e: ExplorerEntry): void {
    if (e.kind === 'folder') {
      this.refocus.set(e.key);
      this.enter(e.key);
    } else this.opened.emit(e);
  }

  protected enter(key: string): void {
    if (key !== this.current() || this.query()) this.navigated.emit(key);
    this.treeOpen.set(false);
  }

  /** Files dropped where they are not taken: without this the browser would leave the page to open them. */
  protected outside(event: DragEvent): void {
    if (!hasFiles(event) || event.defaultPrevented) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'none';
    if (event.type === 'dragover') this.store.dropKey.set(null);
  }

  protected crumbDrop(event: DragEvent, folder: ExplorerFolder): void {
    const t = this.store.dropped(event, folder);
    if (t) this.transfer.emit(t);
  }

  protected up(): void {
    const p = this.parent();
    if (!p) return;
    this.wanted.set({ key: this.current(), focus: true });
    this.navigated.emit(p.key);
  }

  private newFolder(place: ExplorerFolder): void {
    if (place.key !== this.current()) this.enter(place.key);
    this.store.clearSelection();
    // After the change of folder, which closes any name field.
    setTimeout(() => this.store.naming.set({ key: null, value: freeName('Νέος φάκελος', this.store.folders().filter((f) => f.parent === place.key).map((f) => f.name)), where: 'list' }), place.key === this.current() ? 0 : 60);
  }

  protected named(name: string): void {
    const n = this.store.naming();
    this.store.naming.set(null);
    if (!n) return;
    if (n.key === null) {
      const parent = this.store.folder();
      if (parent) this.created.emit({ parent, name });
      return;
    }
    if (n.where === 'list') this.list().focusList();
    const folder = this.store.index().get(n.key);
    if (folder && folder.name !== name) this.renamed.emit({ folder, name });
  }

  protected chosen(t: ExplorerTransfer): void {
    this.choosing.set(null);
    this.transfer.emit(t);
  }

  /* ---------- menus ---------- */

  protected listMenu(at: { x: number; y: number; entry: ExplorerEntry | null }): void {
    const entries = at.entry ? this.store.selected() : [];
    const into = entries.length === 1 && entries[0].kind === 'folder' ? entries[0] : this.place();
    this.openMenu(at.x, at.y, { entries, place: into, where: 'list' });
  }

  protected treeMenu(at: { x: number; y: number; folder: ExplorerFolder }): void {
    this.openMenu(at.x, at.y, { entries: [at.folder], place: at.folder, where: 'tree' });
  }

  private openMenu(x: number, y: number, s: Subject): void {
    this.menuSubject = s;
    const add = (id: Command, label: string, more: Partial<MenuItem<Command>> = {}): MenuItem<Command> => ({ id, label, disabled: !this.can(id, s), ...more });
    const extra = this.actions().filter((a) => a.when(s.entries, s.place)).map((a) => add(`x:${a.id}`, a.label, { icon: a.icon }));
    const root = s.entries.some((e) => e.kind === 'folder' && e.root);
    const items = !s.entries.length
      ? [
          add('new', 'Νέος φάκελος', { icon: 'folder-add', keys: 'Alt+N' }),
          add('add', this.addLabel(), { icon: 'file-add' }),
          ...extra,
          add('paste', 'Επικόλληση', { icon: 'paste', keys: 'Ctrl+V', separated: true }),
          add('all', 'Επιλογή όλων', { keys: 'Ctrl+A' }),
          add('refresh', 'Ανανέωση', { icon: 'refresh', separated: true }),
        ]
      : [
          add('open', 'Άνοιγμα', { icon: s.entries[0].kind === 'folder' ? 'folder-open' : 'file', keys: 'Enter' }),
          ...(s.entries.length === 1 && s.entries[0].kind === 'folder'
            ? [add('new', 'Νέος φάκελος μέσα', { icon: 'folder-add' as const }), add('add', this.addLabel(), { icon: 'file-add' as const })]
            : []),
          ...extra,
          ...(root ? [] : [add('cut', 'Αποκοπή', { icon: 'cut', keys: 'Ctrl+X', separated: true }), add('copy', 'Αντιγραφή', { icon: 'copy', keys: 'Ctrl+C' })]),
          add('paste', 'Επικόλληση', { icon: 'paste', keys: 'Ctrl+V', separated: root }),
          ...(root
            ? []
            : [
                add('move-to', 'Μετακίνηση σε…', { icon: 'move-to' }),
                add('copy-to', 'Αντιγραφή σε…'),
                add('rename', 'Μετονομασία', { icon: 'edit', keys: 'F2', separated: true }),
                add('share', 'Κοινή χρήση…', { icon: 'share' }),
                add('remove', s.entries.some((e) => e.kind === 'folder') ? 'Διαγραφή' : 'Αφαίρεση από τον φάκελο', { icon: 'trash', keys: 'Delete', danger: this.can('remove', s) }),
              ]),
        ];
    const foreign = s.entries.length ? s.entries.some((e) => e.foreign) : !!s.place?.foreign;
    const name = s.entries.length === 1 ? s.entries[0].name : s.entries.length ? countLabel(s.entries.length) : (s.place?.name ?? '');
    // What never applies to these entries (a document has no name to change, no sharing) is left out.
    const docsOnly = s.entries.length > 0 && s.entries.every((e) => e.kind === 'item');
    const foldersOnly = s.entries.length > 0 && s.entries.every((e) => e.kind === 'folder');
    this.menu().show(
      x,
      y,
      `Ενέργειες: ${name}`,
      items.filter((i) => !(foreign && !(i.id.startsWith('x:') || ['open', 'copy', 'copy-to', 'all', 'refresh'].includes(i.id))) && !(docsOnly && ['rename', 'share', 'paste'].includes(i.id)) && !(foldersOnly && ['copy', 'copy-to'].includes(i.id))),
    );
  }

  protected sortMenu(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const s = this.store.sort();
    this.menuSubject = null;
    const labels: [SortKey, string][] = [['name', 'Όνομα'], ['type', 'Τύπος'], ['number', 'Αρ. πρωτοκόλλου'], ['modified', 'Ημερομηνία']];
    this.menu().show(box.left, box.bottom + 4, 'Ταξινόμηση', labels.map(([key, label]) => ({ id: `sort:${key}`, label: s.key === key ? `${label} ${s.dir === 1 ? '↑' : '↓'}` : label, checked: s.key === key })));
  }

  protected menuChosen(cmd: string): void {
    this.run(cmd as Command, this.menuSubject ?? this.subject());
  }

  /* ---------- keyboard ---------- */

  /** Keys that work anywhere in the explorer. */
  protected onKey(event: KeyboardEvent): void {
    const inField = !!(event.target as HTMLElement).closest('input:not([type=checkbox]), dialog');
    if (event.altKey && !event.ctrlKey) {
      if (event.key === 'ArrowUp') this.up();
      else if (event.key === 'ArrowLeft') this.back.emit();
      else if (event.key === 'ArrowRight') this.forward.emit();
      else if (event.code === 'KeyN') this.run('new');
      else return;
      event.preventDefault();
    } else if (event.key === '/' && !inField && !event.ctrlKey) {
      event.preventDefault();
      this.search().nativeElement.focus();
    } else if (event.key === 'Escape' && this.treeOpen()) {
      this.treeOpen.set(false);
    }
  }

  protected listCommand(event: KeyboardEvent): void {
    this.shortcut(event, this.subject());
    if (event.defaultPrevented) return;
    if (event.key === 'Backspace') {
      event.preventDefault();
      this.up();
    } else if (event.key === 'Escape') {
      if (this.store.clipboard()?.mode === 'move') this.store.clipboard.set(null);
      this.store.clearSelection();
    }
  }

  protected treeCommand(at: { event: KeyboardEvent; folder: ExplorerFolder }): void {
    this.shortcut(at.event, { entries: [at.folder], place: at.folder, where: 'tree' });
  }

  private shortcut(event: KeyboardEvent, s: Subject): void {
    let cmd: Command | undefined;
    if (event.altKey) return;
    // By place on the keyboard, so they work with the Greek layout too.
    if (event.ctrlKey || event.metaKey) cmd = ({ KeyX: 'cut', KeyC: 'copy', KeyV: 'paste', KeyA: 'all' } as Record<string, Command>)[event.code];
    else cmd = ({ F2: 'rename', Delete: 'remove' } as Record<string, Command>)[event.key];
    if (!cmd) return;
    event.preventDefault();
    this.run(cmd, s);
  }

  /* ---------- search, details ---------- */

  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected onSearch(value: string, now = false): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searched.emit(value.trim()), now ? 0 : 350);
  }

  protected togglePane(): void {
    this.pane.update((v) => !v);
    try {
      localStorage.setItem(PANE_KEY, this.pane() ? '1' : '0');
    } catch {
      /* storage blocked */
    }
  }

  private savedPane(): boolean {
    try {
      return localStorage.getItem(PANE_KEY) !== '0';
    } catch {
      return true;
    }
  }
}
