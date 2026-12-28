// Mock of the documents API v2 (έγγραφα), see docs/documents-api.md. Folders, labels and
// search types follow the Razor catalog (ListModel.FolderTypes, SearchConstants) as seen on
// test-new on 23/10/2026. The data are generated with their own seed, so that adding them
// does not change the folders mock.

import { MOCK_NOW, USERS, fail, json, multipart, mockNow, norm } from './lib.mjs';
import { FILTERS, criteriaMatch, enrich } from './documents-filters.mjs';
import { zip } from './zip.mjs';
import {
  describe as describeRegistration, editForm, signatureChain, kindForm, kindsTree, metadataForm, newTypes, prefilledForm, registerForm, storeTemp, validate, valuesOf,
} from './documents-register.mjs';
import { signComplete, signHash } from './documents-special.mjs';
import { formFor, hasForm, resetActions, runOn, signCredentials, signForm, signOne, signOtp, thematicFolders, lookup } from './documents-actions.mjs';
import { actionsFor, fileOwner, historyOf, pdfFor, viewOf } from './documents-view.mjs';

const send = (...args) => (json(...args), true);

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;

const DAY = 86400000;
const NOW = MOCK_NOW;
const iso = (t) => new Date(t).toISOString();
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const ME = USERS[0].DisplayName;

/* ---------- folders ---------- */

// Who sees what (ListModel: Display = IsDirector || IsSecretarialSupport …). Group 2: director,
// 4: secretarial support, 7: plain employee.
const ROLE = { 2: 'director', 4: 'secretary', 7: 'employee' };
const managerOnly = (role) => role !== 'employee';

// Children are [key, label, test, visible(role)?]. Keys: `{DocType}.{FolderType}.{Visibility}`.
const SECTIONS = [
  { key: '0.0.GroupOwned', label: 'Κύρια', test: (d) => !d.sub },
  {
    key: '1.0.GroupOwned', label: 'Εισερχόμενα', type: 1,
    children: [
      ['1.11.GroupOwned', 'Εκκρεμή', (d) => ['outstanding', 'charged'].includes(d.state)],
      ['1.9.GroupOwned', 'Χρεωμένα', (d) => d.state === 'charged', managerOnly],
      ['1.30.GroupOwned', 'Χρεωμένα σε εμένα', (d) => d.state === 'charged' && d.toMe],
      ['1.31.GroupOwned', 'Εσωτερική Διανομή', (d) => d.state === 'informed'],
      ['1.12.GroupOwned', 'Απαντημένα', (d) => d.state === 'replied'],
      ['1.8.GroupOwned', 'Αρχειοθετημένα', (d) => d.state === 'archived'],
      ['1.10.GroupOwned', 'Κοινοποιηθέντα', (d) => d.state === 'announced', managerOnly],
      ['1.14.GroupOwned', 'Απεσταλμένα', (d) => d.state === 'sent'],
      ['1.13.GroupOwned', 'Επιστραφέντα', (d) => d.state === 'returned', managerOnly],
      ['1.37.GroupOwned', 'Επιστραφέντα από υπηρεσίες', (d) => d.state === 'returned' && d.byGroup],
      ['1.33.GroupOwned', 'Επιστραφέντα σε εμένα', (d) => d.state === 'returned' && d.toMe],
    ],
  },
  {
    key: '2.0.GroupOwned', label: 'Εξερχόμενα', type: 2,
    children: [
      ['2.17.GroupOwned', 'Απεσταλμένα', (d) => d.state === 'sent'],
      ['2.23.GroupOwned', 'Απαντημένα', (d) => d.state === 'replied'],
      ['2.16.GroupOwned', 'Μη απεσταλμένα', (d) => d.state === 'notsent'],
      ['2.15.GroupOwned', 'Αρχειοθετημένα', (d) => d.state === 'archived'],
      ['2.24.GroupOwned', 'Επιστραφέντα', (d) => d.state === 'returned'],
      ['2.38.GroupOwned', 'Επιστραφέντα από υπηρεσίες', (d) => d.state === 'returned' && d.byGroup],
      ['2.18.GroupOwned', 'Υπογεγραμμένα', (d) => d.signed],
    ],
  },
  {
    key: '3.0.Global', label: 'Σχέδια', type: 3,
    children: [
      ['3.40.Global', 'Στάδιο Υπογραφών', (d) => d.state === 'tosign', managerOnly],
      ['3.-411.Global', 'Εγκεκριμένα', (d) => d.consult === 'approved', managerOnly],
      ['3.-410.Global', 'Εγκεκριμένα με επισημάνσεις', (d) => d.consult === 'remarks', managerOnly],
      ['3.-409.Global', 'Προς Επιστροφή', (d) => d.consult === 'returned', managerOnly],
      ['3.1.Global', 'Προς υπογραφή', (d) => d.state === 'tosign', managerOnly],
      ['3.23.Global', 'Προς υπογραφή από εμένα', (d) => d.state === 'tosign' && d.nextToSign === ME],
      ['3.5.Global', 'Με τελική υπογραφή', (d) => d.state === 'finalsigned'],
      ['3.41.Global', 'Προς υπογραφή από προϊστάμενο', (d) => d.state === 'tosign' && d.nextToSign !== ME, (r) => r === 'secretary'],
      ['3.2.Global', 'Υφισταμένων Υπηρεσιών', (d) => d.state === 'tosign' && d.fromSub, managerOnly],
      ['3.4.Group', 'Αρχειοθετημένα', (d) => d.state === 'archived'],
      ['3.3.Global', 'Υπογεγραμμένα', (d) => d.signed, managerOnly],
      ['3.22.Global', 'Υπογεγραμμένα από εμένα', (d) => d.signed && d.toMe],
      ['3.7.Global', 'Επιστραφέντα από εμένα', (d) => d.state === 'returned' && d.toMe],
      ['3.6.Global', 'Επιστραφέντα από ανώτερους', (d) => d.state === 'returned' && !d.toMe, managerOnly],
    ],
  },
  { key: '-9995.0.GroupOwned', label: 'Εσωτερικά Σημειώματα', test: (d) => d.kind === 'Εσωτερικό σημείωμα' },
  { key: '4.19.GroupOwned', label: 'Υποστηρικτικά Έγγραφα', type: 4 },
  {
    label: 'Υπογεγραμμένα',
    children: [
      ['-9994.34.Global', 'Όλα', (d) => d.signed],
      ['-9994.35.Global', 'Εξερχόμενα', (d) => d.signed && d.type === 2],
      ['-9994.36.Global', 'Σχέδια', (d) => d.signed && d.type === 3],
    ],
  },
  {
    label: 'Γνωστοποιηθέντα',
    children: [
      ['-9998.25.Global', 'Όλα', (d) => d.notified],
      ['-9998.26.Global', 'Αναγνωσμένα', (d) => d.notified && d.readByUser],
      ['-9998.27.Global', 'Μη Αναγνωσμένα', (d) => d.notified && !d.readByUser],
      ['-9998.42.Global', 'Από εμένα', (d) => d.notifiedByMe],
    ],
  },
  { key: '-9996.32.Global', label: 'Δημοσιευμένα', test: (d) => d.published },
  {
    key: '0.0.SubGroups', label: 'Υφισταμένων υπηρεσιών', test: (d) => d.sub, visible: managerOnly,
    children: [
      ['1.0.SubGroups', 'Εισερχόμενα', (d) => d.sub && d.type === 1],
      ['2.0.SubGroups', 'Εξερχόμενα', (d) => d.sub && d.type === 2],
      ['3.0.SubGroups', 'Σχέδια', (d) => d.sub && d.type === 3],
    ],
  },
  { key: '1.0.GroupOwned.KsideFrom', label: 'Έγγραφα από ΚΣΗΔΕ', test: (d) => d.ksideFrom },
  { key: '2.0.GroupOwned.KsideTo', label: 'Έγγραφα προς ΚΣΗΔΕ', test: (d) => d.ksideTo },
  { key: '0.0.GroupOwned.DocuGate', label: 'Αιτήσεις Πολιτών', test: (d) => d.docugate },
];

/** key → predicate, for every folder and selectable section. */
const TESTS = new Map();
for (const s of SECTIONS) {
  const own = s.test ?? (s.type ? (d) => d.type === s.type && !d.sub : null);
  if (s.key && own) TESTS.set(s.key, own);
  for (const [key, , test] of s.children ?? []) TESTS.set(key, (d) => (!d.sub || key.endsWith('SubGroups') ? test(d) : false));
}

function foldersFor(role) {
  const ok = (v) => !v || v(role);
  return SECTIONS.filter((s) => ok(s.visible)).map((s) => ({
    ...(s.key ? { Key: s.key } : {}),
    Label: s.label,
    ...(s.children
      ? { Children: s.children.filter(([, , , v]) => ok(v)).map(([Key, Label]) => ({ Key, Label })) }
      : {}),
  }));
}

/* ---------- columns, search types, periods ---------- */

// EureiasXrisisKind is hidden by the default HideDocumentCatalogColumns, so it is not offered.
const COLUMNS = [
  { Key: 'SerialNumber', Label: 'Α/Α', Width: 75, Sortable: true },
  { Key: 'IssueDate', Label: 'Ημ. Δημ/ας', Width: 93, Sortable: true },
  { Key: 'LastSignDate', Label: 'Ημ. Τελευταίας Μεταβολής', Width: 130, Sortable: true },
  { Key: 'ProtocolNum', Label: 'Αριθμ. Πρωτ.', Width: 145, Sortable: true },
  { Key: 'ProtocolDate', Label: 'Ημ/νία Πρωτοκόλλου', Width: 110 },
  { Key: 'DocumentIdentifier', Label: 'Αναγνωριστικό', Width: 100 },
  { Key: 'Subject', Label: 'Θέμα Εγγράφου', Width: 270, Sortable: true },
  { Key: 'ArPrApostolea', Label: 'Α. Π. Αποστολέα', Width: 132 },
  { Key: 'Apostoleas', Label: 'Αποστολέας', Width: 260 },
  { Key: 'SignaturesStatus', Label: 'Στάδιο Υπογραφών', Width: 160 },
  { Key: 'Recipients', Label: 'Αποδέκτες', Width: 208 },
  { Key: 'CopyStatus', Label: 'Κατάσταση', Width: 130 },
  { Key: 'NextEntityToSign', Label: 'Κάτοχος', Width: 160 },
  { Key: 'DocumentKind', Label: 'Είδος Εγγράφου', Width: 132 },
  { Key: 'Assignees', Label: 'Χρέωση', Width: 95 },
  { Key: 'Folder', Label: 'Φάκελοι', Width: 95 },
  { Key: 'Endiaferomenos', Label: 'Ενδιαφερόμενος', Width: 140 },
  { Key: 'Register', Label: 'Καταχωριστής', Width: 128 },
];

const SEARCH_TYPES = [
  { Id: 9, Label: 'Ελεύθερο Κείμενο' },
  { Id: 1, Label: 'Αριθμ. Πρωτ.' },
  { Id: 4, Label: 'Θέμα Εγγράφου' },
  { Id: 2, Label: 'Α. Π. Αποστολέα' },
  { Id: 3, Label: 'Αποστολέας' },
  { Id: 6, Label: 'Εξωτερικοί Αποδέκτες' },
  { Id: 7, Label: 'Αναγνωριστικό(Α/Α)' },
  { Id: 8, Label: 'Ανεξάρτητη Αρίθμηση' },
];

const PERIODS = [
  { Id: 1, Label: 'Τρέχουσα ημέρα' },
  { Id: 2, Label: 'Τελευταία εβδομάδα' },
  { Id: 3, Label: 'Τελευταίος μήνας' },
  { Id: 4, Label: 'Τελευταίο έτος' },
  { Id: 5, Label: 'Τρέχον έτος' },
  { Id: 6, Label: 'Όλα' },
  { Id: 0, Label: 'Προσαρμοσμένο' },
];

/** Effective [from, to] (yyyy-mm-dd) of a period, as DateRanges does it. */
function periodRange(p) {
  const today = ymd(NOW);
  switch (p?.Range) {
    case 1: return [today, today];
    case 2: return [ymd(NOW - 7 * DAY), today];
    case 3: return [ymd(NOW - 30 * DAY), today];
    case 5: return [`${today.slice(0, 4)}-01-01`, today];
    case 6: return [null, today];
    case 0: return [p.From ?? null, p.To ?? today];
    default: return [ymd(NOW - 365 * DAY), today];
  }
}

/** Columns that apply to a folder (the `.Visible(...)` rules of the Razor grid). */
function columnsFor(key) {
  const type = Number(key.split('.')[0]);
  return COLUMNS.map((c) => c.Key).filter((k) => {
    if (k === 'ProtocolNum' || k === 'ProtocolDate') return type !== 3;
    if (k === 'DocumentIdentifier') return type === 3;
    if (k === 'Recipients') return type === 2;
    if (k === 'NextEntityToSign') return type === 3 || type <= 0;
    if (k === 'SignaturesStatus') return key === '3.40.Global';
    if (k === 'ArPrApostolea' || k === 'Apostoleas') return type !== 2 && type !== 3;
    return true;
  });
}

/* ---------- data ---------- */

const SUBJECTS = [
  'Αίτηση χορήγησης άδειας', 'Διαβιβαστικό εγγράφων', 'Πρόσκληση σε σύσκεψη', 'Απόφαση ανάθεσης',
  'Βεβαίωση υπηρεσιακών μεταβολών', 'Ερώτημα για εφαρμογή διάταξης', 'Ενημέρωση για προθεσμία',
  'Σύμβαση προμήθειας', 'Πρακτικό επιτροπής', 'Εγκύκλιος οδηγιών', 'Πρόταση τροποποίησης κανονισμού',
  'Απάντηση σε αίτημα πολίτη', 'Έγκριση δαπάνης', 'Ορισμός επιτροπής παραλαβής', 'Αναφορά βλάβης',
];
const PLACES = ['Θεσσαλονίκη', 'Λάρισα', 'Πάτρα', 'Ηράκλειο', 'Αθήνα', 'Ιωάννινα', 'Καλαμαριά', 'Βόλος'];
const SENDERS = [
  'Υπουργείο Εσωτερικών', 'Αποκεντρωμένη Διοίκηση Μακεδονίας - Θράκης', 'ΕΦΚΑ', 'Περιφέρεια Κεντρικής Μακεδονίας',
  'ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε.', 'Άννα Γεωργίου', 'Κώστας Οικονόμου', 'Δήμος Πυλαίας - Χορτιάτη', 'Ελεγκτικό Συνέδριο',
];
const KINDS = ['Έγγραφο', 'Απόφαση', 'Αίτηση', 'Διαβιβαστικό', 'Βεβαίωση', 'Σύμβαση'];
const SUBKINDS = ['', '', 'Κανονιστική', 'Ατομική', 'Οδηγίες'];

const STATES = {
  1: [['outstanding', 0.24], ['charged', 0.2], ['informed', 0.06], ['replied', 0.12], ['archived', 0.2], ['announced', 0.06], ['sent', 0.06], ['returned', 0.06]],
  2: [['sent', 0.45], ['replied', 0.1], ['notsent', 0.15], ['archived', 0.2], ['returned', 0.1]],
  3: [['draft', 0.3], ['tosign', 0.3], ['finalsigned', 0.15], ['archived', 0.1], ['returned', 0.15]],
  4: [['draft', 1]],
};
const STATUS_LABEL = {
  outstanding: 'Δημιουργήθηκε', charged: 'Χρεώθηκε', informed: 'Εσωτερική διανομή', replied: 'Απαντήθηκε',
  archived: 'Αρχειοθετήθηκε', announced: 'Κοινοποιήθηκε', sent: 'Απεστάλη', returned: 'Επιστράφηκε',
  notsent: 'Δημιουργήθηκε', draft: 'Δημιουργήθηκε', tosign: 'Σε υπογραφή', finalsigned: 'Τελική υπογραφή',
  cancelled: 'Ακυρώθηκε',
};
const weighted = (list) => {
  let r = rnd();
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[0][0];
};

const docs = [];
let nextId = 102300;
let protocol = 4100;
const PER_GROUP = { 2: 1800, 4: 120, 7: 260 };
for (const [g, count] of Object.entries(PER_GROUP)) {
  const group = Number(g);
  for (let i = 0; i < count; i++) {
    // About 40% within the last year, the rest back to three years.
    const age = Math.floor(Math.pow(rnd(), 1.6) * 1100 * DAY) + Math.floor(rnd() * DAY);
    const created = NOW - age;
    const year = new Date(created).getUTCFullYear();
    const type = weighted([[1, 0.46], [2, 0.26], [3, 0.24], [4, 0.04]]);
    const state = weighted(STATES[type]);
    const signed = (type === 2 && chance(0.5)) || (type === 3 && ['finalsigned', 'archived'].includes(state));
    docs.push({
      group, type, state, signed,
      id: nextId++,
      kind: type === 3 && chance(0.15) ? 'Εσωτερικό σημείωμα' : pick(KINDS),
      readByUser: age > 20 * DAY || chance(0.5),
      title: chance(0.02) ? '' : `${pick(SUBJECTS)} - ${pick(PLACES)}`,
      created,
      protocol: type === 1 || type === 2 ? `${protocol++}/${year}` : null,
      senderProtocol: type === 1 ? `${100 + Math.floor(rnd() * 9000)}/${year}` : null,
      sender: type === 1 ? pick(SENDERS) : null,
      recipients: type === 2 ? [pick(SENDERS), chance(0.4) ? pick(SENDERS) : null].filter(Boolean).join(', ') : null,
      subKind: pick(SUBKINDS),
      assignees: ['charged', 'replied'].includes(state) ? pick(USERS).DisplayName : null,
      toMe: chance(0.35),
      byGroup: chance(0.5),
      fromSub: chance(0.3),
      consult: type === 3 ? pick([null, null, null, 'approved', 'remarks', 'returned']) : null,
      lastSign: signed || state === 'tosign' ? created + Math.floor(rnd() * 5) * DAY : null,
      nextToSign: type === 3 && state === 'tosign' ? pick([ME, 'Νίκος Καραγιάννης', 'Ελένη Δημητρίου']) : null,
      createdBy: pick(USERS).DisplayName,
      unread: age < 15 * DAY && chance(0.6),
      important: chance(0.06),
      urgent: chance(0.05),
      comments: chance(0.1),
      keepUntil: chance(0.04) ? created + 400 * DAY : null,
      folders: chance(0.08) ? 'Φάκελος έργου 2026' : null,
      endiaferomenos: type === 1 && chance(0.3) ? pick(['Άννα Γεωργίου', 'Κώστας Οικονόμου', 'ΑΛΦΑ ΤΕΧΝΙΚΗ Α.Ε.']) : null,
      notified: chance(0.08),
      notifiedByMe: chance(0.03),
      published: type === 2 && chance(0.1),
      sub: group === 2 && chance(0.07),
      ksideFrom: type === 1 && chance(0.05),
      ksideTo: type === 2 && chance(0.05),
      docugate: type === 1 && chance(0.04),
    });
  }
}
// A known incoming document of group 2, for tests: «τεστ 44», created today.
Object.assign(
  docs.find((d) => d.group === 2 && d.type === 1 && !d.sub),
  { title: 'τεστ 44', created: NOW - 3600_000, state: 'outstanding', unread: true, readByUser: false, urgent: true },
);

// Fields used by «Φίλτρα» (phase 3), drawn from a separate generator so the data above stay as in phase 2.
for (const d of docs) enrich(d, { STATUS_LABEL, ymd, DAY });

const pristine = structuredClone(docs);

/** Undoes every write action (tests start from the same documents). */
export function resetDocuments() {
  docs.splice(0, docs.length, ...structuredClone(pristine));
  exportJobs.length = 0;
  resetActions();
}

/** For the personal folders (personal.mjs). */
export const allDocuments = () => docs;

export const documentCount = () => docs.length;

const RELATION_ANSWER = 'Απάντηση σε';
/** Ids of uploaded files (phase 8): apart from the generated ones (document id × 10 + n). */
let nextFileId = 9_000_000;

/** A document registered through «Νέο έγγραφο» (phase 8), shaped like the generated ones. */
function registerDocument(group, values, brief, type = 1, src = null, mode = null) {
  const { kindLabel, sender, files, recipients } = describeRegistration(values);
  const now = mockNow();
  const year = new Date(now).getUTCFullYear();
  const names = (v) => (Array.isArray(v) ? v : []).map((x) => x.Name).filter(Boolean);
  const d = {
    group, type, state: type === 3 ? 'draft' : 'outstanding', signed: false,
    id: nextId++,
    kind: kindLabel,
    readByUser: true,
    title: values.Title.trim(),
    created: now,
    protocol: type === 3 ? null : values.OldProtocolNumber ? String(values.OldProtocolNumber) : `${protocol++}/${year}`,
    senderProtocol: values.SenderProtocol || null,
    sender: type === 1 ? sender : null,
    recipients: type === 1 ? null : recipients,
    subKind: '',
    assignees: null, toMe: false, byGroup: false, fromSub: false, consult: null, lastSign: null, nextToSign: null,
    createdBy: USERS[0].DisplayName,
    unread: false,
    important: false,
    urgent: !brief && Number(values.Priority) > 1,
    comments: !!values.Comments,
    keepUntil: values.KeepUntil ? Date.parse(values.KeepUntil) : null,
    folders: (values.ThematicFolders ?? []).map((t) => t.Name).join(', ') || null,
    endiaferomenos: values.Endiaferomenos || names(values.Transactors)[0] || null,
    notified: false, notifiedByMe: false, published: false, sub: false, ksideFrom: false, ksideTo: false, docugate: false,
    registered: { values, brief },
  };
  enrich(d, { STATUS_LABEL, ymd, DAY });
  Object.assign(d, {
    sendDate: values.SendDate ? Date.parse(values.SendDate) : null,
    categoryIds: Array.isArray(values.Categories) ? values.Categories : [],
    priorityId: Number(values.Priority) || 1,
    classificationId: Number(values.Classification) || 1,
    authorId: 1,
    creatorId: 1,
  });
  d.uploaded = files.map((f) => ({ Id: nextFileId++, Name: f.Name, Size: f.Size, Role: f.Role, IsPdf: f.IsPdf, data: f.data }));
  d.related = (values.Related ?? []).map((r) => ({ id: r.Id, relation: src && r.Id === src.id && mode !== 'clone' ? (mode === 'answer' ? RELATION_ANSWER : 'Ορθή επανάληψη του') : 'Σχετικό' }));
  if (src) d.log = [{ At: new Date(now).toISOString(), Action: { answer: `Απάντηση στο έγγραφο ${src.id}`, clone: `Κλωνοποίηση του εγγράφου ${src.id}`, repetition: `Ορθή Επανάληψη του εγγράφου ${src.id}` }[mode], User: USERS[0].DisplayName, Group: 'Κεντρικό Πρωτόκολλο' }];
  if (src && mode === 'answer') {
    src.log = [...(src.log ?? []), { At: new Date(now).toISOString(), Action: `Απαντήθηκε με το έγγραφο ${d.id}`, User: USERS[0].DisplayName, Group: 'Κεντρικό Πρωτόκολλο' }];
  }
  docs.push(d);
  return d;
}

/** The current view of a document (files, related documents). */
const viewFor = (d) => viewOf(d, docs, row);

/**
 * «Επεξεργασία» (UiEdit): the sent values over the current ones (null clears), the list fields
 * and the files updated. Kept files stay; new ones come from the temporary store.
 */
function editDocument(d, sent) {
  const view = viewFor(d);
  const current = view.Files;
  const values = { ...valuesOf(d, view) };
  for (const [k, v] of Object.entries(sent)) {
    if (v === null) delete values[k];
    else values[k] = v;
  }
  const kept = d.uploaded ?? current;
  const { kindLabel, sender, files, recipients } = describeRegistration(values, kept);
  const names = (v) => (Array.isArray(v) ? v : []).map((x) => x.Name).filter(Boolean);
  d.uploaded = files.map((f) => (f.keptId ? { ...(kept.find((k) => k.Id === f.keptId) ?? {}), Role: f.Role } : { Id: nextFileId++, Name: f.Name, Size: f.Size, Role: f.Role, IsPdf: f.IsPdf, data: f.data }));
  Object.assign(d, {
    title: (values.Title ?? '').trim(),
    kind: kindLabel,
    sender: d.type === 1 ? sender : d.sender,
    recipients: d.type === 1 ? d.recipients : recipients,
    senderProtocol: values.SenderProtocol || null,
    urgent: Number(values.Priority) > 1,
    comments: !!values.Comments,
    keepUntil: values.KeepUntil ? Date.parse(values.KeepUntil) : null,
    folders: (values.ThematicFolders ?? []).map((t) => t.Name).join(', ') || null,
    endiaferomenos: values.Endiaferomenos || names(values.Transactors)[0] || null,
    sendDate: values.SendDate ? Date.parse(values.SendDate) : null,
    categoryIds: Array.isArray(values.Categories) ? values.Categories : [],
    priorityId: Number(values.Priority) || 1,
    classificationId: Number(values.Classification) || 1,
    related: (values.Related ?? []).map((r) => ({ id: r.Id, relation: d.related?.find((x) => x.id === r.Id)?.relation ?? 'Σχετικό' })),
    registered: { values, brief: false },
  });
  d.log = [...(d.log ?? []), { At: new Date(mockNow()).toISOString(), Action: 'Επεξεργασία', User: USERS[0].DisplayName, Group: 'Κεντρικό Πρωτόκολλο' }];
  return d;
}

/** Export jobs queued since the last reset (GET /__mock/exports/ for the tests). */
const exportJobs = [];
export const exportLog = () => exportJobs;

const ZIP_FOLDER = { attachment: 'Συνημμένα', internal: 'Εσωτερικά συνημμένα', signer: 'Συνημμένα υπογραφόντων' };


const row = (d) => ({
  Id: d.id,
  IdDocumentCopy: d.id + 40000,
  Type: d.type,
  Title: d.title,
  IssueDate: iso(d.created),
  LastSignatureDate: d.lastSign ? iso(d.lastSign) : null,
  ProtocolText: d.protocol,
  ProtocolDate: d.protocol ? iso(d.created) : null,
  SenderProtocol: d.senderProtocol,
  Sender: d.sender,
  Recipients: d.recipients,
  SubKind: d.subKind || null,
  Status: STATUS_LABEL[d.state],
  IsFinal: d.type !== 3 && ['archived', 'replied', 'returned', 'cancelled'].includes(d.state),
  SignaturesStatus: d.state === 'tosign' ? `${1 + (d.id % 3)} από 3` : null,
  NextToSign: d.nextToSign,
  Kind: d.kind,
  Assignees: d.assignees,
  Folders: d.folders,
  Endiaferomenos: d.endiaferomenos,
  CreatedBy: d.createdBy,
  IsUnread: d.unread,
  IsReadByUser: d.readByUser,
  IsImportant: d.important,
  IsUrgent: d.urgent,
  HasComments: d.comments,
  KeepUntil: d.keepUntil ? iso(d.keepUntil) : null,
});

/* ---------- search ---------- */

const SORT = {
  SerialNumber: (d) => d.id,
  IssueDate: (d) => d.created,
  LastSignDate: (d) => d.lastSign ?? 0,
  ProtocolNum: (d) => d.protocol ?? '',
  Subject: (d) => norm(d.title),
};

function matches(d, search) {
  const q = norm(search?.Text).trim();
  if (!q) return true;
  const fields = {
    1: [d.protocol], 2: [d.senderProtocol], 3: [d.sender], 4: [d.title], 6: [d.recipients], 7: [String(d.id)], 8: [],
    9: [d.title, d.protocol, d.sender, d.recipients, d.senderProtocol, String(d.id), d.kind, d.createdBy],
  }[search.Type] ?? [d.title];
  return fields.some((f) => norm(f).includes(q));
}

/** Documents of the list query, sorted; null when the folder is unknown. */
function matching(body) {
  const test = TESTS.get(body.FolderKey);
  if (!test) return null;
  const [from, to] = periodRange(body.Period);
  const rows = docs.filter((d) => {
    if (d.group !== body.GroupId || !test(d)) return false;
    const day = ymd(d.created);
    return (!from || day >= from) && day <= to && matches(d, body.Search) && criteriaMatch(d, body.Criteria);
  });
  const col = SORT[body.Sort?.Column] ? body.Sort.Column : 'IssueDate';
  const dir = body.Sort?.Direction === 'asc' ? 1 : -1;
  const key = SORT[col];
  rows.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir || b.id - a.id;
  });
  return { rows, from, to };
}

function search(body) {
  const m = matching(body);
  if (!m) return fail('Ο φάκελος δεν είναι διαθέσιμος.');
  const { rows, from, to } = m;
  const size = body.PageSize || 20;
  const page = body.PageNumber || 1;
  return {
    Success: true,
    Payload: {
      Data: rows.slice((page - 1) * size, page * size).map(row),
      Page: { Size: size, PageNumber: page, TotalElements: rows.length },
      Columns: columnsFor(body.FolderKey),
      Period: { From: from, To: to },
    },
  };
}

/* ---------- routes ---------- */

/** Handles a documents request; returns false when the path is not a documents endpoint. */
export function handleDocuments({ req, res, path, url, body, buf }) {
  if (path === '/services/v2/documents/filters/') {
    const role = ROLE[Number(url.searchParams.get('GroupId'))];
    if (!role) return send(res, 200, fail('Δεν έχετε ρόλο στην υπηρεσία.'));
    return send(res, 200, {
      Success: true,
      Payload: {
        Folders: foldersFor(role),
        DefaultFolderKey: '0.0.GroupOwned',
        SearchTypes: SEARCH_TYPES,
        DefaultSearchType: 9,
        Columns: COLUMNS,
        Periods: PERIODS,
        DefaultPeriod: 4,
        DefaultSort: { Column: 'IssueDate', Direction: 'desc' },
        Filters: FILTERS.filter((f) => !f.roles || f.roles.includes(role)).map(({ roles, ...f }) => f),
        CanExportWithFiles: true, // the mock user is an administrator
      },
    });
  }
  const one = /^\/services\/v2\/documents\/(\d+)\/(history\/|files\/)?$/.exec(path);
  if (one) {
    const group = Number(url.searchParams.get('GroupId'));
    const d = docs.find((x) => x.id === Number(one[1]));
    if (!d || d.group !== group) return send(res, 200, fail('Το έγγραφο δεν βρέθηκε ή δεν έχετε αντίγραφό του σε αυτή την υπηρεσία.'));
    if (one[2] === 'history/') return send(res, 200, { Success: true, Payload: historyOf(d) });
    if (one[2] === 'files/') {
      const files = viewOf(d, docs, row).Files;
      if (!files.length) return send(res, 404, { Message: 'Το έγγραφο δεν έχει αρχεία.' });
      const body = zip(
        files.map((f) => ({
          name: (ZIP_FOLDER[f.Role] ? ZIP_FOLDER[f.Role] + '/' : '') + f.Name,
          data: f.IsPdf ? pdfFor(f.Id, d.title || 'Document') : Buffer.from(`Mock file ${f.Id}\n`),
        })),
      );
      const name = `${(d.title || 'Έγγραφο ' + d.id).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)}.zip`;
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` });
      res.end(body);
      return true;
    }
    return send(res, 200, { Success: true, Payload: viewOf(d, docs, row) });
  }
  if (path === '/services/v2/documents/flags/') {
    const ids = body.DocumentIds ?? [];
    const hit = docs.filter((x) => ids.includes(x.id) && x.group === body.GroupId);
    if (!hit.length) return send(res, 200, fail('Δεν βρέθηκαν τα έγγραφα.'));
    for (const d of hit) {
      if (typeof body.IsRead === 'boolean') {
        d.readByUser = body.IsRead;
        if (body.IsRead) d.unread = false;
      }
      if (typeof body.IsImportant === 'boolean') d.important = body.IsImportant;
    }
    return send(res, 200, { Success: true, Payload: { Updated: hit.map((d) => d.id) } });
  }
  if (path === '/services/v2/documents/export/') {
    let ids = body.DocumentIds ?? [];
    if (!ids.length && body.Query) {
      const m = matching({ ...body.Query, GroupId: body.GroupId });
      if (!m) return send(res, 200, fail('Ο φάκελος δεν είναι διαθέσιμος.'));
      ids = m.rows.map((d) => d.id);
    }
    ids = ids.filter((id) => docs.some((d) => d.id === id && d.group === body.GroupId));
    if (!ids.length)
      return send(res, 200, fail('Δεν πραγματοποιήθηκε εξαγωγή σε excel καθώς δεν βρέθηκαν έγγραφα που να πληρούν τα κριτήρια αναζήτησης'));
    exportJobs.push({ GroupId: body.GroupId, DocumentIds: ids, WithFiles: !!body.WithFiles });
    return send(res, 200, { Success: true, Payload: { Count: ids.length } });
  }
  // Answer (UiAnswer) or clone (UiClone): the source must be a document of the group that allows it.
  const sourceOf = (group, id, mode) => {
    if (!id) return { src: null };
    const d = docs.find((x) => x.id === id && x.group === group);
    if (!d) return { error: 'Το έγγραφο δεν βρέθηκε.' };
    const code = { answer: 'UiAnswer', clone: 'UiClone', repetition: 'UiRepetition' }[mode];
    if (!code) return { error: 'Άγνωστη ενέργεια.' };
    const a = actionsFor(d).find((x) => x.Code === code);
    if (!a?.Enabled) return { error: a?.Reason ?? 'Η ενέργεια δεν είναι διαθέσιμη.' };
    return { src: d };
  };
  if (path === '/services/v2/documents/new-types/') {
    const group = Number(url.searchParams.get('GroupId'));
    const mode = url.searchParams.get('Mode');
    const s = sourceOf(group, Number(url.searchParams.get('From')) || null, mode);
    if (s.error) return send(res, 200, fail(s.error));
    return send(res, 200, { Success: true, Payload: newTypes(group, s.src, mode) });
  }
  if (path === '/services/v2/documents/register-form/') {
    const group = Number(url.searchParams.get('GroupId'));
    const mode = url.searchParams.get('Mode');
    const s = sourceOf(group, Number(url.searchParams.get('From')) || null, mode);
    if (s.error) return send(res, 200, fail(s.error));
    const r = registerForm(group, Number(url.searchParams.get('NewType')), url.searchParams.get('Old') === 'true', s.src, mode);
    if (r.error) return send(res, 200, fail(r.error));
    const form = s.src ? prefilledForm(r.form, s.src, mode, valuesOf(s.src, viewFor(s.src))) : r.form;
    return send(res, 200, { Success: true, Payload: form });
  }
  const ef = /^\/services\/v2\/documents\/(\d+)\/edit-form\/$/.exec(path);
  const ed = /^\/services\/v2\/documents\/(\d+)\/edit\/$/.exec(path);
  if (ef || ed) {
    const group = ef ? Number(url.searchParams.get('GroupId')) : body.GroupId;
    const d = docs.find((x) => x.id === Number((ef ?? ed)[1]) && x.group === group);
    if (!d) return send(res, 200, fail('Το έγγραφο δεν βρέθηκε ή δεν έχετε αντίγραφό του σε αυτή την υπηρεσία.'));
    const a = actionsFor(d).find((x) => x.Code === 'UiEdit');
    if (!a?.Enabled) return send(res, 200, fail(a?.Reason ?? 'Η επεξεργασία δεν είναι διαθέσιμη.'));
    const r = editForm(group, d, viewFor(d));
    if (r.error) return send(res, 200, fail(r.error));
    if (ef) return send(res, 200, { Success: true, Payload: r.form });
    const sent = body.Values ?? {};
    // Read-only fields keep their value whatever is sent.
    const editable = new Set(r.form.Fields.filter((f) => !f.ReadOnly && f.Kind !== 'display').map((f) => f.Key));
    const clean = Object.fromEntries(Object.entries(sent).filter(([k]) => editable.has(k)));
    const merged = { ...r.values, ...Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, v ?? undefined])) };
    const Errors = validate(r.form, merged, false);
    if (Errors.length) return send(res, 200, { Success: true, Payload: { DocumentId: null, Errors } });
    editDocument(d, clean);
    return send(res, 200, { Success: true, Payload: { DocumentId: d.id, ProtocolText: d.protocol } });
  }
  if (path === '/services/v2/documents/kinds/') return send(res, 200, { Success: true, Payload: kindsTree() });
  const kf = /^\/services\/v2\/documents\/kinds\/(\d+)\/form\/$/.exec(path);
  if (kf) {
    const f = kindForm(Number(kf[1]));
    return send(res, 200, f ? { Success: true, Payload: f } : fail('Το είδος δεν έχει ειδικά πεδία.'));
  }
  const mf = /^\/services\/v2\/documents\/metadata-classes\/([A-Za-z]+)\/form\/$/.exec(path);
  if (mf) {
    const f = metadataForm(mf[1]);
    return send(res, 200, f ? { Success: true, Payload: f } : fail('Η κλάση μεταδεδομένων δεν βρέθηκε.'));
  }
  if (path === '/services/v2/documents/files/') {
    const { files } = multipart(buf, req.headers['content-type']);
    const file = files[0];
    if (!file?.filename) return send(res, 200, fail('Δεν στάλθηκε αρχείο.'));
    if (file.data.length > 50 * 1024 * 1024) return send(res, 200, fail('Το αρχείο ξεπερνά τα 50 MB.'));
    if (/\.(exe|bat|cmd|js)$/i.test(file.filename)) return send(res, 200, fail('Ο τύπος αρχείου δεν επιτρέπεται.'));
    return send(res, 200, { Success: true, Payload: storeTemp(file) });
  }
  if (path === '/services/v2/documents/signature-chain/') {
    return send(res, 200, { Success: true, Payload: signatureChain(body.GroupId, body) });
  }
  if (path === '/services/v2/documents/register/') {
    const group = body.GroupId;
    const s = sourceOf(group, body.From ?? null, body.Mode);
    if (s.error) return send(res, 200, fail(s.error));
    const r = registerForm(group, body.NewType, !!body.Old, s.src, body.Mode);
    if (r.error) return send(res, 200, fail(r.error));
    const values = body.Values ?? {};
    const Errors = validate(r.form, values, !!body.Brief);
    if (Errors.length) return send(res, 200, { Success: true, Payload: { DocumentId: null, Errors } });
    // An answer is always related to what it answers (relation «Απάντηση σε»), a repetition to the original.
    if (s.src && body.Mode !== 'clone' && !(values.Related ?? []).some((x) => x.Id === s.src.id)) {
      values.Related = [{ Id: s.src.id, Title: s.src.title }, ...(values.Related ?? [])];
    }
    const d = registerDocument(group, values, !!body.Brief, r.form.DocumentType, s.src, body.Mode);
    return send(res, 200, { Success: true, Payload: { DocumentId: d.id, ProtocolText: d.protocol } });
  }
  if (path === '/services/v2/documents/sign-data/') {
    const group = Number(url.searchParams.get('GroupId'));
    const ids = (url.searchParams.get('DocumentIds') ?? '').split(',').map(Number).filter(Boolean);
    const list = docs.filter((x) => ids.includes(x.id) && x.group === group);
    if (!list.length) return send(res, 200, fail('Τα έγγραφα δεν βρέθηκαν.'));
    return send(res, 200, { Success: true, Payload: signForm(list, group, url.searchParams.get('Code') === 'UiApprove') });
  }
  if (path === '/services/v2/documents/sign/otp/') {
    const r = signOtp(body);
    return send(res, 200, r.error ? fail(r.error) : { Success: true, Payload: r });
  }
  if (path === '/services/v2/documents/sign/') {
    const ids = body.DocumentIds ?? [];
    if (!ids.length) return send(res, 200, fail('Δεν έχει οριστεί έγγραφο.'));
    const bad = signCredentials(body);
    const Results = ids.map((id) => {
      const d = docs.find((x) => x.id === id && x.group === body.GroupId);
      if (!d) return { DocumentId: id, Success: false, Message: 'Το έγγραφο δεν βρέθηκε.' };
      if (bad) return { DocumentId: id, Success: false, Message: bad };
      const a = actionsFor(d).find((x) => x.Code === (body.Code || 'UiSign'));
      return { DocumentId: id, ...signOne(d, body, { reason: a?.Enabled ? null : (a?.Reason ?? 'Δεν μπορείτε να υπογράψετε.') }) };
    });
    return send(res, 200, { Success: true, Payload: { Results } });
  }
  if (path === '/services/v2/documents/sign/hash/') {
    const d = docs.find((x) => x.id === body.DocumentId && x.group === body.GroupId);
    const a = d && actionsFor(d).find((x) => x.Code === (body.Code || 'UiSign'));
    if (!a?.Enabled) return send(res, 200, fail(a?.Reason ?? 'Δεν μπορείτε να υπογράψετε.'));
    return send(res, 200, { Success: true, Payload: signHash(body) });
  }
  if (path === '/services/v2/documents/sign/complete/') {
    const r = signComplete(body);
    if (r.error) return send(res, 200, fail(r.error));
    const d = docs.find((x) => x.id === r.pending.DocumentId);
    return send(res, 200, { Success: true, Payload: { Results: [{ DocumentId: d.id, ...signOne(d, { ...r.pending, Digital: true }, { reason: null }) }] } });
  }
  const source = /^\/services\/v2\/documents\/lookup\/([\w-]+)\/$/.exec(path);
  if (source) return send(res, 200, { Success: true, Payload: lookup(source[1], url.searchParams.get('Search'), Number(url.searchParams.get('Parent')) || 0) });
  if (path === '/services/v2/documents/thematic-folders/') {
    return send(res, 200, { Success: true, Payload: thematicFolders(url.searchParams.get('Search')) });
  }
  const data = /^\/services\/v2\/documents\/action-data\/([A-Za-z_]+)\/$/.exec(path);
  if (data) {
    const group = Number(url.searchParams.get('GroupId'));
    const ids = (url.searchParams.get('DocumentIds') ?? '').split(',').map(Number).filter(Boolean);
    const d = docs.find((x) => x.id === ids[0] && x.group === group);
    if (!d) return send(res, 200, fail('Το έγγραφο δεν βρέθηκε.'));
    if (!hasForm(data[1])) {
      return send(res, 200, { Success: true, Payload: { Code: data[1], Title: data[1], Submit: '', Fields: [], Classic: 'Η ενέργεια γίνεται ακόμη στο κλασικό UI.' } });
    }
    return send(res, 200, { Success: true, Payload: formFor(data[1], d, group) });
  }
  if (path === '/services/v2/documents/action/') {
    const ids = body.DocumentIds ?? [];
    if (!ids.length) return send(res, 200, fail('Δεν έχει οριστεί έγγραφο.'));
    if (!hasForm(body.Code)) return send(res, 200, fail('Η ενέργεια δεν υποστηρίζεται από αυτό το endpoint.'));
    const remove = (d) => docs.splice(docs.indexOf(d), 1);
    const Results = ids.map((id) => {
      const d = docs.find((x) => x.id === id && x.group === body.GroupId);
      if (!d) return { DocumentId: id, Success: false, Message: 'Το έγγραφο δεν βρέθηκε ή δεν έχετε αντίγραφό του σε αυτή την υπηρεσία.' };
      const a = actionsFor(d).find((x) => x.Code === body.Code);
      const reason = !a ? 'Η ενέργεια δεν είναι διαθέσιμη για αυτό το έγγραφο.' : a.Enabled ? null : a.Reason;
      return { DocumentId: id, ...runOn(body.Code, d, body.GroupId, body.Values ?? {}, { reason, remove }) };
    });
    return send(res, 200, { Success: true, Payload: { Results } });
  }
  if (path === '/services/v2/documents/actions/') {
    const ids = body.DocumentIds ?? [];
    if (!ids.length) return send(res, 200, fail('Δεν έχει οριστεί έγγραφο.'));
    return send(res, 200, {
      Success: true,
      Payload: {
        Documents: ids.map((id) => {
          const d = docs.find((x) => x.id === id && x.group === body.GroupId);
          // As the API: every action of the open document, only the mass ones for a selection.
          return { DocumentId: id, Actions: d ? actionsFor(d).filter((a) => body.Open || a.Mass) : [] };
        }),
      },
    });
  }
  const file = /^\/services\/file\/get\/(\d+)\/$/.exec(path);
  if (file) {
    const fid = Number(file[1]);
    const d = docs.find((x) => x.uploaded?.some((f) => f.Id === fid)) ?? docs.find((x) => x.id === fileOwner(fid));
    const f = d && viewOf(d, docs, row).Files.find((x) => x.Id === fid);
    if (!f) return send(res, 404, { Message: 'Το αρχείο δεν βρέθηκε.' });
    if (f.IsPdf) {
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.Name)}` });
      res.end(pdfFor(f.Id, d.title || 'Document'));
    } else {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.Name)}` });
      res.end(d.uploaded?.find((x) => x.Id === f.Id)?.data ?? Buffer.from(`Mock file ${f.Id}\n`));
    }
    return true;
  }
  if (path === '/services/v2/documents/search/') {
    if (process.env.MOCK_LOG) console.log('documents search', JSON.stringify(body));
    return send(res, 200, search(body));
  }
  return false;
}
