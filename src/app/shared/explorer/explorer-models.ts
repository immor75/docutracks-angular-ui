import { IconName } from '../../ui/icon';

/*
 * The contract of <app-file-explorer>. The component knows folders and items, not Docutracks: the page
 * that hosts it gives the data in, and carries out what the user asks for (the outputs).
 */

/** What the user may do with an item. A missing right counts as «no». */
export interface ExplorerRights {
  rename?: boolean;
  /** Cut, drag, «Μετακίνηση σε…». */
  move?: boolean;
  /** Copy to another folder. */
  copy?: boolean;
  remove?: boolean;
  share?: boolean;
  /** Folders: new subfolders and moved folders may go in. */
  addFolders?: boolean;
  /** Folders: items other than folders may go in. */
  addItems?: boolean;
}

interface ExplorerBase {
  /** Unique among folders and items, e.g. `f:12`, `d:104480`. */
  key: string;
  name: string;
  /** Key of the folder it is in; null for the roots of the tree. */
  parent: string | null;
  can: ExplorerRights;
}

export interface ExplorerFolder extends ExplorerBase {
  kind: 'folder';
  /** Fixed entries at the top of the tree: not selectable content, never renamed or moved. */
  root?: boolean;
  icon?: IconName;
  modified?: string | null;
  /** Items directly in it (without subfolders). */
  count?: number;
  /** Others have access too. */
  shared?: boolean;
}

export interface ExplorerItem extends ExplorerBase {
  kind: 'item';
  icon: IconName;
  /** «Τύπος» column. */
  type: string;
  /** «Αριθμός» column (protocol number). */
  number?: string | null;
  modified?: string | null;
}

export type ExplorerEntry = ExplorerFolder | ExplorerItem;

export type ExplorerView = 'details' | 'icons';
export type SortKey = 'name' | 'type' | 'number' | 'modified';
export interface ExplorerSort {
  key: SortKey;
  dir: 1 | -1;
}

export type TransferMode = 'move' | 'copy';

export interface ExplorerTransfer {
  mode: TransferMode;
  entries: ExplorerEntry[];
  target: ExplorerFolder;
}
