import { Injectable, computed, inject, signal } from '@angular/core';
import { Session } from '../../core/session';

/*
 * «Ο υπολογιστής μου»: folders of the user's computer, read by the browser. A page sees only the folders
 * the user picks (File System Access API: Chrome and Edge, over https). They are remembered in this browser,
 * per user, and the browser may ask for the permission again. Elsewhere (Firefox, Safari) the browser gives
 * the files of the picked folder once, so the folder lasts until the page closes. Nothing is sent to the
 * server until the user registers a file.
 */

/** Methods of the API that TypeScript's DOM library does not have yet. */
interface PermissionHandle {
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}
type DirHandle = FileSystemDirectoryHandle & PermissionHandle & { values(): AsyncIterable<FileSystemHandle> };
type PickerWindow = Window & { showDirectoryPicker?: (o: { id: string; mode: 'read' }) => Promise<DirHandle> };

export interface LocalFile {
  id: number;
  dir: number;
  name: string;
  size: number;
  modified: string;
  get: () => Promise<File>;
}

export interface LocalDir {
  id: number;
  parent: number | null;
  name: string;
  /** locked: the browser wants the user's permission again. */
  state: 'unread' | 'reading' | 'ready' | 'locked' | 'error';
  files: LocalFile[];
  truncated: boolean;
  error: string | null;
}

/** Files read from one folder; more are counted as «truncated». */
const MAX_FILES = 2000;
/** Folders a search opens before it stops. */
const MAX_SEARCH = 400;
/** Left by Windows, macOS and Office beside the user's files. */
export const isNoise = (name: string) => /^(\.|~\$|desktop\.ini$|thumbs\.db$|\$recycle\.bin$|system volume information$)/i.test(name);

const reason = (e: unknown, file = false): string => {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotFoundError') return file ? 'Το αρχείο δεν υπάρχει πια στον υπολογιστή.' : 'Ο φάκελος δεν υπάρχει πια στον υπολογιστή.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Ο browser δεν επιτρέπει την ανάγνωση.';
  return file ? 'Το αρχείο δεν διαβάστηκε.' : 'Ο φάκελος δεν διαβάστηκε.';
};
export const localError = (e: unknown) => new Error(reason(e, true));

@Injectable({ providedIn: 'root' })
export class LocalDisk {
  private readonly session = inject(Session);
  private readonly handles = new Map<number, DirHandle>();
  private readonly stored = new Map<number, number>();
  /** Far from the ids of the remembered folders, and never the same after a reload: an old address must not open another folder. */
  private seq = Date.now();
  private loadedFor: number | null = null;

  /** The browser can open a folder and read it again later. */
  readonly live = !!(window as PickerWindow).showDirectoryPicker;
  private readonly all = signal<ReadonlyMap<number, LocalDir>>(new Map());
  readonly dirs = computed(() => [...this.all().values()]);
  /** The remembered folders have been looked up. */
  readonly ready = signal(false);

  dir(id: number): LocalDir | undefined {
    return this.all().get(id);
  }

  private put(d: LocalDir): void {
    this.all.update((m) => new Map(m).set(d.id, d));
  }
  private patch(id: number, more: Partial<LocalDir>): void {
    const d = this.dir(id);
    if (d) this.put({ ...d, ...more });
  }
  private make(name: string, parent: number | null, more: Partial<LocalDir> = {}): LocalDir {
    return { id: ++this.seq, parent, name, state: 'unread', files: [], truncated: false, error: null, ...more };
  }

  /* ---------- the folders the user picked ---------- */

  /** The folders remembered for this user; those of another user of the same browser are put away. */
  async restore(): Promise<void> {
    const user = this.session.user()?.Id ?? 0;
    if (this.loadedFor === user) return;
    this.loadedFor = user;
    this.ready.set(false);
    this.handles.clear();
    this.stored.clear();
    this.all.set(new Map());
    for (const { key, handle } of this.live ? await remembered(user) : []) {
      const state = await allowed(handle);
      // Signed in as someone else in the meantime.
      if (this.loadedFor !== user) return;
      const d = this.make(handle.name, null, { id: key, state: state === 'granted' ? 'unread' : 'locked' });
      this.handles.set(d.id, handle);
      this.stored.set(d.id, key);
      this.put(d);
    }
    this.ready.set(true);
  }

  /** Asks the browser for a folder. Null when the user cancels. */
  async connect(): Promise<LocalDir | null> {
    let handle: DirHandle;
    try {
      handle = await (window as PickerWindow).showDirectoryPicker!({ id: 'docutracks', mode: 'read' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null;
      throw new Error(reason(e), { cause: e });
    }
    for (const [id, known] of this.handles) if (this.dir(id)?.parent === null && (await known.isSameEntry(handle))) return this.dir(id)!;
    const key = await remember(this.loadedFor ?? 0, handle);
    const d = this.make(handle.name, null, key === null ? {} : { id: key });
    this.handles.set(d.id, handle);
    if (key !== null) this.stored.set(d.id, key);
    this.put(d);
    return d;
  }

  /** The files of an `<input webkitdirectory>`, for browsers without the API. */
  connectFiles(files: readonly File[]): LocalDir | null {
    const made = new Map<string, LocalDir>();
    const folder = (path: string[]): LocalDir => {
      const key = path.join('/');
      let d = made.get(key);
      if (!d) {
        d = this.make(path.at(-1)!, path.length > 1 ? folder(path.slice(0, -1)).id : null, { state: 'ready' });
        made.set(key, d);
      }
      return d;
    };
    for (const f of files) {
      const path = f.webkitRelativePath.split('/');
      if (path.length < 2 || path.some(isNoise)) continue;
      const d = folder(path.slice(0, -1));
      d.files.push(this.entry(d.id, f));
    }
    if (!made.size) return null;
    this.all.update((m) => new Map([...m, ...[...made.values()].map((d) => [d.id, d] as const)]));
    return [...made.values()].find((d) => d.parent === null) ?? null;
  }

  /** Takes the folder off the list. Nothing happens to it on the computer. */
  disconnect(id: number): void {
    const gone = new Set([id]);
    for (const d of this.all().values()) if (d.parent !== null && gone.has(d.parent)) gone.add(d.id);
    this.all.update((m) => new Map([...m].filter(([k]) => !gone.has(k))));
    gone.forEach((k) => this.handles.delete(k));
    const key = this.stored.get(id);
    this.stored.delete(id);
    if (key !== undefined) void forget(key);
  }

  /** Must run from a click: the browser shows its own question. */
  async unlock(id: number): Promise<void> {
    let top = this.dir(id);
    while (top?.parent != null) top = this.dir(top.parent);
    const handle = top && this.handles.get(top.id);
    if (!top || !handle) return;
    const state = (await handle.requestPermission?.({ mode: 'read' }).catch(() => 'denied' as const)) ?? 'granted';
    if (state !== 'granted') return;
    for (const d of this.dirs()) if (d.state === 'locked') if (d.id === top.id || this.under(d, top.id)) this.patch(d.id, { state: 'unread' });
  }

  private under(d: LocalDir, ancestor: number): boolean {
    for (let p = d.parent; p !== null; p = this.dir(p)?.parent ?? null) if (p === ancestor) return true;
    return false;
  }

  /* ---------- reading ---------- */

  private entry(dir: number, f: File, get: () => Promise<File> = () => Promise.resolve(f)): LocalFile {
    return { id: ++this.seq, dir, name: f.name, size: f.size, modified: new Date(f.lastModified).toISOString(), get };
  }

  /** Reads a folder: its files, and the names of its subfolders. */
  async read(id: number): Promise<void> {
    const before = this.dir(id);
    const handle = this.handles.get(id);
    if (!before || !handle || before.state === 'reading' || before.state === 'locked') return;
    this.patch(id, { state: 'reading', error: null });
    try {
      const folders: DirHandle[] = [];
      const files: FileSystemFileHandle[] = [];
      let truncated = false;
      for await (const h of handle.values()) {
        if (isNoise(h.name)) continue;
        if (h.kind === 'directory') folders.push(h as DirHandle);
        else if (files.length < MAX_FILES) files.push(h as FileSystemFileHandle);
        else truncated = true;
      }
      // Size and date need the file itself (not its content). One that has just gone, or is in use, is left out.
      const list: LocalFile[] = [];
      for (let i = 0; i < files.length; i += 50) {
        const part = await Promise.all(files.slice(i, i + 50).map((h) => h.getFile().then((f) => this.entry(id, f, () => h.getFile()), () => null)));
        list.push(...part.filter((f) => f !== null));
      }
      if (!this.dir(id)) return; // taken off the list meanwhile
      // Subfolders seen before keep their id, so the tree and the history stay as they are.
      const known = new Map(this.dirs().filter((d) => d.parent === id).map((d) => [d.name, d]));
      for (const h of folders) {
        const d = known.get(h.name) ?? this.make(h.name, id);
        known.delete(h.name);
        this.handles.set(d.id, h);
        this.put(d);
      }
      known.forEach((d) => this.disconnect(d.id));
      this.patch(id, { state: 'ready', files: list, truncated });
    } catch (e) {
      const locked = e instanceof DOMException && e.name === 'NotAllowedError';
      this.patch(id, locked ? { state: 'locked' } : { state: 'error', error: reason(e) });
    }
  }

  private searching = 0;

  /** Reads the subfolders too, so a search can look in them. False when it stopped before the end. */
  async readAll(id: number): Promise<boolean> {
    const mine = ++this.searching;
    const queue = [id];
    for (let n = 0; queue.length; n++) {
      if (n >= MAX_SEARCH) return false;
      const at = queue.shift()!;
      if (this.dir(at)?.state === 'unread') await this.read(at);
      if (mine !== this.searching) return true; // another search took over
      queue.push(...this.dirs().filter((d) => d.parent === at).map((d) => d.id));
    }
    return true;
  }

  stopSearch(): void {
    this.searching++;
  }
}

/* ---------- the browser's own storage ---------- */

const STORE = 'folders';
interface Row {
  user: number;
  handle: DirHandle;
}

const allowed = async (h: DirHandle): Promise<PermissionState> => {
  try {
    return (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  } catch {
    return 'prompt';
  }
};

const done = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
  });

/** Runs in one transaction; `otherwise` when the browser keeps nothing (private window, blocked storage). */
async function withStore<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => Promise<T>, otherwise: T): Promise<T> {
  try {
    const open = indexedDB.open('docutracks-computer', 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { autoIncrement: true });
    const db = await done(open);
    try {
      return await work(db.transaction(STORE, mode).objectStore(STORE));
    } finally {
      db.close();
    }
  } catch {
    return otherwise;
  }
}

const remembered = (user: number) =>
  withStore(
    'readonly',
    async (s) => {
      const [keys, rows] = await Promise.all([done(s.getAllKeys() as IDBRequest<number[]>), done(s.getAll() as IDBRequest<Row[]>)]);
      return rows.map((r, i) => ({ key: keys[i], ...r })).filter((r) => r.user === user);
    },
    [],
  );
const remember = (user: number, handle: DirHandle) => withStore<number | null>('readwrite', (s) => done(s.add({ user, handle } satisfies Row) as IDBRequest<number>), null);
const forget = (key: number) => withStore<void>('readwrite', (s) => done(s.delete(key)), undefined);
