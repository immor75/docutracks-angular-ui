import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { unwrap } from './api-util';
import { DocumentTypeId } from './documents-models';
import { Envelope } from './models';

/*
 * «Ο φάκελός μου»: the personal folders of the classic PersonalFoldersModule, through
 * `/services/v2/personal-folders/*`. The contract is described in docs/personal-folders-api.md.
 */

/** Where a folder belongs: the user's own, given to them by others, or central (for everyone). */
export type PersonalRoot = 'personal' | 'shared' | 'central';

export interface PersonalFolder {
  Id: number;
  /** null: at the top of its root. A shared folder whose parent the user cannot see is at the top too. */
  ParentId: number | null;
  Root: PersonalRoot;
  Name: string;
  Modified: string | null;
  /** Documents directly in it. */
  Count: number;
  /** Others have access through «Κοινή χρήση». */
  Shared: boolean;
  Owner: string | null;
  CanEdit: boolean;
  CanDelete: boolean;
  CanShare: boolean;
}

export interface PersonalTreePayload {
  Folders: PersonalFolder[];
  /** New folders at the top of «Ο φάκελός μου». */
  CanCreate: boolean;
  /** The same for «Κεντρικοί φάκελοι» (setting LimitCentralPersonalFoldersModificationToAdministrators). */
  CanCreateCentral: boolean;
}

/** A document in a folder. It is the copy that is filed, as in the classic module. */
export interface PersonalDocument {
  FolderId: number;
  CopyId: number;
  DocumentId: number;
  /** The group (υπηρεσία) of the copy: the document opens as this group. */
  GroupId: number;
  Type: DocumentTypeId;
  Title: string;
  ProtocolText: string | null;
  Date: string | null;
}

/** A file attached to the folder itself in the classic module. */
export interface PersonalFile {
  Id: number;
  FolderId: number;
  Name: string;
  Date: string | null;
}

export interface PersonalItemsPayload {
  Documents: PersonalDocument[];
  Files: PersonalFile[];
  /** There are more than the server returns at once. */
  Truncated: boolean;
}

/** What happened to each id of a change to several; the ones that failed carry the reason. */
export interface PersonalChange {
  Done: number[];
  Failed: { Id: number; Reason: string }[];
}

export interface PersonalUser {
  Id: number;
  DisplayName: string;
}

const API = '/services/v2/personal-folders';

@Injectable({ providedIn: 'root' })
export class PersonalApi {
  private readonly http = inject(HttpClient);

  tree(groupId: number): Observable<PersonalTreePayload> {
    return this.http.get<Envelope<PersonalTreePayload>>(`${API}/tree`, { params: { GroupId: groupId } }).pipe(map(unwrap));
  }

  items(groupId: number, folderId: number): Observable<PersonalItemsPayload> {
    return this.http.get<Envelope<PersonalItemsPayload>>(`${API}/${folderId}/items`, { params: { GroupId: groupId } }).pipe(map(unwrap));
  }

  /** Documents of all the user's folders, by title or protocol number. */
  search(groupId: number, text: string): Observable<PersonalItemsPayload> {
    return this.http.get<Envelope<PersonalItemsPayload>>(`${API}/search`, { params: { GroupId: groupId, Text: text } }).pipe(map(unwrap));
  }

  create(groupId: number, root: PersonalRoot, parentId: number | null, name: string): Observable<{ Id: number }> {
    return this.post('create', { GroupId: groupId, Root: root, ParentId: parentId, Name: name });
  }

  rename(groupId: number, id: number, name: string): Observable<{ Id: number }> {
    return this.post('rename', { GroupId: groupId, Id: id, Name: name });
  }

  /** null: to the top of their root. */
  move(groupId: number, ids: number[], parentId: number | null): Observable<PersonalChange> {
    return this.post('move', { GroupId: groupId, Ids: ids, ParentId: parentId });
  }

  /** With their subfolders. The documents in them stay in Docutracks. */
  delete(groupId: number, ids: number[]): Observable<PersonalChange> {
    return this.post('delete', { GroupId: groupId, Ids: ids });
  }

  addDocuments(groupId: number, folderId: number, copyIds: number[]): Observable<PersonalChange> {
    return this.post('documents/add', { GroupId: groupId, FolderId: folderId, CopyIds: copyIds });
  }

  /** The same for documents just registered, of which only the id is known: the server files the group's copy. */
  fileDocuments(groupId: number, folderId: number, documentIds: number[]): Observable<PersonalChange> {
    return this.post('documents/add', { GroupId: groupId, FolderId: folderId, DocumentIds: documentIds });
  }

  removeDocuments(groupId: number, folderId: number, copyIds: number[]): Observable<PersonalChange> {
    return this.post('documents/remove', { GroupId: groupId, FolderId: folderId, CopyIds: copyIds });
  }

  moveDocuments(groupId: number, folderId: number, targetId: number, copyIds: number[]): Observable<PersonalChange> {
    return this.post('documents/move', { GroupId: groupId, FolderId: folderId, TargetId: targetId, CopyIds: copyIds });
  }

  /** Who a folder is shared with. */
  access(groupId: number, id: number): Observable<PersonalUser[]> {
    return this.http.get<Envelope<PersonalUser[]>>(`${API}/${id}/share`, { params: { GroupId: groupId } }).pipe(map(unwrap));
  }

  /** Replaces the whole list. */
  share(groupId: number, id: number, userIds: number[]): Observable<{ Id: number }> {
    return this.post('share', { GroupId: groupId, Id: id, UserIds: userIds });
  }

  /** A file of the folder (existing endpoint). */
  file(f: PersonalFile): Observable<Blob> {
    return this.http.get('/services/folders/get-file-stream', { params: { IdFolderFile: f.Id, FolderId: f.FolderId }, responseType: 'blob' });
  }

  private post<T>(path: string, body: unknown): Observable<T> {
    return this.http.post<Envelope<T>>(`${API}/${path}`, body).pipe(map(unwrap));
  }
}
