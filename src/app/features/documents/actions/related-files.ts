import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RelatedFilesField, RelatedFilesValue } from '../../../core/documents-models';
import { Icon } from '../../../ui/icon';

const MB = 1024 * 1024;
const size = (bytes: number) =>
  bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toLocaleString('el-GR', { maximumFractionDigits: 1 })} MB`;

/** «Αποστολή και σχετικών εγγράφων»: which of them, with which files, and how large the message gets. */
@Component({
  selector: 'app-related-files',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (d of field().Documents; track d.Id) {
        <li>
          <label class="check">
            <input type="checkbox" [checked]="picked(d.Id).length > 0" [disabled]="d.Disabled || !d.Files.length" (change)="toggle(d.Id)" />
            <span>
              {{ d.Title }}
              <small>{{ d.Relation }}{{ d.Disabled ? ' · δεν έχετε πρόσβαση' : !d.Files.length ? ' · χωρίς αρχεία' : '' }}</small>
            </span>
          </label>
          @if (picked(d.Id).length && d.Files.length > 1) {
            <div class="files" role="group" [attr.aria-label]="'Αρχεία: ' + d.Title">
              @for (f of d.Files; track f.Id) {
                <label class="check">
                  <input type="checkbox" [checked]="picked(d.Id).includes(f.Id)" (change)="toggleFile(d.Id, f.Id)" />
                  <span>{{ f.Name }} <small>{{ size(f.Size) }}</small></span>
                </label>
              }
            </div>
          }
        </li>
      }
    </ul>
    <p class="total" [class.over]="over()" role="status">
      @if (over()) {
        <app-icon name="alert" [size]="16" />
      }
      <span>
        Σύνολο αρχείων: {{ size(total()) }}{{ field().MaxSizeMb ? ' από ' + field().MaxSizeMb + ' MB' : '' }}.
        {{ over() ? 'Το μήνυμα ίσως δεν παραδοθεί.' : '' }}
      </span>
    </p>
  `,
  styles: `
    :host { display: grid; gap: var(--s-2); min-width: 0; }
    ul { display: grid; gap: var(--s-1); max-height: 260px; overflow: auto; margin: 0; padding: var(--s-2); list-style: none; border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    .check { display: flex; align-items: flex-start; gap: var(--s-2); padding: 2px 0; font-size: var(--fs-small); }
    .check input { flex: none; width: 18px; height: 18px; margin: 1px 0 0; accent-color: var(--accent); }
    .check span { min-width: 0; overflow-wrap: anywhere; }
    small { color: var(--secondary); font-size: var(--fs-tiny); }
    .check > span > small:first-child { display: block; }
    .files { padding-left: 26px; }
    .total { display: flex; gap: var(--s-1); margin: 0; color: var(--secondary); font-size: var(--fs-small); }
    .over { color: var(--notice-dark); }
  `,
})
export class RelatedFiles {
  readonly field = input.required<RelatedFilesField>();
  readonly value = input.required<RelatedFilesValue[]>();
  readonly valueChange = output<RelatedFilesValue[]>();
  protected readonly size = size;

  protected readonly total = computed(() => {
    const picked = new Map(this.value().map((v) => [v.Id, new Set(v.Files)]));
    const related = this.field().Documents.flatMap((d) => d.Files.filter((f) => picked.get(d.Id)?.has(f.Id)).map((f) => f.Size));
    return related.reduce((a, b) => a + b, this.field().BaseSize ?? 0);
  });
  protected readonly over = computed(() => !!this.field().MaxSizeMb && this.total() > this.field().MaxSizeMb! * MB);

  protected picked = (id: number): number[] => this.value().find((v) => v.Id === id)?.Files ?? [];

  private set(id: number, files: number[]): void {
    const rest = this.value().filter((v) => v.Id !== id);
    this.valueChange.emit(files.length ? [...rest, { Id: id, Files: files }] : rest);
  }

  protected toggle(id: number): void {
    const all = this.field().Documents.find((d) => d.Id === id)?.Files.map((f) => f.Id) ?? [];
    this.set(id, this.picked(id).length ? [] : all);
  }

  protected toggleFile(id: number, file: number): void {
    const now = this.picked(id);
    this.set(id, now.includes(file) ? now.filter((f) => f !== file) : [...now, file]);
  }
}
