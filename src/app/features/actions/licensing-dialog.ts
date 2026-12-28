import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, linkedSignal, untracked, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, map } from 'rxjs';
import { ActionsApi } from '../../core/actions-api';
import { FoldersApi } from '../../core/folders-api';
import { errorMessage } from '../../core/http';
import { License, LicensingApi, LicensingValues, needsAda } from '../../core/licensing-api';
import { personName } from '../../shared/format';
import { LookupOption, LookupPicker } from '../../shared/lookup-picker';
import { OrgPicker, PickItem, flattenTree, userKey } from '../../shared/org-picker';
import { Icon } from '../../ui/icon';
import { LICENSING, LicensingSpec } from './action-catalog';
import { ActionRunner } from './action-runner';

/**
 * The actions of a ΡΑΕ licence or exemption: comment, and per action the document it is based on,
 * people, a service, the number of new cases or the licences to merge. The calls go straight to
 * the RaeLicensing web services, as in Docman/AngularApp.
 */
@Component({
  selector: 'app-licensing-dialog',
  imports: [Icon, LookupPicker, OrgPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './licensing-dialog.html',
  styleUrl: './action-dialog.css',
  host: { '(click)': 'backdropClick($event)' },
})
export class LicensingDialog {
  protected readonly runner = inject(ActionRunner);
  private readonly api = inject(LicensingApi);
  private readonly folders = inject(FoldersApi);
  private readonly org = inject(ActionsApi);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly errorMessage = errorMessage;
  protected readonly open = computed(() => {
    const o = this.runner.current();
    return o?.spec.kind === 'licensing' ? o : null;
  });
  private readonly seq = computed(() => this.open()?.seq ?? 0);
  protected readonly action = computed(() => this.open()?.code.slice(LICENSING.length) ?? '');
  protected readonly spec = computed(() => (this.open()?.spec ?? null) as LicensingSpec | null);
  protected readonly target = computed(() => this.open()?.targets[0] ?? null);
  protected readonly title = computed(() => this.spec()?.title ?? this.open()?.name ?? '');
  protected readonly text = computed(() => this.spec()?.text?.replace('{n}', `«${this.target()?.name}»`) ?? '');

  /* ---------- the case and its licence ---------- */

  protected readonly folder = rxResource({
    params: () => this.target()?.id,
    stream: ({ params }) => this.folders.folder(params),
  });
  private readonly f = computed(() => (this.folder.hasValue() ? this.folder.value() : null));
  protected readonly license = rxResource({
    params: () => {
      const f = this.f();
      return f ? { id: f.IdFolder, number: f.CaseNumber } : undefined;
    },
    stream: ({ params }) =>
      this.api.license(params.id, params.number).pipe(
        map((l) => {
          if (!l) throw new Error('Η άδεια της υπόθεσης δεν βρέθηκε.');
          return l;
        }),
      ),
  });
  protected readonly loading = computed(() => this.folder.isLoading() || this.license.isLoading());
  protected readonly loadError = computed(() => this.folder.error() ?? this.license.error());

  protected readonly people = rxResource({
    params: () => {
      const needs = this.spec()?.needs;
      const f = this.f();
      if (!f || (needs !== 'users' && needs !== 'group')) return undefined;
      return needs === 'users' ? { mode: 'users' as const, root: f.OrgGroupOwnerId ?? 1 } : { mode: 'groups' as const, root: 1 };
    },
    stream: ({ params }): Observable<PickItem[]> => this.org.orgTree([params.root]).pipe(map((t) => flattenTree(t, params.mode))),
  });
  protected readonly peopleItems = computed(() => (this.people.hasValue() ? this.people.value() : []));

  private readonly config = rxResource({ params: () => (this.open() ? true : undefined), stream: () => this.org.config() });
  protected readonly maxComment = computed(() => (this.config.hasValue() ? this.config.value().maxComment : 1000));

  /* ---------- form; starts over with every action ---------- */

  protected readonly comment = linkedSignal(() => (this.seq(), ''));
  protected readonly revocation = linkedSignal<LicensingValues['revocation']>(() => (this.seq(), undefined));
  protected readonly partitions = linkedSignal<number | null>(() => (this.seq(), null));
  protected readonly merged = linkedSignal<LookupOption[]>(() => (this.seq(), []));
  /** The current handlers are kept unless removed, as in the classic form. */
  protected readonly picked = linkedSignal<PickItem[]>(() => {
    this.seq();
    const f = this.f();
    if (this.spec()?.needs !== 'users' || !f) return [];
    return (f.Asignees ?? [])
      .filter((a) => a.User?.Id)
      .map((a) => ({
        key: userKey('users', a.User!.Id!, null), type: 'user' as const, id: a.User!.Id!, groupId: null, name: personName(a.User),
        path: '', depth: 0, parent: null, hasChildren: false, norm: '',
      }));
  });
  protected readonly ada = computed(() => {
    const l = this.license.hasValue() ? this.license.value() : null;
    return !!l && needsAda(this.action(), l, this.f()?.FolderTypeFolderStatus?.Code, this.revocation());
  });
  /** Ανάκληση and παύση accept different documents, so switching clears the document. */
  protected readonly document = linkedSignal<LookupOption | null>(() => (this.seq(), this.ada(), null));
  protected readonly tried = linkedSignal(() => (this.seq(), false));
  protected readonly error = linkedSignal<string | null>(() => (this.seq(), null));

  protected readonly searchDocuments = computed(() => {
    const ada = this.ada();
    return (text: string): Observable<LookupOption[]> =>
      this.api.documents(text, ada).pipe(map((l) => l.map((d) => ({ Id: d.Id, Label: [d.ProtocolText, d.Title].filter(Boolean).join(' · ') }))));
  });
  protected readonly searchLicenses = (text: string): Observable<LookupOption[]> =>
    this.api.licenses(text).pipe(
      map((l) => {
        const taken = new Set([...this.merged().map((x) => x.Id), this.currentLicense()?.Id]);
        return l.filter((x) => !taken.has(x.Id)).map((x) => ({ Id: x.Id, Label: [x.LicenseNumber, x.CaseTitle].filter(Boolean).join(' · ') }));
      }),
    );
  private currentLicense(): License | null {
    return this.license.hasValue() ? this.license.value() : null;
  }

  protected readonly counts = Array.from({ length: 10 }, (_, i) => i + 1);

  /* ---------- validation, submit ---------- */

  protected readonly busy = computed(() => this.runner.running());
  protected readonly missing = computed<Record<string, string>>(() => {
    const spec = this.spec();
    const m: Record<string, string> = {};
    if (spec?.needs === 'revocation' && !this.revocation()) m['revocation'] = 'Επιλέξτε ανάκληση ή παύση.';
    if (spec?.document && !this.document()) m['document'] = 'Επιλέξτε έγγραφο.';
    if (spec?.needs === 'users' && !this.picked().length) m['people'] = 'Επιλέξτε τουλάχιστον έναν χρήστη.';
    if (spec?.needs === 'group' && !this.picked().length) m['people'] = 'Επιλέξτε υπηρεσία.';
    if (spec?.needs === 'partitions' && !this.partitions()) m['partitions'] = 'Επιλέξτε αριθμό νέων υποθέσεων.';
    if (spec?.needs === 'licenses' && !this.merged().length) m['licenses'] = 'Επιλέξτε τουλάχιστον μία άδεια.';
    return m;
  });
  protected readonly errors = computed(() => (this.tried() ? this.missing() : {}));

  constructor() {
    effect(() => {
      const el = this.dialog()?.nativeElement;
      if (!el) return;
      const isOpen = !!this.open();
      untracked(() => {
        if (isOpen && !el.open) el.showModal();
        else if (!isOpen && el.open) el.close();
      });
    });
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog()?.nativeElement) this.cancel();
  }

  protected cancel(event?: Event): void {
    event?.preventDefault();
    if (!this.busy()) this.runner.close();
  }

  protected addLicense(l: LookupOption): void {
    this.merged.update((list) => (list.some((x) => x.Id === l.Id) ? list : [...list, l]));
  }

  protected removeLicense(l: LookupOption): void {
    this.merged.update((list) => list.filter((x) => x.Id !== l.Id));
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const license = this.currentLicense();
    if (!license || this.busy()) return;
    this.tried.set(true);
    const first = Object.keys(this.missing())[0];
    if (first) {
      this.dialog()?.nativeElement.querySelector<HTMLElement>(`[data-field="${first}"] :is(input, select)`)?.focus();
      return;
    }
    this.error.set(null);
    const spec = this.spec();
    const values: LicensingValues = {
      comment: this.comment().trim(),
      documentId: this.document()?.Id,
      users: spec?.needs === 'users' ? [...new Set(this.picked().map((p) => p.id))] : undefined,
      groupId: spec?.needs === 'group' ? this.picked()[0]?.id : undefined,
      partitions: this.partitions() ?? undefined,
      licenseIds: this.merged().map((l) => l.Id),
      revocation: this.revocation(),
    };
    const action = this.action();
    if (!(await this.runner.run(() => this.api.run(action, license, values)))) {
      this.error.set(this.runner.progress()?.failed[0]?.message ?? 'Η ενέργεια απέτυχε.');
    }
  }
}
