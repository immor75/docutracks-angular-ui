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
import { Observable } from 'rxjs';
import { DocumentsApi } from '../../../core/documents-api';
import {
  ActionFilesField,
  ActionField,
  ActionForm,
  ActionValue,
  LookupItem,
  PeopleField,
  PersonValue,
  RegFilesField,
  ThematicFolder,
  UploadedFile,
} from '../../../core/documents-models';
import { errorMessage } from '../../../core/http';
import { CLASSIC } from '../../../core/paths';
import { Session } from '../../../core/session';
import { LookupPicker } from '../../../shared/lookup-picker';
import { OrgPicker, PickItem, flattenTree, groupKey, userKey } from '../../../shared/org-picker';
import { DateInput } from '../../../ui/date-input';
import { Icon } from '../../../ui/icon';
import { FilesField } from '../new/files-field';
import { fieldErrors, isShown } from './action-form-rules';
import { DocActionRunner, SIGN } from './doc-action-runner';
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
}

const empty = (): FormState => ({ text: {}, select: {}, check: {}, people: {}, extra: {}, thematic: {}, files: {}, lookup: {} });

let seq = 0;

/**
 * The dialog of every in-app document action. It renders the form the server describes
 * (`GET action-data/{code}`): comments, texts, dates, choices, files, people or groups from
 * the organisation, θεματικοί φάκελοι. Native <dialog>: focus trap, Esc and backdrop from the browser.
 */
@Component({
  selector: 'app-doc-action-dialog',
  imports: [DateInput, FilesField, Icon, LookupPicker, OrgPicker, ThematicPicker],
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
    return o && o.code !== SIGN ? o : null;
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
      if (fld.Kind === 'people') out[fld.Key] = flattenTree(fld.Tree, fld.Pick);
    }
    return out;
  });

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
          s.text[fld.Key] = fld.Value ?? '';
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
          const items = flattenTree(fld.Tree, fld.Pick);
          const keyOf = (v: PersonValue) => (fld.Pick === 'users' ? userKey('users', v.UserId ?? 0, null) : groupKey(v.GroupId));
          s.people[fld.Key] = (fld.Value ?? []).map((v) => items.find((i) => i.key === keyOf(v))).filter((i): i is PickItem => !!i);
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
    if (!fn) this.searches.set(source, (fn = (text) => this.api.lookup(this.session.groupId() ?? 0, source, text)));
    return fn;
  }

  /** A picked value may propose others (Sets), e.g. the usual completion date of a procedure. */
  protected setLookup(key: string, value: LookupItem | null): void {
    this.patch('lookup', key, value);
    for (const [k, v] of Object.entries(value?.Sets ?? {})) this.patch('text', k, v);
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

  protected setSelect(key: string, value: string): void {
    this.patch('select', key, value === '' ? null : Number(value));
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
      case 'info':
      case 'warning':
        return null;
      case 'search': {
        const v = s.lookup[fld.Key];
        return v ? { Id: v.Id, Label: v.Label } : null;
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
    if (!form || form.Classic || this.busy() || this.uploading()) return;
    const values: Record<string, ActionValue> = {};
    for (const fld of this.fields()) if (fld.Kind !== 'info' && fld.Kind !== 'warning') values[fld.Key] = this.valueOf(fld);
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
