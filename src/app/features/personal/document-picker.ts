import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { DocumentsApi } from '../../core/documents-api';
import { DOCUMENT_TYPES, DocumentRow } from '../../core/documents-models';
import { errorMessage } from '../../core/http';
import { Session } from '../../core/session';
import { formatDate } from '../../shared/format';
import { Icon } from '../../ui/icon';

const PAGE = 30;
let seq = 0;

/** Search in the documents of the group and choose one or more. The choice stays while the search changes. */
@Component({
  selector: 'app-document-picker',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="search">
      <app-icon name="search" [size]="18" />
      <input #q type="search" autocomplete="off" aria-label="Αναζήτηση εγγράφων" placeholder="Θέμα ή αριθμός πρωτοκόλλου" [value]="text()" (input)="type(q.value)" />
    </div>
    @if (found.error(); as e) {
      <p class="note" role="alert">{{ message(e) }}</p>
    } @else if (found.isLoading()) {
      <div class="rows" role="status" aria-label="Φόρτωση">
        @for (w of [60, 45, 70, 50]; track $index) {
          <span class="skel" [style.width.%]="w"></span>
        }
      </div>
    } @else {
      <ul class="rows" aria-label="Έγγραφα">
        @for (d of rows(); track d.IdDocumentCopy) {
          <li>
            <label>
              <input [type]="multi() ? 'checkbox' : 'radio'" [name]="name" [checked]="picked().has(d.IdDocumentCopy)" (change)="toggle(d)" />
              <span class="text">
                <span class="title">{{ d.Title || '(χωρίς θέμα)' }}</span>
                <small>{{ types[d.Type] }} · {{ d.ProtocolText || 'χωρίς πρωτόκολλο' }} · {{ formatDate(d.IssueDate) }}</small>
              </span>
            </label>
          </li>
        } @empty {
          <li class="note">Δεν βρέθηκαν έγγραφα.</li>
        }
      </ul>
      @if (total() > rows().length) {
        <p class="note">Εμφανίζονται τα {{ rows().length }} πιο πρόσφατα από {{ total() }}. Γράψτε κάτι από το θέμα για να τα περιορίσετε.</p>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); }
    .search { display: flex; align-items: center; gap: var(--s-2); padding: 0 var(--s-3); border: 1px solid var(--shade-4); border-radius: var(--r-md); color: var(--shade-6); }
    .search:focus-within { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
    .search input { flex: 1; min-width: 0; height: 40px; border: 0; background: none; }
    .search input:focus { outline: none; box-shadow: none; }
    .rows { height: var(--rows, min(52dvh, 440px)); margin: 0; padding: var(--s-1); overflow: auto; list-style: none; border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    .rows > .skel { margin: var(--s-4) var(--s-3); }
    label { display: flex; align-items: center; gap: var(--s-3); min-height: 48px; padding: 4px var(--s-3); border-radius: var(--r-sm); cursor: pointer; }
    label:hover { background: var(--hover); }
    label:has(:checked) { background: var(--accent-tint-strong); }
    label input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
    .text { min-width: 0; display: grid; }
    .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-small); }
    small { color: var(--secondary); font-size: var(--fs-tiny); line-height: var(--lh-tiny); }
    label:has(:checked) small { color: var(--secondary-dark); }
    .note { margin: 0; color: var(--secondary); font-size: var(--fs-small); }
    li.note { padding: var(--s-4); }
  `,
})
export class DocumentPicker {
  private readonly api = inject(DocumentsApi);
  private readonly session = inject(Session);

  /** Each new value starts over: nothing chosen, no search. Null: not on screen. */
  readonly for = input<unknown>(null);
  readonly multi = input(true);
  readonly chosen = output<DocumentRow[]>();

  protected readonly name = `doc-pick-${++seq}`;
  protected readonly text = signal('');
  private readonly asked = signal('');
  protected readonly picked = signal<ReadonlyMap<number, DocumentRow>>(new Map());

  protected readonly found = rxResource({
    params: () => (this.for() && this.session.groupId() ? { group: this.session.groupId()!, text: this.asked() } : undefined),
    stream: ({ params }) =>
      this.api.search({
        GroupId: params.group,
        FolderKey: '0.0.GroupOwned',
        // 9: everywhere (title, protocol, …). 6: no limit of dates.
        Search: params.text ? { Text: params.text, Type: 9 } : null,
        Period: { Range: 6 },
        Sort: { Column: 'IssueDate', Direction: 'desc' },
        PageNumber: 1,
        PageSize: PAGE,
      }),
  });
  protected readonly rows = computed<DocumentRow[]>(() => (this.found.hasValue() ? this.found.value().Data : []));
  protected readonly total = computed(() => (this.found.hasValue() ? this.found.value().Page.TotalElements : 0));

  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      if (!this.for()) return;
      untracked(() => {
        this.text.set('');
        this.asked.set('');
        this.picked.set(new Map());
      });
    });
  }

  protected type(value: string): void {
    this.text.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.asked.set(value.trim()), 300);
  }

  protected toggle(d: DocumentRow): void {
    const next = new Map(this.multi() ? this.picked() : []);
    if (!next.delete(d.IdDocumentCopy)) next.set(d.IdDocumentCopy, d);
    this.picked.set(next);
    this.chosen.emit([...next.values()]);
  }

  protected readonly types = DOCUMENT_TYPES;
  protected readonly formatDate = formatDate;
  protected readonly message = errorMessage;
}
