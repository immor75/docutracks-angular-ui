import { describe, expect, it } from 'vitest';
import { PersonalFolder } from '../../core/personal-api';
import { indexFolders } from '../../shared/explorer/explorer-logic';
import { findFolders, folderId, keyOf, paramOf, toFolders, toItems } from './personal-map';

const folder = (Id: number, more: Partial<PersonalFolder> = {}): PersonalFolder => ({
  Id, ParentId: null, Root: 'personal', Name: `Φάκελος ${Id}`, Modified: null, Count: 0, Shared: false, Owner: null,
  CanEdit: true, CanDelete: true, CanShare: true, ...more,
});

describe('personal folders in the explorer', () => {
  it('reads the place from the URL, with the own folder as default', () => {
    expect(keyOf(null)).toBe('r:personal');
    expect(keyOf('shared')).toBe('r:shared');
    expect(keyOf('12')).toBe('f:12');
    expect(keyOf('<x>')).toBe('r:personal');
    expect(paramOf('f:12')).toBe('12');
    expect(folderId('r:central')).toBeNull();
  });

  it('shows «shared» and «central» only when they have something', () => {
    const none = toFolders({ Folders: [folder(1)], CanCreate: true, CanCreateCentral: false });
    expect(none.filter((f) => f.root).map((f) => f.key)).toEqual(['r:personal']);
    const all = toFolders({ Folders: [folder(2, { Root: 'shared' })], CanCreate: true, CanCreateCentral: true });
    expect(all.filter((f) => f.root).map((f) => f.key)).toEqual(['r:personal', 'r:shared', 'r:central']);
  });

  it('puts a folder whose parent is not visible at the top of its root', () => {
    const list = toFolders({ Folders: [folder(5, { ParentId: 99, Root: 'shared' }), folder(6, { ParentId: 5, Root: 'shared' })], CanCreate: true, CanCreateCentral: false });
    expect(list.find((f) => f.key === 'f:5')?.parent).toBe('r:shared');
    expect(list.find((f) => f.key === 'f:6')?.parent).toBe('f:5');
  });

  it('lets documents be copied from anywhere, but moved only out of a folder that can change', () => {
    const list = toFolders({ Folders: [folder(1), folder(2, { CanEdit: false })], CanCreate: true, CanCreateCentral: false });
    const doc = (FolderId: number) => ({ FolderId, CopyId: 7, DocumentId: 3, GroupId: 2, Type: 1 as const, Title: '', ProtocolText: null, Date: null });
    const [a, b] = toItems({ Documents: [doc(1), doc(2)], Files: [], Truncated: false }, indexFolders(list));
    expect(a.key).not.toBe(b.key);
    expect(a.name).toBe('(χωρίς θέμα)');
    expect([a.can.move, a.can.copy]).toEqual([true, true]);
    expect([b.can.move, b.can.copy, b.can.remove]).toEqual([false, true, false]);
  });

  it('finds folders by words, without accents', () => {
    const list = toFolders({ Folders: [folder(1, { Name: 'Άδειες προσωπικού 2026' })], CanCreate: true, CanCreateCentral: false });
    expect(findFolders(list, 'αδειεσ 2026')).toHaveLength(1);
    expect(findFolders(list, 'φάκελός')).toHaveLength(0);
  });
});
