import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActionsApi } from '../../core/actions-api';
import { errorMessage } from '../../core/http';
import { PersonalApi } from '../../core/personal-api';
import { Session } from '../../core/session';
import { ExplorerFolder } from '../../shared/explorer/explorer-models';
import { OrgPicker, PickItem, flatUsers, flattenTree } from '../../shared/org-picker';
import { Sheet } from '../../ui/sheet';
import { folderId } from './personal-map';

/** «Κοινή χρήση»: the people who see a folder and what is in it. */
@Component({
  selector: 'app-share-dialog',
  imports: [Sheet, OrgPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-sheet [open]="folder() !== null" heading="Κοινή χρήση" [sub]="folder()?.name ?? ''" (closed)="closed.emit()">
      <p class="hint">Όσοι επιλέξετε βλέπουν τον φάκελο και τους υποφακέλους του στους «Κοινόχρηστους» και μπορούν να τον αλλάξουν.</p>
      @if (access.error() ?? org.error(); as e) {
        <p class="error" role="alert">{{ message(e) }}</p>
      } @else {
        <app-org-picker [items]="people()" [loading]="access.isLoading() || org.isLoading()" label="Χρήστες" placeholder="Αναζήτηση χρήστη" [(selected)]="selected" />
      }
      @if (problem(); as p) {
        <p class="error" role="alert">{{ p }}</p>
      }
      <ng-container sheet-footer>
        <button type="button" class="btn" (click)="closed.emit()">Άκυρο</button>
        <button type="button" class="btn btn--primary" [disabled]="saving() || !access.hasValue() || !changed()" (click)="save()">Αποθήκευση</button>
      </ng-container>
    </app-sheet>
  `,
  styles: `
    .hint { margin: 0; color: var(--secondary); font-size: var(--fs-small); }
    .error { margin: 0; color: var(--notice-dark); font-size: var(--fs-small); }
  `,
})
export class ShareDialog {
  private readonly api = inject(PersonalApi);
  private readonly actions = inject(ActionsApi);
  private readonly session = inject(Session);

  readonly folder = input<ExplorerFolder | null>(null);
  readonly saved = output<void>();
  readonly closed = output<void>();

  protected readonly org = rxResource({
    params: () => (this.folder() ? true : undefined),
    stream: () => this.actions.orgTree([1]),
  });
  protected readonly access = rxResource({
    params: () => this.folder() ?? undefined,
    stream: ({ params }) => this.api.access(this.session.groupId() ?? 0, folderId(params.key)!),
  });

  protected readonly people = computed(() => (this.org.hasValue() ? flattenTree(this.org.value(), 'users') : []));
  private readonly before = computed(() => (this.access.hasValue() ? flatUsers(this.access.value()) : []));
  protected readonly selected = linkedSignal<PickItem[]>(() => this.before());
  protected readonly changed = computed(() => {
    const ids = (l: PickItem[]) => l.map((p) => p.id).sort((a, b) => a - b).join();
    return ids(this.before()) !== ids(this.selected());
  });

  protected readonly saving = signal(false);
  protected readonly problem = linkedSignal<ExplorerFolder | null, string | null>({ source: this.folder, computation: () => null });

  protected save(): void {
    const f = this.folder();
    if (!f) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api.share(this.session.groupId() ?? 0, folderId(f.key)!, [...new Set(this.selected().map((p) => p.id))]).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit();
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.problem.set(errorMessage(e));
      },
    });
  }

  protected readonly message = errorMessage;
}
