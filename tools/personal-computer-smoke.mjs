// Smoke test for «Ο υπολογιστής μου»: files of the computer in the explorer, registered as a new document or as an
// attachment. Runs against the mock (npm run mock + ng serve on :4300). The browser's folder window cannot be driven,
// so showDirectoryPicker gives a real directory handle from the page's private storage (OPFS).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.env.BASE ?? 'http://localhost:4300';
const OUT = process.env.OUT ?? '.';
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
await ctx.addInitScript(() => {
  window.showDirectoryPicker = async () => {
    const root = await navigator.storage.getDirectory();
    const top = await root.getDirectoryHandle('Εισερχόμενα email', { create: true });
    const put = async (dir, name, text) => {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    };
    await put(top, 'Αίτηση Παπαδόπουλου.pdf', '%PDF-1.4 αίτηση');
    await put(top, 'Παράρτημα Α.docx', 'παράρτημα');
    await put(top, 'Φωτογραφία.jpg', 'x'.repeat(30000));
    await put(top, 'desktop.ini', 'x');
    const sub = await top.getDirectoryHandle('Τιμολόγια', { create: true });
    await put(sub, 'Τιμολόγιο 118.pdf', '%PDF-1.4 τιμολόγιο');
    await put(sub, 'Εγκατάσταση.exe', 'MZ');
    return top;
  };
});
let page = await ctx.newPage();
const errors = [];
const requests = [];
const watch = (p) => {
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('request', (r) => requests.push(`${r.url()} ${r.postData()?.slice(0, 3000) ?? ''}`));
  p.setDefaultTimeout(5000);
};
watch(page);

let failed = 0;
let skip = false; // the steps go on from each other's state
const step = async (name, fn) => {
  if (skip) return console.log(`skip ${name}`);
  const t = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; skip = true; console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 6).join(' ')}`); await page.screenshot({ path: `${OUT}/fail-pc.png` }); }
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const axe = async (label) => {
  if (skip) return;
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return res.violations.map((v) => `${v.impact} ${v.id} (${v.nodes.length}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  });
  if (r.length) failed++;
  console.log(`axe ${label}: ${r.length ? '\n  ' + r.join('\n  ') : 'no violations'}`);
};
const row = (name) => page.locator('app-file-explorer .content [data-key]', { hasText: name });
const node = (name) => page.locator('#ex-tree [role=treeitem]', { hasText: name });
const title = (name) => page.locator('.path h1', { hasText: name }).waitFor();
const count = (n) => page.waitForFunction((k) => document.querySelectorAll('app-explorer-list [data-key]').length === k, n);
const toast = (text) => page.locator('app-toasts .toast', { hasText: text }).first().waitFor();
const dlg = page.locator('app-register-files-dialog dialog');
const button = (name) => page.locator('.commands').getByRole('button', { name });
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const folderSelect = () => dlg.locator('select').last();
/** Files dragged from the desktop onto an element. */
const dropFiles = (locator, names) =>
  locator.evaluate((el, list) => {
    const dt = new DataTransfer();
    for (const n of list) dt.items.add(new File(['%PDF-1.4 ' + n], n, { type: 'application/pdf' }));
    const fire = (type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    return { over: !fire('dragover'), drop: !fire('drop') };
  }, names);

await fetch(`${BASE}/__mock/reset/?data=1`);

await step('login, «Ο υπολογιστής μου» with nothing connected', async () => {
  await page.goto(BASE + '/');
  await page.waitForURL(/\/login/);
  await page.fill('input[name=username]', 'admin');
  await page.fill('input[name=password]', 'admin');
  await page.click('button[type=submit]');
  await page.waitForSelector('app-dashboard h1', { timeout: 15000 });
  errors.length = 0; // the 401 of the signed-out check before login is expected
  await page.goto(BASE + '/personal');
  await node('Ο υπολογιστής μου').click();
  await title('Ο υπολογιστής μου');
  await page.getByText('Τίποτα δεν ανεβαίνει πριν το επιλέξετε').waitFor();
});
await shot('c1-empty');
await axe('computer, empty');

await step('connect a folder: files and subfolders, without system files', async () => {
  requests.length = 0;
  await page.locator('.empty').getByRole('button', { name: 'Σύνδεση φακέλου' }).click();
  await title('Εισερχόμενα email');
  await count(4);
  expect(!(await row('desktop.ini').count()), 'desktop.ini shown');
  expect(/pc-\d+/.test(page.url()), page.url());
  await row('Τιμολόγια').dblclick();
  await title('Τιμολόγια');
  await count(2);
  expect(!requests.some((r) => decodeURIComponent(r).includes('Τιμολόγι') || decodeURIComponent(r).includes('Παπαδόπουλ')), 'a local name went to the server');
  await page.keyboard.press('Alt+ArrowUp');
  await title('Εισερχόμενα email');
});

await step('search looks in the subfolders, without the server', async () => {
  requests.length = 0;
  await page.locator('.search input').fill('τιμολογιο');
  await row('Τιμολόγιο 118.pdf').waitFor();
  await count(1);
  expect(!requests.some((r) => r.includes('personal-folders')), 'asked the server');
  await page.locator('.search input').fill('');
  await count(4);
});

await step('details, menu', async () => {
  await row('Αίτηση Παπαδόπουλου').click();
  await page.locator('app-entry-details').getByRole('button', { name: 'Προεπισκόπηση' }).waitFor();
  await row('Αίτηση Παπαδόπουλου').click({ button: 'right' });
  await page.locator('app-explorer-menu .item').first().waitFor();
  const items = await page.locator('app-explorer-menu .item .text').allTextContents();
  expect(items.includes('Καταχώριση στο ΣΗΔΕ') && !items.includes('Διαγραφή') && !items.includes('Αποκοπή'), items.join(', '));
  await page.keyboard.press('Escape');
});
await shot('c2-files');
await axe('computer, folder');

await step('two files → new document: types of the role, main file, folder', async () => {
  await row('Παράρτημα Α').click({ modifiers: ['Control'] });
  await button('Καταχώριση στο ΣΗΔΕ').click();
  await dlg.getByText('Ποιο είναι το κυρίως έγγραφο').waitFor();
  await dlg.locator('.type').first().waitFor();
  const types = await dlg.locator('.type b').allTextContents();
  expect(types.includes('Εισερχόμενο') && types.includes('Σχέδιο'), types.join(', '));
  await dlg.locator('.type', { hasText: 'Εισερχόμενο' }).click();
  const label = (await folderSelect().locator('option').allTextContents()).find((o) => o.includes('Προς μελέτη'));
  await folderSelect().selectOption({ label });
});
await shot('c3-new');
await axe('dialog, new document');

let folderUrl = '';
await step('the form has the files and the title; after it, back in the folder', async () => {
  await dlg.getByRole('button', { name: 'Συνέχεια στα στοιχεία' }).click();
  await page.waitForURL(/\/documents\/new\?t=1&files=1/);
  folderUrl = new URL(decodeURIComponent(page.url())).searchParams.get('back');
  await page.locator('[data-field=MainFile] .name', { hasText: 'Αίτηση Παπαδόπουλου.pdf' }).waitFor();
  await page.locator('[data-field=Attachments] .name', { hasText: 'Παράρτημα Α.docx' }).waitFor();
  expect((await page.locator('[data-field=Title] textarea, [data-field=Title] input[type=text]').first().inputValue()) === 'Αίτηση Παπαδόπουλου', 'title');
  await page.screenshot({ path: `${OUT}/c4-form.png` });
});

await step('register: filed in the folder', async () => {
  // The sender is the one other required field of the mock's incoming document (brief registration).
  await page.getByRole('button', { name: 'Σύντομη' }).click();
  await page.locator('#reg-Sender').fill('Παπαδόπουλος Νέος');
  await page.locator('[data-field=Sender]').getByRole('button', { name: /Νέα επαφή/ }).click();
  await page.locator('.head__save .btn--primary').click();
  await toast('Το έγγραφο καταχωρίστηκε');
  await title('Εισερχόμενα email');
  expect(folderUrl.startsWith('/personal'), folderUrl);
  await node('Προς μελέτη').click();
  await row('Αίτηση Παπαδόπουλου').waitFor();
  await count(6);
});

await step('drag a local file onto a folder of the tree → the dialog knows the folder', async () => {
  await node('Ο υπολογιστής μου').click();
  await row('Εισερχόμενα email').dblclick();
  await count(4);
  await row('Φωτογραφία').dragTo(node('Διάφορα'));
  await dlg.getByText('Φωτογραφία.jpg').waitFor();
  expect((await folderSelect().evaluate((s) => s.selectedOptions[0].textContent)).includes('Διάφορα'), 'folder not chosen');
});

await step('attach to an existing document', async () => {
  await dlg.getByRole('button', { name: 'Συνημμένο σε υπάρχον έγγραφο' }).click();
  await dlg.locator('app-document-picker input[type=search]').fill('Αίτηση Παπαδόπουλου');
  await dlg.locator('app-document-picker li', { hasText: 'Αίτηση Παπαδόπουλου' }).first().click();
  await page.waitForFunction(() => !document.querySelector('app-register-files-dialog .btn--primary[disabled]'));
});
await shot('c5-attach');
await axe('dialog, attachment');

await step('the attachment is added and the ones before it stay', async () => {
  await dlg.getByRole('button', { name: 'Προσθήκη συνημμένου' }).click();
  await toast('Προστέθηκε 1 συνημμένο');
  await node('Διάφορα').click();
  await row('Αίτηση Παπαδόπουλου').click();
  await page.locator('app-entry-details li', { hasText: 'Φωτογραφία.jpg' }).waitFor();
  await page.locator('app-entry-details li', { hasText: 'Παράρτημα Α.docx' }).waitFor();
});

await step('files from the desktop: into a folder, not elsewhere', async () => {
  const r = await dropFiles(page.locator('app-explorer-list .grid'), ['Σάρωση 1.pdf', 'Σάρωση 2.pdf']);
  expect(r.over && r.drop, JSON.stringify(r));
  await dlg.getByText('Σάρωση 2.pdf').waitFor();
  expect((await folderSelect().evaluate((s) => s.selectedOptions[0].textContent)).includes('Διάφορα'), 'folder not chosen');
  await dlg.getByRole('button', { name: 'Άκυρο' }).click();
  await dlg.waitFor({ state: 'hidden' });
  const no = await dropFiles(page.locator('.commands'), ['x.pdf']);
  expect(no.over && no.drop, 'the browser would open the file');
  expect(!(await dlg.isVisible()), 'dialog opened');
});

await step('upload button; a refused type says why on its line', async () => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('Ανέβασμα αρχείων').click()]);
  await chooser.setFiles([{ name: 'Εγκατάσταση.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') }]);
  await dlg.locator('.type').first().waitFor();
  await dlg.getByRole('button', { name: 'Συνέχεια στα στοιχεία' }).click();
  await dlg.getByText('Ο τύπος αρχείου δεν επιτρέπεται.').waitFor();
  await dlg.getByRole('button', { name: 'Άκυρο' }).click();
});

await step('after a reload the folder is remembered; disconnect', async () => {
  await node('Ο υπολογιστής μου').click();
  await page.reload();
  await row('Εισερχόμενα email').dblclick();
  await count(4);
  await page.reload();
  await title('Εισερχόμενα email');
  await count(4);
  await row('Τιμολόγια').dblclick();
  await count(2);
  await page.reload(); // a subfolder is not known any more: back to the list
  await title('Ο υπολογιστής μου');
  await row('Εισερχόμενα email').click();
  await button('Αποσύνδεση φακέλου').click();
  await count(0);
  await page.reload();
  await page.getByText('Τίποτα δεν ανεβαίνει πριν το επιλέξετε').waitFor();
});

await step('browser without the API: a folder for this visit; phone', async () => {
  page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'el-GR', storageState: await ctx.storageState() })).newPage();
  watch(page);
  await page.addInitScript(() => delete window.showDirectoryPicker);
  await page.goto(BASE + '/');
  await page.waitForURL(/\/login|\/$/);
  if (await page.locator('input[name=username]').isVisible().catch(() => false)) {
    await page.fill('input[name=username]', 'admin');
    await page.fill('input[name=password]', 'admin');
    await page.click('button[type=submit]');
  }
  await page.waitForSelector('app-dashboard h1', { timeout: 15000 });
  await page.goto(BASE + '/personal?f=pc');
  await page.getByText('Με Chrome ή Edge τον θυμάται').waitFor();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide <= 0, `scrolls sideways ${wide}px`);
});
await shot('c6-phone');
await axe('phone');

const bad = errors.filter((e) => !e.includes('401'));
console.log(`console errors: ${bad.length ? bad.join('\n') : 'none'}`);
await browser.close();
process.exit(failed || bad.length ? 1 : 0);
