// Mock of the personal folders API v2 («Ο φάκελός μου»), see docs/personal-folders-api.md.
// Folders and their documents only; the documents themselves are those of documents.mjs.

import { PDF, USERS, fail, json, mockNow, norm } from './lib.mjs';
import { allDocuments } from './documents.mjs';

const ok = (Payload) => ({ Success: true, Payload });
const MAX_ITEMS = 500;
let nextId = 9100;
let folders = [];

/** [name, documents, children, more] */
const PERSONAL = [
  ['Έργα 2026', 0, [
    ['Ανάπλαση πλατείας', 7, [['Μελέτες', 3], ['Αλληλογραφία', 5], ['Πιστοποιήσεις', 2]]],
    ['Δίκτυο ύδρευσης', 4, [['Προσφορές', 3]]],
  ]],
  ['Προσωπικό', 2, [['Άδειες', 6], ['Αξιολογήσεις', 1]]],
  ['Προς μελέτη', 5, []],
  ['Συμβούλια και επιτροπές', 3, [['Εισηγήσεις', 4]], { access: [11, 12] }],
  ['Διάφορα', 0, []],
];
const SHARED = [['Προϋπολογισμός 2027 (Μαρία)', 4, [['Προτάσεις τμημάτων', 3]]], ['Οδηγίες (μόνο ανάγνωση)', 2, [], { readOnly: true }]];
const CENTRAL = [['Κανονισμοί', 3, [['Εγκύκλιοι', 5]], { readOnly: true }]];

export function resetPersonal() {
  folders = [];
  nextId = 9100;
  // Documents of the first group that have a protocol or are drafts, taken in turn.
  const pool = allDocuments().filter((d) => d.group === 2 && !d.sub && d.title);
  let at = 0;
  const add = (list, root, parent, inherited = {}) => {
    for (const [name, count, children = [], more = {}] of list) {
      const own = { ...inherited, ...more };
      const f = {
        id: nextId++, parent, root, name, access: more.access ?? [], readOnly: !!own.readOnly,
        modified: pool[at % pool.length].created, copies: [], files: [],
      };
      for (let i = 0; i < count; i++) f.copies.push(pool[(at++ * 3) % pool.length].id + 40000);
      folders.push(f);
      add(children, root, f.id, own.readOnly ? { readOnly: true } : {});
    }
  };
  add(PERSONAL, 'personal', null);
  add(SHARED, 'shared', null);
  add(CENTRAL, 'central', null);
  folders.find((f) => f.name === 'Μελέτες').files.push({ id: 501, name: 'Τεχνική περιγραφή.pdf', date: mockNow() - 9 * 86400000 });
}
resetPersonal();

const byId = (id) => folders.find((f) => f.id === Number(id));
const under = (id) => folders.filter((f) => f.parent === id).flatMap((f) => [f, ...under(f.id)]);
const editable = (f) => f && !f.readOnly;
const touch = (f) => (f.modified = mockNow());

const folderRow = (f) => ({
  Id: f.id, ParentId: f.parent, Root: f.root, Name: f.name, Modified: new Date(f.modified).toISOString(), Count: f.copies.length,
  Shared: f.access.length > 0 || f.root === 'shared', Owner: f.root === 'shared' ? USERS[2].DisplayName : USERS[0].DisplayName,
  CanEdit: editable(f), CanDelete: editable(f) && f.root === 'personal', CanShare: f.root === 'personal',
});

const docRow = (f, copy) => {
  const d = allDocuments().find((x) => x.id === copy - 40000);
  return d && {
    FolderId: f.id, CopyId: copy, DocumentId: d.id, GroupId: d.group, Type: d.type, Title: d.title,
    ProtocolText: d.protocol, Date: new Date(d.created).toISOString(),
  };
};
const fileRow = (f) => (x) => ({ Id: x.id, FolderId: f.id, Name: x.name, Date: new Date(x.date).toISOString() });

function change(ids, work) {
  const Done = [];
  const Failed = [];
  for (const Id of ids ?? []) {
    const Reason = work(Id);
    if (Reason) Failed.push({ Id, Reason });
    else Done.push(Id);
  }
  return ok({ Done, Failed });
}

const NO_RIGHT = 'Δεν έχετε δικαίωμα αλλαγών σε αυτόν τον φάκελο.';
const sameName = (name, parent, root, but) => folders.some((f) => f.id !== but && f.parent === parent && f.root === root && norm(f.name) === norm(name));

const add = (f, copy) => {
  if (f.copies.includes(copy)) return `Το έγγραφο υπάρχει ήδη στον φάκελο «${f.name}».`;
  if (!docRow(f, copy)) return 'Το έγγραφο δεν βρέθηκε.';
  f.copies.push(copy);
  touch(f);
};
const remove = (f, copy) => {
  if (!f.copies.includes(copy)) return 'Το έγγραφο δεν είναι στον φάκελο.';
  f.copies = f.copies.filter((c) => c !== copy);
  touch(f);
};

const POSTS = {
  create({ Root, ParentId, Name }) {
    const parent = ParentId ? byId(ParentId) : null;
    if (ParentId ? !editable(parent) : Root !== 'personal') return fail(NO_RIGHT);
    const name = String(Name ?? '').trim();
    if (!name) return fail('Γράψτε ένα όνομα.');
    const root = parent?.root ?? Root;
    if (sameName(name, parent?.id ?? null, root)) return fail(`Υπάρχει ήδη φάκελος με το όνομα «${name}» εδώ.`);
    const f = { id: nextId++, parent: parent?.id ?? null, root, name, access: [], readOnly: false, modified: mockNow(), copies: [], files: [] };
    folders.push(f);
    return ok({ Id: f.id });
  },
  rename({ Id, Name }) {
    const f = byId(Id);
    if (!editable(f)) return fail(NO_RIGHT);
    const name = String(Name ?? '').trim();
    if (!name) return fail('Γράψτε ένα όνομα.');
    if (sameName(name, f.parent, f.root, f.id)) return fail(`Υπάρχει ήδη φάκελος με το όνομα «${name}» εδώ.`);
    f.name = name;
    touch(f);
    return ok({ Id: f.id });
  },
  move({ Ids, ParentId }) {
    const target = ParentId ? byId(ParentId) : null;
    if (ParentId && !editable(target)) return fail(NO_RIGHT);
    return change(Ids, (id) => {
      const f = byId(id);
      if (!editable(f)) return NO_RIGHT;
      if (target && (target.id === f.id || under(f.id).includes(target))) return 'Ένας φάκελος δεν μπαίνει μέσα στον εαυτό του.';
      if (target && target.root !== f.root) return 'Οι φάκελοι μετακινούνται μόνο μέσα στην ίδια ενότητα.';
      if (sameName(f.name, target?.id ?? null, f.root, f.id)) return `Υπάρχει ήδη φάκελος «${f.name}» εκεί.`;
      f.parent = target?.id ?? null;
    });
  },
  delete({ Ids }) {
    return change(Ids, (id) => {
      const f = byId(id);
      if (!f || !folderRow(f).CanDelete) return 'Δεν έχετε δικαίωμα να διαγράψετε αυτόν τον φάκελο.';
      const gone = [f, ...under(f.id)];
      folders = folders.filter((x) => !gone.includes(x));
    });
  },
  'documents/add'({ FolderId, CopyIds, DocumentIds }) {
    const f = byId(FolderId);
    return editable(f) ? change([...(CopyIds ?? []), ...(DocumentIds ?? []).map((id) => id + 40000)], (c) => add(f, c)) : fail(NO_RIGHT);
  },
  'documents/remove'({ FolderId, CopyIds }) {
    const f = byId(FolderId);
    return editable(f) ? change(CopyIds, (c) => remove(f, c)) : fail(NO_RIGHT);
  },
  'documents/move'({ FolderId, TargetId, CopyIds }) {
    const from = byId(FolderId);
    const to = byId(TargetId);
    return editable(from) && editable(to) ? change(CopyIds, (c) => add(to, c) ?? remove(from, c)) : fail(NO_RIGHT);
  },
  share({ Id, UserIds }) {
    const f = byId(Id);
    if (!f || !folderRow(f).CanShare) return fail('Μόνο ο κάτοχος του φακέλου ορίζει την κοινή χρήση.');
    f.access = [...new Set(UserIds ?? [])];
    return ok({ Id: f.id });
  },
};

export function handlePersonal({ req, res, path, url, body }) {
  if (path === '/services/folders/get-file-stream/' && folders.some((f) => f.files.some((x) => x.id === Number(url.searchParams.get('IdFolderFile'))))) {
    res.writeHead(200, { 'Content-Type': 'application/pdf' });
    res.end(PDF);
    return true;
  }
  const m = /^\/services\/v2\/personal-folders\/(.+)\/$/.exec(path);
  if (!m) return false;
  const send = (x) => (json(res, 200, x), true);
  if (req.method === 'POST' && Object.hasOwn(POSTS, m[1])) return send(POSTS[m[1]](body));
  if (req.method !== 'GET') return false;
  if (m[1] === 'tree') return send(ok({ Folders: folders.map(folderRow), CanCreate: true, CanCreateCentral: false }));
  if (m[1] === 'search') {
    const words = norm(url.searchParams.get('Text')).split(/\s+/).filter(Boolean);
    const Documents = folders
      .flatMap((f) => f.copies.map((c) => docRow(f, c)))
      .filter((d) => d && words.every((w) => norm(`${d.Title} ${d.ProtocolText ?? ''}`).includes(w)));
    return send(ok({ Documents: Documents.slice(0, MAX_ITEMS), Files: [], Truncated: Documents.length > MAX_ITEMS }));
  }
  const one = /^(\d+)\/(items|share)$/.exec(m[1]);
  const f = one && byId(one[1]);
  if (!one) return false;
  if (!f) return send(fail('Ο φάκελος δεν υπάρχει πια ή δεν έχετε πρόσβαση σε αυτόν.'));
  if (one[2] === 'share') return send(ok(USERS.filter((u) => f.access.includes(u.Id)).map(({ Id, DisplayName }) => ({ Id, DisplayName }))));
  return send(ok({ Documents: f.copies.map((c) => docRow(f, c)).filter(Boolean), Files: f.files.map(fileRow(f)), Truncated: false }));
}
