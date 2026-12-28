import { ChangeDetectionStrategy, Component, ElementRef, input, model, output, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, of, switchMap, timer } from 'rxjs';
import { errorMessage } from '../core/http';
import { Icon } from '../ui/icon';

export interface LookupOption {
  Id: number;
  Label: string;
  /** Second line of a result, to tell two with the same name apart. */
  Detail?: string | null;
}

/**
 * Picks from a long catalogue the server searches: procedures of ΜΙΤΟΣ, documents by protocol
 * number, licences. Results are buttons under the box, as in the θεματικοί φάκελοι picker. One value
 * (`selected`), or, with `keep` off, only the `picked` event for a list the parent holds.
 */
@Component({
  selector: 'app-lookup-picker',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (selected(); as s) {
      <div class="picked">
        <span>{{ s.Label }}</span>
        <button type="button" class="btn btn--ghost btn--icon" (click)="clear()" [attr.aria-label]="'Αλλαγή: ' + s.Label">
          <app-icon name="close" [size]="16" />
        </button>
      </div>
    } @else {
      <div class="search">
        <app-icon name="search" [size]="16" />
        <input
          #box
          type="search"
          class="input"
          autocomplete="off"
          [placeholder]="placeholder()"
          [id]="inputId()"
          [attr.aria-describedby]="describedBy()"
          [attr.aria-invalid]="invalid() || null"
          [value]="q()"
          (input)="q.set($any($event.target).value)"
          (keydown.enter)="$event.preventDefault()"
        />
      </div>
      @if (q().trim().length >= min()) {
        <ul class="results" [attr.aria-label]="'Αποτελέσματα για ' + q().trim()" [attr.aria-busy]="results.isLoading()">
          @for (o of results.hasValue() ? results.value() : []; track o.Id) {
            <li><button type="button" class="opt" (click)="pick(o)">{{ o.Label }}@if (o.Detail) {<small>{{ o.Detail }}</small>}</button></li>
          } @empty {
            <li class="none" role="status">
              {{ results.isLoading() ? 'Αναζήτηση…' : results.error() ? errorMessage(results.error()) : 'Δεν βρέθηκαν αποτελέσματα.' }}
            </li>
          }
        </ul>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-2); }
    .picked {
      display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: 2px 4px 2px var(--s-3);
      border-radius: var(--r-md); background: var(--accent-tint); color: var(--accent-darker); font-size: var(--fs-small);
    }
    .picked span { min-width: 0; overflow-wrap: anywhere; }
    .search { position: relative; }
    .search app-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--secondary); pointer-events: none; }
    .search .input { width: 100%; padding-left: 32px; }
    .search .input[aria-invalid='true'] { border-color: var(--notice-dark); }
    .results { display: grid; max-height: 200px; overflow: auto; margin: 0; padding: var(--s-1); list-style: none; border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    .opt {
      display: block; width: 100%; padding: var(--s-1) var(--s-2); border: 0; border-radius: var(--r-sm); background: none;
      color: var(--body); text-align: left; font: inherit; font-size: var(--fs-small); cursor: pointer;
    }
    .opt:hover { background: var(--hover); }
    .opt small { display: block; color: var(--secondary); overflow-wrap: anywhere; }
    .none { padding: var(--s-1) var(--s-2); color: var(--secondary); font-size: var(--fs-small); }
  `,
})
export class LookupPicker<T extends LookupOption = LookupOption> {
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  /** Must be the same function while the catalogue is the same; a new one searches again. */
  readonly search = input.required<(text: string) => Observable<T[]>>();
  readonly min = input(2);
  readonly placeholder = input('Αναζήτηση…');
  readonly keep = input(true);
  readonly inputId = input.required<string>();
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);
  readonly selected = model<T | null>(null);
  readonly picked = output<T>();

  protected readonly errorMessage = errorMessage;
  protected readonly q = signal('');

  /** 300 ms after the last key. */
  protected readonly results = rxResource({
    params: () => ({ q: this.q().trim(), search: this.search(), min: this.min() }),
    stream: ({ params }) =>
      params.q.length >= params.min ? timer(300).pipe(switchMap(() => params.search(params.q))) : of([] as T[]),
  });

  protected pick(item: T): void {
    if (this.keep()) this.selected.set(item);
    this.picked.emit(item);
    this.q.set('');
  }

  protected clear(): void {
    this.selected.set(null);
    setTimeout(() => this.box()?.nativeElement.focus());
  }
}
