import { ChangeDetectionStrategy, Component, input, linkedSignal, output } from '@angular/core';
import { DocumentRow } from '../../core/documents-models';
import { countLabel } from '../../shared/explorer/explorer-logic';
import { ExplorerFolder } from '../../shared/explorer/explorer-models';
import { Sheet } from '../../ui/sheet';
import { DocumentPicker } from './document-picker';

/** «Προσθήκη εγγράφων»: search in the documents of the group, tick, add. */
@Component({
  selector: 'app-add-documents-dialog',
  imports: [Sheet, DocumentPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sheet [open]="folder() !== null" heading="Προσθήκη εγγράφων" [sub]="'Στον φάκελο «' + (folder()?.name ?? '') + '»'" [wide]="true" (closed)="closed.emit()">
      <app-document-picker [for]="folder()" (chosen)="picked.set($event)" />
      <ng-container sheet-footer>
        <button type="button" class="btn" (click)="closed.emit()">Άκυρο</button>
        <button type="button" class="btn btn--primary" [disabled]="!picked().length" (click)="add()">
          {{ picked().length ? 'Προσθήκη: ' + label(picked().length, 'έγγραφο', 'έγγραφα') : 'Προσθήκη' }}
        </button>
      </ng-container>
    </app-sheet>
  `,
})
export class AddDocumentsDialog {
  readonly folder = input<ExplorerFolder | null>(null);
  readonly chosen = output<number[]>();
  readonly closed = output<void>();

  protected readonly picked = linkedSignal<ExplorerFolder | null, DocumentRow[]>({ source: this.folder, computation: () => [] });

  protected add(): void {
    this.chosen.emit(this.picked().map((d) => d.IdDocumentCopy));
  }

  protected readonly label = countLabel;
}
