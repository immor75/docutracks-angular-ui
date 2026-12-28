import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Observable } from 'rxjs';
import { LookupItem, MailLine, MailRecipientsField } from '../../../core/documents-models';
import { LookupPicker } from '../../../shared/lookup-picker';
import { Icon } from '../../../ui/icon';

/**
 * The external recipients of «Αποστολή», one list (αποδέκτες, κοινοποιήσεις, συναλλασσόμενοι):
 * who will get an e-mail and at which address, who has it already, which files each one gets.
 */
@Component({
  selector: 'app-mail-recipients',
  imports: [Icon, LookupPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (value().length) {
      <ul class="lines" [attr.aria-labelledby]="labelId()">
        @for (l of value(); track $index; let i = $index) {
          <li>
            <div class="head">
              <span class="name">{{ l.Name }}</span>
              @if (l.Sent) {
                <span class="badge">Έχει σταλεί</span>
              }
              @if (l.Note) {
                <span class="badge">{{ l.Note }}</span>
              }
              @if (field().AllowNew && !l.Sent) {
                <button type="button" class="btn btn--ghost btn--icon" (click)="remove(i)" [attr.aria-label]="'Αφαίρεση ' + l.Name">
                  <app-icon name="close" [size]="16" />
                </button>
              }
            </div>
            @if (field().AllowNew && !l.Sent && (l.Emails ?? []).length > 1) {
              <select
                class="input"
                [attr.aria-label]="'E-mail για ' + l.Name"
                (change)="change(i, { Email: $any($event.target).value })"
              >
                @for (e of l.Emails; track e) {
                  <option [value]="e" [selected]="e === l.Email">{{ e }}</option>
                }
              </select>
            } @else if (l.Email) {
              <span class="mail">{{ l.Email }}</span>
            } @else if (!l.Note) {
              <span class="mail none"><app-icon name="alert" [size]="14" /> Δεν έχει e-mail, οπότε δεν θα του σταλεί μήνυμα.</span>
            }
            @if (l.CanResend) {
              <label class="check">
                <input type="checkbox" [checked]="l.Resend" (change)="change(i, { Resend: $any($event.target).checked })" />
                Αποστολή ξανά<span class="sr-only"> σε {{ l.Name }}</span>
              </label>
            }
            @if (field().Files?.length && l.Email && (!l.Sent || l.Resend)) {
              <details>
                <summary>{{ filesLabel(l) }}<span class="sr-only"> για {{ l.Name }}</span></summary>
                @for (f of field().Files; track f.Id) {
                  <label class="check">
                    <input type="checkbox" [checked]="has(l, f.Id)" (change)="toggleFile(i, f.Id)" />
                    <span>{{ f.Label }}</span>
                  </label>
                }
              </details>
            }
          </li>
        }
      </ul>
    } @else {
      <p class="empty">Κανένας αποδέκτης.</p>
    }
    @if (field().AllowNew) {
      <app-lookup-picker
        [search]="search()"
        [keep]="false"
        [inputId]="inputId()"
        [describedBy]="describedBy()"
        [placeholder]="'Προσθήκη επαφής…'"
        (picked)="add($event)"
      />
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-2); min-width: 0; }
    .lines { display: grid; margin: 0; padding: 0; list-style: none; border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    li { display: grid; gap: var(--s-1); padding: var(--s-2) var(--s-3); }
    li + li { border-top: 1px solid var(--shade-3); }
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); min-height: 28px; }
    .name { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; font-size: var(--fs-small); font-weight: 500; }
    .mail { display: flex; align-items: center; gap: var(--s-1); color: var(--secondary); font-size: var(--fs-small); overflow-wrap: anywhere; }
    .none { color: var(--notice-dark); }
    .badge { padding: 0 8px; border-radius: var(--r-pill); background: var(--shade-2); color: var(--secondary-dark); font-size: var(--fs-tiny); }
    .check { display: flex; align-items: center; gap: var(--s-2); min-height: 28px; font-size: var(--fs-small); }
    .check input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
    .check span:not(.sr-only) { min-width: 0; overflow-wrap: anywhere; }
    summary { width: fit-content; color: var(--accent-darker); font-size: var(--fs-small); cursor: pointer; }
    .input { width: 100%; }
    .empty { margin: 0; color: var(--secondary); font-size: var(--fs-small); }
  `,
})
export class MailRecipients {
  readonly field = input.required<MailRecipientsField>();
  readonly value = input.required<MailLine[]>();
  readonly search = input.required<(text: string) => Observable<LookupItem[]>>();
  readonly inputId = input.required<string>();
  readonly labelId = input.required<string>();
  readonly describedBy = input<string | null>(null);
  readonly valueChange = output<MailLine[]>();

  private readonly all = computed(() => (this.field().Files ?? []).map((f) => f.Id));

  /** `Files` null means all of them. */
  protected has = (l: MailLine, id: number): boolean => !l.Files || l.Files.includes(id);

  protected filesLabel(l: MailLine): string {
    const n = this.all().length;
    const k = l.Files?.length ?? n;
    return k === n ? 'Αρχεία: όλα' : `Αρχεία: ${k} από ${n}`;
  }

  protected add(c: LookupItem): void {
    const emails = c.Emails ?? [];
    if (this.value().some((l) => l.Id === c.Id && !l.Sent)) return;
    // Before those already sent, as they are listed.
    const line: MailLine = { Id: c.Id, Name: c.Label, Email: emails[0] ?? null, Emails: emails };
    this.valueChange.emit([...this.value().filter((l) => !l.Sent), line, ...this.value().filter((l) => l.Sent)]);
  }

  protected remove(index: number): void {
    this.valueChange.emit(this.value().filter((_, i) => i !== index));
  }

  protected change(index: number, part: Partial<MailLine>): void {
    this.valueChange.emit(this.value().map((l, i) => (i === index ? { ...l, ...part } : l)));
  }

  protected toggleFile(index: number, id: number): void {
    const now = this.value()[index].Files ?? this.all();
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    this.change(index, { Files: next.length === this.all().length ? null : next });
  }
}
