// Phase 6: the form of each action (GET action-data/{code}) and running it (POST action).
// Texts are the Greek resources of the Razor views (Resources/Global.el.resx); which fields
// appear follows the view of each action (UiActions/UiViewDoc/{Code}.cshtml).

import { tempFile } from './documents-register.mjs';
import {
  checkDepartments, departmentsForm, folderForm, kimdisForm, mailFields, personalForm, saveSigners, sendMail, signersForm, specialLookup,
} from './documents-special.mjs';
import { ORG, USERS, mockNow } from './lib.mjs';

const ME = USERS[0];
const MAX = 1000; // AppSettings.MAX_COMMENT_LENGTH

/** EnergeiaTypes of test-new are rows of a table; these stand in for them. */
const ENERGEIA = [
  { Id: 1, Label: 'Για ενέργεια' },
  { Id: 2, Label: 'Για κοινοποίηση' },
  { Id: 3, Label: 'Για γνώση' },
];
const WRONG_ASSIGN = { Id: 9, Label: 'Λανθασμένη χρέωση' };

/** Θεματικοί φάκελοι (classifiers), with their parents. */
const THEMATIC = [
  [1, 'Προσωπικό', null], [2, 'Άδειες', 1], [3, 'Μισθοδοσία', 1], [4, 'Προμήθειες', null], [5, 'Διαγωνισμοί', 4],
  [6, 'Συμβάσεις', 4], [7, 'Τεχνικά Έργα', null], [8, 'Συντηρήσεις', 7], [9, 'Αιτήσεις πολιτών', null], [10, 'Βεβαιώσεις', 9],
];
const THEMATIC_PRISTINE = THEMATIC.length;
let nextThematic = 100;

/** Undoes the folders created by «Αρχειοθέτηση» (tests start from the same data). */
export function resetActions() {
  THEMATIC.length = THEMATIC_PRISTINE;
  nextThematic = 100;
}
const thematicPath = (id) => {
  const parts = [];
  for (let t = THEMATIC.find((x) => x[0] === id); t; t = THEMATIC.find((x) => x[0] === t[2])) parts.unshift(t[1]);
  return parts.slice(0, -1).join(' › ') || null;
};
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('el');

export function thematicFolders(search) {
  const q = fold(search).trim();
  return THEMATIC.filter(([, name]) => !q || fold(name).includes(q))
    .slice(0, 20)
    .map(([Id, Name]) => ({ Id, Name, Path: thematicPath(Id) }));
}

/** Procedures of ΜΙΤΟΣ (PolitisController.SearchProcedures) with their usual duration in days. */
const PROCEDURES = [
  [31, 'Άδεια λειτουργίας παιδότοπου (104512)', 30], [32, 'Άδεια κατάληψης κοινόχρηστου χώρου (118230)', 20],
  [33, 'Βεβαίωση μόνιμης κατοικίας (100874)', 5], [34, 'Αίτηση για κοινωνικό τιμολόγιο (120018)', 0],
];
const inDays = (n) => {
  const t = new Date();
  t.setDate(t.getDate() + n);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
export function lookup(source, search, parent) {
  const special = specialLookup(source, search, parent);
  if (special) return special;
  const q = fold(search).trim();
  if (source !== 'politis-procedures' || q.length < 2) return [];
  return PROCEDURES.filter(([, t]) => fold(t).includes(q)).map(([Id, Label, days]) => ({ Id, Label, Sets: days ? { EstimatedCompletion: inDays(days) } : null }));
}

/** A subtree of the organisation (the group and, with depth 1, its direct sub-groups). */
const subtree = (group, depth = 99) => {
  // Group 2 of the mock («Κεντρικό Πρωτόκολλο») is node 1 of the organisation tree.
  const id = group === 2 ? 1 : group;
  const find = (n) => (n.Id === id ? n : (n.SubGroups ?? []).map(find).find(Boolean));
  const cut = (n, d) => ({ ...n, SubGroups: d > 0 ? (n.SubGroups ?? []).map((s) => cut(s, d - 1)) : [] });
  const n = ORG.map(find).find(Boolean);
  return n ? [cut(n, depth)] : [];
};
const groupsOnly = (nodes) => nodes.map((n) => ({ ...n, Users: [], SubGroups: groupsOnly(n.SubGroups ?? []) }));
const userName = (id) => USERS.find((u) => u.Id === id)?.DisplayName ?? `Χρήστης ${id}`;
const groupName = (id) => {
  const find = (n) => (n.Id === id ? n : (n.SubGroups ?? []).map(find).find(Boolean));
  return ORG.map(find).find(Boolean)?.DisplayName ?? `Υπηρεσία ${id}`;
};

const comment = (extra = {}) => ({ Kind: 'comment', Key: 'Comment', Label: 'Σχόλιο', MaxLength: MAX, ...extra });

/** Codes this UI runs; everything else stays a link to the classic UI. */
const FORMS = {
  UiArchive: (d) => ({
    Title: 'Αρχειοθέτηση',
    Message: 'Είστε σίγουρος ότι θέλετε να αρχειοθετήσετε το συγκεκριμένο έγγραφο;',
    Submit: 'Αρχειοθέτηση',
    Fields: [
      // UiArchiveDisplayThematicFolder (true), ArchiveActionRequiresThematicFolder (false), AllowNewThematicalFolderByUsers (true)
      {
        Kind: 'thematicFolders', Key: 'ThematicFolders', Label: 'Θεματικοί Φάκελοι', AllowNew: true, Required: false,
        RequiredMessage: 'Δεν έχει επιλεγεί θεματικός φάκελος', Value: d.thematic ?? [],
      },
      comment(),
    ],
  }),
  UiUnArchive: () => ({
    Title: 'Επαναφορά από Αρχειοθέτηση',
    Message: 'Είστε σίγουρος ότι θέλετε να επαναφέρετε σε κατάσταση Δημιουργήθηκε το συγκεκριμένο έγγραφο;',
    Submit: 'Επαναφορά από Αρχειοθέτηση',
    Fields: [comment()],
  }),
  UiCancel: () => ({
    Title: 'Ακύρωση',
    Message: 'Είστε σίγουρος πως επιθυμείτε να ακυρώσετε αυτό το έγγραφο;',
    Submit: 'Συνέχεια',
    Fields: [comment({ Required: true, RequiredMessage: 'Η ενέργεια της ακύρωσης απαιτεί αιτιολόγηση.' })],
  }),
  UiDelete: (d) => ({
    Title: 'Διαγραφή',
    Message: 'Προσοχή. Με την ολοκλήρωση της ενέργειας, το έγγραφο θα διαγραφεί από τον κατάλογο εγγράφων.',
    Warnings: d.state === 'sent' ? ['Σας ενημερώνουμε οτι το έγγραφο έχει διακινηθεί εξωτερικά ή εσωτερικά. Επιθυμείτε να προχωρήσετε στην ενέργεια?'] : [],
    Submit: 'Διαγραφή',
    Danger: true,
    Fields: [],
  }),
  UiUnAssign: () => ({
    Title: 'Αποχρέωση',
    Message: 'Είστε σίγουρος ότι θέλετε να αποχρεωθείτε το έγγραφο;',
    Submit: 'Αποχρέωση',
    Fields: [comment()],
  }),
  // CondIsReturnToDirector / CondIsReturnSxedio / CondIsReturnDraftTo decide the variant; the mock
  // has incoming documents (return to sender, with an Ενέργεια) and drafts (return to a signer).
  UiReturn: (d) =>
    d.type === 3
      ? {
          Title: 'Επιστροφή σχεδίου',
          Submit: 'Επιστροφή',
          Fields: [
            {
              Kind: 'select', Key: 'SignatureId', Label: 'Υπογραφές', Required: true,
              Options: [
                { Id: 0, Label: `Συντάκτης (${d.createdBy})` },
                { Id: 501, Label: 'Τμήμα Προσωπικού' },
                { Id: 502, Label: 'Τμήμα Προμηθειών', Disabled: true, Reason: 'Η υπηρεσία δεν έχει ενεργό προϊστάμενο.' },
              ],
              Value: 0,
            },
            comment(),
            {
              Kind: 'files', Key: 'InternalFiles', Label: 'Συνημμένα Εσωτερικής Χρήσης', Multi: true, MaxSizeMb: 50,
              Hint: 'Τα βλέπουν μόνο όσοι χειρίζονται το σχέδιο. Προστίθενται σε όσα υπάρχουν ήδη.',
            },
          ],
        }
      : {
          Title: 'Επιστροφή στον αποστολέα',
          Submit: 'Επιστροφή',
          Fields: [
            // EnableWrongAssignAsDefaultEnergeiaType (false): choose, nothing preselected
            { Kind: 'select', Key: 'EnergeiaTypeId', Label: 'Ενέργεια', Required: true, RequiredMessage: 'Επιλέξτε ενέργεια.', Options: [...ENERGEIA, WRONG_ASSIGN], Value: null },
            comment(),
          ],
        },
  // ChargeToCurrentOrgGroup (true): users of the current group and its first-level sub-groups.
  UiAssign: (d, group) => ({
    Title: 'Χρέωση',
    Submit: 'Χρέωση',
    Warnings: d.state === 'charged' && d.assignees ? [`To έγγραφο είναι ήδη χρεωμένο σε: Υ.Μ ${groupName(group)} ( ${d.assignees} )`] : [],
    Fields: [
      { Kind: 'people', Key: 'Assignee', Label: 'Στον χρήστη', Pick: 'users', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε χρήστη.', Tree: subtree(group, 1) },
      { Kind: 'people', Key: 'ExtraAssignees', Label: 'Συγχρέωση', Pick: 'users', Multi: true, Tree: subtree(group, 0) },
      { Kind: 'checkbox', Key: 'Urgent', Label: 'Χειρισμός κατά προτεραιότητα', Value: !!d.urgent },
      { Kind: 'checkbox', Key: 'ForAnswer', Label: 'Χρέωση προς Απάντηση', Value: false },
      comment(),
    ],
  }),
  UiNotify: () => ({
    Title: 'Γνωστοποίηση',
    Submit: 'Γνωστοποίηση',
    Fields: [
      { Kind: 'people', Key: 'Users', Label: 'Αναζήτηση Εσωτερικού Αποδέκτη', Pick: 'users', Multi: true, Required: true, RequiredMessage: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.', Tree: ORG },
      comment(),
    ],
  }),
  UiInform: () => ({
    Title: 'Ενημέρωση',
    Submit: 'Ενημέρωση',
    Fields: [
      { Kind: 'people', Key: 'Users', Label: 'Χρήστες προς ενημέρωση', Pick: 'users', Multi: true, Required: true, RequiredMessage: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.', Tree: ORG },
      comment(),
    ],
  }),
  UiChangeCreator: (d) => ({
    Title: 'Αλλαγή Εκδούσας Μονάδας και Καταχωριστή',
    Message: 'Η εκτέλεση της ενέργειας θα ενημερώσει τις πληροφορίες του εγγράφου σχετικά με την Εκδούσα Υπηρεσιακή Μονάδα (μόνο για εξερχόμενα έγγραφα), την Υπηρεσιακή Μονάδα Καταχώρισης και τον Καταχωριστή.',
    Warnings: ['Αν η επιλεγμένη υπηρεσία καταχώρισης έχει διαφορετική υπηρεσία διεκπεραίωσης από την αρχική, δε θα είναι δυνατή η εκ νέου εκτέλεση της Αλλαγής.'],
    Submit: 'Αποθήκευση',
    Fields: [
      { Kind: 'people', Key: 'CreatedBy', Label: 'Καταχωριστής', Hint: 'Η υπηρεσία στην οποία τον επιλέγετε γίνεται Υπηρεσιακή Μονάδα Καταχώρισης.', Pick: 'users', Multi: false, Required: true, Tree: ORG },
      ...(d.type === 2 ? [{ Kind: 'people', Key: 'CreatedForGroup', Label: 'Εκδούσα Υπηρεσιακή Μονάδα', Pick: 'groups', Multi: false, Tree: groupsOnly(ORG) }] : []),
    ],
  }),
  UiSend: (d, group) => sendForm(d, 'Αποστολή', groupsOnly(ORG)),
  UiSendToChild: (d, group) => sendForm(d, 'Αποστολή σε τμήμα', groupsOnly(subtree(group))),
  UiSendToFirstLevelChild: (d, group) => sendForm(d, 'Αποστολή σε Υφιστάμενες Υπηρεσίες', groupsOnly(subtree(group, 1))),

  /* ---------- drafts ---------- */
  UiSendToSign: (d, group) => ({
    Title: 'Αποστολή προς Υπογραφή',
    Message: 'Το σχέδιο θα σταλεί στον επόμενο υπόχρεο υπογραφής.',
    Submit: 'Αποστολή προς Υπογραφή',
    Fields: [info('Επόμενος υπογράφων', [['Όνομα', d.nextToSign ?? USERS[1].DisplayName], ['Υπηρεσία', groupName(group === 2 ? 1 : group)]])],
  }),
  UiUnSign: () => ({
    Title: 'Αναίρεση Υπογραφής',
    Message: 'Η υπογραφή σας έχει ήδη καταχωριστεί. Θέλετε να την αναιρέσετε;',
    Submit: 'Αναίρεση Υπογραφής',
    Fields: [],
  }),
  UiGrabSxedio: () => ({
    Title: 'Ανάληψη υποχρέωσης υπογραφής',
    Message: 'Είστε σίγουρος πως επιθυμείτε να αναλάβετε την υποχρέωση υπογραφής για αυτό το σχέδιο;',
    Submit: 'Συνέχεια',
    Fields: [],
  }),
  UiConvertSxedio: () => ({
    Title: 'Μετατροπή Σχεδίου σε Εξερχόμενο',
    Message: 'Ελέγξτε την ορθότητα του σχεδίου πριν προχωρήσετε στη μετατροπή του σε εξερχόμενο. Είστε σίγουρος πως επιθυμείτε να συνεχίσετε;',
    Submit: 'Μετατροπή',
    Fields: [],
  }),
  UiConvertSxedioAndUploadFile: () => ({
    Title: 'Μετατροπή Σχεδίου σε Εξερχόμενο',
    Message: 'Ελέγξτε την ορθότητα του σχεδίου πριν προχωρήσετε στη μετατροπή του σε εξερχόμενο. Επισυνάψτε το σχέδιο με τις φυσικές υπογραφές.',
    Submit: 'Μετατροπή',
    Fields: [{ Kind: 'files', Key: 'File', Label: 'Υπογεγραμμένο Σχέδιο', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε το υπογεγραμμένο σχέδιο.' }],
  }),
  UiAssignSxedio: (d, group) => ({
    Title: 'Ανάθεση Σχεδίου',
    Message: `Το σχέδιο είναι καταχωρισμένο από τον χρήστη ${d.createdBy}. Επιλέξτε ποιος θα το διεκπεραιώσει.`,
    Submit: 'Ανάθεση',
    Fields: [
      {
        Kind: 'people', Key: 'Assignee', Label: 'Στον χρήστη', Pick: 'users', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε χρήστη.', Tree: subtree(group, 0),
        Hint: 'Το σχέδιο θα αρχειοθετηθεί. Αν έχει τελική υπογραφή, δημιουργείται νέο εξερχόμενο με καταχωριστή τον χρήστη που επιλέγετε, αλλιώς νέο σχέδιο.',
      },
    ],
  }),

  /* ---------- opinion, approval, tasks ---------- */
  UiAssignForConsult: (d, group) => ({
    Title: 'Χρέωση για Γνώμη',
    Submit: 'Χρέωση',
    Fields: [
      { Kind: 'people', Key: 'Assignee', Label: 'Στον χρήστη', Pick: 'users', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε χρήστη.', Tree: subtree(group, 0) },
      { Kind: 'people', Key: 'ExtraAssignees', Label: 'Συγχρέωση', Pick: 'users', Multi: true, Tree: subtree(group, 0) },
      comment(),
    ],
  }),
  UiRegisterConsult: (d) => ({
    Title: 'Καταγραφή Γνώμης',
    Submit: 'Καταχώριση',
    Fields: [
      info('Χρεωμένοι για γνώμη', [['Χρεώθηκε', d.consult?.main ?? ME.DisplayName], ['Συγχρέωση', d.consult?.extra?.join(', ') || '-']]),
      { Kind: 'radio', Key: 'Decision', Label: 'Γνώμη', Required: true, RequiredMessage: 'Επιλέξτε γνώμη.', Options: DECISIONS, Value: d.consult?.decision ?? null },
      comment({ Value: d.consult?.comment ?? null }),
      { Kind: 'files', Key: 'Files', Label: 'Συνημμένα', Multi: true, Value: d.consult?.files ?? [] },
    ],
  }),
  UiSendForApproval: () => ({
    Title: 'Αποστολή για έγκριση',
    Submit: 'Αποστολή για έγκριση',
    Fields: [
      {
        Kind: 'people', Key: 'Users', Label: 'Χρήστες που εγκρίνουν', Pick: 'users', Multi: true, Required: true,
        RequiredMessage: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.', Tree: ORG, Hint: 'Εμφανίζονται μόνο χρήστες με δικαίωμα έγκρισης.',
      },
      comment(),
    ],
  }),
  UiTaskAssignment: (d, group) => ({
    Title: 'Ανάθεση εργασίας',
    Submit: 'Ανάθεση εργασίας',
    Fields: [
      { Kind: 'people', Key: 'Users', Label: 'Χρήστες', Pick: 'users', Multi: true, Required: true, RequiredMessage: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.', Tree: subtree(group) },
      comment(),
    ],
  }),
  UiValidateTaskAssignment: () => ({
    Title: 'Επιβεβαίωση Αναθέσεων Εργασίας',
    Message: 'Θα επιβεβαιωθούν όλες οι αναθέσεις εργασίας που υπάρχουν στο έγγραφο.',
    Submit: 'Επιβεβαίωση',
    Fields: [comment()],
  }),

  /* ---------- protocol, copies, files ---------- */
  UiForwardMainProtocol: (d) => ({
    Title: 'Προώθηση στο Κεντρικό Πρωτόκολλο',
    Message: 'Το έγγραφο θα προωθηθεί στο Κεντρικό Πρωτόκολλο.',
    Warnings: d.forwarded ? ['Η ενέργεια έχει ήδη εκτελεστεί.'] : [],
    Submit: 'Προώθηση',
    Fields: [comment({ Value: 'Για τις δικές σας ενέργειες.' })],
  }),
  UiForwardForProcessing: () => ({
    Title: 'Προώθηση προς διεκπεραίωση',
    Message: 'Το έγγραφο θα προωθηθεί για διεκπεραίωση.',
    Submit: 'Προώθηση',
    Fields: [comment({ Value: 'Για τις δικές σας ενέργειες.' })],
  }),
  UiCreateExactCopy: (d) => ({
    Title: 'Δημιουργία Ακριβούς Αντιγράφου',
    Message: `Η ενέργεια θα δημιουργήσει ακριβές αντίγραφο του εγγράφου με τίτλο: ${d.title}`,
    Submit: 'Δημιουργία Ακριβούς Αντιγράφου',
    Fields: [],
  }),
  UiSignatureVerifiersNotification: () => ({
    Title: 'Ειδοποίηση Ακριβούς Αντιγράφου',
    Message: 'Θα σταλεί ειδοποίηση στους χρήστες με ρόλο «Δημιουργός Ακριβούς Αντιγράφου».',
    Submit: 'Αποστολή ειδοποίησης',
    Fields: [],
  }),
  UiAddDoc: (d) => ({
    Title: 'Ενσωμάτωση Ψηφιακού Αρχείου',
    Submit: 'Αποθήκευση',
    Fields: [
      {
        Kind: 'files', Key: 'File', Label: 'Κυρίως έγγραφο σε ψηφιακή μορφή', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε αρχείο.',
        // Drafts signed by people outside the organisation: the signed file must be a PDF.
        ...(d.type === 3 ? { AcceptIf: { Key: 'ExternallySigned', Value: true, Accept: '.pdf', Message: 'Για ολοκλήρωση των εξωτερικών υπογραφών απαιτείται αρχείο Pdf' } } : {}),
      },
      ...(d.type === 3 ? [{ Kind: 'checkbox', Key: 'ExternallySigned', Label: 'Έχει ολοκληρωθεί η διαδικασία συλλογής εξωτερικών υπογραφών', Value: false }] : []),
    ],
  }),
  UiInvertDocument: (d) => d.type === 2 ? {
    Title: 'Αντιστροφή τύπου εγγράφου',
    Warnings: ['Το έγγραφο που επιλέξατε είναι εξερχόμενο. Είστε σίγουρος ότι θέλετε να μετατραπεί σε εισερχόμενο;'],
    Submit: 'Αντιστροφή τύπου εγγράφου',
    Fields: [{ Kind: 'search', Source: 'contacts', Key: 'Sender', Label: 'Αποστολέας', Required: true, RequiredMessage: 'Επιλέξτε αποστολέα.' }],
  } : ({
    Title: 'Αντιστροφή τύπου εγγράφου',
    Warnings: ['Το έγγραφο που επιλέξατε είναι εισερχόμενο. Είστε σίγουρος ότι θέλετε να μετατραπεί σε εξερχόμενο;'],
    Submit: 'Αντιστροφή τύπου εγγράφου',
    Fields: [{ Kind: 'people', Key: 'CreatedForGroup', Label: 'Εκδούσα Υπηρεσιακή Μονάδα', Pick: 'groups', Multi: false, Required: true, RequiredMessage: 'Επιλέξτε υπηρεσιακή μονάδα.', Tree: groupsOnly(ORG) }],
  }),
  UiRestoreDocument: () => ({
    Title: 'Επαναφορά Εγγράφου',
    Message: 'Είστε σίγουρος/η ότι θέλετε να επαναφέρετε το συγκεκριμένο έγγραφο στον κατάλογο;',
    Submit: 'Επαναφορά',
    Fields: [],
  }),
  UiAdminInitialize: () => ({
    Title: 'Αρχικοποίηση',
    Message: 'Προσοχή. Μετά την ολοκλήρωση αυτής της ενέργειας, τα ψηφιακά αρχεία θα διαγραφούν οριστικά από το έγγραφο.',
    Submit: 'Αρχικοποίηση',
    Danger: true,
    Fields: [],
  }),

  /* ---------- publication ---------- */
  UiDiavgeiaPublish: (d) =>
    d.adam
      ? {
          // RequiresKimdisAndDiavgeiaPublish: ΚΗΜΔΗΣ publishes to ΔΙΑΥΓΕΙΑ itself.
          Title: 'Δημοσίευση σε ΔΙΑΥΓΕΙΑ',
          Message: 'Το έγγραφο έχει ήδη αναρτηθεί στο ΚΗΜΔΗΣ, το οποίο το αναρτά αυτόματα στη ΔΙΑΥΓΕΙΑ. Συμπληρώστε τον ΑΔΑ και την ημερομηνία ανάρτησης.',
          Submit: 'Αποθήκευση',
          Fields: [
            { Kind: 'text', Key: 'Code', Label: 'ΑΔΑ', Required: true, Value: d.ada ?? '' },
            { Kind: 'date', Key: 'Date', Label: 'Ημ. Δημοσίευσης', Required: true, NotFuture: true, Value: null },
          ],
        }
      : {
          Title: 'Δημοσίευση σε ΔΙΑΥΓΕΙΑ',
          Message: 'Πρόκειται να γίνει ανάρτηση της απόφασης στη ΔΙΑΥΓΕΙΑ.',
          Submit: 'Δημοσίευση',
          Fields: [{ Kind: 'checkbox', Key: 'Attachments', Label: 'Να δημοσιευτούν και τα επισυναπτόμενα αρχεία', Value: false }],
        },
  UiDiavgeiaEdit: (d) => publicationForm('Στοιχεία ΔΙΑΥΓΕΙΑ', { Label: 'ΑΔΑ', Value: d.ada ?? '' }, d.pub?.diavgeia),
  UiKimdisPublish: (d) => publicationForm('Δημοσίευση σε ΚΗΜΔΗΣ', { Label: 'ΑΔΑΜ', Value: d.adam ?? '', RequiredIf: PUBLISHED }, d.pub?.kimdis ?? { published: true }, true),
  UiNationalPrintHousePublish: (d) =>
    publicationForm(
      'Δημοσίευση σε Εθνικό Τυπογραφείο',
      { Label: 'Τεύχος, αριθμός και έτος ΦΕΚ', Value: d.fek ?? '', Hint: 'Συμπληρώστε ολόκληρη την αναφορά όπως εμφανίζεται επίσημα, π.χ. Β 4652/2025.' },
      d.pub?.fek,
    ),

  /* ---------- integrations ---------- */
  UiPolitisUpdate: (d) => politisForm(d),
  UiSitePublish: () => ({
    Title: 'Δημοσίευση εγγράφου στην ιστοσελίδα του φορέα',
    Message: 'Το έγγραφο θα δημοσιευτεί στην ιστοσελίδα του φορέα.',
    Submit: 'Δημοσίευση',
    // PublisherName = AegeanUniversityPublisher; other organisations have no fields here.
    Fields: [
      { Kind: 'select', Key: 'Island', Label: 'Νησί', Options: [{ Id: 1, Label: 'Λέσβος' }, { Id: 2, Label: 'Χίος' }], Value: null },
      { Kind: 'select', Key: 'AnnouncementType', Label: 'Τύπος Ανακοίνωσης', Options: [{ Id: 54, Label: 'Γενική ανακοίνωση' }, { Id: 55, Label: 'Θέσεις εργασίας' }], Value: 54 },
      { Kind: 'text', Key: 'FileDescription', Label: 'Περιγραφή Αρχείου', MaxLength: 200 },
    ],
  }),
  UiSendForSitePublish: () => ({
    Title: 'Αποστολή για δημοσίευση στην ιστοσελίδα του φορέα',
    Message: 'Το έγγραφο θα σταλεί στην υπηρεσία που δημοσιεύει στην ιστοσελίδα του φορέα.',
    Submit: 'Αποστολή',
    Fields: [],
  }),
  UiSendForOrgDefinition: () => ({
    Title: 'Αποστολή για Χαρακτηρισμό',
    Message: 'Το έγγραφο θα σταλεί στην υπηρεσία που ορίζει τον χαρακτηρισμό του.',
    Submit: 'Αποστολή',
    Fields: [],
  }),
  UiEditSignatures: (d) => signersForm(d),
  UiAssignToDifferentDepartments: (d) => departmentsForm(d, comment()),
  UiKimdisApiPublish: (d) => kimdisForm(d),
  ProtocolApp_FoldersModule_UiCreateFolder: (d) => folderForm(d),
  ProtocolApp_PersonalFoldersModule_UiAddDocumentToPersonalFolder: () => personalForm(),
  UiPublishToPublicBenefit: () => ({
    Title: 'Δημοσίευση στις Κοινωφελείς',
    Message: 'Το έγγραφο θα δημοσιευτεί στις Κοινωφελείς.',
    Submit: 'Δημοσίευση',
    Fields: [],
  }),
};

const STAGES = [
  'Παραλήφθηκε', 'Υπό επεξεργασία/έλεγχο', 'Αναμονή συμπληρωματικών δικαιολογητικών', 'Παραπομπή σε συλλογικό/γνωμοδοτικό όργανο',
  'Προωθήθηκε', 'Διεκπεραιώθηκε', 'Τέθηκε ΑΡΧΕΙΟ',
].map((Label, i) => ({ Id: i + 1, Label, terminal: i > 4 }));
const FORWARDED = 5;
const NEW_HINT = 'Νέα υπόθεση: ελέγξτε τα στοιχεία και προχωρήστε σε καταχώριση.';

/** UiPolitisUpdate: registers a case, or moves the existing one to a stage. */
function politisForm(d) {
  const c = d.politis;
  const on = (Key, Value) => ({ Key, Value });
  const text = (Key, Label, extra = {}) => ({ Kind: 'text', Key, Label, ...extra });
  const must = { Required: true, RequiredMessage: 'Συμπληρώστε όλα τα υποχρεωτικά στοιχεία προορισμού.' };
  const common = [
    { Kind: 'date', Key: 'EstimatedCompletion', Label: 'Εκτιμώμενος χρόνος διεκπεραίωσης', NotPast: true, Value: c?.due ?? null },
    { Kind: 'checkbox', Key: 'DocsComplete', Label: 'Πληρότητα δικαιολογητικών', Value: !!c?.complete, Hint: 'Ελέγχθηκε η πληρότητα των δικαιολογητικών του αιτούντος.' },
  ];
  if (!c) {
    const id = { Required: true, RequiredMessage: 'Το ταυτοποιητικό είναι υποχρεωτικό.' };
    return {
      Title: 'Ενημέρωση politis.gov.gr', Submit: 'Ενημέρωση', Message: NEW_HINT,
      Fields: [
        { Kind: 'search', Source: 'politis-procedures', Key: 'Procedure', Label: 'Διαδικασία', Required: true, RequiredMessage: 'Η διαδικασία είναι υποχρεωτική.', Hint: 'Αναζήτηση με τίτλο ή ΜΑΚ, από 2 χαρακτήρες.', Value: null },
        { Kind: 'radio', Key: 'SubjectType', Label: 'Είδος Αιτούντος', Required: true, Value: 1, Options: [{ Id: 1, Label: 'Φυσικό Πρόσωπο' }, { Id: 2, Label: 'Νομικό Πρόσωπο' }] },
        { Kind: 'select', Key: 'SubjectIdKind', Label: 'Είδος Ταυτοποιητικού', Required: true, Value: 1, ShowIf: [on('SubjectType', 1)], Options: ['ΑΦΜ', 'ΑΜΚΑ', 'ΑΔΤ', 'ΠΑ'].map((Label, i) => ({ Id: i + 1, Label })) },
        text('SubjectIdValue', 'Ταυτοποιητικό', { MaxLength: 175, ShowIf: [on('SubjectType', 1)], ...id }),
        text('LegalEntityAfm', 'ΑΦΜ Νομικού Προσώπου', { MaxLength: 9, ShowIf: [on('SubjectType', 2)], ...id }),
        ...common,
      ],
    };
  }
  const forward = on('Stage', FORWARDED);
  const inside = [forward, on('Target', 1)];
  const outside = [forward, on('Target', 2)];
  return {
    Title: 'Ενημέρωση politis.gov.gr', Submit: 'Ενημέρωση', Message: 'Υπάρχουσα υπόθεση: επιλέξτε νέο στάδιο για ενημέρωση.',
    Fields: [
      info('Υπόθεση', [['Αριθμός Υπόθεσης', `P-${d.id}`], ['Διαδικασία', c.procedure], ['Ενδιαφερόμενος', c.subject]]),
      ...common,
      {
        Kind: 'radio', Key: 'Stage', Label: 'Επόμενο διαδικαστικό στάδιο', Required: true, RequiredMessage: 'Επιλέξτε το επόμενο διαδικαστικό στάδιο.', Value: c.stage,
        Options: STAGES.map((s) => ({ Id: s.Id, Label: s.Label + (s.Id === c.stage ? ' (τρέχον)' : s.terminal ? ' (τερματικό)' : '') })),
      },
      ...STAGES.filter((s) => s.terminal).map((s) => ({ Kind: 'warning', Key: `Terminal${s.Id}`, Label: 'Προσοχή: πρόκειται για τερματικό διαδικαστικό στάδιο.', ShowIf: [on('Stage', s.Id)] })),
      { Kind: 'radio', Key: 'Target', Label: 'Προώθηση Υπόθεσης', Required: true, Value: 1, ShowIf: [forward], Options: [{ Id: 1, Label: 'Εσωτερική Υπηρεσία' }, { Id: 2, Label: 'Εξωτερικός Φορέας' }] },
      { ...info('Φορέας προορισμού', [['Κωδικός φορέα προορισμού (ΣΔΑΔ)', '100012345'], ['Ονομασία υπηρεσίας προορισμού', 'Dataverse']]), Key: 'OwnOrganisation', ShowIf: inside },
      { Kind: 'select', Key: 'InternalGroup', Label: 'Υπηρεσία (Οργανόγραμμα)', Value: null, ShowIf: inside, Options: [{ Id: 41, Label: 'Τμήμα Προσωπικού (777)' }, { Id: 42, Label: 'Τμήμα Προμηθειών (778)' }] },
      text('PhoreaId', 'Κωδικός φορέα προορισμού (ΣΔΑΔ)', { ShowIf: outside, Hint: 'Π.χ. 100012345.', ...must }),
      text('UnitName', 'Ονομασία υπηρεσίας προορισμού', { ShowIf: outside, ...must }),
      text('OrganicUnitCode', 'Κωδικός Διεύθυνσης/Τμήματος προορισμού', { ShowIf: outside }),
      text('OrganicUnitName', 'Ονομασία Διεύθυνσης/Τμήματος προορισμού', { ShowIf: outside }),
      text('UnitPhone', 'Τηλέφωνο μονάδας προορισμού', { ShowIf: [forward], ...must }),
      text('UnitEmail', 'Email μονάδας προορισμού', { ShowIf: [forward], ...must }),
      { ...comment(), Key: 'InterServiceComment', Label: 'Παρατήρηση προς υπηρεσία (προαιρετικά)', ShowIf: [forward] },
      { ...comment(), Key: 'CitizenComment', Label: 'Παρατήρηση προς πολίτη (προαιρετικά)' },
    ],
  };
}
const isAfm = (s) => /^\d{9}$/.test(s) && s !== '000000000' && ([...s.slice(0, 8)].reduce((sum, c, i) => sum + Number(c) * 2 ** (8 - i), 0) % 11) % 10 === Number(s[8]);

const DECISIONS = [
  { Id: 0, Label: 'Εγκρίνεται' },
  { Id: 1, Label: 'Εγκρίνεται με επισημάνσεις' },
  { Id: 2, Label: 'Επιστρέφεται' },
];
const info = (Label, items) => ({ Kind: 'info', Key: 'Info', Label, Items: items.map(([l, Value]) => ({ Label: l, Value })) });

const PUBLISHED = { Key: 'Status', Value: 1 };
/** Code (ΑΔΑ, ΑΔΑΜ, ΦΕΚ), status and date of a publication; `strict`: date required and not in the future. */
function publicationForm(Title, code, now, strict = false) {
  return {
    Title,
    Submit: 'Αποθήκευση',
    Fields: [
      { Kind: 'text', Key: 'Code', ...code },
      {
        Kind: 'select', Key: 'Status', Label: 'Κατάσταση δημοσίευσης', Value: now ? Number(!!now.published) : null,
        Options: [{ Id: 0, Label: 'Υποχρέωση Δημοσίευσης' }, { Id: 1, Label: 'Δημοσιεύτηκε' }],
      },
      { Kind: 'date', Key: 'Date', Label: 'Ημ. Δημοσίευσης', Value: now?.date ?? null, ...(strict ? { RequiredIf: PUBLISHED, NotFuture: true } : {}) },
    ],
  };
}

function sendForm(d, title, tree) {
  // Outgoing documents with external recipients also go by e-mail.
  const mail = d.type === 2 && d.recipients && /@|Α\.Ε\.|ΕΦΚΑ/.test(d.recipients) && d.id % 3 === 0 ? mailFields(d) : [];
  return {
    Title: title,
    Submit: 'Αποστολή',
    Fields: [
      {
        Kind: 'people', Key: 'Groups', Label: 'Αναζήτηση Εσωτερικού Αποδέκτη', Pick: 'groups', Multi: true, Required: !mail.length,
        RequiredMessage: 'Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.', Tree: tree,
        PerItem: { EnergeiaTypes: ENERGEIA, DefaultEnergeiaType: 1, Urgent: true },
      },
      ...mail,
      comment(),
    ],
  };
}

export const hasForm = (code) => code in FORMS;

export function formFor(code, d, group) {
  return { Code: code, Warnings: [], Classic: null, ...FORMS[code](d, group) };
}

/* ---------- running an action ---------- */

const log = (d, Action, extra = {}) => {
  d.log = [...(d.log ?? []), { At: new Date(mockNow()).toISOString(), Action, User: ME.DisplayName, Group: 'Κεντρικό Πρωτόκολλο', ...extra }];
};

/** Checks the values against the form, as the Razor views and actions do. Returns an error or null. */
function validate(form, values) {
  for (const f of form.Fields) {
    if ((f.ShowIf ?? []).some((c) => values[c.Key] !== c.Value)) continue;
    const v = values[f.Key];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    if ((f.Required || (f.RequiredIf && values[f.RequiredIf.Key] === f.RequiredIf.Value)) && empty) return f.RequiredMessage || `Συμπληρώστε το πεδίο «${f.Label}».`;
    if (f.Kind === 'comment' && typeof v === 'string' && v.length > f.MaxLength) return `Το σχόλιο ξεπερνά τους ${f.MaxLength} χαρακτήρες.`;
    if (f.Kind === 'date' && f.NotFuture && v > new Date().toISOString().slice(0, 10)) return 'Η ημερομηνία δεν μπορεί να είναι μελλοντική.';
    if (f.Kind === 'files' && (v ?? []).some((x) => x.TempId && !tempFile(x.TempId))) return 'Το αρχείο δεν βρέθηκε. Ανεβάστε το ξανά.';
    if ((f.Kind === 'select' || f.Kind === 'radio') && !f.Source && !empty && !f.Options.some((o) => o.Id === v && !o.Disabled)) return `Μη έγκυρη επιλογή στο «${f.Label}».`;
  }
  return null;
}

/**
 * Applies the action to one document; returns { Success, Message }. `remove` deletes a
 * document from the data (Διαγραφή).
 */
export function runOn(code, d, group, values, { reason, remove }) {
  if (reason) return { Success: false, Message: reason };
  const form = formFor(code, d, group);
  const error = validate(form, values);
  if (error) return { Success: false, Message: error };
  const note = values.Comment || null;
  const users = (k) => (values[k] ?? []).map((p) => userName(p.UserId));
  const groups = (k) => (values[k] ?? []).map((p) => groupName(p.GroupId));

  switch (code) {
    case 'UiArchive':
      d.state = 'archived';
      d.thematic = values.ThematicFolders ?? [];
      for (const t of d.thematic) {
        if (t.Id === null) THEMATIC.push([(t.Id = nextThematic++), t.Name, null]);
      }
      log(d, 'Αρχειοθέτηση', { Comment: note });
      break;
    case 'UiUnArchive':
      d.state = 'outstanding';
      log(d, 'Επαναφορά από Αρχειοθέτηση', { Comment: note });
      break;
    case 'UiCancel':
      d.state = 'cancelled';
      log(d, 'Ακύρωση', { Comment: note });
      break;
    case 'UiDelete':
      remove(d);
      break;
    case 'UiUnAssign':
      d.state = 'outstanding';
      d.assignees = null;
      d.toMe = false;
      log(d, 'Αποχρέωση', { Comment: note });
      break;
    case 'UiReturn':
      d.state = d.type === 3 ? 'draft' : 'returned';
      log(d, d.type === 3 ? 'Επιστροφή σχεδίου' : 'Επιστροφή', {
        Comment: [note, ...(values.InternalFiles ?? []).map((f) => f.Name)].filter(Boolean).join(' · ') || null,
        Target: d.type === 3 ? form.Fields[0].Options.find((o) => o.Id === values.SignatureId)?.Label : d.sender,
      });
      break;
    case 'UiAssign': {
      const all = [...users('Assignee'), ...users('ExtraAssignees')];
      d.state = 'charged';
      d.assignees = [...new Set(all)].join(', ');
      d.toMe = [values.Assignee, values.ExtraAssignees].flat().some((p) => p?.UserId === ME.Id);
      if (values.Urgent) d.urgent = true;
      log(d, 'Χρέωση', { Target: d.assignees, Comment: (values.ForAnswer ? 'Χρέωση προς Απάντηση. ' : '') + (note ?? '') || null });
      break;
    }
    case 'UiNotify':
      log(d, 'Γνωστοποίηση', { Target: users('Users').join(', '), Comment: note });
      break;
    case 'UiInform':
      d.state = d.state === 'outstanding' ? 'informed' : d.state;
      log(d, 'Ενημέρωση', { Target: users('Users').join(', '), Comment: note });
      break;
    case 'UiChangeCreator': {
      const [p] = values.CreatedBy;
      d.createdBy = userName(p.UserId);
      log(d, 'Αλλαγή Εκδούσας Μονάδας και Καταχωριστή', { Target: `${d.createdBy} (${groupName(p.GroupId)})` });
      break;
    }
    case 'UiSend':
    case 'UiSendToChild':
    case 'UiSendToFirstLevelChild': {
      const kinds = Object.fromEntries(ENERGEIA.map((e) => [e.Id, e.Label]));
      const targets = (values.Groups ?? []).map((p) => `${groupName(p.GroupId)} (${kinds[p.EnergeiaTypeId] ?? kinds[1]}${p.Urgent ? ', επείγον' : ''})`);
      const mail = form.Fields.some((f) => f.Kind === 'mailRecipients') ? sendMail(d, values) : null;
      if (mail?.error) return { Success: false, Message: mail.error };
      if (mail) targets.push(...mail.targets);
      d.state = 'sent';
      if (values.Groups?.some((p) => p.Urgent)) d.urgent = true;
      log(d, form.Title, { Target: targets.join(', '), Comment: [note, mail?.note].filter(Boolean).join(' ') || null });
      break;
    }
    case 'UiSendToSign':
      d.state = 'tosign';
      d.nextToSign ??= USERS[1].DisplayName;
      log(d, 'Αποστολή προς Υπογραφή', { Target: d.nextToSign });
      break;
    case 'UiUnSign':
      d.signed = false;
      d.state = 'draft';
      log(d, 'Αναίρεση Υπογραφής');
      break;
    case 'UiGrabSxedio':
      d.nextToSign = ME.DisplayName;
      log(d, 'Ανάληψη υποχρέωσης υπογραφής');
      break;
    case 'UiConvertSxedio':
    case 'UiConvertSxedioAndUploadFile':
      d.type = 2;
      d.state = 'outstanding';
      log(d, 'Μετατροπή Σχεδίου σε Εξερχόμενο', { Comment: values.File?.[0]?.Name ?? null });
      break;
    case 'UiAssignSxedio':
      d.state = 'archived';
      log(d, 'Ανάθεση Σχεδίου', { Target: users('Assignee').join(', ') });
      break;
    case 'UiAssignForConsult':
      d.consult = { main: users('Assignee')[0], extra: users('ExtraAssignees') };
      log(d, 'Χρέωση για Γνώμη', { Target: [d.consult.main, ...d.consult.extra].join(', '), Comment: note });
      break;
    case 'UiRegisterConsult':
      d.consult = {
        ...d.consult, decision: values.Decision, comment: note,
        files: (values.Files ?? []).map((f, i) => ({ FileId: f.FileId ?? d.id * 10 + 5 + i, Name: f.Name, Size: f.Size, IsPdf: f.IsPdf })),
      };
      log(d, 'Καταγραφή Γνώμης', { Target: DECISIONS[values.Decision].Label, Comment: note });
      break;
    case 'UiPolitisUpdate': {
      const due = { due: values.EstimatedCompletion ?? null, complete: !!values.DocsComplete };
      if (!d.politis) {
        const legal = values.SubjectType === 2;
        const id = legal ? values.LegalEntityAfm : values.SubjectIdValue;
        if ((legal || values.SubjectIdKind === 1) && !isAfm(id)) return { Success: false, Message: 'Το ΑΦΜ δεν είναι έγκυρο.' };
        d.politis = { ...due, stage: 1, procedure: values.Procedure.Label, subject: id };
        log(d, form.Title, { Comment: `Νέα υπόθεση: ${values.Procedure.Label}` });
      } else {
        d.politis = { ...d.politis, ...due, stage: values.Stage };
        log(d, form.Title, { Target: STAGES[values.Stage - 1].Label, Comment: values.CitizenComment || null });
      }
      return { Success: true, Message: 'Η ενημέρωση προς το politis.gov.gr τέθηκε σε ουρά επεξεργασίας.' };
    }
    case 'UiSitePublish':
      d.onSite = true;
      log(d, form.Title, { Comment: values.FileDescription || null });
      break;
    case 'UiSendForSitePublish':
    case 'UiSendForOrgDefinition':
    case 'UiPublishToPublicBenefit':
      log(d, form.Title);
      break;
    case 'UiForwardMainProtocol':
      d.forwarded = true;
      log(d, form.Title, { Target: 'Κεντρικό Πρωτόκολλο', Comment: note });
      break;
    case 'UiSendForApproval':
    case 'UiTaskAssignment':
      if (code === 'UiTaskAssignment') d.tasks = true;
      log(d, form.Title, { Target: users('Users').join(', '), Comment: note });
      break;
    case 'UiValidateTaskAssignment':
      d.tasks = false;
      log(d, form.Title, { Comment: note });
      break;
    case 'UiInvertDocument':
      if (d.type === 2) {
        d.type = 1;
        d.sender = values.Sender.Label;
        log(d, form.Title, { Target: d.sender });
        break;
      }
      d.type = 2;
      log(d, form.Title, { Target: groups('CreatedForGroup').join(', ') });
      break;
    case 'UiEditSignatures': {
      const refused = saveSigners(d, values);
      if (refused) return { Success: false, Message: refused };
      log(d, form.Title, { Target: groups('FinalSigners').join(', ') });
      break;
    }
    case 'UiAssignToDifferentDepartments': {
      const refused = checkDepartments(values);
      if (refused) return { Success: false, Message: refused };
      const at = (k) => (values[k] ?? []).map((p) => `${userName(p.UserId)} (${groupName(p.GroupId)})`);
      d.state = 'charged';
      d.assignees = [...at('Assignees'), ...at('ExtraAssignees')].join(', ');
      if (values.Urgent) d.urgent = true;
      log(d, form.Title, { Target: d.assignees, Comment: note });
      break;
    }
    case 'UiKimdisApiPublish':
      if (!form.Submit) return { Success: false, Message: 'Το έγγραφο δεν μπορεί να σταλεί στο ΚΗΜΔΗΣ.' };
      d.kimdisSent = true;
      log(d, form.Title);
      break;
    case 'ProtocolApp_FoldersModule_UiCreateFolder':
      log(d, 'Δημιουργία Υπόθεσης', { Target: values.FolderName, Comment: groupName(values.Owner) + (values.Assignee ? `, ${userName(values.Assignee)}` : '') });
      break;
    case 'ProtocolApp_PersonalFoldersModule_UiAddDocumentToPersonalFolder':
      // «Διαγωνισμοί» is shared without the right to add.
      if (values.Folders.includes(64)) return { Success: false, Message: 'Το έγγραφο δεν προστέθηκε στον φάκελο. Πιθανόν δεν έχετε δικαίωμα ή υπάρχει ήδη εκεί.' };
      log(d, form.Title, { Target: `${values.Folders.length} φάκελοι` });
      break;
    case 'UiAddDoc':
      log(d, form.Title, { Comment: values.File[0].Name });
      break;
    case 'UiForwardForProcessing':
    case 'UiCreateExactCopy':
    case 'UiSignatureVerifiersNotification':
    case 'UiRestoreDocument':
    case 'UiAdminInitialize':
      log(d, form.Title, { Comment: note });
      break;
    case 'UiDiavgeiaPublish':
      d.published = true;
      if (values.Code) d.ada = values.Code;
      log(d, form.Title, { Comment: values.Code ? `ΑΔΑ ${values.Code}` : null });
      break;
    case 'UiDiavgeiaEdit':
    case 'UiKimdisPublish':
    case 'UiNationalPrintHousePublish': {
      const [site, key] = { UiDiavgeiaEdit: ['diavgeia', 'ada'], UiKimdisPublish: ['kimdis', 'adam'], UiNationalPrintHousePublish: ['fek', 'fek'] }[code];
      d[key] = values.Code || null;
      d.pub = { ...d.pub, [site]: { published: values.Status === 1, date: values.Date ?? null } };
      log(d, form.Title, { Comment: values.Code || null });
      break;
    }
    default:
      return { Success: false, Message: 'Η ενέργεια δεν υποστηρίζεται.' };
  }
  return { Success: true };
}

/* ---------- Υπογραφή (phase 7) ---------- */

const TOKENS = [
  { Id: 10, Title: 'HARICA – Απομακρυσμένη υπογραφή', IsRemote: true, OtpLength: 6 },
  { Id: 1, Title: 'Safenet (USB token)', IsRemote: false },
];
/** The OTP the mock "sends"; any other is rejected as the provider does. */
export const MOCK_OTP = '123456';

export function signForm(list, group, approve = false) {
  const drafts = list.every((d) => d.type === 3);
  const verification = list.every((d) => d.type === 1 || d.type === 2);
  return {
    Title: approve ? 'Έγκριση' : 'Υπογραφή',
    Submit: approve ? 'Έγκριση' : 'Υπογραφή',
    Usb: { Chrome: 'https://example.org/signer-chrome', Firefox: 'https://example.org/signer-firefox', FirefoxMac: null },
    Signer: { Name: ME.DisplayName, Group: groupName(group === 2 ? 1 : group) },
    // With a USB token one document at a time.
    Tokens: TOKENS.filter((t) => t.IsRemote || list.length === 1),
    DefaultTokenId: 10,
    AllowWithoutDigital: drafts,
    AppendSignature: verification || approve ? { Default: true } : null,
    SignAsFinalSigner: null,
    UseUserImage: verification ? { Default: false } : null,
    CommentMaxLength: MAX,
    Classic: null,
  };
}

/** Helper/RequestOtpForSDDDSign: Outcome 9 for wrong credentials, else sent by e-mail. */
export function signOtp(body) {
  const token = TOKENS.find((t) => t.Id === body.TokenId);
  if (!token?.IsRemote) return { error: 'Ο τύπος υπογραφής δεν υποστηρίζει OTP.' };
  if (!body.Username?.trim() || !body.Password?.trim()) return { error: 'Συμπληρώστε όνομα χρήστη και κωδικό για να λάβετε OTP.' };
  if (body.Password === 'wrong') return { error: 'Το αίτημα απέτυχε. Λάθος όνομα χρήστη ή κωδικός.' };
  return { Message: `Ο κωδικός OTP στάλθηκε στις ${new Date().toLocaleTimeString('el-GR')} στο a***@dataverse.gr. Ισχύει για 5 λεπτά.` };
}

/** One document of `POST sign`; the credentials were checked once for the batch. */
export function signOne(d, body, { reason }) {
  if (reason) return { Success: false, Message: reason };
  if (!body.Digital && d.type !== 3) return { Success: false, Message: 'Χωρίς ψηφιακή υπογραφή υπογράφονται μόνο σχέδια.' };
  d.signed = body.Digital || d.signed;
  if (body.Code === 'UiApprove') {
    d.approved = true;
    log(d, body.Digital ? 'Έγκριση με ψηφιακή υπογραφή' : 'Έγκριση', { Comment: body.Comment || null });
    return { Success: true };
  }
  d.state = 'finalsigned';
  d.nextToSign = null;
  log(d, body.Digital ? 'Ψηφιακή υπογραφή' : 'Υπογραφή', { Comment: body.Comment || null });
  return { Success: true };
}

/** Checks the remote signing credentials once for the batch; returns an error or null. */
export function signCredentials(body) {
  if (!body.Digital) return null;
  const token = TOKENS.find((t) => t.Id === body.TokenId);
  if (!token) return 'Επιλέξτε τρόπο υπογραφής.';
  if (!token.IsRemote) return 'Η υπογραφή με USB token γίνεται από το πρόσθετο του browser.';
  if (!body.Username || !body.Password) return 'Συμπληρώστε όνομα χρήστη και κωδικό.';
  if (body.Otp !== MOCK_OTP) return 'Η απομακρυσμένη υπογραφή απέτυχε: λανθασμένο ή ληγμένο OTP.';
  return null;
}
