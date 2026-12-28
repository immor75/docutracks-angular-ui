import { describe, expect, it } from 'vitest';
import { dragMode, treeRows } from '../../shared/explorer/explorer-logic';
import { LocalDir, LocalFile, isNoise } from './local-disk';
import { canPreview, fileKind, findLocal, localFolders, localItem, localOf } from './local-map';
import { keyOf, paramOf } from './personal-map';

const file = (id: number, dir: number, name: string): LocalFile => ({ id, dir, name, size: 2048, modified: '2026-12-01T08:00:00Z', get: () => Promise.reject(new Error()) });
const dir = (id: number, parent: number | null, name: string, files: LocalFile[] = [], state: LocalDir['state'] = 'ready'): LocalDir =>
  ({ id, parent, name, state, files, truncated: false, error: null });

const dirs = [
  dir(1, null, 'Εισερχόμενα email', [file(11, 1, 'Αίτηση.pdf')]),
  dir(2, 1, 'Τιμολόγια', [file(12, 2, 'Τιμολόγιο 118.pdf')], 'unread'),
  dir(3, null, 'Τιμολόγια 2025', [file(13, 3, 'τιμολογιο παλιό.docx')]),
];

describe('the computer in the explorer', () => {
  it('has its own addresses, which are not taken for folders of Docutracks', () => {
    expect([keyOf('pc'), keyOf('pc-4'), keyOf('pc-x')]).toEqual(['r:pc', 'l:4', 'r:personal']);
    expect([paramOf('r:pc'), paramOf('l:4'), paramOf('f:4')]).toEqual(['pc', 'pc-4', '4']);
  });

  it('shows an arrow on a folder that has not been read yet', () => {
    const rows = treeRows(localFolders(dirs), new Set(['r:pc', 'l:1']));
    expect(rows.map((r) => [r.folder.key, r.level, r.hasChildren])).toEqual([['r:pc', 1, true], ['l:1', 2, true], ['l:2', 3, true], ['l:3', 2, false]]);
  });

  it('searches names without accents, only under the folder that is open', () => {
    expect(findLocal(dirs, null, 'τιμολογι').map((e) => e.key)).toEqual(['l:2', 'l:3', 'y:12', 'y:13']);
    expect(findLocal(dirs, 1, 'ΤΙΜΟΛΟΓΙ').map((e) => e.key)).toEqual(['l:2', 'y:12']);
    expect(findLocal(dirs, 2, 'τιμολογια')).toEqual([]);
  });

  it('files are only copied: nothing leaves the computer', () => {
    const item = localItem(dirs[0].files[0]);
    expect(item.can).toEqual({ copy: true });
    expect(dragMode([item], false)).toBe('copy');
    expect(localOf(item)?.name).toBe('Αίτηση.pdf');
  });

  it('leaves out system files, names the kinds and previews only what is safe', () => {
    expect(['desktop.ini', 'Thumbs.db', '~$Αίτηση.docx', '.git', 'Αίτηση.docx'].map(isNoise)).toEqual([true, true, true, true, false]);
    expect([fileKind('a.PDF'), fileKind('a.exe'), fileKind('a')]).toEqual(['PDF', 'Αρχείο EXE', 'Αρχείο']);
    expect([canPreview('a.pdf'), canPreview('a.html'), canPreview('a.svg')]).toEqual([true, false, false]);
  });
});
