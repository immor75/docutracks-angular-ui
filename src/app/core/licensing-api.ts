import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Envelope, FolderModule, Paged, UiAction } from './models';
import { unwrap } from './api-util';
import { Session } from './session';

/** Endpoints of the RaeLicensing module, as Docman/AngularApp calls them. */
const API = {
  root: '/services/Licensing/',
  actions: '/services/Licensing/Actions',
  catalog: '/services/Licensing/Catalog',
  documents: '/services/documents/search',
} as const;

const PREFIX = 'RaeLicensing_';
/** The server names an action only by its title (IUiAction.Name). */
const CODE_OF: Record<string, string> = {
  'Χρέωση': 'Assign',
  'Αποστολή': 'Send',
  'Αποστολή για αξιολόγηση': 'SendForEvaluation',
  'Αρχειοθέτηση': 'Archive',
  'Επαναφορά από Αρχειοθέτηση': 'UnArchive',
  'Νέα έκδοση': 'NewVersion',
  'Απεργοποίηση': 'Deactivate', // sic, the server's spelling
  'Απενεργοποίηση': 'Deactivate',
  'Ενεργοποίηση': 'Activate',
  'Κατάτμηση': 'Partition',
  'Συνένωση Αδειών': 'Union',
  'Πάυση - Ανάκληση': 'Revoke', // sic
  'Παύση - Ανάκληση': 'Revoke',
  'Ανάληψη Ελέγχου': 'TakeControl',
};
/** An action not offered to this service at all: left out instead of shown as unavailable. */
const NOT_FOR_GROUP = 'Η ενέργεια διατίθεται σε συγκεκριμένες Υπηρεσιακές μονάδες';
/** FolderTypeFolderStatus «Ενεργή» of the ΡΑΕ installation (globals.folderStatuses of the classic app). */
const ACTIVE_STATUS = 82;

/** Row of the catalogue: a licence (Άδεια) or an exemption (Εξαίρεση) and its case. */
export interface License {
  Id: number;
  CaseId: number;
  CaseTitle?: string;
  LicenseNumber?: number | string | null;
  /** 1 licence, 2 exemption. */
  Type: number;
}

export interface FoundDocument {
  Id: number;
  ProtocolText?: string | null;
  Title: string;
}

/** What the dialog collects, whatever the action. */
export interface LicensingValues {
  comment: string;
  documentId?: number;
  users?: number[];
  groupId?: number;
  partitions?: number;
  licenseIds?: number[];
  /** Ανάκληση or Παύση. */
  revocation?: 'licenseRevocted' | 'licensePaused';
}

interface ActionResponse {
  Success?: boolean;
  ErrorInfo?: { ExceptionMessage?: string } | null;
}

export const isLicensingCase = (f: FolderModule): boolean => /licensing/i.test(f.FolderTypePrototypeName ?? '');
export const isExclusion = (l: License): boolean => l.Type === 2;

/**
 * Endpoint and body of each action; licences and exemptions differ in the path and in the name of
 * the id. Κατάτμηση, συνένωση and ανάκληση exist only for licences, αρχειοθέτηση only for exemptions.
 */
export function licensingCall(action: string, l: License, v: LicensingValues): { path: string; body: Record<string, unknown> } {
  const exclusion = isExclusion(l);
  const kind = exclusion ? 'Exclusion' : 'License';
  const id = exclusion ? { IdExclusion: l.Id } : { IdLicense: l.Id };
  const Comment = v.comment;
  switch (action) {
    case 'Assign':
      return { path: `${kind}/Assign`, body: { ...id, Asignees: v.users ?? [], Comment } };
    case 'Send':
    case 'SendForEvaluation':
      return { path: `${kind}/${action}`, body: { ...id, GroupToSendId: v.groupId, Comment } };
    case 'TakeControl':
    case 'Deactivate':
      return { path: `${kind}/${action}`, body: { ...id, Comment } };
    case 'Activate':
      return { path: `${kind}/Activate`, body: { ...id, DocumentId: v.documentId, Comment } };
    case 'Archive':
    case 'UnArchive':
      return { path: `Exclusion/${action}`, body: { IdExclusion: l.Id, Comment } };
    case 'NewVersion':
      // The classic app sends IdLicense for exemptions too.
      return { path: exclusion ? 'Exclusion/NewVersion' : 'NewVersion', body: { IdLicense: l.Id, IdDocument: v.documentId, Comment } };
    case 'Partition':
      return { path: 'Partition', body: { IdLicense: l.Id, DocumentId: v.documentId, Partitions: v.partitions, Comment } };
    case 'Union':
      return { path: 'Union', body: { IdLicense: l.Id, LicenseIds: v.licenseIds ?? [], DocumentId: v.documentId, Comment } };
    case 'Revoke':
      return { path: 'LicenseRevocted', body: { IdLicense: l.Id, IdDocument: v.documentId, Action: v.revocation, Comment } };
    default:
      throw new Error('Άγνωστη ενέργεια αδειοδότησης.');
  }
}

/** Whether the document must be a decision with an ΑΔΑ, as the web services check it. */
export function needsAda(action: string, l: License, status: string | undefined, revocation?: string): boolean {
  if (action === 'Revoke') return revocation !== 'licensePaused';
  if (action === 'Activate') return !(status === 'licensePaused' || (status === 'licenseInactive' && (isExclusion(l) || !l.LicenseNumber)));
  return true;
}

@Injectable({ providedIn: 'root' })
export class LicensingApi {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);

  private ids(): { UserId: number; GroupId: number } {
    return { UserId: this.session.user()?.Id ?? 0, GroupId: this.session.groupId() ?? 0 };
  }

  private catalog(keyword: string, field: string, statuses: number[]): Observable<License[]> {
    const { GroupId } = this.ids();
    return this.http
      .post<Envelope<Paged<License>>>(API.catalog, {
        GroupId, Keyword: keyword, KeywordSearchField: field, DateFrom: null, DateTo: null, FolderTypeFolderStatuses: statuses,
      })
      .pipe(map((r) => unwrap(r).Data ?? []));
  }

  /** The licence behind a case; the catalogue is searched by case number and matched by the case id. */
  license(folderId: number, caseNumber: string): Observable<License | null> {
    return this.catalog(caseNumber, 'CaseNumber', []).pipe(map((rows) => rows.find((l) => l.CaseId === folderId) ?? null));
  }

  actions(l: License): Observable<UiAction[]> {
    return this.http
      .post<{ Success?: boolean; Results?: { DocumentAction: string; Message?: string; Success: boolean }[] }>(API.actions, {
        ...this.ids(), IdLicense: l.Id, ActionCode: '',
      })
      .pipe(
        map((r) =>
          (r?.Results ?? [])
            .filter((a) => CODE_OF[a.DocumentAction] && (a.Success || a.Message !== NOT_FOR_GROUP))
            .map((a) => ({
              UiActionCode: PREFIX + CODE_OF[a.DocumentAction],
              UiActionName: a.DocumentAction.replace('Απεργοποίηση', 'Απενεργοποίηση').replace('Πάυση', 'Παύση'),
              CanExecute: a.Success,
              UiActionIsVisible: true,
              ValidationMessage: a.Success ? undefined : a.Message,
            })),
        ),
      );
  }

  /** Protocolled documents by protocol number; `ada`: only decisions with an ΑΔΑ. */
  documents(text: string, ada: boolean): Observable<FoundDocument[]> {
    return this.http
      .post<{ Results?: FoundDocument[] }>(API.documents, {
        ...this.ids(), Page: 1, PageSize: 15,
        Criteria: { SearchString: text.toLocaleUpperCase('el'), ProtocolDateFrom: null, ProtocolDateTo: null, SearchProfile: 1, DocumentsWithADA: ada },
      })
      .pipe(map((r) => r?.Results ?? []));
  }

  /** Active licences by number, for «Συνένωση». */
  licenses(text: string): Observable<License[]> {
    return this.catalog(text, 'licenseNumber', [ACTIVE_STATUS]);
  }

  run(action: string, l: License, values: LicensingValues): Observable<unknown> {
    const { path, body } = licensingCall(action, l, values);
    return this.http.post<ActionResponse>(API.root + path, { ...this.ids(), ...body }).pipe(
      map((r) => {
        if (!r?.Success) throw new Error(r?.ErrorInfo?.ExceptionMessage?.trim() || 'Η ενέργεια απέτυχε.');
        return r;
      }),
    );
  }
}
