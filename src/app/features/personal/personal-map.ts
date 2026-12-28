import { DOCUMENT_TYPES } from '../../core/documents-models';
import { PersonalDocument, PersonalFile, PersonalFolder, PersonalItemsPayload, PersonalRoot, PersonalTreePayload } from '../../core/personal-api';
import { fold } from '../../shared/explorer/explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerItem } from '../../shared/explorer/explorer-models';
import { PC, localId } from './local-map';

/* Personal folders and their documents, as the explorer shows them. */

export const ROOTS: Record<PersonalRoot, { name: string; icon: ExplorerFolder['icon'] }> = {
  personal: { name: 'Ο φάκελός μου', icon: 'folder-mine' },
  shared: { name: 'Κοινόχρηστοι με εμένα', icon: 'folder-shared' },
  central: { name: 'Κεντρικοί φάκελοι', icon: 'folder-central' },
};

export const isRoot = (v: string): v is PersonalRoot => v in ROOTS;
/** `?f=` of the URL ↔ key of the explorer. */
export const keyOf = (f: string | null) =>
  f === 'pc' ? PC : f && /^pc-\d+$/.test(f) ? `l:${f.slice(3)}` : f && isRoot(f) ? `r:${f}` : f && /^\d+$/.test(f) ? `f:${f}` : 'r:personal';
export const paramOf = (key: string) => (localId(key) === null ? key.slice(2) : `pc-${localId(key)}`);
/** Id of a folder key; null for the roots. */
export const folderId = (key: string) => (key.startsWith('f:') ? Number(key.slice(2)) : null);

export interface PersonalItem extends ExplorerItem {
  document?: PersonalDocument;
  file?: PersonalFile;
}

export function toFolders(tree: PersonalTreePayload): ExplorerFolder[] {
  const known = new Set(tree.Folders.map((f) => f.Id));
  const has = (r: PersonalRoot) => tree.Folders.some((f) => f.Root === r);
  const roots: PersonalRoot[] = ['personal', 'shared', 'central'];
  return [
    // The other two only when there is something in them, or something can be made there.
    ...roots
      .filter((r) => r === 'personal' || has(r) || (r === 'central' && tree.CanCreateCentral))
      .map<ExplorerFolder>((r) => ({
        kind: 'folder', key: `r:${r}`, parent: null, root: true, ...ROOTS[r],
        can: { addFolders: r === 'personal' ? tree.CanCreate : r === 'central' && tree.CanCreateCentral },
      })),
    ...tree.Folders.map((f) => toFolder(f, known)),
  ];
}

function toFolder(f: PersonalFolder, known: ReadonlySet<number>): ExplorerFolder {
  return {
    kind: 'folder',
    key: `f:${f.Id}`,
    parent: f.ParentId !== null && known.has(f.ParentId) ? `f:${f.ParentId}` : `r:${f.Root}`,
    name: f.Name,
    modified: f.Modified,
    count: f.Count,
    shared: f.Shared,
    // «copy» is left out: whole folders are not copied.
    can: { rename: f.CanEdit, move: f.CanEdit, remove: f.CanDelete, share: f.CanShare, addFolders: f.CanEdit, addItems: f.CanEdit },
  };
}

export function toItems(p: PersonalItemsPayload, folders: ReadonlyMap<string, ExplorerFolder>): PersonalItem[] {
  return [
    ...p.Documents.map<PersonalItem>((d) => ({
      kind: 'item',
      // The same document may be in more folders, and a search shows them together.
      key: `d:${d.FolderId}:${d.CopyId}`,
      parent: `f:${d.FolderId}`,
      name: d.Title || '(χωρίς θέμα)',
      icon: 'file',
      type: DOCUMENT_TYPES[d.Type],
      number: d.ProtocolText,
      modified: d.Date,
      can: { copy: true, move: !!folders.get(`f:${d.FolderId}`)?.can.addItems, remove: !!folders.get(`f:${d.FolderId}`)?.can.addItems },
      document: d,
    })),
    ...p.Files.map<PersonalItem>((f) => ({
      kind: 'item', key: `x:${f.Id}`, parent: `f:${f.FolderId}`, name: f.Name, icon: 'attachment', type: 'Αρχείο', modified: f.Date, can: {}, file: f,
    })),
  ];
}

/** Folders whose name has every word of the text. */
export function findFolders(folders: readonly ExplorerFolder[], text: string): ExplorerEntry[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  return folders.filter((f) => !f.root && words.every((w) => fold(f.name).includes(w)));
}
