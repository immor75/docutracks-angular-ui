import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { DocumentsApi } from '../../core/documents-api';
import { DocumentFolder } from '../../core/documents-models';
import { flattenFolders } from '../documents/document-list.store';
import { RouterLink } from '@angular/router';
import { CLASSIC, DOCUMENTS, FOLDERS } from '../../core/paths';
import { Session } from '../../core/session';
import { Icon } from '../../ui/icon';

/** Morning until 12:00, then afternoon; Greek greetings. */
export function greeting(hour: number): string {
  return hour >= 5 && hour < 12 ? 'Καλημέρα' : 'Καλησπέρα';
}

/** «Η δουλειά μου»: folders of the catalog whose count is the user's work, by their label. */
export const MY_WORK: { label: string; hint: string }[] = [
  { label: 'Εκκρεμή', hint: 'Εισερχόμενα που περιμένουν ενέργεια' },
  { label: 'Χρεωμένα σε εμένα', hint: 'Έγγραφα με χρέωση σε εσάς' },
  { label: 'Προς υπογραφή από εμένα', hint: 'Σχέδια που περιμένουν την υπογραφή σας' },
];

/** The folder of each «Η δουλειά μου» tile that this user has in this group. */
export function myWorkFolders(tree: DocumentFolder[]): { label: string; hint: string; key: string }[] {
  const flat = flattenFolders(tree);
  return MY_WORK.flatMap((w) => {
    const f = flat.find((x) => x.path.at(-1) === w.label);
    return f ? [{ ...w, key: f.key }] : [];
  });
}

/**
 * Αρχική σελίδα: the user's work at a glance (counts of the folders that need them),
 * then the two sections.
 */
@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard {
  protected readonly session = inject(Session);
  private readonly api = inject(DocumentsApi);
  protected readonly DOCUMENTS = DOCUMENTS;
  protected readonly skeleton = MY_WORK;

  /** Counts of «Η δουλειά μου», with the catalog's default period (the list shows the same number). */
  protected readonly work = rxResource({
    params: () => {
      const userId = this.session.user()?.Id;
      const groupId = this.session.groupId();
      return userId && groupId ? { userId, groupId } : undefined;
    },
    stream: ({ params }) =>
      this.api.filters(params.userId, params.groupId).pipe(
        switchMap((f) => {
          const tiles = myWorkFolders(f.Folders);
          if (!tiles.length) return of([]);
          return forkJoin(
            tiles.map((t) =>
              this.api
                .search({
                  GroupId: params.groupId,
                  FolderKey: t.key,
                  Period: { Range: f.DefaultPeriod },
                  Sort: f.DefaultSort,
                  PageNumber: 1,
                  PageSize: 1,
                })
                .pipe(
                  map((r) => ({ ...t, count: r.Page.TotalElements as number | null })),
                  catchError(() => of({ ...t, count: null as number | null })),
                ),
            ),
          );
        }),
      ),
  });
  protected readonly FOLDERS = FOLDERS;

  protected readonly hello = computed(() => {
    const first = this.session.displayName().split(/\s+/).find(Boolean);
    return first ? `${greeting(new Date().getHours())}, ${first}` : greeting(new Date().getHours());
  });

  protected readonly groupName = computed(
    () => this.session.groups().find((g) => g.Id === this.session.groupId())?.GroupName ?? '',
  );

  protected readonly classicDocuments = computed(() => CLASSIC.documents(this.session.groupId()));
  protected readonly classicFolders = CLASSIC.folders;
}
