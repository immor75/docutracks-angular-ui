import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, firstValueFrom, map, of } from 'rxjs';
import { errorMessage } from '../../core/http';
import { DOCUMENTS, PERSONAL } from '../../core/paths';
import { PersonalApi, PersonalChange } from '../../core/personal-api';
import { Session } from '../../core/session';
import { countLabel, indexFolders } from '../../shared/explorer/explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerItem, ExplorerTransfer } from '../../shared/explorer/explorer-models';
import { FileExplorer } from '../../shared/explorer/file-explorer';
import { saveBlob } from '../../shared/save-file';
import { Icon } from '../../ui/icon';
import { Sheet } from '../../ui/sheet';
import { Toasts } from '../../ui/toasts';
import { AddDocumentsDialog } from './add-documents-dialog';
import { EntryDetails } from './entry-details';
import { PersonalItem, findFolders, folderId, isRoot, keyOf, paramOf, toFolders, toItems } from './personal-map';
import { ShareDialog } from './share-dialog';

/**
 * «Ο φάκελός μου» (`/personal?f=<folder>&q=<search>`): the user's own arrangement of documents, in a
 * file explorer. The page gives the explorer its data and carries out its requests.
 */
@Component({
  selector: 'app-personal-page',
  imports: [FileExplorer, Icon, Sheet, EntryDetails, AddDocumentsDialog, ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './personal-page.html',
  styles: `
    :host { display: block; height: 100%; }
    .empty { display: grid; justify-items: center; gap: var(--s-2); color: var(--secondary); }
    .empty app-icon { color: var(--shade-4); }
    .empty p { max-width: 40ch; margin: 0; }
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
  protected readonly folders = computed<ExplorerFolder[]>(() =>
    toFolders(this.tree.hasValue() ? this.tree.value() : { Folders: [], CanCreate: false, CanCreateCentral: false }),
  );
  private readonly index = computed(() => indexFolders(this.folders()));

  private readonly content = rxResource({
    params: () => {
      if (!this.group()) return undefined;
      return { group: this.group(), text: this.query(), id: this.query() ? null : folderId(this.current()) };
    },
    stream: ({ params: { group, text, id } }) =>
      text ? this.api.search(group, text) : id !== null ? this.api.items(group, id) : of({ Documents: [], Files: [], Truncated: false }),
  });
  private readonly loaded = computed(() => (this.content.hasValue() ? toItems(this.content.value(), this.index()) : []));
  protected readonly items = computed(() => (this.query() ? [] : this.loaded()));
  protected readonly results = computed<ExplorerEntry[] | null>(() =>
    this.query() ? [...findFolders(this.folders(), this.query()), ...this.loaded()] : null,
  );
  protected readonly truncated = computed(() => this.content.hasValue() && this.content.value().Truncated);

  protected readonly loading = computed(() => this.tree.status() === 'loading' || this.content.status() === 'loading');
  protected readonly error = computed(() => {
    const e = this.tree.error() ?? this.content.error();
    if (e) return errorMessage(e);
    if (this.tree.hasValue() && !this.index().has(this.current()) && !this.query()) return 'Ο φάκελος δεν υπάρχει πια ή δεν έχετε πρόσβαση σε αυτόν.';
    return null;
  });

  protected reload(): void {
    this.tree.reload();
    this.content.reload();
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

function groupBy<T, K>(list: T[], by: (t: T) => K): [K, T[]][] {
  const out = new Map<K, T[]>();
  for (const x of list) out.set(by(x), [...(out.get(by(x)) ?? []), x]);
  return [...out];
}
