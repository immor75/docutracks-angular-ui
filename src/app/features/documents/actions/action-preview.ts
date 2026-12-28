import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PreviewSection } from '../../../core/documents-models';

/** What will be sent to another system (ΚΗΜΔΗΣ), in sections: facts, a table, a list, the message itself. */
@Component({
  selector: 'app-action-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (s of sections(); track $index) {
      @if (s.Code) {
        <details>
          <summary>{{ s.Title }}</summary>
          <pre tabindex="0" role="region" [attr.aria-label]="s.Title">{{ s.Code }}</pre>
        </details>
      } @else {
        <section>
          <h3>{{ s.Title }}</h3>
          @if (s.Items) {
            <dl>
              @for (i of s.Items; track $index) {
                <div>
                  <dt>{{ i.Label }}</dt>
                  <dd>{{ i.Value || '-' }}</dd>
                </div>
              }
            </dl>
          }
          @if (s.Rows) {
            <div class="scroll" tabindex="0" role="region" [attr.aria-label]="s.Title">
              <table>
                <thead>
                  <tr>
                    @for (h of s.Head ?? []; track $index) {
                      <th scope="col">{{ h }}</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (r of s.Rows; track $index) {
                    <tr>
                      @for (c of r; track $index) {
                        <td>{{ c }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @if (s.Lines) {
            <ul>
              @for (l of s.Lines; track $index) {
                <li>{{ l }}</li>
              }
            </ul>
          }
        </section>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s-3); min-width: 0; font-size: var(--fs-small); }
    section { display: grid; gap: var(--s-1); min-width: 0; }
    h3 { margin: 0; font-size: var(--fs-small); font-weight: 600; }
    dl { display: grid; gap: var(--s-1); margin: 0; padding: var(--s-3); border-radius: var(--r-md); background: var(--shade-1alt); }
    dl div { display: grid; grid-template-columns: minmax(96px, 30%) 1fr; gap: var(--s-2); }
    dt { color: var(--secondary); }
    dd { margin: 0; overflow-wrap: anywhere; }
    .scroll { overflow-x: auto; border: 1px solid var(--shade-3); border-radius: var(--r-md); }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: var(--s-1) var(--s-2); text-align: left; vertical-align: top; }
    th { background: var(--shade-1alt); font-weight: 600; white-space: nowrap; }
    td { border-top: 1px solid var(--shade-3); }
    ul { margin: 0; padding-left: var(--s-5); }
    summary { width: fit-content; color: var(--accent-darker); cursor: pointer; }
    pre { max-height: 240px; overflow: auto; margin: var(--s-1) 0 0; padding: var(--s-2); border-radius: var(--r-md); background: var(--shade-1alt); font-size: var(--fs-tiny); }
  `,
})
export class ActionPreview {
  readonly sections = input.required<PreviewSection[]>();
}
