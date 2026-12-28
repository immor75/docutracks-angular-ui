// Smoke test for the actions of a document added after phase 8 (drafts, opinion, approval, tasks,
// protocol, files, publication) against the mock: text, date, choice, file and read-only fields,
// fields required only when published, with axe.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.env.BASE ?? 'http://localhost:4300';
const OUT = process.env.OUT ?? '.';
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

let failed = 0;
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` }); }
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const detail = () => page.locator('app-document-detail');
const dlg = () => page.locator('app-doc-action-dialog dialog');
const toast = (text) => page.locator('app-toasts .toast').filter({ hasText: text });
const axe = async (label) => {
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return res.violations.map((v) => `${v.impact} ${v.id} (${v.nodes.length}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  });
  if (r.length) failed++;
  console.log(`axe ${label}: ${r.length ? '\n  ' + r.join('\n  ') : 'no violations'}`);
};
/** The mock accepts any bearer; used to find documents in a given state and to act behind the UI's back. */
const api = async (path, body) =>
  (await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })).json();
const firstWith = async (folder, code) => {
  const list = await api('/services/v2/documents/search', { GroupId: 2, FolderKey: folder, Period: { Range: 6 }, Sort: { Column: 'IssueDate', Direction: 'desc' }, PageNumber: 1, PageSize: 50 });
  const ids = list.Payload.Data.map((r) => r.Id);
  const acts = await api('/services/v2/documents/actions', { GroupId: 2, DocumentIds: ids, Open: true });
  const hit = acts.Payload.Documents.find((d) => d.Actions.some((a) => a.Code === code && a.Enabled));
  if (!hit) throw new Error(`no document with ${code} in ${folder}`);
  return list.Payload.Data.find((r) => r.Id === hit.DocumentId);
};
/** Opens an action from the bar or from «Περισσότερα». */
const action = async (name) => {
  const bar = detail().locator('app-document-actions');
  await bar.locator('a, button').first().waitFor();
  const inline = bar.locator('a.btn', { hasText: name });
  if (await inline.count()) await inline.first().click();
  else {
    await bar.getByRole('button', { name: 'Περισσότερα' }).click();
    await bar.getByRole('menuitem', { name: new RegExp('^' + name) }).first().click();
  }
  await dlg().waitFor();
  await dlg().locator('form[aria-busy=false]').waitFor(); // the form of the action has loaded
  await page.waitForTimeout(200); // the opening animation
};
const openDoc = async (id, folder) => {
  await page.goto(`${BASE}/documents/${id}?f=${folder}&pr=6`);
  await detail().locator('.facts').waitFor();
};
const pick = async (field, query, name) => {
  const f = dlg().locator(`[data-field="${field}"]`);
  await f.getByRole('searchbox').fill(query);
  await f.getByRole('checkbox', { name }).or(f.getByRole('radio', { name })).first().check();
  await f.getByRole('searchbox').fill('');
};

await fetch(`${BASE}/__mock/reset/?data=1`);

await step('login', async () => {
  await page.goto(BASE + '/login?returnUrl=' + encodeURIComponent('/documents?f=1.11.GroupOwned'));
  await page.fill('input[name=username]', 'admin');
  await page.fill('input[name=password]', 'admin');
  await page.click('button[type=submit]');
  await page.waitForSelector('app-document-table a.row-link');
  errors.length = 0;
});

/** Opens the action on the first document of a folder that allows it. */
const start = async (folder, code, name) => {
  const d = await firstWith(folder, code);
  await openDoc(d.Id, folder);
  await action(name);
  return d;
};
const press = (name) => dlg().getByRole('button', { name, exact: true }).click();
const history = async (text) => {
  await detail().getByRole('tab', { name: /Ιστορικό/ }).click();
  await detail().locator('.timeline li').filter({ hasText: text }).first().waitFor();
};
const DRAFTS = '3.0.Global', INCOMING = '1.11.GroupOwned', OUTGOING = '2.17.GroupOwned';
const PDF = { name: 'υπογεγραμμένο.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 smoke') };
const DOCX = { name: 'σχέδιο.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('smoke') };

await step('Αποστολή προς Υπογραφή shows the next signer', async () => {
  await start(DRAFTS, 'UiSendToSign', 'Αποστολή προς Υπογραφή');
  expect((await dlg().locator('.facts dt').allTextContents()).join() === 'Όνομα,Υπηρεσία', 'facts');
  await axe('send to sign');
  await press('Αποστολή προς Υπογραφή');
  await toast('Αποστολή προς Υπογραφή: ολοκληρώθηκε.').waitFor();
});

await step('Ανάθεση Σχεδίου: one user', async () => {
  await start(DRAFTS, 'UiAssignSxedio', 'Ανάθεση Σχεδίου');
  await pick('Assignee', 'Διαχειριστ', 'Συστήματος Διαχειριστής');
  await axe('assign draft');
  await press('Ανάθεση');
  await toast('Ανάθεση Σχεδίου: ολοκληρώθηκε.').waitFor();
});

await step('Χρέωση για Γνώμη and Καταγραφή Γνώμης with a file; the opinion is remembered', async () => {
  const d = await start(DRAFTS, 'UiAssignForConsult', 'Χρέωση για Γνώμη');
  await pick('Assignee', 'Διαχειριστ', 'Συστήματος Διαχειριστής');
  await press('Χρέωση');
  await toast('Χρέωση για Γνώμη: ολοκληρώθηκε.').waitFor();
  await openDoc(d.Id, DRAFTS);
  await action('Καταγραφή Γνώμης');
  expect((await dlg().locator('.facts').textContent()).includes('Συστήματος Διαχειριστής'), 'main consultor');
  await press('Καταχώριση');
  await dlg().getByText('Επιλέξτε γνώμη.').waitFor();
  expect(await dlg().getByRole('radio').first().evaluate((e) => e === document.activeElement), 'focus on the first choice');
  await axe('opinion with error');
  await dlg().getByRole('radio', { name: 'Εγκρίνεται με επισημάνσεις' }).check();
  await dlg().getByLabel('Σχόλιο').fill('Λείπει ο κωδικός.');
  await dlg().locator('input[type=file]').setInputFiles([DOCX, PDF]);
  await dlg().getByText('υπογεγραμμένο.pdf').waitFor();
  await dlg().getByText('σχέδιο.docx').waitFor();
  await page.screenshot({ path: `${OUT}/m1-opinion.png` });
  await press('Καταχώριση');
  await toast('Καταγραφή Γνώμης: ολοκληρώθηκε.').waitFor();
  await history('Εγκρίνεται με επισημάνσεις');
  await openDoc(d.Id, DRAFTS);
  await action('Καταγραφή Γνώμης');
  expect(await dlg().getByRole('radio', { name: 'Εγκρίνεται με επισημάνσεις' }).isChecked(), 'decision kept');
  expect((await dlg().locator('app-files-field li').count()) === 2, 'files kept');
  await page.keyboard.press('Escape');
});

await step('Αποστολή για έγκριση', async () => {
  await start(DRAFTS, 'UiSendForApproval', 'Αποστολή για έγκριση');
  await pick('Users', 'Ελένη', 'Ελένη Δημητρίου');
  await press('Αποστολή για έγκριση');
  await toast('Αποστολή για έγκριση: ολοκληρώθηκε.').waitFor();
  await history('Ελένη Δημητρίου');
});

await step('Ενσωμάτωση Ψηφιακού Αρχείου: PDF only when external signatures are complete', async () => {
  await start(DRAFTS, 'UiAddDoc', 'Ενσωμάτωση Ψηφιακού Αρχείου');
  await press('Αποθήκευση');
  await dlg().getByText('Επιλέξτε αρχείο.').waitFor();
  await dlg().locator('input[type=file]').setInputFiles(DOCX);
  await dlg().getByText('σχέδιο.docx').waitFor();
  await dlg().getByRole('checkbox', { name: /εξωτερικών υπογραφών/ }).check();
  await press('Αποθήκευση');
  await dlg().getByText('Για ολοκλήρωση των εξωτερικών υπογραφών απαιτείται αρχείο Pdf').waitFor();
  await axe('add file with error');
  await dlg().getByRole('button', { name: 'Αφαίρεση σχέδιο.docx' }).click();
  await dlg().locator('input[type=file]').setInputFiles(PDF);
  await dlg().getByText('υπογεγραμμένο.pdf').waitFor();
  await press('Αποθήκευση');
  await toast('Ενσωμάτωση Ψηφιακού Αρχείου: ολοκληρώθηκε.').waitFor();
});

await step('Αρχικοποίηση is marked as irreversible', async () => {
  await start(DRAFTS, 'UiAdminInitialize', 'Αρχικοποίηση');
  expect(await dlg().getByRole('button', { name: 'Αρχικοποίηση', exact: true }).evaluate((b) => b.classList.contains('btn--danger')), 'danger');
  await axe('initialize');
  await press('Αρχικοποίηση');
  await toast('Αρχικοποίηση: ολοκληρώθηκε.').waitFor();
});

await step('Ανάθεση εργασίας, then Επιβεβαίωση', async () => {
  const d = await start(INCOMING, 'UiTaskAssignment', 'Ανάθεση εργασίας');
  await pick('Users', 'Μαρία', 'Μαρία Παπαδοπούλου');
  await press('Ανάθεση εργασίας');
  await toast('Ανάθεση εργασίας: ολοκληρώθηκε.').waitFor();
  await openDoc(d.Id, INCOMING);
  await action('Επιβεβαίωση Αναθέσεων Εργασίας');
  await press('Επιβεβαίωση');
  await toast('Επιβεβαίωση Αναθέσεων Εργασίας: ολοκληρώθηκε.').waitFor();
});

await step('Προώθηση στο Κεντρικό Πρωτόκολλο: comment from the settings, warning the second time', async () => {
  const d = await start(INCOMING, 'UiForwardMainProtocol', 'Προώθηση στο Κεντρικό');
  expect((await dlg().getByLabel('Σχόλιο').inputValue()) === 'Για τις δικές σας ενέργειες.', 'default comment');
  await press('Προώθηση');
  await toast('Προώθηση στο Κεντρικό Πρωτόκολλο: ολοκληρώθηκε.').waitFor();
  await openDoc(d.Id, INCOMING);
  await action('Προώθηση στο Κεντρικό');
  await dlg().getByText('Η ενέργεια έχει ήδη εκτελεστεί.').waitFor();
  await page.keyboard.press('Escape');
});

await step('Αντιστροφή τύπου needs the issuing group', async () => {
  await start(INCOMING, 'UiInvertDocument', 'Αντιστροφή τύπου εγγράφου');
  await press('Αντιστροφή τύπου εγγράφου');
  await dlg().getByText('Επιλέξτε υπηρεσιακή μονάδα.').waitFor();
  await pick('CreatedForGroup', 'Προσωπ', 'Τμήμα Προσωπικού');
  await axe('invert');
  await press('Αντιστροφή τύπου εγγράφου');
  await toast('Αντιστροφή τύπου εγγράφου: ολοκληρώθηκε.').waitFor();
});

let out;
await step('Δημοσίευση σε ΚΗΜΔΗΣ: ΑΔΑΜ and date only when published, not in the future', async () => {
  out = await start(OUTGOING, 'UiKimdisPublish', 'Δημοσίευση σε ΚΗΜΔΗΣ');
  await press('Αποθήκευση');
  await dlg().locator('.field-err').nth(1).waitFor(); // ΑΔΑΜ and date
  await dlg().getByLabel('Κατάσταση δημοσίευσης').selectOption({ label: 'Υποχρέωση Δημοσίευσης' });
  expect((await dlg().locator('.req').count()) === 0, 'nothing required without publication');
  await dlg().getByLabel('Κατάσταση δημοσίευσης').selectOption({ label: 'Δημοσιεύτηκε' });
  await dlg().locator('[data-field="Code"] input').fill('26AWRD018245371');
  const date = dlg().locator('[data-field="Date"] input');
  await date.fill('31/12/2099');
  await date.press('Tab');
  await press('Αποθήκευση');
  await dlg().getByText('Η ημερομηνία δεν μπορεί να είναι μελλοντική.').waitFor();
  await page.screenshot({ path: `${OUT}/m2-kimdis.png` });
  await axe('kimdis with error');
  await date.fill('02/03/2026');
  await date.press('Tab');
  await press('Αποθήκευση');
  await toast('Δημοσίευση σε ΚΗΜΔΗΣ: ολοκληρώθηκε.').waitFor();
});

await step('Στοιχεία ΔΙΑΥΓΕΙΑ and Εθνικό Τυπογραφείο keep what was saved', async () => {
  for (const [name, value] of [['Στοιχεία ΔΙΑΥΓΕΙΑ', 'ΨΘ4Κ46ΜΤΛ6-Α1Β'], ['Δημοσίευση σε Εθνικό Τυπογραφείο', 'Β 4652/2025']]) {
    await openDoc(out.Id, OUTGOING);
    await action(name);
    await dlg().locator('[data-field="Code"] input').fill(value);
    await press('Αποθήκευση');
    await toast(`${name}: ολοκληρώθηκε.`).waitFor();
    await openDoc(out.Id, OUTGOING);
    await action(name);
    expect((await dlg().locator('[data-field="Code"] input').inputValue()) === value, `${name} kept`);
    await axe(name);
    await page.keyboard.press('Escape');
    await dlg().waitFor({ state: 'hidden' });
  }
});

await step('Προώθηση προς διεκπεραίωση and Ειδοποίηση Ακριβούς Αντιγράφου', async () => {
  await start(OUTGOING, 'UiForwardForProcessing', 'Προώθηση προς διεκπεραίωση');
  await press('Προώθηση');
  await toast('Προώθηση προς διεκπεραίωση: ολοκληρώθηκε.').waitFor();
  await start(OUTGOING, 'UiSignatureVerifiersNotification', 'Ειδοποίηση Ακριβούς Αντιγράφου');
  await press('Αποστολή ειδοποίησης');
  await toast('Ειδοποίηση Ακριβούς Αντιγράφου: ολοκληρώθηκε.').waitFor();
});

await step('politis.gov.gr: a new case with a searched procedure, then forwarding it', async () => {
  const d = await start(INCOMING, 'UiPolitisUpdate', 'Ενημέρωση politis.gov.gr');
  await press('Ενημέρωση');
  await dlg().getByText('Η διαδικασία είναι υποχρεωτική.').waitFor();
  await dlg().getByText('Το ταυτοποιητικό είναι υποχρεωτικό.').waitFor();
  await axe('politis with errors');
  await dlg().getByLabel('Διαδικασία').fill('παιδοτ');
  await dlg().getByRole('button', { name: /παιδότοπου/ }).click();
  await page.waitForFunction(() => /^\d\d\/\d\d\/\d{4}$/.test(document.querySelector('[data-field="EstimatedCompletion"] input').value)); // the procedure proposes a date
  await dlg().getByRole('radio', { name: 'Νομικό Πρόσωπο' }).check();
  await dlg().locator('[data-field="SubjectIdKind"]').waitFor({ state: 'detached' }); // of a natural person
  await dlg().getByLabel('ΑΦΜ Νομικού Προσώπου').fill('123456789');
  await press('Ενημέρωση');
  await dlg().getByText('Το ΑΦΜ δεν είναι έγκυρο.').waitFor();
  await dlg().getByLabel('ΑΦΜ Νομικού Προσώπου').fill('090000045');
  await page.screenshot({ path: `${OUT}/m4-politis-new.png` });
  await press('Δοκιμάστε ξανά');
  await toast('ουρά επεξεργασίας').waitFor();
  await openDoc(d.Id, INCOMING);
  await action('Ενημέρωση politis.gov.gr');
  await dlg().getByText('Υπάρχουσα υπόθεση').waitFor();
  await dlg().getByRole('radio', { name: /Διεκπεραιώθηκε/ }).check();
  await dlg().getByText('τερματικό διαδικαστικό στάδιο').waitFor();
  await axe('politis final stage');
  await dlg().getByRole('radio', { name: 'Προωθήθηκε' }).check();
  await dlg().getByLabel('Υπηρεσία (Οργανόγραμμα)').selectOption({ index: 1 });
  await dlg().getByRole('radio', { name: 'Εξωτερικός Φορέας' }).check();
  await dlg().locator('[data-field="InternalGroup"]').waitFor({ state: 'detached' });
  await press('Ενημέρωση');
  await dlg().locator('.field-err').nth(3).waitFor(); // the four target fields are required
  for (const [k, v] of [['PhoreaId', '100099999'], ['UnitName', 'Δήμος'], ['UnitPhone', '2100000000'], ['UnitEmail', 'info@example.gr']]) await dlg().locator(`[data-field="${k}"] input`).fill(v);
  await page.screenshot({ path: `${OUT}/m5-politis-forward.png` });
  await axe('politis forward');
  await press('Ενημέρωση');
  await toast('ουρά επεξεργασίας').first().waitFor();
  await history('Προωθήθηκε');
});

await step('site of the organisation, Κοινωφελείς, Χαρακτηρισμός', async () => {
  await start(OUTGOING, 'UiSitePublish', 'Δημοσίευση στην ιστοσελίδα');
  await dlg().getByLabel('Νησί').selectOption({ label: 'Χίος' });
  await axe('site publish');
  await press('Δημοσίευση');
  await toast('ιστοσελίδα του φορέα: ολοκληρώθηκε.').waitFor();
  for (const [folder, code, name, button] of [
    [OUTGOING, 'UiSendForSitePublish', 'Αποστολή για δημοσίευση', 'Αποστολή'],
    [OUTGOING, 'UiPublishToPublicBenefit', 'Δημοσίευση στις Κοινωφελείς', 'Δημοσίευση'],
    [INCOMING, 'UiSendForOrgDefinition', 'Αποστολή για Χαρακτηρισμό', 'Αποστολή'],
  ]) {
    await start(folder, code, name);
    await press(button);
    await toast('ολοκληρώθηκε.').first().waitFor();
    await dlg().waitFor({ state: 'hidden' });
  }
});

await step('phone: the opinion form fits', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(OUTGOING, 'UiKimdisPublish', 'Δημοσίευση σε ΚΗΜΔΗΣ');
  expect(await dlg().evaluate((d) => d.scrollWidth <= d.clientWidth), 'no sideways scroll');
  await page.screenshot({ path: `${OUT}/m3-phone.png` });
  await axe('phone kimdis');
});

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
