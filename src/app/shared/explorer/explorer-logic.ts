import { ExplorerEntry, ExplorerFolder, ExplorerSort, TransferMode } from './explorer-models';

/* Pure rules of the explorer: order, paths, names, what may go where. */

const collator = new Intl.Collator('el', { numeric: true, sensitivity: 'base' });

/** Lower case, no accents: «Άδειες» matches «αδει». */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('el').replace(/ς/g, 'σ');

export const compareNames = (a: string, b: string) => collator.compare(a, b);

/** Folders first, whatever the order, as in Windows; equal values fall back to the name. */
export function sortEntries<T extends ExplorerEntry>(entries: readonly T[], sort: ExplorerSort): T[] {
  const value = (e: ExplorerEntry): string => {
    switch (sort.key) {
      case 'name': return e.name;
      case 'type': return e.kind === 'item' ? e.type : '';
      case 'number': return (e.kind === 'item' && e.number) || '';
      case 'modified': return e.modified ?? '';
    }
  };
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    const x = value(a);
    const y = value(b);
    // Empty values go last in both directions.
    if (!x !== !y) return x ? -1 : 1;
    return collator.compare(x, y) * sort.dir || collator.compare(a.name, b.name);
  });
}

export type FolderIndex = ReadonlyMap<string, ExplorerFolder>;

export const indexFolders = (folders: readonly ExplorerFolder[]): FolderIndex => new Map(folders.map((f) => [f.key, f]));

/** From the root of the tree down to the folder itself. Safe against loops in the data. */
export function pathOf(index: FolderIndex, key: string | null): ExplorerFolder[] {
  const path: ExplorerFolder[] = [];
  const seen = new Set<string>();
  for (let k = key; k !== null && !seen.has(k); ) {
    const f = index.get(k);
    if (!f) break;
    seen.add(k);
    path.unshift(f);
    k = f.parent;
  }
  return path;
}

export const isInside = (index: FolderIndex, key: string, ancestor: string) => pathOf(index, key).some((f) => f.key === ancestor);

/** «Νέος φάκελος», «Νέος φάκελος (2)», … */
export function freeName(wanted: string, taken: readonly string[]): string {
  const used = new Set(taken.map(fold));
  if (!used.has(fold(wanted))) return wanted;
  for (let n = 2; ; n++) if (!used.has(fold(`${wanted} (${n})`))) return `${wanted} (${n})`;
}

/** Why a name cannot be given, or null. */
export function nameProblem(name: string, siblings: readonly string[]): string | null {
  const n = name.trim();
  if (!n) return 'Γράψτε ένα όνομα.';
  if (n.length > 250) return 'Το όνομα είναι πολύ μεγάλο (έως 250 χαρακτήρες).';
  if (siblings.some((s) => fold(s.trim()) === fold(n))) return `Υπάρχει ήδη φάκελος με το όνομα «${n}» εδώ.`;
  return null;
}

/** Why these entries cannot go into the folder, or null when they can. */
export function transferProblem(index: FolderIndex, entries: readonly ExplorerEntry[], target: ExplorerFolder, mode: TransferMode): string | null {
  if (!entries.length) return 'Δεν έχετε επιλέξει τίποτα.';
  if (entries.some((e) => e.parent === target.key)) return 'Βρίσκονται ήδη σε αυτόν τον φάκελο.';
  const folders = entries.filter((e) => e.kind === 'folder');
  if (folders.length) {
    if (mode === 'copy') return 'Οι φάκελοι μετακινούνται, δεν αντιγράφονται.';
    if (folders.some((f) => !f.can.move)) return 'Δεν έχετε δικαίωμα να μετακινήσετε αυτόν τον φάκελο.';
    if (folders.some((f) => isInside(index, target.key, f.key))) return 'Ένας φάκελος δεν μπαίνει μέσα στον εαυτό του.';
    // The category (personal, central) stays with the folder, so it cannot cross to another root.
    const root = pathOf(index, target.key)[0]?.key;
    if (folders.some((f) => pathOf(index, f.key)[0]?.key !== root)) return 'Οι φάκελοι μετακινούνται μόνο μέσα στην ίδια ενότητα.';
    if (!target.can.addFolders) return 'Δεν έχετε δικαίωμα αλλαγών σε αυτόν τον φάκελο.';
    const names = new Set([...index.values()].filter((f) => f.parent === target.key).map((f) => fold(f.name)));
    const same = folders.find((f) => names.has(fold(f.name)));
    if (same) return `Υπάρχει ήδη φάκελος «${same.name}» εκεί.`;
  }
  const items = entries.filter((e) => e.kind === 'item');
  if (items.length) {
    if (target.root) return 'Τα έγγραφα μπαίνουν μέσα σε φάκελο.';
    if (!target.can.addItems) return 'Δεν έχετε δικαίωμα αλλαγών σε αυτόν τον φάκελο.';
    if (items.some((i) => !(mode === 'move' ? i.can.move : i.can.copy)))
      return mode === 'move' ? 'Δεν έχετε δικαίωμα να τα αφαιρέσετε από τον φάκελό τους. Μπορείτε να τα αντιγράψετε.' : 'Δεν αντιγράφονται.';
  }
  return null;
}

/** What a drag does: moves, or copies with Ctrl and whatever can only be copied. */
export const dragMode = (entries: readonly ExplorerEntry[], ctrl: boolean): TransferMode =>
  ctrl || (entries.length > 0 && entries.every((e) => !e.can.move && e.can.copy)) ? 'copy' : 'move';

export interface TreeRow {
  folder: ExplorerFolder;
  level: number;
  hasChildren: boolean;
  open: boolean;
}

/** The visible rows of the tree, in order. */
export function treeRows(folders: readonly ExplorerFolder[], open: ReadonlySet<string>): TreeRow[] {
  const children = new Map<string | null, ExplorerFolder[]>();
  for (const f of folders) children.set(f.parent, [...(children.get(f.parent) ?? []), f]);
  const rows: TreeRow[] = [];
  const walk = (parent: string | null, level: number) => {
    const list = children.get(parent) ?? [];
    // The roots keep the order they were given in.
    for (const folder of parent === null ? list : [...list].sort((a, b) => compareNames(a.name, b.name))) {
      const hasChildren = children.has(folder.key) || !!folder.lazy;
      const isOpen = hasChildren && open.has(folder.key);
      rows.push({ folder, level, hasChildren, open: isOpen });
      if (isOpen) walk(folder.key, level + 1);
    }
  };
  walk(null, 1);
  return rows;
}

/** «3 στοιχεία», «1 στοιχείο». */
export const countLabel = (n: number, one = 'στοιχείο', many = 'στοιχεία') => `${n} ${n === 1 ? one : many}`;
