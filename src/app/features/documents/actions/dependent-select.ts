import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { DocumentsApi } from '../../../core/documents-api';
import { SelectField } from '../../../core/documents-models';
import { errorMessage } from '../../../core/http';
import { Session } from '../../../core/session';

/**
 * A choice whose options depend on another field of the form (the services that may own a
 * type of case, the users of the service): asked again when that field changes. A value the new options do
 * not have is dropped.
 */
@Component({
  selector: 'app-dependent-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <select
      class="input"
      [id]="inputId()"
      [disabled]="!parent() || loaded.isLoading()"
      (change)="valueChange.emit($any($event.target).value === '' ? null : +$any($event.target).value)"
      [attr.aria-busy]="loaded.isLoading() || null"
      [attr.aria-invalid]="invalid() || null"
      [attr.aria-describedby]="describedBy()"
    >
      @if (value() === null) {
        <option value="" selected>{{ loaded.isLoading() ? 'Φόρτωση…' : '-- Επιλέξτε --' }}</option>
      } @else if (!field().Required && !hasNone()) {
        <option value="">-- Επιλέξτε --</option>
      }
      @for (o of options(); track o.Id) {
        <option [value]="o.Id" [selected]="o.Id === value()">{{ o.Label }}</option>
      }
    </select>
    @if (loaded.error()) {
      <p class="field-err" role="alert">Οι επιλογές δεν φορτώθηκαν. {{ errorMessage(loaded.error()) }}</p>
    } @else if (loaded.hasValue() && parent() && !options().length) {
      <p class="none" role="status">Δεν υπάρχουν επιλογές.</p>
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-1); }
    .input { width: 100%; }
    .field-err { margin: 0; color: var(--notice-dark); font-size: var(--fs-small); }
    .none { margin: 0; color: var(--secondary); font-size: var(--fs-small); }
  `,
})
export class DependentSelect {
  private readonly api = inject(DocumentsApi);
  private readonly session = inject(Session);

  readonly field = input.required<SelectField>();
  readonly parent = input.required<number | null>();
  readonly value = input.required<number | null>();
  readonly inputId = input.required<string>();
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);
  readonly valueChange = output<number | null>();

  protected readonly errorMessage = errorMessage;
  protected readonly loaded = rxResource({
    params: () => {
      const [groupId, parent, source] = [this.session.groupId(), this.parent(), this.field().Source];
      return groupId && parent && source ? { groupId, parent, source } : undefined;
    },
    stream: ({ params }) => this.api.lookup(params.groupId, params.source, '', params.parent),
  });
  /** The fixed options of the field («Αταξινόμητα»), then the loaded ones. */
  protected readonly options = computed(() => [...this.field().Options, ...(this.loaded.hasValue() ? this.loaded.value() : [])]);
  protected readonly hasNone = computed(() => this.field().Options.some((o) => o.Id === 0));

  constructor() {
    effect(() => {
      if (!this.loaded.hasValue()) return;
      const options = this.options();
      const f = this.field();
      untracked(() => {
        const now = this.value();
        if (now !== null && options.some((o) => o.Id === now)) return;
        const preset = options.find((o) => o.Id === f.Value)?.Id;
        const next = preset ?? (this.hasNone() ? 0 : f.Required && options.length === 1 ? options[0].Id : null);
        if (next !== now) this.valueChange.emit(next);
      });
    });
  }
}
