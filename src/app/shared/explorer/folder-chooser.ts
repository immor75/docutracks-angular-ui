import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { Sheet } from '../../ui/sheet';
import { countLabel } from './explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerTransfer, TransferMode } from './explorer-models';
import { ExplorerStore } from './explorer-store';
import { ExplorerTree } from './explorer-tree';

/** «Μετακίνηση σε…» and «Αντιγραφή σε…»: the way without dragging (keyboard, touch, far folders). */
@Component({
  selector: 'app-folder-chooser',
  imports: [Sheet, ExplorerTree],
  providers: [ExplorerStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sheet [open]="request() !== null" [heading]="heading()" [sub]="sub()" (closed)="closed.emit()">
      <app-explorer-tree [plain]="true" label="Φάκελος προορισμού" (go)="target.set($event)" />
      <p class="problem" role="status">{{ target() ? (problem() ?? '') : 'Επιλέξτε τον φάκελο προορισμού.' }}</p>
      <ng-container sheet-footer>
        <button type="button" class="btn" (click)="closed.emit()">Άκυρο</button>
        <button type="button" class="btn btn--primary" [disabled]="!target() || !!problem()" (click)="confirm()">
          {{ request()?.mode === 'copy' ? 'Αντιγραφή εδώ' : 'Μετακίνηση εδώ' }}
        </button>
      </ng-container>
    </app-sheet>
  `,
  styles: `
    app-explorer-tree { height: min(50dvh, 380px); border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    .problem { min-height: 18px; margin: 0; color: var(--secondary); font-size: var(--fs-small); }
  `,
})
export class FolderChooser {
  private readonly store = inject(ExplorerStore);

  readonly folders = input.required<readonly ExplorerFolder[]>();
  readonly request = input<{ mode: TransferMode; entries: ExplorerEntry[] } | null>(null);
  readonly chosen = output<ExplorerTransfer>();
  readonly closed = output<void>();

  protected readonly target = signal('');

  protected readonly heading = computed(() => (this.request()?.mode === 'copy' ? 'Αντιγραφή σε…' : 'Μετακίνηση σε…'));
  protected readonly sub = computed(() => {
    const e = this.request()?.entries ?? [];
    return e.length === 1 ? e[0].name : countLabel(e.length);
  });
  protected readonly problem = computed(() => {
    const r = this.request();
    const f = this.store.folder();
    return r && f ? this.store.problem(r.entries, f, r.mode) : null;
  });

  constructor() {
    this.store.connect({ folders: this.folders, current: this.target });
    effect(() => {
      if (!this.request()) return;
      this.target.set('');
      this.store.open.set(new Set(this.folders().filter((f) => f.parent === null).map((f) => f.key)));
    });
  }

  protected confirm(): void {
    const r = this.request();
    const target = this.store.folder();
    if (r && target && !this.problem()) this.chosen.emit({ ...r, target });
  }
}
