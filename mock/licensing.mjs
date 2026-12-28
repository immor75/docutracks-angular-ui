// Mock of the RaeLicensing web services (/services/Licensing/*): licences (Άδειες) and exemptions
// (Εξαιρέσεις) of ΡΑΕ on top of the mock folders. Rules and messages follow the module's actions.

import { USERS, groupName, json } from './lib.mjs';
import { LICENSING_INSTANCE, folders, logEntry } from './folders.mjs';

const send = (...args) => (json(...args), true);
const no = (message) => ({ Success: false, ErrorInfo: { ErrorCode: 0, ExceptionMessage: message } });

/** Protocolled documents the actions can be based on; `ada`: a decision with an ΑΔΑ. */
const DOCUMENTS = [
  { Id: 9001, ProtocolText: '1201/2026', Title: 'Απόφαση χορήγησης άδειας παραγωγής', ada: true },
  { Id: 9002, ProtocolText: '1202/2026', Title: 'Απόφαση τροποποίησης άδειας', ada: true },
  { Id: 9003, ProtocolText: '1203/2026', Title: 'Αίτημα παύσης λειτουργίας', ada: false },
];

const mine = () => folders.filter((f) => f.instanceId === LICENSING_INSTANCE);
const isExclusion = (f) => f.IdFolder % 4 === 3;
const statusOf = (f) => f.licenseStatus ?? 'licenseActive';
const row = (f) => ({
  Id: f.IdFolder - 5000, CaseId: f.IdFolder, CaseNumber: Number(f.FolderTypeAndNumber.split('/').pop()), CaseTitle: f.FolderName, CaseStatus: f.StatusString,
  LicenseNumber: isExclusion(f) ? null : `ΑΔ-0${f.IdFolder}`, ApplicationNumber: `Γ-${f.IdFolder}`, Type: isExclusion(f) ? 2 : 1,
});

const NOT_FOR_GROUP = 'Η ενέργεια διατίθεται σε συγκεκριμένες Υπηρεσιακές μονάδες';
function actions(f) {
  const status = statusOf(f);
  const active = status === 'licenseActive';
  const ex = isExclusion(f);
  const wrong = 'Η ενέργεια δεν επιτρέπεται στην τρέχουσα κατάσταση της υπόθεσης.';
  const onlyLicense = 'Η ενέργεια διατίθεται μόνο για άδειες.';
  const rule = (ok, message = wrong) => (ok ? '' : message);
  return [
    ['Επεξεργασία', ''],
    ['Χρέωση', rule(status !== 'licenseArchived')],
    ['Αποστολή', rule(status !== 'licenseArchived')],
    ['Αποστολή για αξιολόγηση', NOT_FOR_GROUP],
    ['Αρχειοθέτηση', rule(ex && status !== 'licenseArchived', ex ? wrong : 'Η ενέργεια διατίθεται μόνο για εξαιρέσεις.')],
    ['Επαναφορά από Αρχειοθέτηση', rule(ex && status === 'licenseArchived', ex ? wrong : 'Η ενέργεια διατίθεται μόνο για εξαιρέσεις.')],
    ['Νέα έκδοση', rule(active)],
    ['Απεργοποίηση', rule(active)],
    ['Ενεργοποίηση', rule(status === 'licensePaused' || status === 'licenseInactive')],
    ['Κατάτμηση', rule(active && !ex, ex ? onlyLicense : wrong)],
    ['Συνένωση Αδειών', rule(active && !ex, ex ? onlyLicense : wrong)],
    ['Πάυση - Ανάκληση', rule(active && !ex, ex ? onlyLicense : wrong)],
    ['Ανάληψη Ελέγχου', rule(!f.assignees.some((u) => u.Id === 1), 'Έχετε ήδη τον έλεγχο της υπόθεσης.')],
  ].map(([DocumentAction, Message]) => ({ DocumentAction, Message, Success: !Message }));
}

/** Path → [server's action name, id of the document the body carries]. */
const RUN = {
  Assign: ['Χρέωση'], Send: ['Αποστολή'], SendForEvaluation: ['Αποστολή για αξιολόγηση'], TakeControl: ['Ανάληψη Ελέγχου'],
  Deactivate: ['Απεργοποίηση'], Activate: ['Ενεργοποίηση', 'DocumentId'], Archive: ['Αρχειοθέτηση'], UnArchive: ['Επαναφορά από Αρχειοθέτηση'],
  NewVersion: ['Νέα έκδοση', 'IdDocument'], Partition: ['Κατάτμηση', 'DocumentId'], Union: ['Συνένωση Αδειών', 'DocumentId'], LicenseRevocted: ['Πάυση - Ανάκληση', 'IdDocument'],
};
const TITLES = { licenseActive: 'Ενεργή', licensePaused: 'Σε παύση', licenseInactive: 'Ανενεργή', licenseRevocted: 'Ανακληθείσα', licenseArchived: 'Αρχειοθετήθηκε' };

function run(path, body) {
  const code = path.split('/').pop();
  const f = mine().find((x) => x.IdFolder === (body.IdLicense ?? body.IdExclusion) + 5000);
  if (!f || !RUN[code]) return no('Η άδεια δεν βρέθηκε.');
  if (path.includes('/') && path.startsWith('Exclusion') !== isExclusion(f)) return no('Λάθος τύπος υπόθεσης.');
  const [name, documentKey] = RUN[code];
  const allowed = actions(f).find((a) => a.DocumentAction === name);
  if (!allowed.Success) return no(allowed.Message);
  if (documentKey) {
    const d = DOCUMENTS.find((x) => x.Id === body[documentKey]);
    if (!d) return no('Δεν έχει οριστεί έγγραφο.');
    const free = body.Action === 'licensePaused' || (code === 'Activate' && (statusOf(f) === 'licensePaused' || isExclusion(f)));
    if (!free && !d.ada) return no('Το έγγραφο πρέπει να είναι απόφαση με ΑΔΑ.');
  }
  if ((body.Comment ?? '').includes('#fail')) return no('Mock: η ενέργεια απορρίφθηκε από τον server.');
  const to = (status) => { f.licenseStatus = status; f.StatusString = TITLES[status]; };
  let target;
  switch (code) {
    case 'Assign': {
      if (!body.Asignees?.length) return no('Δεν έχουν οριστεί χρήστες.');
      f.assignees = USERS.filter((u) => body.Asignees.includes(u.Id));
      f.CurrentUsers = f.assignees.map((u) => u.DisplayName).join(', ');
      break;
    }
    case 'TakeControl': f.assignees = [USERS[0]]; f.CurrentUsers = USERS[0].DisplayName; break;
    case 'Send': {
      if (!body.GroupToSendId) return no('Δεν έχει οριστεί υπηρεσία.');
      target = body.GroupToSendId; f.OwnerGroupDisplayName = groupName(target) ?? ''; f.ownerId = target;
      break;
    }
    case 'Deactivate': to('licenseInactive'); break;
    case 'Activate': to('licenseActive'); break;
    case 'Archive': to('licenseArchived'); break;
    case 'UnArchive': to('licenseActive'); break;
    case 'LicenseRevocted': to(body.Action); break;
    case 'Partition': if (!(body.Partitions >= 1 && body.Partitions <= 10)) return no('Μη έγκυρος αριθμός νέων υποθέσεων.'); break;
    case 'Union': if (!body.LicenseIds?.length) return no('Δεν έχουν οριστεί άδειες.'); break;
  }
  logEntry(f, name.replace('Απεργ', 'Απενεργ').replace('Πάυση', 'Παύση'), body.Comment, target);
  return { Success: true };
}

/** Handles a licensing request; returns false when the path is something else. */
export function handleLicensing({ res, path, raw, body }) {
  if (path.replace(/\/$/, '') === '/services/documents/search') {
    const c = body.Criteria ?? {};
    const rows = DOCUMENTS.filter((d) => d.ProtocolText.includes(c.SearchString ?? '') && (!c.DocumentsWithADA || d.ada));
    return send(res, 200, { Success: true, Results: rows.map(({ ada, ...d }) => d), TotalResults: rows.length });
  }
  if (!path.startsWith('/services/Licensing/')) return false;
  const rest = path.slice('/services/Licensing/'.length).replace(/\/$/, '');
  if (rest === 'Catalog') {
    const field = body.KeywordSearchField === 'licenseNumber' ? 'LicenseNumber' : 'CaseNumber';
    const rows = mine()
      .filter((f) => !body.FolderTypeFolderStatuses?.length || statusOf(f) === 'licenseActive')
      .map(row)
      .filter((l) => String(l[field] ?? '').includes(body.Keyword ?? ''));
    return send(res, 200, { Success: true, Payload: { Data: rows.slice(0, body.Size || 20), Page: { Size: 20, PageNumber: 1, TotalElements: rows.length } } });
  }
  if (rest === 'Actions') {
    const f = mine().find((x) => x.IdFolder === body.IdLicense + 5000);
    return send(res, 200, f ? { Success: true, Results: actions(f) } : { Success: false, Results: [] });
  }
  if (process.env.MOCK_LOG) console.log('licensing', rest, raw);
  return send(res, 200, run(rest, body));
}
