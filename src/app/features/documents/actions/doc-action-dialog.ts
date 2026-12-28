import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, map } from 'rxjs';
import { DocumentsApi } from '../../../core/documents-api';
import {
  ActionFilesField,
  ActionField,
  ActionForm,
  ActionValue,
  FolderNode,
  LookupItem,
  MailLine,
  PeopleField,
  PersonValue,
  RegFilesField,
  RelatedFilesValue,
  SignatureChainRequest,
  ThematicFolder,
  UploadedFile,
} from '../../../core/documents-models';
import { errorMessage } from '../../../core/http';
import { CLASSIC } from '../../../core/paths';
import { Session } from '../../../core/session';
import { LookupPicker } from '../../../shared/lookup-picker';
import { OrgPicker, PickItem, flattenTree, groupKey, normalize, userKey } from '../../../shared/org-picker';
import { DateInput } from '../../../ui/date-input';
import { Icon } from '../../../ui/icon';
import { FilesField } from '../new/files-field';
import { SignatureSteps } from '../new/signature-steps';
import { fieldErrors, isDisplay, isShown } from './action-form-rules';
import { ActionPreview } from './action-preview';
import { DependentSelect } from './dependent-select';
import { DocActionRunner, SIGNING } from './doc-action-runner';
import { MailRecipients } from './mail-recipients';
import { RelatedFiles } from './related-files';
import { ThematicPicker } from './thematic-picker';

interface Extra {
  EnergeiaTypeId: number | null;
  Urgent: boolean;
}

/** The form's values, one entry per field key; reset when another action opens. */
interface FormState {
  text: Record<string, string>;
  select: Record<string, number | null>;
  check: Record<string, boolean>;
  people: Record<string, PickItem[]>;
  extra: Record<string, Record<number, Extra>>;
  thematic: Record<string, ThematicFolder[]>;
  files: Record<string, UploadedFile[]>;
  lookup: Record<string, LookupItem | null>;
  mail: Record<string, MailLine[]>;
  related: Record<string, RelatedFilesValue[]>;
}

const empty = (): FormState => ({ text: {}, select: {}, check: {}, people: {}, extra: {}, thematic: {}, files: {}, lookup: {}, mail: {}, related: {} });

/** In a form that tells groups apart, a user of two groups is two choices. */
const treeMode = (f: PeopleField) => (f.Pick === 'users' && f.PerGroup ? 'both' : f.Pick);
const personKey = (f: PeopleField, v: PersonValue) =>
  f.Pick === 'users' ? userKey(treeMode(f), v.UserId ?? 0, v.GroupId) : groupKey(v.GroupId);

/** The folders as rows of the picker. Headings get negative ids: shown, not picked. */
export function flattenFolders(nodes: FolderNode[]): PickItem[] {
  const out: PickItem[] = [];
  const seen = new Set<number>();
  let heading = 0;
  const walk = (n: FolderNode, depth: number, parent: string | null, path: string) => {
    const id = n.Id ?? --heading;
    // A shared folder may stand in two trees; it is one choice.
    if (seen.has(id)) return;
    seen.add(id);
    const key = `f:${id}`;
    out.push({ key, type: 'group', id, groupId: null, name: n.Name, path, depth, parent, hasChildren: n.Children.length > 0, norm: normalize(n.Name) });
    const here = path ? `${path} › ${n.Name}` : n.Name;
    for (const c of n.Children) walk(c, depth + 1, key, here);
  };
  for (const n of nodes) walk(n, 0, null, '');
  return out;
}

let seq = 0;

/**
 * The dialog of every in-app document action. It renders the form the server describes
 * (`GET action-data/{code}`): comments, texts, dates, choices, files, people or groups from
 * the organisation, θεματικοί φάκελοι, external recipients, signers, folders. Native <dialog>: focus trap, Esc and backdrop from the browser.
 */
@Component({
  selector: 'app-doc-action-dialog',
  imports: [
    ActionPreview, DateInput, DependentSelect, FilesField, Icon, LookupPicker, MailRecipients, OrgPicker, RelatedFiles, SignatureSteps, ThematicPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './doc-action-dialog.html',
  styleUrl: './doc-action-dialog.css',
  host: { '(click)': 'backdropClick($event)' },
})
export class DocActionDialog {
  protected readonly runner = inject(DocActionRunner);
  private readonly api = inject(DocumentsApi);
  private readonly session = inject(Session);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly errorMessage = errorMessage;
  protected readonly id = `act-${++seq}`;
  /** Every open action but signing, which has its own dialog. */
  protected readonly open = computed(() => {
    const o = this.runner.current();
    return o && !SIGNING.has(o.code) ? o : null;
  });
  protected readonly targets = computed(() => this.open()?.targets ?? []);
  protected readonly subject = computed(() => {
    const t = this.targets();
    return t.length === 1 ? `«${t[0].title || 'Α/Α ' + t[0].id}»` : `${t.length} επιλεγμένα έγγραφα`;
  });

  /** The form, loaded when an action opens (not on a retry, which keeps the values). */
  protected readonly form = rxResource({
    params: () => {
      const o = this.open();
      const groupId = this.session.groupId();
      return o && groupId ? { seq: o.seq, code: o.code, groupId, ids: untracked(() => o.targets.map((t) => t.id)) } : undefined;
    },
    stream: ({ params }) => this.api.actionForm(params.groupId, params.code, params.ids),
  });
  protected readonly f = computed<ActionForm | null>(() => (this.form.hasValue() ? this.form.value() : null));
  protected readonly title = computed(() => this.f()?.Title ?? this.open()?.name ?? '');
  protected readonly classicHref = computed(() => {
    const o = this.open();
    return o && o.targets.length === 1 ? CLASSIC.documentAction(this.session.groupId(), o.code, o.targets[0].id) : null;
  });

  protected readonly state = linkedSignal<ActionForm | null, FormState>({
    source: this.f,
    computation: (form) => (form ? this.initial(form) : empty()),
  });
  /** Messages of required fields left empty, shown after a submit. */
  protected readonly invalid = linkedSignal<ActionForm | null, Record<string, string>>({ source: this.f, computation: () => ({}) });

  /** Organisation items per people field. */
  protected readonly items = computed<Record<string, PickItem[]>>(() => {
    const out: Record<string, PickItem[]> = {};
    for (const fld of this.f()?.Fields ?? []) {
      if (fld.Kind === 'people') out[fld.Key] = flattenTree(fld.Tree, treeMode(fld));
      if (fld.Kind === 'folderTree') out[fld.Key] = flattenFolders(fld.Folders);
    }
    return out;
  });
  /** Per people field: picks that stay, and the groups that can be picked. */
  protected readonly limits = computed(() => {
    const out: Record<string, { locked: Set<string>; allowed: Set<number> | null }> = {};
    for (const fld of this.f()?.Fields ?? []) {
      if (fld.Kind !== 'people') continue;
      out[fld.Key] = { locked: new Set((fld.Locked ?? []).map((v) => personKey(fld, v))), allowed: fld.AllowedGroups ? new Set(fld.AllowedGroups) : null };
    }
    return out;
  });
  /** What the «Σειρά υπογραφών» is computed from. */
  protected readonly chain = computed<SignatureChainRequest | null>(() => {
    const fld = this.f()?.Fields.find((x) => x.Kind === 'chain');
    const groupId = this.session.groupId();
    if (!fld || !groupId) return null;
    const people = (key?: string | null): PersonValue[] =>
      key ? (this.state().people[key] ?? []).map((p) => (p.type === 'user' ? { UserId: p.id, GroupId: p.groupId ?? 0 } : { GroupId: p.id })) : [];
    const { Finals, Extra, CoAuthors, Ratifiers } = fld.From;
    return {
      GroupId: groupId, DocumentId: this.targets()[0]?.id,
      Finals: people(Finals), Extra: people(Extra), CoAuthors: people(CoAuthors), Ratifiers: people(Ratifiers),
    };
  });
  /** Forms with tables or lists of recipients need more room. */
  protected readonly wide = computed(() => (this.f()?.Fields ?? []).some((x) => x.Kind === 'preview' || x.Kind === 'mailRecipients' || x.Kind === 'chain'));

  protected readonly busy = this.runner.busy;
  /** Uploads in flight per files field; the form waits for them. */
  private readonly uploads = linkedSignal<ActionForm | null, Record<string, number>>({ source: this.f, computation: () => ({}) });
  protected readonly uploading = computed(() => Object.values(this.uploads()).some((n) => n > 0));
  protected readonly failures = this.runner.failures;

  constructor() {
    // Open the native dialog with the action; close it when the action is done.
    effect(() => {
      const d = this.dialog()?.nativeElement;
      if (!d) return;
      if (this.open() && !d.open) d.showModal();
      if (!this.open() && d.open) d.close();
    });
  }

  /* ---------- state ---------- */

  private initial(form: ActionForm): FormState {
    const s = empty();
    for (const fld of form.Fields) {
      switch (fld.Kind) {
        case 'comment':
        case 'text':
        case 'date':
        case 'hidden':
          s.text[fld.Key] = fld.Value ?? '';
          break;
        case 'mailRecipients':
          s.mail[fld.Key] = fld.Recipients;
          break;
        case 'relatedFiles':
          s.related[fld.Key] = [];
          break;
        case 'files':
          s.files[fld.Key] = fld.Value ?? [];
          break;
        case 'search':
          s.lookup[fld.Key] = fld.Value ?? null;
          break;
        case 'select':
        case 'radio':
          s.select[fld.Key] = fld.Value ?? null;
          break;
        case 'checkbox':
          s.check[fld.Key] = !!fld.Value;
          break;
        case 'thematicFolders':
          s.thematic[fld.Key] = fld.Value ?? [];
          break;
        case 'people': {
          const items = flattenTree(fld.Tree, treeMode(fld));
          s.people[fld.Key] = (fld.Value ?? []).map((v) => items.find((i) => i.key === personKey(fld, v))).filter((i): i is PickItem => !!i);
          s.extra[fld.Key] = Object.fromEntries(
            (fld.Value ?? []).map((v) => [v.GroupId, { EnergeiaTypeId: v.EnergeiaTypeId ?? fld.PerItem?.DefaultEnergeiaType ?? null, Urgent: !!v.Urgent }]),
          );
          break;
        }
      }
    }
    return s;
  }

  private patch<K extends keyof FormState>(part: K, key: string, value: FormState[K][string]): void {
    this.state.update((s) => ({ ...s, [part]: { ...s[part], [key]: value } }));
    if (this.invalid()[key]) {
      this.invalid.update((errors) => Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)));
    }
  }

  protected setText(key: string, value: string): void {
    this.patch('text', key, value);
  }

  protected setFiles(key: string, value: UploadedFile[]): void {
    this.patch('files', key, value);
  }

  private readonly searches = new Map<string, (text: string) => Observable<LookupItem[]>>();
  /** One search function per catalogue, kept so that the picker does not start over. */
  protected searchOf(source: string): (text: string) => Observable<LookupItem[]> {
    let fn = this.searches.get(source);
    if (!fn) {
      // The addresses of a contact tell apart those with the same name.
      const detail = (x: LookupItem) => (x.Emails?.length ? { ...x, Detail: x.Emails.join(', ') } : x);
      fn = (text) => this.api.lookup(this.session.groupId() ?? 0, source, text).pipe(map((list) => list.map(detail)));
      this.searches.set(source, fn);
    }
    return fn;
  }

  /** A picked value may propose others (Sets), e.g. the usual completion date of a procedure. */
  protected setLookup(key: string, value: LookupItem | null): void {
    this.patch('lookup', key, value);
    for (const [k, v] of Object.entries(value?.Sets ?? {})) this.patch('text', k, v);
  }

  protected setMail(key: string, value: MailLine[]): void {
    this.patch('mail', key, value);
  }

  protected setRelated(key: string, value: RelatedFilesValue[]): void {
    this.patch('related', key, value);
  }

  protected setFolders(key: string, value: PickItem[]): void {
    this.patch('people', key, value);
  }

  protected setUploads(key: string, count: number): void {
    this.uploads.update((u) => ({ ...u, [key]: count }));
  }

  /** The field as the shared file picker expects it. */
  protected filesField(fld: ActionFilesField): RegFilesField {
    return { Kind: 'files', Key: fld.Key, Label: fld.Label, Tab: '', Role: 'attachment', Multi: fld.Multi, Accept: fld.Accept, MaxSizeMb: fld.MaxSizeMb };
  }

  /** The fields that apply to the choices made so far (ShowIf). */
  protected readonly fields = computed(() => {
    const s = this.state();
    return (this.f()?.Fields ?? []).filter((fld) => isShown(fld, { ...s.select, ...s.check }));
  });

  protected isRequired(fld: ActionField): boolean {
    const c = fld.RequiredIf;
    return !!fld.Required || (!!c && (this.state().select[c.Key] ?? this.state().check[c.Key]) === c.Value);
  }

  protected setSelect(key: string, value: string | number | null): void {
    this.patch('select', key, value === '' || value === null ? null : Number(value));
  }

  protected setCheck(key: string, value: boolean): void {
    this.patch('check', key, value);
  }

  protected setThematic(key: string, value: ThematicFolder[]): void {
    this.patch('thematic', key, value);
  }

  protected setPeople(fld: PeopleField, picked: PickItem[]): void {
    this.patch('people', fld.Key, picked);
    // Groups picked now get the default type of movement.
    const extra = { ...(this.state().extra[fld.Key] ?? {}) };
    for (const p of picked) extra[p.id] ??= { EnergeiaTypeId: fld.PerItem?.DefaultEnergeiaType ?? null, Urgent: false };
    this.patch('extra', fld.Key, extra);
  }

  protected extraOf(key: string, groupId: number): Extra {
    return this.state().extra[key]?.[groupId] ?? { EnergeiaTypeId: null, Urgent: false };
  }

  protected setExtra(key: string, groupId: number, change: Partial<Extra>): void {
    const all = this.state().extra[key] ?? {};
    this.patch('extra', key, { ...all, [groupId]: { ...this.extraOf(key, groupId), ...change } });
  }

  /** «Επιλογή χαρακτηρισμού (μαζικά)»: one type for every picked group. */
  protected setAllExtra(key: string, value: string): void {
    if (value === '') return;
    const all = { ...(this.state().extra[key] ?? {}) };
    for (const p of this.state().people[key] ?? []) all[p.id] = { ...this.extraOf(key, p.id), EnergeiaTypeId: Number(value) };
    this.patch('extra', key, all);
  }

  protected removePicked(key: string, item: PickItem): void {
    this.patch('people', key, (this.state().people[key] ?? []).filter((p) => p.key !== item.key));
  }

  /* ---------- submit ---------- */

  private valueOf(fld: ActionField): ActionValue {
    const s = this.state();
    switch (fld.Kind) {
      case 'comment':
      case 'text':
        return (s.text[fld.Key] ?? '').trim();
      case 'date':
        return s.text[fld.Key] || null;
      case 'hidden':
        return s.text[fld.Key] || null;
      case 'info':
      case 'warning':
      case 'preview':
      case 'chain':
        return null;
      case 'mailRecipients':
        return (s.mail[fld.Key] ?? []).map(({ Id, Name, Email, Sent, Resend, Files }) => ({ Id, Name, Email, Sent, Resend, Files }));
      case 'relatedFiles':
        return s.related[fld.Key] ?? [];
      case 'folderTree':
        return (s.people[fld.Key] ?? []).map((p) => p.id);
      case 'search': {
        const v = s.lookup[fld.Key];
        return v ? { Id: v.Id, Label: v.Label, ...(v.Emails ? { Emails: v.Emails } : {}) } : null;
      }
      case 'files':
        return s.files[fld.Key] ?? [];
      case 'select':
      case 'radio':
        return s.select[fld.Key] ?? null;
      case 'checkbox':
        return s.check[fld.Key] ?? false;
      case 'thematicFolders':
        return s.thematic[fld.Key] ?? [];
      case 'people':
        return (s.people[fld.Key] ?? []).map((p) =>
          fld.Pick === 'users'
            ? { UserId: p.id, GroupId: p.groupId ?? 0 }
            : {
                GroupId: p.id,
                ...(fld.PerItem?.EnergeiaTypes ? { EnergeiaTypeId: this.extraOf(fld.Key, p.id).EnergeiaTypeId } : {}),
                ...(fld.PerItem?.Urgent ? { Urgent: this.extraOf(fld.Key, p.id).Urgent } : {}),
              },
        );
    }
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const form = this.f();
    if (!form || form.Classic || !form.Submit || this.busy() || this.uploading()) return;
    const values: Record<string, ActionValue> = {};
    for (const fld of this.fields()) if (!isDisplay(fld)) values[fld.Key] = this.valueOf(fld);
    const errors = fieldErrors(this.fields(), values);
    this.invalid.set(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      queueMicrotask(() => this.dialog()?.nativeElement.querySelector<HTMLElement>(`[data-field="${first}"] :is(input, select, textarea)`)?.focus());
      return;
    }
    void this.runner.run(this.title(), values);
  }

  protected cancel(event?: Event): void {
    event?.preventDefault(); // Esc: close through the runner, so nothing closes mid-run
    this.runner.close();
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog()?.nativeElement) this.cancel();
  }

  protected readonly fieldId = (key: string) => `${this.id}-${key}`;
  protected readonly errId = (key: string) => `${this.id}-${key}-err`;
  /** The hint and, after a refused submit, the error of a field. */
  protected describedBy(fld: ActionField): string | null {
    const ids = [fld.Hint ? `${this.fieldId(fld.Key)}-hint` : '', this.invalid()[fld.Key] ? this.errId(fld.Key) : ''].filter(Boolean);
    return ids.join(' ') || null;
  }
}
