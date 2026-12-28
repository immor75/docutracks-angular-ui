// The forms with more than fields: external recipients by e-mail, signers of a draft, charge across
// departments, the preview for ΚΗΜΔΗΣ, cases and personal folders, and signing with a USB token.
// As the API builds them from the pages of the classic UI (MailForm, SignaturesForm, KimdisForm, FolderForms).

import { ORG, USERS } from './lib.mjs';

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('el');
const groupsOnly = (nodes) => nodes.map((n) => ({ ...n, Users: [], SubGroups: groupsOnly(n.SubGroups ?? []) }));
const flat = (nodes) => nodes.flatMap((n) => [n, ...flat(n.SubGroups ?? [])]);
const GROUPS = flat(ORG);
export const groupTitle = (id) => GROUPS.find((g) => g.Id === id)?.DisplayName ?? `Υπηρεσία ${id}`;

/* ---------- contacts and e-mail ---------- */

const CONTACTS = [
  [701, 'Δήμος Λαμιέων', ['info@lamia.example.gr', 'protokollo@lamia.example.gr']],
  [702, 'Περιφέρεια Στερεάς Ελλάδας', ['protocol@pste.example.gr']],
  [703, 'Παπαδοπούλου Άννα', []],
  [704, 'Τεχνική Εταιρεία «ΑΒΓ» Α.Ε.', ['contact@abg.example.gr']],
].map(([Id, Label, Emails]) => ({ Id, Label, Emails }));

const MB = 1024 * 1024;
const line = (id, extra = {}) => {
  const c = CONTACTS.find((x) => x.Id === id);
  return { Id: c.Id, Name: c.Label, Email: c.Emails[0] ?? null, Emails: c.Emails, ...extra };
};

/** What UiSend adds for an outgoing document with external recipients. */
export function mailFields(d) {
  const files = [{ Id: d.id * 10 + 1, Label: 'Κυρίως έγγραφο.pdf' }, { Id: d.id * 10 + 2, Label: 'Παράρτημα.pdf' }];
  const sent = (d.mailed ?? [702]).map((id) => line(id, { Sent: true, CanResend: true }));
  const pending = [701, 703].filter((id) => !(d.mailed ?? []).includes(id)).map((id) => line(id));
  const list = (Key, Label, Recipients, Hint) => ({ Kind: 'mailRecipients', Key, Label: `${Label} (εξωτερικοί)`, AllowNew: true, Source: 'contacts', Recipients, Files: files, Hint });
  return [
    list('MailRecipients', 'Αποδέκτες', [...pending, ...sent], 'Θα σταλούν ηλεκτρονικά μηνύματα στις διευθύνσεις e-mail αυτών των λιστών. Οι αλλαγές στους αποδέκτες ισχύουν μόνο για αυτή την αποστολή.'),
    list('MailShares', 'Κοινοποιήσεις', []),
    { Kind: 'text', Key: 'MailSubject', Label: 'Θέμα μηνύματος', MaxLength: 500, Value: d.title },
    { Kind: 'comment', Key: 'MailBody', Label: 'Κείμενο μηνύματος', MaxLength: 4000, Value: 'Σας αποστέλλουμε συνημμένα το έγγραφο της υπηρεσίας μας.' },
    { Kind: 'checkbox', Key: 'Encrypt', Label: 'Κρυπτογράφηση αρχείου', Value: false },
    {
      Kind: 'text', Key: 'EncryptionPassword', Label: 'Κωδικός κρυπτογράφησης', MaxLength: 400, Required: true, RequiredMessage: 'Συμπληρώστε τον κωδικό κρυπτογράφησης.',
      ShowIf: [{ Key: 'Encrypt', Value: true }], Hint: 'Θα τον χρειαστεί ο παραλήπτης για να ανοίξει το αρχείο.',
    },
    {
      Kind: 'relatedFiles', Key: 'RelatedFiles', Label: 'Αποστολή και σχετικών εγγράφων με το μήνυμα', BaseSize: 6 * MB, MaxSizeMb: 25,
      Documents: [
        { Id: 801, Title: 'Αίτηση χορήγησης βεβαίωσης', Relation: 'Απάντηση σε', Files: [{ Id: 8011, Name: 'Αίτηση.pdf', Size: 3 * MB }, { Id: 8012, Name: 'Σχέδια κτιρίου.pdf', Size: 18 * MB }] },
        { Id: 802, Title: 'Εσωτερικό σημείωμα', Relation: 'Σχετικό', Disabled: true, Files: [{ Id: 8021, Name: 'Σημείωμα.pdf', Size: MB }] },
      ],
    },
  ];
}

/** The checks of the form, then who got it; { error } or { targets }. */
export function sendMail(d, v) {
  const lines = [...(v.MailRecipients ?? []), ...(v.MailShares ?? [])].filter((l) => !l.Sent || l.Resend);
  if (!lines.length && !(v.Groups ?? []).length) return { error: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.' };
  const bad = lines.find((l) => l.Email && !/^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$/.test(l.Email));
  if (bad) return { error: `Δεν είναι δυνατή η αποστολή σε μη έγκυρη διεύθυνση e-mail: ${bad.Email}` };
  d.mailed = [...new Set([...(d.mailed ?? [702]), ...lines.map((l) => l.Id)])];
  const files = (v.RelatedFiles ?? []).reduce((n, r) => n + r.Files.length, 0);
  return {
    targets: lines.map((l) => `${l.Name} (${l.Email || 'χωρίς e-mail'}${l.Resend ? ', ξανά' : ''}${l.Files ? `, ${l.Files.length} αρχεία` : ''})`),
    note: [v.MailSubject !== d.title ? `Θέμα: ${v.MailSubject}` : '', files ? `Αρχεία σχετικών: ${files}` : '', v.Encrypt ? 'Κρυπτογραφημένο' : ''].filter(Boolean).join('. '),
  };
}

/* ---------- signers of a draft ---------- */

const SIGNING = GROUPS.filter((g) => ![1, 2].includes(g.Id)).map((g) => g.Id);
export const canSign = (id) => SIGNING.includes(id);

export function signersForm(d) {
  const now = signersOf(d);
  const locked = d.id % 2 === 0;
  const people = (Key, Label, extra) => ({ Kind: 'people', Key, Label, Multi: true, Value: now[Key] ?? [], ...extra });
  const groups = { Pick: 'groups', Tree: groupsOnly(ORG), AllowedGroups: SIGNING };
  return {
    Title: 'Επεξεργασία Υπογραφών', Submit: 'Αποθήκευση',
    Message: 'Αλλάξτε όσους δεν έχουν υπογράψει ακόμη. Όσοι έχουν υπογράψει, ή είναι οι επόμενοι στη σειρά, μένουν όπως είναι.',
    Fields: [
      { Kind: 'hidden', Key: 'LastUpdatedAt', Label: '', Value: `${d.id}-1` },
      people('FinalSigners', 'Τελικοί υπογράφοντες (εσωτερικοί)', { ...groups, Required: true, RequiredMessage: 'Δεν έχει επιλεγεί τελικός υπογράφων.' }),
      { Kind: 'comment', Key: 'ExternalSigners', Label: 'Τελικοί υπογράφοντες (εξωτερικοί)', MaxLength: 1000, Value: now.ExternalSigners ?? null },
      people('ExtraCosigners', 'Προσυπογράφοντες', { ...groups, Locked: locked ? now.ExtraCosigners : null, Hint: 'Οι ενδιάμεσες υπηρεσίες προστίθενται αυτόματα από την ιεραρχία.' }),
      people('CoAuthors', 'Συντάκτες με υπογραφή', { Pick: 'users', PerGroup: true, Tree: ORG, Disabled: true }),
      { Kind: 'chain', Key: 'Chain', Label: 'Σειρά υπογραφών', From: { Finals: 'FinalSigners', Extra: 'ExtraCosigners', CoAuthors: 'CoAuthors', Ratifiers: 'Ratifiers' } },
    ],
  };
}
const firstUser = GROUPS.map((g) => ({ g, u: g.Users?.[0] })).find((x) => x.u);
const signersOf = (d) => d.signers ?? { FinalSigners: [{ GroupId: SIGNING[0] }], ExtraCosigners: [{ GroupId: SIGNING[1] }], CoAuthors: [{ UserId: firstUser.u.Id, GroupId: firstUser.g.Id }] };

export function saveSigners(d, v) {
  if (v.LastUpdatedAt !== `${d.id}-1`) return 'Το έγγραφο έχει αλλάξει. Ανοίξτε ξανά τη φόρμα.';
  for (const x of d.id % 2 === 0 ? signersOf(d).ExtraCosigners : []) {
    if (!(v.ExtraCosigners ?? []).some((y) => y.GroupId === x.GroupId)) return 'Δεν αφαιρείται όποιος έχει υπογράψει.';
  }
  d.signers = { FinalSigners: v.FinalSigners, ExtraCosigners: v.ExtraCosigners, CoAuthors: v.CoAuthors, ExternalSigners: v.ExternalSigners };
  return null;
}

/* ---------- charge across departments ---------- */

export const departmentsForm = (d, comment) => ({
  Title: 'Χρέωση σε Τμήματα', Submit: 'Χρέωση',
  Fields: [
    { Kind: 'people', Key: 'Assignees', Label: 'Στους χρήστες', Pick: 'users', PerGroup: true, Multi: true, Tree: ORG, Required: true, RequiredMessage: 'Επιλέξτε χρήστη.', Hint: 'Ένας χρήστης από κάθε τμήμα που χρεώνεται.' },
    { Kind: 'people', Key: 'ExtraAssignees', Label: 'Συγχρέωση', Pick: 'users', PerGroup: true, Multi: true, Tree: ORG, Hint: 'Άλλοι χρήστες των ίδιων τμημάτων.' },
    { Kind: 'checkbox', Key: 'Urgent', Label: 'Χειρισμός κατά προτεραιότητα', Value: !!d.urgent },
    { Kind: 'checkbox', Key: 'ForAnswer', Label: 'Χρέωση προς Απάντηση', Value: false },
    comment,
  ],
});

export function checkDepartments(v) {
  const main = v.Assignees ?? [];
  if (new Set(main.map((p) => p.GroupId)).size < main.length) return 'Επιλέξτε έναν χρήστη από κάθε τμήμα. Τους υπόλοιπους βάλτε τους στη συγχρέωση.';
  if ((v.ExtraAssignees ?? []).some((e) => !main.some((m) => m.GroupId === e.GroupId))) return 'Η συγχρέωση αφορά μόνο χρήστες των τμημάτων που χρεώνονται.';
  return null;
}

/* ---------- ΚΗΜΔΗΣ ---------- */

export function kimdisForm(d) {
  const note = (Key, Label, Tone, Lines) => ({ Kind: 'warning', Key, Label, Tone, Lines });
  if (!d.protocol || d.kimdisSent) {
    return {
      Title: 'Δημοσίευση σε ΚΗΜΔΗΣ (API)', Submit: '',
      Fields: [note('Note0', 'Το έγγραφο δεν μπορεί να σταλεί:', 'error', [d.kimdisSent ? 'Έχει ήδη σταλεί στο ΚΗΜΔΗΣ.' : 'Δεν έχει αριθμό πρωτοκόλλου.'])],
    };
  }
  return {
    Title: 'Δημοσίευση σε ΚΗΜΔΗΣ (API)', Submit: 'Αποστολή στο ΚΗΜΔΗΣ', Message: 'Ελέγξτε τα στοιχεία πριν από την αποστολή.',
    Fields: [
      note('Note0', 'Περιβάλλον δοκιμών: η πράξη δεν δημοσιεύεται πραγματικά.', 'info'),
      note('Note1', 'Παρατηρήσεις', null, ['Δεν έχει οριστεί κωδικός NUTS και θα σταλεί ο προεπιλεγμένος.']),
      {
        Kind: 'preview', Key: 'Preview', Label: 'Στοιχεία που θα σταλούν',
        Sections: [
          { Title: 'Στοιχεία πράξης', Items: [['Είδος', 'Σύμβαση'], ['Τίτλος', d.title], ['Αριθμ. Πρωτ.', d.protocol], ['Ποσό χωρίς ΦΠΑ', '12.400,00 €']].map(([Label, Value]) => ({ Label, Value })) },
          { Title: 'Αντικείμενα', Head: ['Περιγραφή', 'CPV', 'Ποσότητα', 'Ποσό'], Rows: [['Χαρτί εκτύπωσης Α4', '30197630-1', '400', '1.400,00 €'], ['Φορητοί υπολογιστές', '30213100-6', '11', '11.000,00 €']] },
          { Title: 'Ανάδοχοι', Lines: ['Τεχνική Εταιρεία «ΑΒΓ» Α.Ε. (ΑΦΜ 099999999)'] },
          { Title: 'Το μήνυμα προς το ΚΗΜΔΗΣ (JSON)', Code: JSON.stringify({ title: d.title, protocolNumber: d.protocol, totalCostWithoutVAT: 12400 }, null, 2) },
        ],
      },
    ],
  };
}

/* ---------- cases and personal folders ---------- */

export const folderForm = (d) => ({
  Title: 'Δημιουργία νέου φακέλου', Submit: 'Δημιουργία', Message: 'Θα δημιουργηθεί νέα υπόθεση που περιέχει το έγγραφο.',
  Fields: [
    { Kind: 'text', Key: 'FolderName', Label: 'Τίτλος φακέλου', Required: true, RequiredMessage: 'Συμπληρώστε τον τίτλο του φακέλου.', MaxLength: 1000, Value: d.title },
    { Kind: 'select', Key: 'FolderType', Label: 'Τύπος φακέλου', Required: true, Options: [{ Id: 1, Label: 'Γενική υπόθεση' }, { Id: 2, Label: 'Προμήθεια' }], Value: 1 },
    { Kind: 'select', Key: 'DocumentKind', Label: 'Είδος εγγράφου στον φάκελο', Source: 'folder-document-kinds', DependsOn: 'FolderType', Options: [{ Id: 0, Label: 'Αταξινόμητα' }], Value: 0 },
    { Kind: 'select', Key: 'Owner', Label: 'Υπηρεσία', Required: true, RequiredMessage: 'Επιλέξτε υπηρεσία.', Source: 'folder-groups', DependsOn: 'FolderType', Options: [], Value: null },
    { Kind: 'select', Key: 'Assignee', Label: 'Υπεύθυνος', Source: 'folder-users', DependsOn: 'Owner', Options: [], Value: null },
  ],
});
const node = (Id, Name, Children = []) => ({ Id, Name, Children });
const TREE = [
  { Id: null, Name: 'Προσωπικοί φάκελοι', Children: [node(61, 'Εκκρεμότητες', [node(62, 'Έργα 2026')]), node(63, 'Βεβαιώσεις')] },
  { Id: null, Name: 'Κοινόχρηστοι φάκελοι', Children: [node(64, 'Διαγωνισμοί')] },
];
export const personalForm = () => ({
  Title: 'Προσθήκη σε Προσωπικό Φάκελο', Submit: 'Προσθήκη',
  Fields: [{ Kind: 'folderTree', Key: 'Folders', Label: 'Φάκελοι', Required: true, RequiredMessage: 'Επιλέξτε τουλάχιστον έναν φάκελο.', Folders: TREE }],
});

export function specialLookup(source, search, parent) {
  const q = fold(search).trim();
  const row = (Id, Label) => ({ Id, Label });
  switch (source) {
    case 'contacts':
      return q.length < 2 ? [] : CONTACTS.filter((c) => fold(c.Label).includes(q));
    case 'folder-document-kinds':
      return parent === 2 ? [row(21, 'Διακήρυξη'), row(22, 'Προσφορά')] : [row(11, 'Αίτηση')];
    case 'folder-groups':
      return GROUPS.filter((g) => (parent === 2 ? g.Id === 7 : g.Users?.length)).map((g) => row(g.Id, g.DisplayName));
    case 'folder-users':
      return (GROUPS.find((g) => g.Id === parent)?.Users ?? []).map((u) => row(u.Id, u.DisplayName));
    default:
      return null;
  }
}

/* ---------- USB token ---------- */

const pending = new Map();
let next = 1;

/** The hash of the prepared file; the second step names it with the ticket. */
export function signHash(body) {
  const Ticket = `sig-${next++}`;
  pending.set(Ticket, { ...body, user: USERS[0].Id });
  return { Ticket, Hash: Buffer.from(`hash of ${body.DocumentId}`).toString('base64'), Certificate: body.Certificate ?? null };
}
export function signComplete(body) {
  const p = pending.get(body.Ticket);
  if (!p || p.GroupId !== body.GroupId) return { error: 'Η υπογραφή άργησε πολύ. Ξεκινήστε την από την αρχή.' };
  if ((body.Signature ?? '').length <= 50) return { error: 'Το token δεν έδωσε υπογραφή. Ελέγξτε ότι είναι συνδεδεμένο και δοκιμάστε ξανά.' };
  pending.delete(body.Ticket);
  return { pending: p };
}
