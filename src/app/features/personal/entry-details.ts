import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { DocumentsApi } from '../../core/documents-api';
import { countLabel } from '../../shared/explorer/explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerItem } from '../../shared/explorer/explorer-models';
import { fileSize, formatDate } from '../../shared/format';
import { Icon } from '../../ui/icon';
import { LocalFile } from './local-disk';
import { canPreview, localOf } from './local-map';
import { PersonalItem } from './personal-map';

/** The details pane: the selected document or folder, else the folder on screen. */
@Component({
  selector: 'app-entry-details',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (selection().length > 1) {
      <app-icon class="big" name="copy" [size]="48" />
      <h2>{{ selection().length }} επιλεγμένα</h2>
      <p class="hint">{{ mix() }}</p>
    } @else if (entry(); as e) {
      <app-icon [class]="e.kind === 'folder' && !e.root ? 'big ex-folder' : 'big'" [name]="e.icon ?? 'folder'" [size]="48" />
      <h2>{{ e.name }}</h2>
      <dl>
        @if (e.kind === 'folder') {
          @if (!e.root && !e.foreign) {
            <div><dt>Έγγραφα</dt><dd>{{ e.count ?? 0 }}</dd></div>
            <div><dt>Τροποποιήθηκε</dt><dd>{{ formatDate(e.modified) }}</dd></div>
            <div><dt>Κοινή χρήση</dt><dd>{{ e.shared ? 'Ναι' : 'Όχι' }}</dd></div>
          }
        } @else {
          <div><dt>Τύπος</dt><dd>{{ e.type }}</dd></div>
          @if (e.number) {
            <div><dt>Αρ. πρωτοκόλλου</dt><dd>{{ e.number }}</dd></div>
          }
          <div><dt>Ημερομηνία</dt><dd>{{ formatDate(e.modified) }}</dd></div>
          @if (view.hasValue()) {
            @let v = view.value();
            @if (v.Kind) {
              <div><dt>Είδος</dt><dd>{{ v.Kind }}</dd></div>
            }
            @if (v.Sender) {
              <div><dt>Αποστολέας</dt><dd>{{ v.Sender }}</dd></div>
            }
            <div><dt>Κατάσταση</dt><dd>{{ v.Status }}</dd></div>
          }
        }
      </dl>
      @if (e.kind === 'item') {
        @if (view.isLoading()) {
          <span class="skel" style="width: 70%"></span><span class="skel" style="width: 45%"></span>
        } @else if (view.hasValue() && view.value().Files.length) {
          <h3>Αρχεία</h3>
          <ul>
            @for (f of view.value().Files; track f.Id) {
              <li><app-icon name="attachment" [size]="16" /><span [attr.title]="f.Name">{{ f.Name }}</span><small>{{ fileSize(f.Size) }}</small></li>
            }
          </ul>
        }
        @if (local(); as f) {
          <button type="button" class="btn btn--primary" (click)="register.emit(f)"><app-icon name="file-upload" [size]="18" /> Καταχώριση στο ΣΗΔΕ</button>
          @if (canPreview(f.name)) {
            <button type="button" class="btn" (click)="opened.emit(e)"><app-icon name="view" [size]="18" /> Προεπισκόπηση</button>
          }
          <p class="hint">Το αρχείο βρίσκεται μόνο στον υπολογιστή σας.</p>
        } @else {
        <button type="button" class="btn btn--primary" (click)="opened.emit(e)">
          <app-icon [name]="isDocument(e) ? 'file' : 'download'" [size]="18" /> {{ isDocument(e) ? 'Άνοιγμα εγγράφου' : 'Λήψη αρχείου' }}
        </button>
        }
      } @else if (!selection().length) {
        <p class="hint">{{ e.foreign ? 'Επιλέξτε ένα αρχείο για να το καταχωρίσετε.' : 'Επιλέξτε ένα έγγραφο για να δείτε τα στοιχεία του.' }}</p>
      }
    }
  `,
  styles: `
    :host { display: grid; align-content: start; gap: var(--s-3); padding: var(--s-5) var(--s-4); }
    .big { justify-self: center; }
    .big:not(.ex-folder) { color: var(--accent-dark); }
    h2 { margin: 0; font-size: var(--fs-body); line-height: var(--lh-body); font-weight: 600; text-align: center; overflow-wrap: anywhere; }
    h3 { margin: var(--s-2) 0 0; font-size: var(--fs-small); font-weight: 600; }
    dl { display: grid; gap: var(--s-2); margin: 0; font-size: var(--fs-small); line-height: var(--lh-small); }
    dl div { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: var(--s-2); }
    dt { color: var(--secondary); }
    dd { margin: 0; overflow-wrap: anywhere; }
    ul { display: grid; gap: var(--s-1); margin: 0; padding: 0; list-style: none; font-size: var(--fs-small); }
    li { display: flex; align-items: center; gap: var(--s-2); min-width: 0; }
    li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    small, .hint { color: var(--secondary); font-size: var(--fs-tiny); }
    .hint { margin: 0; text-align: center; font-size: var(--fs-small); }
  `,
})
export class EntryDetails {
  private readonly documents = inject(DocumentsApi);

  readonly selection = input.required<ExplorerEntry[]>();
  readonly folder = input<ExplorerFolder | null>(null);
  readonly opened = output<ExplorerItem>();
  readonly register = output<LocalFile>();

  protected readonly entry = computed(() => (this.selection().length === 1 ? this.selection()[0] : this.folder()));
  protected readonly local = computed(() => {
    const e = this.entry();
    return e ? localOf(e) : null;
  });
  protected readonly canPreview = canPreview;
  protected readonly mix = computed(() => {
    const folders = this.selection().filter((e) => e.kind === 'folder').length;
    const items = this.selection().length - folders;
    return [folders && countLabel(folders, 'φάκελος', 'φάκελοι'), items && countLabel(items, ...(this.selection().some(localOf) ? (['αρχείο', 'αρχεία'] as const) : (['έγγραφο', 'έγγραφα'] as const)))].filter(Boolean).join(', ');
  });

  /** An error here is not shown: the facts of the list are there anyway. */
  protected readonly view = rxResource({
    params: () => {
      const e = this.entry();
      return (e?.kind === 'item' && (e as PersonalItem).document) || undefined;
    },
    stream: ({ params }) => this.documents.document(params.GroupId, params.DocumentId),
  });

  protected readonly isDocument = (e: ExplorerItem) => !!(e as PersonalItem).document;
  protected readonly formatDate = formatDate;
  protected readonly fileSize = fileSize;
}
