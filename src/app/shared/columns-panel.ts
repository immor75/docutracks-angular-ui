import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Icon } from '../ui/icon';

export interface ColumnChoice {
  key: string;
  label: string;
}

/**
 * «Στήλες»: which columns a list shows and how dense its rows are, kept on this device.
 * The same panel for Έγγραφα and Υποθέσεις; the page opens it with popovertarget="<panelId>".
 */
@Component({
  selector: 'app-columns-panel',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [id]="panelId()" class="panel" popover>
      <h2 class="title">Στήλες</h2>
      <p class="note">{{ note() }}</p>
      <fieldset class="density">
        <legend>Πυκνότητα γραμμών</legend>
        <div class="seg">
          <button type="button" class="seg__btn" [attr.aria-pressed]="!compact()" (click)="compactChange.emit(false)">Άνετη</button>
          <button type="button" class="seg__btn" [attr.aria-pressed]="compact()" (click)="compactChange.emit(true)">Συμπαγής</button>
        </div>
      </fieldset>
      <ul>
        @for (c of columns(); track c.key) {
          <li>
            <label class="check">
              <input type="checkbox" [checked]="chosen().includes(c.key)" (change)="columnToggle.emit(c.key)" />
              {{ c.label }}
            </label>
          </li>
        }
      </ul>
      <div class="end">
        <button type="button" class="btn btn--ghost" (click)="resetColumns.emit()">Προεπιλογή</button>
        @if (classicHref(); as href) {
          <a class="btn btn--ghost" [href]="href"><app-icon name="external" [size]="16" /> {{ classicLabel() }}</a>
        }
      </div>
    </div>
  `,
  styles: `
    :host { display: contents; }
    .panel {
      position: fixed; inset: auto; top: calc(var(--header-h) + 104px); right: var(--s-4); margin: 0;
      width: min(320px, calc(100vw - 2 * var(--s-4))); max-height: calc(100dvh - var(--header-h) - 120px); overflow: auto;
      padding: var(--s-4); border: 1px solid var(--shade-3); border-radius: var(--r-lg); background: var(--white); box-shadow: var(--shadow-2);
    }
    .title { margin: 0; font-size: var(--fs-h4); font-weight: 600; }
    .note { margin: var(--s-1) 0 var(--s-3); color: var(--secondary); font-size: var(--fs-small); }
    .density { margin: 0 0 var(--s-3); padding: 0; border: 0; }
    .density legend { margin-bottom: var(--s-1); font-size: var(--fs-small); color: var(--secondary); }
    .density .seg { display: flex; }
    .density .seg__btn { flex: 1; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
    .end { display: flex; justify-content: space-between; gap: var(--s-2); margin-top: var(--s-4); }
  `,
})
export class ColumnsPanel {
  readonly panelId = input('columns-panel');
  readonly note = input('Ισχύουν σε όλους τους φακέλους, σε αυτή τη συσκευή.');
  /** The columns the user may hide or show (not the one that is always there). */
  readonly columns = input.required<ColumnChoice[]>();
  readonly chosen = input.required<readonly string[]>();
  readonly compact = input(false);
  readonly classicHref = input<string | null>(null);
  readonly classicLabel = input('Κλασικός κατάλογος');

  readonly columnToggle = output<string>();
  readonly compactChange = output<boolean>();
  readonly resetColumns = output<void>();
}
