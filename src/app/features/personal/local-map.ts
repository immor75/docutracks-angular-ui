import { fold } from '../../shared/explorer/explorer-logic';
import { ExplorerEntry, ExplorerFolder, ExplorerItem } from '../../shared/explorer/explorer-models';
import { fileSize } from '../../shared/format';
import { LocalDir, LocalFile } from './local-disk';

/* Folders and files of the computer, as the explorer shows them: folders `l:<id>`, files `y:<id>`. */

export const PC = 'r:pc';
export const isLocal = (key: string) => key === PC || key.startsWith('l:');
export const localId = (key: string) => (key.startsWith('l:') ? Number(key.slice(2)) : null);

export interface LocalItem extends ExplorerItem {
  local: LocalFile;
}
export const localOf = (e: ExplorerEntry): LocalFile | null => (e as Partial<LocalItem>).local ?? null;

export function localFolders(dirs: readonly LocalDir[]): ExplorerFolder[] {
  return [
    { kind: 'folder', key: PC, parent: null, root: true, name: 'Ο υπολογιστής μου', icon: 'computer', foreign: true, can: {} },
    ...dirs.map<ExplorerFolder>((d) => ({
      kind: 'folder', key: `l:${d.id}`, parent: d.parent === null ? PC : `l:${d.parent}`, name: d.name, foreign: true, can: {},
      lazy: d.state === 'unread',
    })),
  ];
}

const KINDS: [RegExp, string][] = [
  [/^pdf$/, 'PDF'],
  [/^(docx?|odt|rtf)$/, 'Κείμενο'],
  [/^(xlsx?|ods|csv)$/, 'Υπολογιστικό φύλλο'],
  [/^(pptx?|odp)$/, 'Παρουσίαση'],
  [/^(jpe?g|png|gif|tiff?|bmp|webp|heic)$/, 'Εικόνα'],
  [/^(zip|rar|7z)$/, 'Συμπιεσμένο'],
  [/^(msg|eml)$/, 'E-mail'],
];
export const extension = (name: string) => (/\.([^.]+)$/.exec(name)?.[1] ?? '').toLowerCase();
export const fileKind = (name: string) => {
  const ext = extension(name);
  return KINDS.find(([re]) => re.test(ext))?.[1] ?? (ext ? `Αρχείο ${ext.toUpperCase()}` : 'Αρχείο');
};
/** What the browser itself shows safely. Not HTML or SVG: they would run as part of this site. */
export const canPreview = (name: string) => /^(pdf|jpe?g|png|gif|bmp|webp|txt)$/.test(extension(name));

export const localItem = (f: LocalFile): LocalItem => ({
  kind: 'item', key: `y:${f.id}`, parent: `l:${f.dir}`, name: f.name, icon: 'file', foreign: true,
  type: [fileKind(f.name), fileSize(f.size)].filter(Boolean).join(' · '),
  modified: f.modified,
  // «Copy» into a folder of Docutracks starts the registration of the file.
  can: { copy: true },
  local: f,
});

/** Files and folders under `id` (null: everything) with every word of the text in their name. */
export function findLocal(dirs: readonly LocalDir[], id: number | null, text: string): ExplorerEntry[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  const hit = (name: string) => words.every((w) => fold(name).includes(w));
  const byId = new Map(dirs.map((d) => [d.id, d]));
  const inside = (d: LocalDir) => {
    for (let p: LocalDir | undefined = d; p; p = p.parent === null ? undefined : byId.get(p.parent)) if (id === null || p.id === id) return true;
    return false;
  };
  const here = dirs.filter(inside);
  return [
    ...localFolders(here.filter((d) => d.id !== id && hit(d.name))).slice(1),
    ...here.flatMap((d) => d.files.filter((f) => hit(f.name)).map(localItem)),
  ];
}
