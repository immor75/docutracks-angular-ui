import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { DocumentRow, RegisterForm, UploadedFile } from '../../core/documents-models';
import { errorMessage } from '../../core/http';
import { RegisterApi } from '../../core/register-api';
import { Session } from '../../core/session';
import { compareNames, countLabel, indexFolders, pathOf } from '../../shared/explorer/explorer-logic';
import { ExplorerFolder } from '../../shared/explorer/explorer-models';
import { fileSize } from '../../shared/format';
import { Icon } from '../../ui/icon';
import { Sheet } from '../../ui/sheet';
import { IN_APP_TYPES, typeInfo } from '../documents/new/register-types';
import { RegisterHandoff } from '../documents/new/register-handoff';
import { DocumentPicker } from './document-picker';
import { localError } from './local-disk';

export interface FileToRegister {
  name: string;
  size: number;
  get: () => Promise<File>;
}
export interface FilesRequest {
  files: FileToRegister[];
  /** The folder they were dropped on, if any. */
  target: ExplorerFolder | null;
}

type Way = 'new' | 'attach';
type Role = 'Attachments' | 'InternalAttachments';

/**
 * «Καταχώριση στο ΣΗΔΕ»: files of the computer become a new document (of the types the user's role allows)
 * or attachments of an existing one, and the document may also go in a personal folder. The files are
 * uploaded here, to the temporary store of the registration.
 */
@Component({
  selector: 'app-register-files-dialog',
  imports: [Sheet, Icon, DocumentPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sheet [open]="request() !== null" heading="Καταχώριση στο ΣΗΔΕ" [sub]="count(files().length, 'αρχείο', 'αρχεία') + ' από τον υπολογιστή σας'" [wide]="true" (closed)="close()">
      <fieldset class="files" [disabled]="busy()">
        <legend>{{ way() === 'new' && files().length > 1 ? 'Ποιο είναι το κυρίως έγγραφο; Τα υπόλοιπα μπαίνουν ως συνημμένα.' : 'Αρχεία' }}</legend>
        @for (f of files(); track f) {
          <div class="file" [class.file--err]="errors().get(f)">
            <app-icon name="file" [size]="18" />
            @if (way() === 'new' && files().length > 1) {
              <label class="name"><input type="radio" name="rf-main" [checked]="main() === f" (change)="main.set(f)" /> {{ f.name }}</label>
            } @else {
              <span class="name">{{ f.name }}</span>
            }
            @if (errors().get(f); as e) {
              <small class="err" role="alert">{{ e }}</small>
            }
            <small>{{ size(f.size) }}</small>
            @if (uploading().has(f)) {
              <span class="spinner" role="status" aria-label="Ανεβαίνει"></span>
            }
            @if (files().length > 1) {
              <button type="button" class="btn btn--ghost btn--icon" [attr.aria-label]="'Χωρίς το ' + f.name" (click)="drop(f)"><app-icon name="close" [size]="16" /></button>
            }
          </div>
        }
      </fieldset>

      <div class="ways" role="group" aria-label="Τρόπος καταχώρισης">
        <button type="button" [attr.aria-pressed]="way() === 'new'" [disabled]="busy()" (click)="way.set('new')"><app-icon name="file-add" /> <span>Νέο έγγραφο</span></button>
        <button type="button" [attr.aria-pressed]="way() === 'attach'" [disabled]="busy()" (click)="way.set('attach')"><app-icon name="attachment" /> <span>Συνημμένο σε υπάρχον έγγραφο</span></button>
      </div>

      @if (way() === 'new') {
        @if (types.error(); as e) {
          <p class="note note--err" role="alert">{{ message(e) }}</p>
        } @else if (!types.hasValue()) {
          <span class="skel" style="width: 60%"></span><span class="skel" style="width: 45%"></span>
        } @else {
          <fieldset class="types" [disabled]="busy()">
            <legend>Τύπος εγγράφου</legend>
            @for (t of allowed(); track t.Id) {
              <label class="type">
                <input type="radio" name="rf-type" [checked]="type() === t.Id" (change)="type.set(t.Id)" />
                <app-icon [name]="info(t.Title).icon" />
                <span><b>{{ t.Title }}</b>@if (info(t.Title).text; as txt) {<small>{{ txt }}</small>}</span>
              </label>
            } @empty {
              <p class="note">Ο ρόλος σας σε αυτή την υπηρεσία δεν επιτρέπει την καταχώριση νέων εγγράφων.</p>
            }
          </fieldset>
        }
      } @else {
        <div class="attach" [attr.inert]="busy() ? '' : null">
          <app-document-picker [for]="request()" [multi]="false" (chosen)="document.set($event[0] ?? null)" />
        </div>
        @if (form.error(); as e) {
          <p class="note note--err" role="alert">Δεν μπορείτε να προσθέσετε συνημμένο σε αυτό το έγγραφο. {{ message(e) }}</p>
        } @else if (form.hasValue() && !roles().length) {
          <p class="note note--err" role="alert">Τα συνημμένα αυτού του εγγράφου δεν αλλάζουν πλέον.</p>
        } @else if (roles().length > 1) {
          <label class="line">
            <span>Να μπει στα</span>
            <select class="input" [value]="role()" [disabled]="busy()" (change)="role.set($any($event.target).value)">
              @for (r of roles(); track r.Key) {
                <option [value]="r.Key" [selected]="r.Key === role()">{{ r.Label }}</option>
              }
            </select>
          </label>
        }
      }

      <label class="line">
        <span>Το έγγραφο να μπει και στον φάκελο</span>
        <select class="input" [disabled]="busy()" (change)="folder.set($any($event.target).value)">
          <option value="" [selected]="!folder()">Σε κανέναν</option>
          @for (f of places(); track f.key) {
            <option [value]="f.key" [selected]="f.key === folder()">{{ f.path }}</option>
          }
        </select>
      </label>
      @if (problem(); as p) {
        <p class="note note--err" role="alert">{{ p }}</p>
      }

      <ng-container sheet-footer>
        <button type="button" class="btn" [disabled]="saving()" (click)="close()">Άκυρο</button>
        <button type="button" class="btn btn--primary" [disabled]="!ready() || busy()" (click)="confirm()">
          @if (busy()) {
            {{ saving() ? 'Αποθήκευση…' : 'Ανεβαίνουν…' }}
          } @else {
            {{ way() === 'new' ? 'Συνέχεια στα στοιχεία' : 'Προσθήκη συνημμένου' }}
          }
        </button>
      </ng-container>
    </app-sheet>
  `,
  styles: `
    fieldset { display: grid; gap: var(--s-1); min-width: 0; margin: 0; padding: 0; border: 0; }
    legend { padding: 0 0 var(--s-1); font-size: var(--fs-small); font-weight: 600; }
    .files { max-height: 190px; overflow: auto; }
    .file { display: flex; align-items: center; gap: var(--s-2); min-height: 40px; padding: 2px var(--s-3); border: 1px solid var(--shade-3); border-radius: var(--r-md); font-size: var(--fs-small); }
    .file--err { border-color: var(--notice-dark); }
    .file .err { color: var(--notice-dark); }
    label.name { display: flex; align-items: center; gap: var(--s-2); min-height: 40px; cursor: pointer; }
    .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    small { color: var(--secondary); font-size: var(--fs-tiny); line-height: var(--lh-tiny); }
    input[type='radio'] { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
    .ways { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-2); }
    .ways button {
      display: flex; align-items: center; justify-content: center; gap: var(--s-2); min-height: 48px; padding: var(--s-1) var(--s-3); border: 1px solid var(--shade-4); border-radius: var(--r-md);
      background: var(--white); color: var(--body); font-size: var(--fs-small); cursor: pointer;
    }
    .ways button[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); background: var(--accent-tint-strong); color: var(--accent-darker); font-weight: 600; }
    .types { grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--s-2); }
    .type { display: flex; align-items: center; gap: var(--s-3); min-height: 60px; padding: var(--s-2) var(--s-3); border: 1px solid var(--shade-3); border-radius: var(--r-md); font-size: var(--fs-small); cursor: pointer; }
    .type:hover { background: var(--hover); }
    .type:has(:checked) { border-color: var(--accent); background: var(--accent-tint-strong); }
    .type:has(:checked) small { color: var(--secondary-dark); }
    .type b, .type small { display: block; }
    .attach { --rows: min(30dvh, 250px); }
    .line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2) var(--s-3); font-size: var(--fs-small); }
    .line select { flex: 1; min-width: 200px; max-width: 100%; height: 40px; }
    .note { margin: 0; color: var(--secondary); font-size: var(--fs-small); }
    .note--err { color: var(--notice-dark); }
    .spinner { width: 14px; height: 14px; border: 2px solid var(--accent); border-right-color: transparent; border-radius: 50%; animation: spin 0.7s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (max-width: 560px) { .types { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class RegisterFilesDialog {
  private readonly api = inject(RegisterApi);
  private readonly session = inject(Session);

  readonly request = input<FilesRequest | null>(null);
  readonly folders = input.required<readonly ExplorerFolder[]>();
  readonly closed = output<void>();
  /** The files are uploaded: go on to «Νέο έγγραφο» of this type. */
  readonly register = output<{ type: number; handoff: RegisterHandoff }>();
  readonly attached = output<{ document: DocumentRow; files: number; folder: RegisterHandoff['folder'] }>();

  protected readonly files = linkedSignal<FileToRegister[]>(() => this.request()?.files ?? []);
  protected readonly main = linkedSignal<FileToRegister | null>(() => this.files()[0] ?? null);
  protected readonly way = signal<Way>('new');
  protected readonly folder = signal('');

  private readonly group = computed(() => this.session.groupId() ?? 0);
  protected readonly types = rxResource({
    params: () => (this.request() && this.group()) || undefined,
    stream: ({ params }) => this.api.newTypes(params),
  });
  protected readonly allowed = computed(() => (this.types.hasValue() ? this.types.value().Types.filter((t) => IN_APP_TYPES.has(t.Id)) : []));
  protected readonly type = linkedSignal<number | null>(() => this.allowed()[0]?.Id ?? null);

  protected readonly document = signal<DocumentRow | null>(null);
  /** The edit form of the chosen document says whether its attachments may change, and which it has. */
  protected readonly form = rxResource({
    params: () => (this.request() && this.way() === 'attach' && this.document()?.Id) || undefined,
    stream: ({ params }) => this.api.editForm(this.group(), params),
  });
  protected readonly roles = computed(() =>
    this.form.hasValue() ? this.form.value().Fields.filter((f) => (f.Key === 'Attachments' || f.Key === 'InternalAttachments') && !f.ReadOnly) : [],
  );
  protected readonly role = linkedSignal<Role>(() => (this.roles()[0]?.Key as Role | undefined) ?? 'Attachments');

  /** The folders that take documents, with their path. */
  protected readonly places = computed(() => {
    const index = indexFolders(this.folders());
    return this.folders()
      .filter((f) => f.can.addItems)
      .map((f) => ({ key: f.key, name: f.name, path: pathOf(index, f.key).map((x) => x.name).join(' › ') }))
      .sort((a, b) => compareNames(a.path, b.path));
  });

  /** Uploaded already: another try does not send them again. */
  private readonly sent = new Map<FileToRegister, UploadedFile>();
  protected readonly uploading = signal<ReadonlySet<FileToRegister>>(new Set());
  protected readonly errors = signal<ReadonlyMap<FileToRegister, string>>(new Map());
  protected readonly saving = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly busy = computed(() => this.saving() || this.uploading().size > 0);
  protected readonly ready = computed(() => this.files().length > 0 && (this.way() === 'new' ? this.type() !== null : this.roles().length > 0));

  constructor() {
    effect(() => {
      const r = this.request();
      untracked(() => {
        this.sent.clear();
        this.way.set('new');
        this.document.set(null);
        this.errors.set(new Map());
        this.uploading.set(new Set());
        this.problem.set(null);
        this.folder.set(r?.target?.key ?? '');
      });
    });
  }

  protected close(): void {
    // The attachment is being saved: the outcome is about to come.
    if (!this.saving()) this.closed.emit();
  }

  protected drop(f: FileToRegister): void {
    this.files.update((l) => l.filter((x) => x !== f));
  }

  protected async confirm(): Promise<void> {
    const request = this.request();
    if (!this.ready() || this.busy()) return;
    this.problem.set(null);
    const files = this.files();
    const uploaded = await this.upload(files);
    // Closed in the meantime, or a file did not go up (its line says why).
    if (this.request() !== request || !uploaded) return;
    const place = this.places().find((p) => p.key === this.folder());
    const folder = place ? { id: Number(place.key.slice(2)), name: place.name } : null;
    if (this.way() === 'new') {
      const main = this.main() ?? files[0];
      this.register.emit({
        type: this.type()!,
        handoff: { title: main.name.replace(/\.[^.]+$/, ''), main: this.sent.get(main)!, attachments: files.filter((f) => f !== main).map((f) => this.sent.get(f)!), folder },
      });
    } else await this.attach(uploaded, folder);
  }

  private async upload(files: FileToRegister[]): Promise<UploadedFile[] | null> {
    const request = this.request();
    const todo = files.filter((f) => !this.sent.has(f));
    this.errors.set(new Map());
    this.uploading.set(new Set(todo));
    // One after the other: several large files at once would only wait for each other.
    for (const f of todo) {
      try {
        const file = await f.get().catch((e: unknown) => Promise.reject(localError(e)));
        const up = await firstValueFrom(this.api.upload(this.group(), file));
        if (this.request() !== request) return null;
        this.sent.set(f, up);
      } catch (e) {
        if (this.request() !== request) return null;
        this.errors.update((m) => new Map(m).set(f, errorMessage(e)));
      }
      this.uploading.update((s) => new Set([...s].filter((x) => x !== f)));
    }
    return files.every((f) => this.sent.has(f)) ? files.map((f) => this.sent.get(f)!) : null;
  }

  private async attach(uploaded: UploadedFile[], folder: RegisterHandoff['folder']): Promise<void> {
    const document = this.document()!;
    const role = this.role();
    this.saving.set(true);
    try {
      // The list as it is now: whatever is missing from it would be removed from the document.
      const form = await firstValueFrom(this.api.editForm(this.group(), document.Id));
      const r = await firstValueFrom(this.api.edit(document.Id, { GroupId: this.group(), Values: { [role]: [...filesOf(form, role), ...uploaded] } }));
      if (r.DocumentId) this.attached.emit({ document, files: uploaded.length, folder });
      else this.problem.set((r.Errors ?? []).map((e) => e.Message).join(' ') || 'Το συνημμένο δεν αποθηκεύτηκε.');
    } catch (e) {
      this.problem.set(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected readonly info = typeInfo;
  protected readonly size = fileSize;
  protected readonly count = countLabel;
  protected readonly message = errorMessage;
}

function filesOf(form: RegisterForm, key: Role): UploadedFile[] {
  const f = form.Fields.find((x) => x.Key === key);
  return f?.Kind === 'files' && 'Value' in f && Array.isArray(f.Value) ? f.Value : [];
}
