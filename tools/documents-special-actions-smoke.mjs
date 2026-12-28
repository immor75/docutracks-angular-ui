// Smoke test for the actions whose forms hold more than fields, against the mock: external recipients
// by e-mail, internal files on a return, signers, repetition, approval, departments, ΚΗΜΔΗΣ, cases and
// personal folders, inversion to incoming, and a USB token with a stand-in for the browser extension. With axe.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.env.BASE ?? 'http://localhost:4300';
const OUT = process.env.OUT ?? '.';
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

let failed = 0;
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`); await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` }); }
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
    await bar.getByRole('menuitem', { name }).first().click();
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

const sign = () => page.locator('app-sign-dialog dialog');
const press = (name) => dlg().getByRole('button', { name, exact: true }).click();
const field = (key) => dlg().locator(`[data-field="${key}"]`);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const DRAFTS = '3.0.Global', INCOMING = '1.11.GroupOwned', OUTGOING = '2.17.GroupOwned';
const PDF = { name: 'παρατηρήσεις.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 smoke') };
/** Opens the action on the first document of a folder that allows it. */
const start = async (folder, code, name) => {
  const d = await firstWith(folder, code);
  await openDoc(d.Id, folder);
  await action(name);
  return d;
};
/** As `start`, for the dialog of signing. */
const startSigning = async (code, name) => {
  const d = await firstWith(DRAFTS, code);
  await openDoc(d.Id, DRAFTS);
  const bar = detail().locator('app-document-actions');
  await bar.locator('a, button').first().waitFor();
  const inline = bar.getByRole('link', { name, exact: true });
  if (await inline.count()) await inline.first().click();
  else {
    await bar.getByRole('button', { name: 'Περισσότερα' }).click();
    await bar.getByRole('menuitem', { name, exact: true }).first().click();
  }
  await sign().locator('form[aria-busy=false]').waitFor();
  await page.waitForTimeout(200);
};
const history = async (text) => {
  await detail().getByRole('tab', { name: /Ιστορικό/ }).click();
  await detail().locator('.timeline li').filter({ hasText: text }).first().waitFor();
};
const listed = async (folder) => {
  const r = await api('/services/v2/documents/search', { GroupId: 2, FolderKey: folder, Period: { Range: 6 }, Sort: { Column: 'IssueDate', Direction: 'desc' }, PageNumber: 1, PageSize: 50 });
  return r.Payload.Data.map((x) => x.Id);
};

await step('login', async () => {
  await page.goto(BASE + '/login?returnUrl=' + encodeURIComponent('/documents?f=1.11.GroupOwned'));
  await page.fill('input[name=username]', 'admin');
  await page.fill('input[name=password]', 'admin');
  await page.click('button[type=submit]');
  await page.waitForSelector('app-document-table a.row-link');
  errors.length = 0;
});

let mailId;
await step('Αποστολή με e-mail: recipients, files, message', async () => {
  for (const id of await listed(OUTGOING)) {
    const f = await api(`/services/v2/documents/action-data/UiSend?GroupId=2&DocumentIds=${id}`);
    if (f.Payload.Fields.some((x) => x.Kind === 'mailRecipients')) { mailId = id; break; }
  }
  expect(mailId, 'an outgoing document with external recipients');
  await openDoc(mailId, OUTGOING);
  await action('Αποστολή');
  const box = field('MailRecipients');
  await box.getByText('Δεν έχει e-mail').waitFor();
  await box.getByLabel('E-mail για Δήμος Λαμιέων').selectOption('protokollo@lamia.example.gr');
  await box.getByText('Αρχεία: όλα').first().click();
  await box.getByLabel('Παράρτημα.pdf').first().uncheck();
  await box.getByText('Αρχεία: 1 από 2').waitFor();
  await box.getByLabel(/Αποστολή ξανά/).check();
  await box.getByRole('searchbox').fill('ΑΒΓ');
  await box.getByRole('button', { name: /ΑΒΓ.*contact@abg/ }).click();
  await box.getByRole('button', { name: 'Αφαίρεση Παπαδοπούλου Άννα' }).click();
  await field('RelatedFiles').getByLabel(/Αίτηση χορήγησης/).check();
  await field('RelatedFiles').getByText('Το μήνυμα ίσως δεν παραδοθεί').waitFor();
  await field('RelatedFiles').getByLabel(/Σχέδια κτιρίου/).uncheck();
  expect(await field('RelatedFiles').getByLabel(/Εσωτερικό σημείωμα/).isDisabled(), 'no access');
  await shot('s1-mail-end');
  await box.scrollIntoViewIfNeeded();
  await shot('s1-mail');
  await axe('mail');
  await field('Encrypt').getByRole('checkbox').check();
  await press('Αποστολή');
  await dlg().getByText('Συμπληρώστε τον κωδικό κρυπτογράφησης.').waitFor();
  await field('EncryptionPassword').getByRole('textbox').fill('μυστικό');
  await press('Αποστολή');
  await toast('Αποστολή: ολοκληρώθηκε.').waitFor();
  await history(/protokollo@lamia\.example\.gr, 1 αρχεία.*ΑΒΓ.*Στερεάς Ελλάδας.*ξανά/);
  await history(/Αρχεία σχετικών: 1/);
});

await step('Αποστολή με e-mail: nobody chosen is refused', async () => {
  await openDoc(mailId, OUTGOING);
  await action('Αποστολή');
  const remove = field('MailRecipients').getByRole('button', { name: /^Αφαίρεση/ });
  await remove.click(); // one is left pending: the others have it already
  await remove.waitFor({ state: 'detached' });
  await press('Αποστολή');
  await dlg().getByText('Παρακαλώ επιλέξτε τουλάχιστον έναν αποδέκτη.').waitFor();
  await page.keyboard.press('Escape');
});

await step('Επιστροφή σχεδίου with internal files', async () => {
  await start(DRAFTS, 'UiReturn', 'Επιστροφή');
  await field('InternalFiles').locator('input[type=file]').setInputFiles(PDF);
  await field('InternalFiles').getByText(PDF.name).first().waitFor();
  await page.waitForTimeout(200);
  await shot('s2-return');
  await axe('return');
  await press('Επιστροφή');
  await toast('Επιστροφή σχεδίου: ολοκληρώθηκε.').waitFor();
  await history(PDF.name);
});

await step('Επεξεργασία Υπογραφών: fixed signers stay, the chain follows', async () => {
  const acts = await api('/services/v2/documents/actions', { GroupId: 2, DocumentIds: await listed(DRAFTS), Open: true });
  const hit = acts.Payload.Documents.find((d) => d.DocumentId % 2 === 0 && d.Actions.some((a) => a.Code === 'UiEditSignatures' && a.Enabled));
  await openDoc(hit.DocumentId, DRAFTS);
  await action('Επεξεργασία Υπογραφών');
  await field('ExtraCosigners').locator('.picked .chip').first().waitFor();
  expect(!(await field('ExtraCosigners').locator('.picked button').count()), 'a given signature cannot go');
  expect(!(await field('CoAuthors').getByRole('searchbox').count()), 'authors are fixed');
  const last = field('Chain').locator('li').filter({ hasText: 'Τελική υπογραφή' });
  await last.waitFor();
  await field('FinalSigners').locator('.picked button').first().click();
  await field('Chain').getByText('Επιλέξτε τελικό υπογράφοντα').waitFor();
  await press('Αποθήκευση');
  await dlg().getByText('Δεν έχει επιλεγεί τελικός υπογράφων.').waitFor();
  await field('FinalSigners').getByRole('searchbox').fill('Τμήμα');
  await field('FinalSigners').locator('.rows input:enabled').last().check();
  await last.waitFor();
  await shot('s3-signatures-end');
  await field('FinalSigners').scrollIntoViewIfNeeded();
  await shot('s3-signatures');
  await axe('signatures');
  await press('Αποθήκευση');
  await toast('Επεξεργασία Υπογραφών: ολοκληρώθηκε.').waitFor();
});

await step('Ορθή Επανάληψη opens a new draft from the document', async () => {
  const d = await firstWith(OUTGOING, 'UiRepetition');
  await openDoc(d.Id, OUTGOING);
  const bar = detail().locator('app-document-actions');
  await bar.getByRole('button', { name: 'Περισσότερα' }).click();
  await bar.getByRole('menuitem', { name: 'Ορθή Επανάληψη' }).click();
  await page.waitForURL((u) => u.pathname === '/documents/new' && u.searchParams.get('mode') === 'repetition');
  await shot('s4-repetition-types');
  await page.getByRole('button', { name: 'Επόμενο' }).click();
  await page.getByText(/Ορθή Επανάληψη του «/).first().waitFor();
  await shot('s4-repetition');
  await axe('repetition');
});

await step('Έγκριση without a digital signature', async () => {
  await startSigning('UiApprove', 'Έγκριση');
  await sign().getByRole('heading', { name: 'Έγκριση' }).waitFor();
  await sign().getByLabel('Έγκριση χωρίς ψηφιακή υπογραφή').check();
  await sign().getByLabel('Σχόλιο').fill('Σύμφωνοι');
  await shot('s5-approve');
  await axe('approve');
  await sign().getByRole('button', { name: 'Έγκριση', exact: true }).click();
  await toast('Έγκριση: ολοκληρώθηκε.').waitFor();
  await history('Σύμφωνοι');
});

/** Stands in for the «Docutracks Signer» extension, with the events of its content-script.js. */
const addon = (answers) =>
  page.evaluate((how) => {
    /* eslint-disable no-undef */
    document.body.insertAdjacentHTML('beforeend', "<div id='addonProperties' style='height:0'><div id='addonPropertiesVersion' value='4.0.1'></div></div>");
    window.asked = [];
    window.addEventListener('signFileHash', (e) => {
      window.asked.push(e.detail);
      setTimeout(() => {
        const hash = how.shift() === 'cancel' ? 'CANCEL' : 'S'.repeat(80);
        const name = hash === 'CANCEL' ? 'signFileHashCancel' : 'signFileHashResDone';
        document.documentElement.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { hash } }));
      }, 1200);
    });
  }, answers);

await step('USB token: extension missing, cancelled, then signed', async () => {
  await startSigning('UiSign', 'Υπογραφή');
  await sign().getByLabel('Υπογραφή με').selectOption({ label: 'Safenet (USB token)' });
  await sign().getByText(/χρειάζεται το πρόσθετο/).waitFor();
  await shot('s6-usb-missing');
  await axe('usb missing');
  await addon(['cancel', 'ok']);
  await sign().getByRole('button', { name: 'Έλεγχος ξανά' }).click();
  await sign().getByText('Συνδέστε το token').waitFor();
  const go = sign().locator('button[type=submit]');
  await go.click();
  await sign().getByText('Συνεχίστε στο παράθυρο του token').waitFor();
  await sign().getByText('Η υπογραφή ακυρώθηκε στο παράθυρο του token.').waitFor();
  await shot('s6-usb-cancelled');
  await go.click();
  await toast('Υπογραφή: ολοκληρώθηκε.').waitFor();
  const asked = await page.evaluate(() => window.asked); // eslint-disable-line no-undef
  expect(asked.length === 2 && asked.every((a) => a.hash.length > 5 && !a.actionName), `asked ${JSON.stringify(asked)}`);
  await history('Ψηφιακή υπογραφή');
});

await step('Χρέωση σε Τμήματα: one user from each', async () => {
  await start(INCOMING, 'UiAssignToDifferentDepartments', 'Χρέωση σε Τμήματα');
  await press('Χρέωση');
  await dlg().getByText('Επιλέξτε χρήστη.').waitFor();
  const all = field('Assignees');
  await all.getByRole('button', { name: 'Ανάπτυξη Τμήμα Μισθοδοσίας' }).click();
  await all.getByRole('checkbox', { name: 'Νίκος Καραγιάννης' }).waitFor();
  const boxes = all.locator('.rows input[type=checkbox]');
  await boxes.first().check();
  await boxes.last().check();
  await all.locator('.picked .chip').nth(1).waitFor();
  await shot('s7-departments');
  await axe('departments');
  await press('Χρέωση');
  await toast('Χρέωση σε Τμήματα: ολοκληρώθηκε.').waitFor();
});

await step('ΚΗΜΔΗΣ (API): preview, send, then nothing to send', async () => {
  await openDoc(mailId, OUTGOING);
  await action('Δημοσίευση σε ΚΗΜΔΗΣ (API)');
  await field('Preview').getByRole('cell', { name: '30197630-1' }).waitFor();
  await shot('s8-kimdis');
  await field('Preview').getByText('Το μήνυμα προς το ΚΗΜΔΗΣ').click();
  await axe('kimdis');
  await press('Αποστολή στο ΚΗΜΔΗΣ');
  await toast('ολοκληρώθηκε.').first().waitFor();
  await action('Δημοσίευση σε ΚΗΜΔΗΣ (API)');
  await dlg().getByText(/ήδη σταλεί/).waitFor();
  expect(!(await dlg().locator('button[type=submit]').count()), 'nothing to send');
  await axe('kimdis refused');
  await dlg().locator('footer').getByRole('button', { name: 'Κλείσιμο' }).click();
});

await step('Δημιουργία Υπόθεσης: options follow the type and the service', async () => {
  await start(INCOMING, 'ProtocolApp_FoldersModule_UiCreateFolder', 'Δημιουργία Υπόθεσης');
  const [type, kind, owner, user] = ['FolderType', 'DocumentKind', 'Owner', 'Assignee'].map((k) => field(k).getByRole('combobox'));
  await kind.locator('option', { hasText: 'Αίτηση' }).waitFor({ state: 'attached' });
  await kind.selectOption({ label: 'Αίτηση' });
  expect(await user.isDisabled(), 'no users without a service');
  await type.selectOption({ label: 'Προμήθεια' });
  await kind.locator('option', { hasText: 'Διακήρυξη' }).waitFor({ state: 'attached' });
  expect((await kind.inputValue()) === '0', 'the old kind is dropped');
  await user.locator('option', { hasText: 'Νίκος' }).waitFor({ state: 'attached' }); // of the only service, chosen by itself
  await type.selectOption({ label: 'Γενική υπόθεση' });
  await owner.locator('option').nth(2).waitFor({ state: 'attached' });
  await owner.selectOption({ index: 1 });
  await user.locator('option').nth(1).waitFor({ state: 'attached' });
  await user.selectOption({ index: 1 });
  await shot('s9-case');
  await axe('case');
  await press('Δημιουργία');
  await toast('ολοκληρώθηκε.').first().waitFor();
  await history('Δημιουργία Υπόθεσης');
});

await step('Προσωπικός φάκελος: tree, search, refusal', async () => {
  await start(INCOMING, 'ProtocolApp_PersonalFoldersModule_UiAddDocumentToPersonalFolder', 'Προσθήκη σε Πρ. Φάκελο');
  await press('Προσθήκη');
  await dlg().getByText('Επιλέξτε τουλάχιστον έναν φάκελο.').waitFor();
  await pick('Folders', 'διαγων', /Διαγωνισμοί/);
  await press('Προσθήκη');
  await dlg().getByText(/Πιθανόν δεν έχετε δικαίωμα/).waitFor();
  await dlg().getByRole('button', { name: 'Αφαίρεση Διαγωνισμοί' }).click();
  await field('Folders').getByRole('checkbox', { name: /Εκκρεμότητες/ }).check();
  await shot('s10-personal');
  await axe('personal');
  await dlg().locator('button[type=submit]').click();
  await toast('Προσθήκη σε Προσωπικό Φάκελο: ολοκληρώθηκε.').waitFor();
});

await step('Μετατροπή εξερχομένου σε εισερχόμενο needs a sender', async () => {
  await start(OUTGOING, 'UiInvertDocument', 'Αντιστροφή τύπου εγγράφου');
  await press('Αντιστροφή τύπου εγγράφου');
  await dlg().getByText('Επιλέξτε αποστολέα.').waitFor();
  await field('Sender').getByRole('searchbox').fill('Περιφ');
  await field('Sender').getByRole('button', { name: /Περιφέρεια Στερεάς/ }).click();
  await shot('s11-invert');
  await axe('invert');
  await press('Αντιστροφή τύπου εγγράφου');
  await toast('Αντιστροφή τύπου εγγράφου: ολοκληρώθηκε.').waitFor();
});

await step('phone: the widest form fits', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/documents?f=${OUTGOING}&pr=6`);
  const id = (await listed(OUTGOING)).find((x) => x % 3 === 0 && x !== mailId) ?? mailId;
  await openDoc(id, OUTGOING);
  await action('Αποστολή');
  expect(await dlg().evaluate((d) => d.scrollWidth <= d.clientWidth), 'no sideways scroll');
  await shot('s12-phone');
  await axe('phone mail');
  await page.keyboard.press('Escape');
});

console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
