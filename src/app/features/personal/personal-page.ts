import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, firstValueFrom, map, of } from 'rxjs';
import { DocumentRow } from '../../core/documents-models';
import { errorMessage } from '../../core/http';
import { DOCUMENTS, PERSONAL } from '../../core/paths';
import { PersonalApi, PersonalChange } from '../../core/personal-api';
import { Session } from '../../core/session';
import { countLabel, indexFolders } from '../../shared/explorer/explorer-logic';
import { ExplorerAction, ExplorerEntry, ExplorerFolder, ExplorerItem, ExplorerTransfer } from '../../shared/explorer/explorer-models';
import { FileExplorer } from '../../shared/explorer/file-explorer';
import { saveBlob } from '../../shared/save-file';
import { Icon } from '../../ui/icon';
import { Sheet } from '../../ui/sheet';
import { Toasts } from '../../ui/toasts';
import { AddDocumentsDialog } from './add-documents-dialog';
import { RegisterHandoff, RegisterHandoffs } from '../documents/new/register-handoff';
import { EntryDetails } from './entry-details';
import { LocalDisk, LocalFile, localError } from './local-disk';
import { PC, canPreview, findLocal, isLocal, localFolders, localId, localItem, localOf } from './local-map';
import { PersonalItem, findFolders, folderId, isRoot, keyOf, paramOf, toFolders, toItems } from './personal-map';
import { FilesRequest, RegisterFilesDialog } from './register-files-dialog';
import { ShareDialog } from './share-dialog';

/**
 * «Ο φάκελός μου» (`/personal?f=<folder>&q=<search>`): the user's own arrangement of documents, in a
 * file explorer. The page gives the explorer its data and carries out its requests.
 */
@Component({
  selector: 'app-personal-page',
  imports: [FileExplorer, Icon, Sheet, EntryDetails, AddDocumentsDialog, ShareDialog, RegisterFilesDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './personal-page.html',
  styles: `
    :host { display: block; height: 100%; }
    .empty { display: grid; justify-items: center; gap: var(--s-2); color: var(--secondary); }
    .empty > app-icon { color: var(--shade-4); }
    .empty p { max-width: 40ch; margin: 0; }
    .empty .small { font-size: var(--fs-tiny); line-height: var(--lh-tiny); }
    .empty button { pointer-events: auto; }
    .choices { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--s-2); }
    .confirm { margin: 0; }
    .confirm + .confirm { color: var(--secondary); font-size: var(--fs-small); }
    .danger { background: var(--notice-dark); border-color: var(--notice-dark); }
    .danger:hover { background: #a8281a; border-color: #a8281a; }
  `,
})
export class PersonalPage {
  private readonly api = inject(PersonalApi);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly toasts = inject(Toasts);
  protected readonly disk = inject(LocalDisk);
  private readonly handoffs = inject(RegisterHandoffs);
  private readonly explorer = viewChild.required(FileExplorer);

  private readonly group = computed(() => this.session.groupId() ?? 0);
  private readonly query$ = this.route.queryParamMap;
  protected readonly current = toSignal(this.query$.pipe(map((p) => keyOf(p.get('f')))), { requireSync: true });
  protected readonly query = toSignal(this.query$.pipe(map((p) => p.get('q')?.trim() ?? '')), { requireSync: true });

  /* ---------- data ---------- */

  private readonly tree = rxResource({
    params: () => this.group() || undefined,
    stream: ({ params }) => this.api.tree(params),
  });
  protected readonly folders = computed<ExplorerFolder[]>(() => [
    ...toFolders(this.tree.hasValue() ? this.tree.value() : { Folders: [], CanCreate: false, CanCreateCentral: false }),
    ...localFolders(this.disk.dirs()),
  ]);
  private readonly index = computed(() => indexFolders(this.folders()));

  private readonly content = rxResource({
    params: () => {
      // What is on the computer is not asked of the server.
      if (!this.group() || this.onComputer()) return undefined;
      return { group: this.group(), text: this.query(), id: this.query() ? null : folderId(this.current()) };
    },
    stream: ({ params: { group, text, id } }) =>
      text ? this.api.search(group, text) : id !== null ? this.api.items(group, id) : of({ Documents: [], Files: [], Truncated: false }),
  });
  private readonly loaded = computed(() => (this.content.hasValue() ? toItems(this.content.value(), this.index()) : []));
  protected readonly items = computed(() => (this.query() ? [] : this.onComputer() ? (this.localDir()?.files ?? []).map(localItem) : this.loaded()));
  protected readonly results = computed<ExplorerEntry[] | null>(() =>
    this.query() && this.onComputer() ? findLocal(this.disk.dirs(), localId(this.current()), this.query())
    : this.query() ? [...findFolders(this.folders(), this.query()), ...this.loaded()] : null,
  );
  protected readonly truncated = computed(() => this.onComputer() ? !!this.localDir()?.truncated || (!!this.query() && this.searchCut()) : this.content.hasValue() && this.content.value().Truncated);

  protected readonly loading = computed(() =>
    this.onComputer() ? !this.disk.ready() || ['unread', 'reading'].includes(this.localDir()?.state ?? '') : this.tree.status() === 'loading' || this.content.status() === 'loading',
  );
  protected readonly error = computed(() => {
    if (this.onComputer()) return this.localDir()?.error ?? null;
    const e = this.tree.error() ?? this.content.error();
    if (e) return errorMessage(e);
    if (this.tree.hasValue() && !this.index().has(this.current()) && !this.query()) return 'Ο φάκελος δεν υπάρχει πια ή δεν έχετε πρόσβαση σε αυτόν.';
    return null;
  });

  protected reload(): void {
    this.tree.reload();
    this.content.reload();
  }

  protected refresh(): void {
    const id = localId(this.current());
    if (id !== null) void this.disk.read(id);
    else if (!this.onComputer()) this.reload();
  }

  /* ---------- «Ο υπολογιστής μου» ---------- */

  protected readonly onComputer = computed(() => isLocal(this.current()));
  protected readonly localDir = computed(() => {
    const id = localId(this.current());
    return id === null ? null : (this.disk.dirs().find((d) => d.id === id) ?? null);
  });
  private readonly searchCut = signal(false);
  protected readonly registering = signal<FilesRequest | null>(null);
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('files');
  private readonly folderInput = viewChild.required<ElementRef<HTMLInputElement>>('localFolder');
  private pickFor: ExplorerFolder | null = null;

  protected readonly actions: ExplorerAction[] = [
    { id: 'register', label: 'Καταχώριση στο ΣΗΔΕ', icon: 'file-upload', when: (e) => e.length > 0 && e.every((x) => localOf(x)) },
    { id: 'preview', label: 'Προεπισκόπηση', icon: 'view', menuOnly: true, when: (e) => e.length === 1 && canPreview(localOf(e[0])?.name ?? '') },
    { id: 'upload', label: 'Ανέβασμα αρχείων', icon: 'file-upload', when: (e, place) => !!place?.can.addItems && e.every((x) => x === place || !place.foreign) },
    { id: 'connect', label: 'Σύνδεση φακέλου', icon: 'folder-link', when: (_, place) => place?.key === PC },
    { id: 'pick', label: 'Επιλογή αρχείων', icon: 'file-upload', when: (e, place) => !!place?.foreign && !e.some((x) => localOf(x)) },
    { id: 'disconnect', label: 'Αποσύνδεση φακέλου', icon: 'unlink', when: (e) => e.length === 1 && e[0].key.startsWith('l:') && e[0].parent === PC },
  ];

  protected act({ id, entries, place }: { id: string; entries: ExplorerEntry[]; place: ExplorerFolder | null }): void {
    switch (id) {
      case 'register': this.registerFiles(entries.flatMap((e) => localOf(e) ?? []), null); break;
      case 'preview': void this.preview(localOf(entries[0])!); break;
      case 'upload': this.pickFiles(place); break;
      case 'pick': this.pickFiles(null); break;
      case 'connect': void this.connect(); break;
      case 'disconnect': this.disk.disconnect(localId(entries[0].key)!); break;
    }
  }

  protected pickFiles(target: ExplorerFolder | null): void {
    this.pickFor = target;
    this.fileInput().nativeElement.click();
  }

  protected picked(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.registerFiles([...(input.files ?? [])].map(asSource), this.pickFor);
    input.value = '';
  }

  protected filesDropped({ files, target, folders }: { files: File[]; target: ExplorerFolder; folders: number }): void {
    if (folders) this.toasts.error('Οι φάκελοι δεν ανεβαίνουν. Σύρετε τα αρχεία που είναι μέσα τους.');
    this.registerFiles(files.map(asSource), target);
  }

  protected registerFiles(files: FilesRequest['files'], target: ExplorerFolder | null): void {
    if (files.length) this.registering.set({ files, target });
  }

  protected async connect(): Promise<void> {
    if (!this.disk.live) {
      this.folderInput().nativeElement.click();
      return;
    }
    try {
      const d = await this.disk.connect();
      if (d) this.go(`l:${d.id}`);
    } catch (e) {
      this.toasts.error(errorMessage(e));
    }
  }

  protected folderPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const d = this.disk.connectFiles([...(input.files ?? [])]);
    input.value = '';
    if (d) this.go(`l:${d.id}`);
  }

  protected expand(folder: ExplorerFolder): void {
    const id = localId(folder.key);
    if (id !== null) void this.disk.read(id);
  }

  protected async preview(file: LocalFile): Promise<void> {
    // Opened at once, or the browser would block it after the wait.
    const tab = window.open('', '_blank');
    if (!tab) {
      this.toasts.error('Ο browser εμπόδισε το νέο παράθυρο. Επιτρέψτε τα αναδυόμενα παράθυρα για αυτή τη σελίδα.');
      return;
    }
    try {
      const url = URL.createObjectURL(await file.get());
      tab.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      tab.close();
      this.toasts.error(localError(e).message);
    }
  }

  protected toRegistration({ type, handoff }: { type: number; handoff: RegisterHandoff }): void {
    this.registering.set(null);
    void this.router.navigate([DOCUMENTS, 'new'], { queryParams: { t: type, files: this.handoffs.put(handoff), back: this.router.url } });
  }

  protected async attachedTo({ document, files, folder }: { document: DocumentRow; files: number; folder: RegisterHandoff['folder'] }): Promise<void> {
    this.registering.set(null);
    const open = { label: 'Άνοιγμα εγγράφου', run: () => void this.router.navigate([DOCUMENTS, document.Id]) };
    this.toasts.show('success', `${files === 1 ? 'Προστέθηκε 1 συνημμένο' : `Προστέθηκαν ${files} συνημμένα`} στο «${document.Title}».`, open);
    if (!folder) return;
    const r = await this.change(() => firstValueFrom(this.api.addDocuments(this.group(), folder.id, [document.IdDocumentCopy])));
    // Already in the folder is as good as put there.
    if (r?.Failed.length && !r.Failed[0].Reason.includes('υπάρχει ήδη')) this.toasts.error(r.Failed[0].Reason);
  }

  /* ---------- places and history ---------- */

  /** Position in the places visited here, kept in the history entry so the browser's buttons agree. */
  private readonly at = signal(this.position());
  private readonly last = signal(this.position());
  protected readonly canBack = computed(() => this.at() > 0);
  protected readonly canForward = computed(() => this.at() < this.last());

  private position(): number {
    return Number((this.location.getState() as { place?: number } | null)?.place ?? 0);
  }

  constructor() {
    this.query$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => {
      // The router writes the history entry after it has told the route.
      setTimeout(() => {
        this.at.set(this.position());
        this.last.update((n) => Math.max(n, this.at()));
      });
    });
    void this.disk.restore();
    effect(() => {
      const id = localId(this.current());
      const state = this.localDir()?.state;
      const ready = this.disk.ready();
      untracked(() => {
        if (state === 'unread') void this.disk.read(id!);
        // A subfolder is not known after a reload of the page: back to the list.
        else if (id !== null && ready && !state) void this.router.navigate([PERSONAL], { queryParams: { f: 'pc' }, replaceUrl: true });
      });
    });
    effect(() => {
      const text = this.query();
      const at = this.onComputer() ? this.current() : null;
      untracked(() => {
        this.disk.stopSearch();
        this.searchCut.set(false);
        if (!text || at === null) return;
        const id = localId(at);
        const tops = id !== null ? [id] : this.disk.dirs().filter((d) => d.parent === null).map((d) => d.id);
        void (async () => {
          for (const t of tops) if (!(await this.disk.readAll(t))) this.searchCut.set(true);
        })();
      });
    });
    // A selection that is no longer on screen has no details.
    effect(() => {
      this.current();
      this.query();
      untracked(() => this.selection.set([]));
    });
  }

  protected go(key: string): void {
    this.visit({ f: key === 'r:personal' ? null : paramOf(key) });
  }

  protected search(text: string): void {
    if (text === this.query()) return;
    // Typing on is one place, not one for every letter.
    this.visit({ f: this.route.snapshot.queryParamMap.get('f'), q: text || null }, !!this.query() && !!text);
  }

  private visit(queryParams: Record<string, string | null>, replaceUrl = false): void {
    const place = replaceUrl ? this.at() : this.at() + 1;
    if (!replaceUrl) this.last.set(place); // what was ahead is gone
    void this.router.navigate([PERSONAL], { queryParams, replaceUrl, state: { place } });
  }

  protected back(): void {
    if (this.canBack()) this.location.back();
  }
  protected forward(): void {
    if (this.canForward()) this.location.forward();
  }

  /* ---------- selection and details ---------- */

  protected readonly selection = signal<ExplorerEntry[]>([]);
  protected readonly folder = computed(() => this.index().get(this.current()) ?? null);

  protected open(item: ExplorerItem): void {
    const local = localOf(item);
    if (local) {
      if (canPreview(local.name)) void this.preview(local);
      else this.registerFiles([local], null);
      return;
    }
    const { document, file } = item as PersonalItem;
    if (document) {
      // The document opens as the group its copy belongs to.
      if (document.GroupId !== this.group() && this.session.groups().some((g) => g.Id === document.GroupId)) this.session.selectGroup(document.GroupId);
      void this.router.navigate([DOCUMENTS, document.DocumentId]);
    } else if (file) {
      this.api.file(file).subscribe({ next: (blob) => saveBlob(blob, file.Name), error: (e: unknown) => this.toasts.error(errorMessage(e)) });
    }
  }

  /* ---------- changes ---------- */

  protected readonly busy = signal(false);
  protected readonly adding = signal<ExplorerFolder | null>(null);
  protected readonly sharing = signal<ExplorerFolder | null>(null);
  protected readonly removing = signal<ExplorerEntry[] | null>(null);
  protected readonly removingFolders = computed(() => (this.removing() ?? []).filter((e) => e.kind === 'folder'));

  /** Runs a change and then reads the folders again, whether it went well or not. */
  private async change<T>(work: () => Promise<T>): Promise<T | null> {
    if (this.busy()) return null;
    this.busy.set(true);
    try {
      return await work();
    } catch (e) {
      this.toasts.error(e instanceof HttpErrorResponse || e instanceof Error ? errorMessage(e) : 'Η ενέργεια απέτυχε.');
      return null;
    } finally {
      this.busy.set(false);
      this.reload();
    }
  }

  protected async create({ parent, name }: { parent: ExplorerFolder; name: string }): Promise<void> {
    const top = this.rootOf(parent);
    const made = await this.change(() => firstValueFrom(this.api.create(this.group(), top, folderId(parent.key), name)));
    if (made) this.explorer().show(`f:${made.Id}`);
  }

  protected async rename({ folder, name }: { folder: ExplorerFolder; name: string }): Promise<void> {
    const done = await this.change(() => firstValueFrom(this.api.rename(this.group(), folderId(folder.key)!, name)));
    if (done && folder.parent === this.current()) this.explorer().show(folder.key);
  }

  protected async transfer({ mode, entries, target }: ExplorerTransfer): Promise<void> {
    const local = entries.flatMap((e) => localOf(e) ?? []);
    if (local.length) {
      this.registerFiles(local, target);
      return;
    }
    const to = folderId(target.key);
    const g = this.group();
    const folders = entries.filter((e) => e.kind === 'folder');
    const undo: (() => Observable<PersonalChange>)[] = [];
    const results = await this.change(async () => {
      const all: PersonalChange[] = [];
      if (folders.length) {
        const r = await firstValueFrom(this.api.move(g, folders.map((f) => folderId(f.key)!), to));
        all.push(r);
        for (const [parent, list] of groupBy(folders.filter((f) => r.Done.includes(folderId(f.key)!)), (f) => f.parent!))
          undo.push(() => this.api.move(g, list.map((f) => folderId(f.key)!), folderId(parent)));
      }
      if (to !== null) {
        for (const [from, list] of this.documentsByFolder(entries)) {
          const r = await firstValueFrom(mode === 'copy' ? this.api.addDocuments(g, to, list) : this.api.moveDocuments(g, from, to, list));
          all.push(r);
          if (r.Done.length) undo.push(() => (mode === 'copy' ? this.api.removeDocuments(g, to, r.Done) : this.api.moveDocuments(g, to, from, r.Done)));
        }
      }
      return all;
    });
    if (!results) return;
    if (mode === 'move') this.explorer().clearClipboard();
    this.report(results, `${mode === 'copy' ? 'Αντιγράφηκε' : 'Μετακινήθηκε'}|${mode === 'copy' ? 'Αντιγράφηκαν' : 'Μετακινήθηκαν'}`, ` στο «${target.name}»`, undo);
  }

  protected async added(copyIds: number[]): Promise<void> {
    const folder = this.adding();
    this.adding.set(null);
    if (!folder || !copyIds.length) return;
    const id = folderId(folder.key)!;
    const r = await this.change(() => firstValueFrom(this.api.addDocuments(this.group(), id, copyIds)));
    if (r) this.report([r], 'Προστέθηκε|Προστέθηκαν', ` στο «${folder.name}»`, [() => this.api.removeDocuments(this.group(), id, r.Done)]);
  }

  /** Documents only leave the folder and can come back; folders are deleted, so they ask first. */
  protected remove(entries: ExplorerEntry[]): void {
    if (entries.some((e) => e.kind === 'folder')) this.removing.set(entries);
    else void this.doRemove(entries);
  }

  protected confirmRemove(): void {
    const entries = this.removing() ?? [];
    this.removing.set(null);
    void this.doRemove(entries);
  }

  private async doRemove(entries: ExplorerEntry[]): Promise<void> {
    const g = this.group();
    const folders = entries.filter((e) => e.kind === 'folder');
    const undo: (() => Observable<PersonalChange>)[] = [];
    const inside = folders.some((f) => f.key === this.current() || this.isUnder(this.current(), f.key));
    const parent = folders[0]?.parent;
    const results = await this.change(async () => {
      const all: PersonalChange[] = [];
      for (const [from, list] of this.documentsByFolder(entries)) {
        const r = await firstValueFrom(this.api.removeDocuments(g, from, list));
        all.push(r);
        if (r.Done.length) undo.push(() => this.api.addDocuments(g, from, r.Done));
      }
      if (folders.length) all.push(await firstValueFrom(this.api.delete(g, folders.map((f) => folderId(f.key)!))));
      // Deleted from the tree while it was open: go up before it is read again.
      if (inside && parent && all.at(-1)?.Done.length) this.go(parent);
      return all;
    });
    if (results) this.report(results, folders.length ? 'Διαγράφηκε|Διαγράφηκαν' : 'Αφαιρέθηκε|Αφαιρέθηκαν', folders.length ? '' : ' από τον φάκελο', folders.length ? [] : undo);
  }

  protected shareSaved(): void {
    this.sharing.set(null);
    this.toasts.success('Η κοινή χρήση αποθηκεύτηκε.');
    this.reload();
  }

  /** One message for the whole change, with «Αναίρεση» when it can be undone. */
  private report(results: PersonalChange[], verb: string, where: string, undo: (() => Observable<PersonalChange>)[]): void {
    const done = results.reduce((n, r) => n + r.Done.length, 0);
    const failed = results.flatMap((r) => r.Failed);
    const [one, many] = verb.split('|');
    if (done)
      this.toasts.show('success', `${done === 1 ? one : many} ${countLabel(done)}${where}.`, undo.length ? { label: 'Αναίρεση', run: () => void this.undo(undo) } : undefined);
    if (failed.length) this.toasts.error(failed.length === 1 ? failed[0].Reason : `${countLabel(failed.length)} δεν άλλαξαν. ${failed[0].Reason}`);
  }

  private async undo(steps: (() => Observable<PersonalChange>)[]): Promise<void> {
    const results = await this.change(async () => {
      const all: PersonalChange[] = [];
      for (const s of steps) all.push(await firstValueFrom(s()));
      return all;
    });
    const failed = results?.flatMap((r) => r.Failed) ?? [];
    if (failed.length) this.toasts.error(`Η αναίρεση δεν ολοκληρώθηκε. ${failed[0].Reason}`);
    else if (results) this.toasts.success('Έγινε αναίρεση.');
  }

  private documentsByFolder(entries: ExplorerEntry[]): [number, number[]][] {
    const docs = entries.flatMap((e) => (e as PersonalItem).document ?? []);
    return groupBy(docs, (d) => d.FolderId).map(([id, list]) => [id, list.map((d) => d.CopyId)]);
  }

  private rootOf(folder: ExplorerFolder) {
    let f: ExplorerFolder | undefined = folder;
    while (f && !f.root) f = f.parent ? this.index().get(f.parent) : undefined;
    const r = f ? paramOf(f.key) : 'personal';
    return isRoot(r) ? r : 'personal';
  }

  private isUnder(key: string, ancestor: string): boolean {
    for (let f = this.index().get(key); f; f = f.parent ? this.index().get(f.parent) : undefined) if (f.key === ancestor) return true;
    return false;
  }
}

const asSource = (f: File) => ({ name: f.name, size: f.size, get: () => Promise.resolve(f) });

function groupBy<T, K>(list: T[], by: (t: T) => K): [K, T[]][] {
  const out = new Map<K, T[]>();
  for (const x of list) out.set(by(x), [...(out.get(by(x)) ?? []), x]);
  return [...out];
}
