import { describe, expect, it } from 'vitest';
import { ActionField } from '../../../core/documents-models';
import { fieldErrors, isShown } from './action-form-rules';

const PUBLISHED = { Key: 'Status', Value: 1 };
const publication: ActionField[] = [
  { Kind: 'text', Key: 'Code', Label: 'ΑΔΑΜ', RequiredIf: PUBLISHED },
  { Kind: 'select', Key: 'Status', Label: 'Κατάσταση', Options: [] },
  { Kind: 'date', Key: 'Date', Label: 'Ημερομηνία', RequiredIf: PUBLISHED, NotFuture: true },
];

describe('fieldErrors', () => {
  it('fields required only when published', () => {
    expect(fieldErrors(publication, { Code: '', Status: 0, Date: null })).toEqual({});
    expect(Object.keys(fieldErrors(publication, { Code: '', Status: 1, Date: null }))).toEqual(['Code', 'Date']);
  });
  it('today is allowed, tomorrow is not', () => {
    const on = (d: string) => fieldErrors(publication, { Code: 'x', Status: 1, Date: d }, '2026-12-28');
    expect(on('2026-12-28')).toEqual({});
    expect(on('2026-12-29')).toEqual({ Date: 'Η ημερομηνία δεν μπορεί να είναι μελλοντική.' });
  });
  it('choice 0 counts as an answer', () => {
    const f: ActionField[] = [{ Kind: 'radio', Key: 'D', Label: 'Γνώμη', Required: true, Options: [] }];
    expect(fieldErrors(f, { D: 0 })).toEqual({});
    expect(fieldErrors(f, { D: null })).toEqual({ D: 'Συμπληρώστε το πεδίο «Γνώμη».' });
  });
  it('hidden fields are not checked; past dates only where allowed', () => {
    const when = [{ Key: 'Stage', Value: 5 }];
    const f: ActionField[] = [
      { Kind: 'text', Key: 'Phone', Label: 'Τηλέφωνο', Required: true, ShowIf: when },
      { Kind: 'date', Key: 'Due', Label: 'Εκτίμηση', NotPast: true },
    ];
    expect(isShown(f[0], { Stage: 1 })).toBe(false);
    expect(fieldErrors(f, { Stage: 1, Phone: '', Due: null }, '2026-12-28')).toEqual({});
    expect(Object.keys(fieldErrors(f, { Stage: 5, Phone: '', Due: '2026-12-27' }, '2026-12-28'))).toEqual(['Phone', 'Due']);
    expect(fieldErrors(f, { Stage: 5, Phone: '1', Due: '2026-12-28' }, '2026-12-28')).toEqual({});
  });
  it('PDF only while the condition holds', () => {
    const f: ActionField[] = [
      { Kind: 'files', Key: 'File', Label: 'Αρχείο', Multi: false, AcceptIf: { Key: 'Signed', Value: true, Accept: '.pdf', Message: 'pdf' } },
    ];
    const file = (Name: string) => [{ TempId: 't', Name, Size: 1, IsPdf: false }];
    expect(fieldErrors(f, { File: file('a.docx'), Signed: false })).toEqual({});
    expect(fieldErrors(f, { File: file('a.docx'), Signed: true })).toEqual({ File: 'pdf' });
    expect(fieldErrors(f, { File: file('A.PDF'), Signed: true })).toEqual({});
  });
  it('what only shows something is not checked; an empty list of folders is', () => {
    const f: ActionField[] = [
      { Kind: 'preview', Key: 'P', Label: '', Required: true, Sections: [] },
      { Kind: 'chain', Key: 'C', Label: '', Required: true, From: { Finals: 'F' } },
      { Kind: 'folderTree', Key: 'Folders', Label: 'Φάκελοι', Required: true, RequiredMessage: 'Επιλέξτε φάκελο.', Folders: [] },
    ];
    expect(fieldErrors(f, { Folders: [] })).toEqual({ Folders: 'Επιλέξτε φάκελο.' });
    expect(fieldErrors(f, { Folders: [3] })).toEqual({});
  });
});
