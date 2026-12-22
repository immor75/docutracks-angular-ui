import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Icon } from './icon';

/** ISO calendar date (YYYY-MM-DD) helpers, all in local time. */
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const valid = (y: number, m: number, d: number) => {
  const t = new Date(y, m - 1, d);
  return y >= 1900 && y <= 2999 && t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
};
const todayIso = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth() + 1, t.getDate());
};

/** ISO (YYYY-MM-DD…) → dd/mm/yyyy, '' when empty or unreadable. */
export function isoToDisplay(v: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * Typed text → ISO date. Accepts dd/mm/yyyy (also with . or -), d/m/yy, ddmmyyyy, ISO yyyy-mm-dd,
 * d/m (this year) and «σήμερα». `complete` = only a full day, month and year (used while typing).
 * Returns '' for empty text and null for text that is not a date.
 */
export function parseTyped(text: string, complete = false): string | null {
  const s = text.trim().toLocaleLowerCase('el');
  if (!s) return '';
  if (!complete && (s === 'σήμερα' || s === 'σημερα')) return todayIso();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return valid(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
  m = /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (m) return valid(+m[3], +m[2], +m[1]) ? iso(+m[3], +m[2], +m[1]) : null;
  m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(s);
  if (!m) return null;
  if (complete && m[3]?.length !== 4) return null;
  const y = m[3] === undefined ? new Date().getFullYear() : m[3].length === 2 ? 2000 + +m[3] : +m[3];
  return valid(y, +m[2], +m[1]) ? iso(y, +m[2], +m[1]) : null;
}

const monthFmt = new Intl.DateTimeFormat('el-GR', { month: 'long', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const WEEKDAYS = ['Δε', 'Τρ', 'Τε', 'Πε', 'Πα', 'Σα', 'Κυ'];

let nextId = 0;

/**
 * Date field in Greek format (dd/mm/yyyy) with a calendar popover. Replaces <input type="date">,
 * whose format follows the browser's language and showed mm/dd/yyyy on English browsers.
 * The value in and out is an ISO date (YYYY-MM-DD) or null.
 */
@Component({
  selector: 'app-date-input',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="di">
      <input
        #field
        class="input"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        placeholder="ηη/μμ/εεεε"
        [id]="inputId() || autoId"
        [value]="text()"
        [attr.aria-label]="ariaLabel() || null"
        [attr.aria-invalid]="invalid() || bad() || null"
        [attr.aria-describedby]="describedBy() || null"
        [attr.title]="bad() ? 'Η ημερομηνία δεν είναι έγκυρη (ηη/μμ/εεεε).' : null"
        (input)="onInput($event)"
        (blur)="onBlur()"
        (keydown)="onFieldKey($event)"
      />
      <button
        #trigger
        type="button"
        class="cal-btn"
        [attr.popovertarget]="popId"
        [attr.aria-label]="'Ημερολόγιο' + (ariaLabel() ? ': ' + ariaLabel() : '')"
        aria-haspopup="dialog"
        title="Επιλογή από ημερολόγιο"
      >
        <app-icon name="calendar" [size]="16" />
      </button>
    </div>
    <div #pop [id]="popId" popover class="cal" role="dialog" aria-label="Επιλογή ημερομηνίας" (toggle)="onToggle($event)">
      <div class="cal-head">
        <button type="button" class="nav" aria-label="Προηγούμενος μήνας" (click)="shift(-1)"><app-icon name="chevron-left" [size]="16" /></button>
        <strong aria-live="polite">{{ monthLabel() }}</strong>
        <button type="button" class="nav" aria-label="Επόμενος μήνας" (click)="shift(1)"><app-icon name="chevron-right" [size]="16" /></button>
      </div>
      <table role="grid" [attr.aria-label]="monthLabel()">
        <thead>
          <tr>@for (w of weekdays; track w) {<th scope="col" [attr.abbr]="w">{{ w }}</th>}</tr>
        </thead>
        <tbody>
          @for (week of weeks(); track $index) {
            <tr>
              @for (d of week; track d.iso) {
                <td>
                  <button
                    type="button"
                    class="day"
                    [class.out]="!d.inMonth"
                    [class.today]="d.iso === today"
                    [attr.aria-selected]="d.iso === value() || null"
                    [attr.aria-label]="d.label"
                    [attr.aria-current]="d.iso === today ? 'date' : null"
                    [disabled]="d.disabled"
                    [tabIndex]="d.iso === focusIso() ? 0 : -1"
                    [attr.data-iso]="d.iso"
                    (click)="pick(d.iso)"
                    (keydown)="onGridKey($event)"
                  >{{ d.day }}</button>
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
      <div class="cal-foot">
        <button type="button" class="btn btn--ghost" (click)="pick(today)">Σήμερα</button>
        <button type="button" class="btn btn--ghost" (click)="clear()" [disabled]="!value()">Καθαρισμός</button>
      </div>
    </div>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .di { position: relative; }
    .di .input { width: 100%; padding-right: 36px; font-variant-numeric: tabular-nums; }
    .di .input[aria-invalid='true'] { border-color: var(--notice-dark); }
    .cal-btn {
      position: absolute; top: 50%; right: 2px; transform: translateY(-50%);
      display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: var(--r-sm);
      background: transparent; color: var(--secondary); cursor: pointer;
    }
    .cal-btn:hover { background: var(--hover); color: var(--body); }
    .cal-btn:focus-visible { outline: none; box-shadow: var(--focus); }
    .cal {
      position: fixed; inset: auto; margin: 0; padding: var(--s-3); width: 288px;
      border: 1px solid var(--shade-3); border-radius: var(--r-md); background: var(--white); box-shadow: var(--shadow-2);
    }
    .cal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--s-2); }
    .cal-head strong { font-size: var(--fs-small); font-weight: 600; text-transform: capitalize; }
    .nav, .day {
      display: grid; place-items: center; border: 0; border-radius: var(--r-sm); background: transparent; cursor: pointer; color: var(--body);
    }
    .nav { width: 32px; height: 32px; }
    .nav:hover, .day:hover:not(:disabled) { background: var(--hover); }
    .nav:focus-visible, .day:focus-visible { outline: none; box-shadow: var(--focus); }
    table { width: 100%; border-collapse: collapse; }
    th { padding: 0 0 var(--s-1); font-size: var(--fs-tiny); font-weight: 500; color: var(--secondary); text-align: center; }
    td { padding: 1px; text-align: center; }
    .day { width: 36px; height: 34px; margin: auto; font-size: var(--fs-small); font-variant-numeric: tabular-nums; }
    .day.out { color: var(--shade-6); }
    .day.today { font-weight: 700; box-shadow: inset 0 0 0 1px var(--accent); }
    .day[aria-selected='true'] { background: var(--accent-dark); color: var(--white); }
    .day:disabled { color: var(--shade-4); cursor: default; }
    .cal-foot { display: flex; justify-content: space-between; margin-top: var(--s-2); }
    .cal-foot .btn { min-height: 32px; }
  `,
})
export class DateInput {
  /** ISO date (YYYY-MM-DD); time parts are ignored. */
  readonly value = input<string | null | undefined>(null);
  readonly min = input<string | null | undefined>(null);
  readonly max = input<string | null | undefined>(null);
  readonly inputId = input<string>('');
  readonly ariaLabel = input<string>('');
  readonly describedBy = input<string | null | undefined>(null);
  readonly invalid = input(false);
  /** ISO date, or null when cleared. Fires on a complete date while typing, on blur and on a calendar pick. */
  readonly dateChange = output<string | null>();

  protected readonly weekdays = WEEKDAYS;
  protected readonly today = todayIso();
  protected readonly autoId = `di-${++nextId}`;
  protected readonly popId = `di-pop-${nextId}`;
  protected readonly text = signal('');
  protected readonly bad = signal(false);
  /** First day of the month shown in the calendar. */
  private readonly view = signal(this.today.slice(0, 8) + '01');
  protected readonly focusIso = signal(this.today);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly pop = viewChild.required<ElementRef<HTMLElement>>('pop');
  /** Last value sent out, so the echo from the parent does not overwrite what is being typed. */
  private sent: string | null | undefined = undefined;

  constructor() {
    effect(() => {
      const v = (this.value() ?? '').slice(0, 10);
      if (v === (this.sent ?? '') && document.activeElement === this.field().nativeElement) return;
      this.text.set(isoToDisplay(v));
      this.bad.set(false);
    });
  }

  protected readonly monthLabel = computed(() => {
    const [y, m] = this.view().split('-').map(Number);
    return monthFmt.format(new Date(y, m - 1, 1));
  });

  protected readonly weeks = computed(() => {
    const [y, m] = this.view().split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7));
    const min = this.min()?.slice(0, 10) || null;
    const max = this.max()?.slice(0, 10) || null;
    const weeks: { iso: string; day: number; inMonth: boolean; disabled: boolean; label: string }[][] = [];
    for (let w = 0; w < 6; w++) {
      const row = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
        const id = iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
        row.push({
          iso: id,
          day: d.getDate(),
          inMonth: d.getMonth() === m - 1,
          disabled: (!!min && id < min) || (!!max && id > max),
          label: dayFmt.format(d),
        });
      }
      weeks.push(row);
    }
    return weeks;
  });

  protected onInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    const prev = this.text();
    let v = el.value;
    // Auto-insert the slashes while typing digits forwards: 23 → 23/, 23/10 → 23/10/.
    if (v.length > prev.length && /^\d{2}$|^\d{1,2}\/\d{2}$/.test(v)) v += '/';
    if (v !== el.value) el.value = v;
    this.text.set(v);
    this.bad.set(false);
    const parsed = parseTyped(v, true);
    if (parsed) this.emit(parsed);
    else if (parsed === '') this.emit(null);
  }

  protected onBlur(): void {
    const parsed = parseTyped(this.text());
    if (parsed === null) {
      this.bad.set(true);
      return;
    }
    this.text.set(isoToDisplay(parsed));
    this.emit(parsed || null);
  }

  protected onFieldKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault();
      this.pop().nativeElement.showPopover();
    }
  }

  protected onToggle(event: Event): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    const start = (this.value() ?? '').slice(0, 10) || this.today;
    this.focusIso.set(start);
    this.view.set(start.slice(0, 8) + '01');
    const pop = this.pop().nativeElement;
    const r = this.field().nativeElement.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    pop.style.top = `${r.bottom + 4 + h <= window.innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - 4 - h)}px`;
    queueMicrotask(() => this.focusDay());
  }

  protected shift(months: number): void {
    const [y, m] = this.view().split('-').map(Number);
    const d = new Date(y, m - 1 + months, 1);
    this.view.set(iso(d.getFullYear(), d.getMonth() + 1, 1));
    const fd = Number(this.focusIso().slice(8, 10));
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    this.focusIso.set(iso(d.getFullYear(), d.getMonth() + 1, Math.min(fd, last)));
  }

  protected onGridKey(event: KeyboardEvent): void {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const [y, m, d] = this.focusIso().split('-').map(Number);
    let next: Date | null = null;
    if (event.key in step) next = new Date(y, m - 1, d + step[event.key]);
    else if (event.key === 'PageUp') next = new Date(y, m - 2, Math.min(d, new Date(y, m - 1, 0).getDate()));
    else if (event.key === 'PageDown') next = new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
    else if (event.key === 'Home') next = new Date(y, m - 1, d - ((new Date(y, m - 1, d).getDay() + 6) % 7));
    else if (event.key === 'End') next = new Date(y, m - 1, d + 6 - ((new Date(y, m - 1, d).getDay() + 6) % 7));
    if (!next) return;
    event.preventDefault();
    const id = iso(next.getFullYear(), next.getMonth() + 1, next.getDate());
    this.focusIso.set(id);
    if (id.slice(0, 7) !== this.view().slice(0, 7)) this.view.set(id.slice(0, 8) + '01');
    queueMicrotask(() => this.focusDay());
  }

  protected pick(id: string): void {
    this.text.set(isoToDisplay(id));
    this.bad.set(false);
    this.emit(id);
    this.close();
  }

  protected clear(): void {
    this.text.set('');
    this.bad.set(false);
    this.emit(null);
    this.close();
  }

  private close(): void {
    this.pop().nativeElement.hidePopover();
    this.trigger().nativeElement.focus();
  }

  private focusDay(): void {
    this.pop().nativeElement.querySelector<HTMLElement>(`[data-iso="${this.focusIso()}"]`)?.focus();
  }

  private emit(v: string | null): void {
    if ((v ?? '') === (this.value() ?? '').slice(0, 10)) return;
    this.sent = v;
    this.dateChange.emit(v);
  }
}
