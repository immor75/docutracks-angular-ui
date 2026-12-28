import { describe, expect, it } from 'vitest';
import { freeName, indexFolders, nameProblem, pathOf, sortEntries, transferProblem, treeRows } from './explorer-logic';
import { ExplorerFolder, ExplorerItem } from './explorer-models';

const all = { rename: true, move: true, copy: true, remove: true, addFolders: true, addItems: true };
const folder = (key: string, parent: string | null, name = key, extra: Partial<ExplorerFolder> = {}): ExplorerFolder =>
  ({ kind: 'folder', key, parent, name, can: all, ...extra });
const item = (key: string, parent: string, extra: Partial<ExplorerItem> = {}): ExplorerItem =>
  ({ kind: 'item', key, parent, name: key, icon: 'file', type: 'Εισερχόμενο', can: all, ...extra });

const folders = [
  folder('mine', null, 'Προσωπικοί', { root: true }),
  folder('central', null, 'Κεντρικοί', { root: true }),
  folder('a', 'mine', 'Άδειες'),
  folder('a1', 'a', '2026'),
  folder('b', 'mine', 'Βεβαιώσεις'),
  folder('c', 'central', 'Εγκύκλιοι'),
];
const index = indexFolders(folders);
const get = (k: string) => index.get(k)!;

describe('explorer order', () => {
  it('keeps folders first, sorts numbers by value and puts empty values last', () => {
    const list = [item('Έγγραφο 10', 'a'), item('Έγγραφο 2', 'a'), folder('z', 'a', 'Ω')];
    expect(sortEntries(list, { key: 'name', dir: 1 }).map((e) => e.name)).toEqual(['Ω', 'Έγγραφο 2', 'Έγγραφο 10']);
    expect(sortEntries(list, { key: 'name', dir: -1 }).map((e) => e.name)).toEqual(['Ω', 'Έγγραφο 10', 'Έγγραφο 2']);
    const numbered = [item('x', 'a'), item('y', 'a', { number: '5/2026' })];
    expect(sortEntries(numbered, { key: 'number', dir: -1 }).map((e) => e.key)).toEqual(['y', 'x']);
  });

  it('shows only open branches in the tree', () => {
    expect(treeRows(folders, new Set(['mine'])).map((r) => r.folder.key)).toEqual(['mine', 'a', 'b', 'central']);
    expect(treeRows(folders, new Set(['mine', 'a'])).map((r) => r.level)).toEqual([1, 2, 3, 2, 1]);
  });

  it('finds the path and survives a loop', () => {
    expect(pathOf(index, 'a1').map((f) => f.key)).toEqual(['mine', 'a', 'a1']);
    expect(pathOf(indexFolders([folder('x', 'y'), folder('y', 'x')]), 'x').length).toBe(2);
  });
});

describe('explorer names', () => {
  it('finds a free name', () => {
    expect(freeName('Νέος φάκελος', [])).toBe('Νέος φάκελος');
    expect(freeName('Νέος φάκελος', ['ΝΕΟΣ ΦΑΚΕΛΟΣ', 'Νέος φάκελος (2)'])).toBe('Νέος φάκελος (3)');
  });
  it('refuses empty and duplicate names', () => {
    expect(nameProblem('  ', [])).toBeTruthy();
    expect(nameProblem('αδειες', ['Άδειες'])).toContain('Υπάρχει ήδη');
    expect(nameProblem('Άλλο', ['Άδειες'])).toBeNull();
  });
});

describe('transferProblem', () => {
  it('lets documents move and copy into folders, not into a root', () => {
    expect(transferProblem(index, [item('d', 'a')], get('b'), 'move')).toBeNull();
    expect(transferProblem(index, [item('d', 'a')], get('c'), 'copy')).toBeNull();
    expect(transferProblem(index, [item('d', 'a')], get('mine'), 'move')).toContain('μέσα σε φάκελο');
    expect(transferProblem(index, [item('d', 'a')], get('a'), 'move')).toContain('ήδη');
  });
  it('keeps folders out of themselves and in their own root', () => {
    expect(transferProblem(index, [get('a')], get('a1'), 'move')).toContain('εαυτό');
    expect(transferProblem(index, [get('a')], get('c'), 'move')).toContain('ίδια ενότητα');
    expect(transferProblem(index, [get('a')], get('b'), 'copy')).toContain('δεν αντιγράφονται');
    expect(transferProblem(index, [get('a')], get('b'), 'move')).toBeNull();
    expect(transferProblem(index, [get('a1')], get('mine'), 'move')).toBeNull();
  });
  it('respects the rights of both ends', () => {
    const locked = { ...get('b'), can: {} };
    expect(transferProblem(index, [item('d', 'a')], locked, 'copy')).toContain('δικαίωμα');
    expect(transferProblem(index, [item('d', 'a', { can: { copy: true } })], get('b'), 'move')).toContain('αντιγράψετε');
  });
});
