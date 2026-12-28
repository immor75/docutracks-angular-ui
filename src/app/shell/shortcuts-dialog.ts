import { ChangeDetectionStrategy, Component, ElementRef, viewChild } from '@angular/core';
import { Icon } from '../ui/icon';

/** The keyboard shortcuts of the lists and views, opened with «?». */
export const SHORTCUTS: { group: string; keys: string[]; text: string }[] = [
  { group: 'Λίστες', keys: ['/'], text: 'Αναζήτηση' },
  { group: 'Λίστες', keys: ['↑', '↓'], text: 'Μετακίνηση στις γραμμές' },
  { group: 'Λίστες', keys: ['Enter'], text: 'Άνοιγμα' },
  { group: 'Λίστες', keys: ['x'], text: 'Επιλογή εγγράφου' },
  { group: 'Λίστες', keys: ['s'], text: 'Σημαντικό' },
  { group: 'Λίστες', keys: ['n'], text: 'Νέα υπόθεση' },
  { group: 'Προβολή', keys: ['j', 'k'], text: 'Επόμενο, προηγούμενο' },
  { group: 'Προβολή', keys: ['f'], text: 'Μεγέθυνση, σμίκρυνση' },
  { group: 'Προβολή', keys: ['s'], text: 'Σημαντικό' },
  { group: 'Προβολή', keys: ['u'], text: 'Μη αναγνωσμένο, πίσω στη λίστα' },
  { group: 'Προβολή', keys: ['Esc'], text: 'Κλείσιμο' },
  { group: 'Ο φάκελός μου', keys: ['F2'], text: 'Μετονομασία' },
  { group: 'Ο φάκελός μου', keys: ['Alt', 'N'], text: 'Νέος φάκελος' },
  { group: 'Ο φάκελός μου', keys: ['Alt', '↑'], text: 'Στον επάνω φάκελο' },
  { group: 'Ο φάκελός μου', keys: ['Ctrl', 'X'], text: 'Αποκοπή' },
  { group: 'Ο φάκελός μου', keys: ['Ctrl', 'C'], text: 'Αντιγραφή' },
  { group: 'Ο φάκελός μου', keys: ['Ctrl', 'V'], text: 'Επικόλληση' },
  { group: 'Ο φάκελός μου', keys: ['Delete'], text: 'Διαγραφή ή αφαίρεση' },
  { group: 'Φόρμες', keys: ['Ctrl', 'S'], text: 'Αποθήκευση ή καταχώριση' },
  { group: 'Παντού', keys: ['?'], text: 'Αυτός ο κατάλογος' },
];

@Component({
  selector: 'app-shortcuts-dialog',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="dlg" aria-labelledby="sc-title" closedby="any">
      <header class="dlg__head">
        <h2 id="sc-title">Συντομεύσεις πληκτρολογίου</h2>
        <button type="button" class="btn btn--ghost btn--icon" (click)="dlg.close()" aria-label="Κλείσιμο">
          <app-icon name="close" />
        </button>
      </header>
      @for (g of groups; track g) {
        <h3 class="eyebrow">{{ g }}</h3>
        <dl class="list">
          @for (s of of(g); track s.text) {
            <div>
              <dt>
                @for (k of s.keys; track k; let last = $last) {
                  <kbd>{{ k }}</kbd>
                  @if (!last) {
                    <span class="sep">{{ ['Ctrl', 'Alt'].includes(s.keys[0]) ? '+' : '/' }}</span>
                  }
                }
              </dt>
              <dd>{{ s.text }}</dd>
            </div>
          }
        </dl>
      }
    </dialog>
  `,
  styles: `
    .dlg {
      width: min(480px, calc(100vw - 32px)); max-height: min(80dvh, 640px); padding: var(--s-4) var(--s-5) var(--s-5);
      border: 0; border-radius: var(--r-lg); box-shadow: var(--shadow-2); color: var(--body);
    }
    .dlg::backdrop { background: rgba(0, 0, 0, 0.32); }
    .dlg__head { display: flex; align-items: center; justify-content: space-between; }
    h2 { margin: 0; font-size: var(--fs-h4); line-height: var(--lh-h4); }
    .eyebrow { margin: var(--s-4) 0 var(--s-2); }
    .list { display: grid; gap: var(--s-2); margin: 0; }
    .list div { display: grid; grid-template-columns: 120px 1fr; align-items: center; gap: var(--s-3); }
    dd { margin: 0; font-size: var(--fs-small); }
    kbd {
      display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 6px;
      border: 1px solid var(--shade-4); border-bottom-width: 2px; border-radius: var(--r-sm); background: var(--shade-1alt);
      font: 500 var(--fs-tiny)/1 var(--font);
    }
    .sep { margin: 0 4px; color: var(--secondary); font-size: var(--fs-tiny); }
  `,
})
export class ShortcutsDialog {
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly groups = [...new Set(SHORTCUTS.map((s) => s.group))];
  protected of(group: string) {
    return SHORTCUTS.filter((s) => s.group === group);
  }

  open(): void {
    const d = this.dlg().nativeElement;
    if (!d.open) d.showModal();
  }
}
