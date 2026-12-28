import { describe, expect, it } from 'vitest';
import { flattenFolders } from './doc-action-dialog';

describe('flattenFolders', () => {
  it('headings cannot be picked; a folder of two trees is one row', () => {
    const shared = { Id: 5, Name: 'Κοινός', Children: [] };
    const rows = flattenFolders([
      { Id: null, Name: 'Προσωπικοί', Children: [{ Id: 1, Name: 'Έργα', Children: [shared] }] },
      { Id: null, Name: 'Κοινόχρηστοι', Children: [shared] },
    ]);
    expect(rows.map((r) => [r.id, r.depth, r.path])).toEqual([[-1, 0, ''], [1, 1, 'Προσωπικοί'], [5, 2, 'Προσωπικοί › Έργα'], [-2, 0, '']]);
  });
});
