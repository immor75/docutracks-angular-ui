// Smoke test for «Ο φάκελός μου»: the file explorer with mouse, keyboard, drag and drop, phone, axe.
// Runs against the mock (npm run mock + ng serve on :4300).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.env.BASE ?? 'http://localhost:4300';
const OUT = process.env.OUT ?? '.';
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
let page = await ctx.newPage();
const errors = [];
const watch = (p) => {
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('pageerror', (e) => errors.push(String(e)));
  p.setDefaultTimeout(5000);
};
watch(page);

let failed = 0;
let skip = false; // the steps go on from each other's state: after a failure the rest would only time out
const step = async (name, fn) => {
  if (skip) return console.log(`skip ${name}`);
  const t = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t} ms)`); }
  catch (e) { failed++; skip = true; console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`); await page.screenshot({ path: `${OUT}/fail-${failed}.png` }); }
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
const picked = (n) => page.waitForFunction((k) => document.querySelectorAll('app-explorer-list .is-selected').length === k, n);
const count = async (n) => { await page.waitForFunction((k) => document.querySelectorAll('app-explorer-list [data-key]').length === k, n); };
const toast = (text) => page.locator('app-toasts .toast', { hasText: text }).first().waitFor();
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

await fetch(`${BASE}/__mock/reset/?data=1`);

await step('login, then the section from the rail', async () => {
  await page.goto(BASE + '/');
  await page.waitForURL(/\/login/);
  await page.fill('input[name=username]', 'admin');
  await page.fill('input[name=password]', 'admin');
  await page.click('button[type=submit]');
  await page.waitForSelector('app-dashboard h1', { timeout: 15000 });
  errors.length = 0; // the 401 of the signed-out check before login is expected
  await page.getByRole('link', { name: 'Ο φάκελός μου', exact: true }).click();
  await title('Ο φάκελός μου');
  await count(5);
});
await shot('p1-root');
await axe('root');

await step('double click opens a folder, the tree follows, back and forward', async () => {
  await row('Έργα 2026').dblclick();
  await title('Έργα 2026');
  await count(2);
  await row('Ανάπλαση πλατείας').dblclick();
  await title('Ανάπλαση πλατείας');
  await count(10); // 3 folders, 7 documents
  expect((await node('Ανάπλαση πλατείας').getAttribute('aria-selected')) === 'true', 'tree selection');
  expect((await page.locator('app-explorer-list [data-key]').first().innerText()).includes('Αλληλογραφία'), 'folders first');
  await page.getByRole('button', { name: 'Πίσω' }).click();
  await title('Έργα 2026');
  await page.getByRole('button', { name: 'Εμπρός' }).click();
  await title('Ανάπλαση πλατείας');
  expect(await page.getByRole('button', { name: 'Εμπρός' }).isDisabled(), 'nothing ahead');
});

await step('details of a document', async () => {
  await page.locator('app-explorer-list [data-key^="d:"]').first().click();
  await page.locator('app-entry-details dt', { hasText: 'Κατάσταση' }).waitFor();
});
await shot('p2-folder');
await axe('folder with details');

await step('icons view', async () => {
  await page.getByRole('button', { name: 'Εικονίδια' }).click();
  await page.locator('app-explorer-list.icons').waitFor();
});
await shot('p3-icons');
await axe('icons');
await page.getByRole('button', { name: 'Λεπτομέρειες', exact: true }).click();

await step('new folder, named in place', async () => {
  await page.getByRole('button', { name: 'Νέος φάκελος' }).click();
  await page.waitForSelector('app-name-edit input');
  expect((await page.inputValue('app-name-edit input')) === 'Νέος φάκελος', 'suggested name');
  await page.keyboard.type('Μελέτες');
  await page.keyboard.press('Enter');
  await page.locator('app-name-edit [role=alert]').waitFor(); // the name is taken
  await shot('p4-name-taken');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Φωτογραφίες');
  await page.keyboard.press('Enter');
  await row('Φωτογραφίες').waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Φωτογραφίες'));
});

await step('F2 renames, the letters find, Enter opens, Backspace goes up', async () => {
  await page.keyboard.press('F2');
  await page.waitForSelector('app-name-edit input');
  await page.keyboard.type('Φωτογραφίες έργου');
  await page.keyboard.press('Enter');
  await row('Φωτογραφίες έργου').waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('έργου'));
  // Playwright only inserts Greek text; the list listens to keys.
  await page.evaluate(() => [...'μελ'].forEach((key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))));
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Μελέτες'));
  await page.keyboard.press('Enter');
  await title('Μελέτες');
  await page.locator('app-explorer-list [data-key^="x:"]').waitFor(); // the attached file
  await page.locator('app-explorer-list [data-key]').first().click();
  await page.keyboard.press('Backspace');
  await title('Ανάπλαση πλατείας');
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Μελέτες'));
});

await step('cut and paste with the keyboard, then undo', async () => {
  const docs = page.locator('app-explorer-list [data-key^="d:"]');
  await docs.nth(0).click();
  await docs.nth(2).click({ modifiers: ['Shift'] });
  await picked(3);
  await page.keyboard.press('Control+KeyX');
  await page.waitForFunction(() => document.querySelectorAll('app-explorer-list .is-cut').length === 3);
  await row('Φωτογραφίες έργου').dblclick();
  await title('Φωτογραφίες έργου');
  await page.locator('app-explorer-list > .empty').waitFor();
  await shot('p5-empty');
  await page.locator('app-explorer-list .grid').focus();
  await page.keyboard.press('Control+KeyV');
  await count(3);
  await toast('Μετακινήθηκαν 3 στοιχεία');
  await page.getByRole('button', { name: 'Αναίρεση' }).click();
  await count(0);
  await toast('Έγινε αναίρεση');
  await page.getByRole('button', { name: 'Πίσω' }).click();
  await count(11);
});

await step('drag documents to the tree; Ctrl copies', async () => {
  const doc = page.locator('app-explorer-list [data-key^="d:"]').first();
  await doc.dragTo(node('Διάφορα'));
  await toast('Μετακινήθηκε 1 στοιχείο στο «Διάφορα»');
  await count(10);
  const box = await page.locator('app-explorer-list [data-key^="d:"]').first().boundingBox();
  const to = await node('Διάφορα').boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.move(box.x + 200, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 10, { steps: 8 });
  await page.locator('#ex-tree .is-drop').waitFor();
  await shot('p6-drag');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await toast('Αντιγράφηκε 1 στοιχείο');
  await count(10);
});

await step('a folder dragged into another; not into itself', async () => {
  await row('Φωτογραφίες έργου').dragTo(row('Αλληλογραφία'));
  await toast('Μετακινήθηκε 1 στοιχείο στο «Αλληλογραφία»');
  await count(9);
  await node('Ανάπλαση πλατείας').dragTo(row('Μελέτες'));
  await page.waitForTimeout(400);
  await count(9);
});

await step('right click: menu with keyboard, «Μετακίνηση σε…»', async () => {
  await page.locator('app-explorer-list [data-key^="d:"]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Μετακίνηση σε…' }).waitFor();
  await shot('p7-menu');
  await axe('menu');
  await page.keyboard.press('Escape');
  await page.locator('app-explorer-menu .menu').waitFor({ state: 'hidden' });
  await page.locator('app-explorer-list [data-key^="d:"]').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Μετακίνηση σε…' }).click();
  await page.locator('app-folder-chooser [role=treeitem]', { hasText: 'Κεντρικοί φάκελοι' }).waitFor();
  await page.locator('app-folder-chooser [role=treeitem]', { hasText: 'Προς μελέτη' }).click();
  await shot('p8-move-to');
  await axe('move to');
  await page.getByRole('button', { name: 'Μετακίνηση εδώ' }).click();
  await toast('στο «Προς μελέτη»');
  await count(8);
});

await step('Ctrl+A and a rectangle select', async () => {
  await page.locator('app-explorer-list [data-key]').first().click();
  await page.keyboard.press('Control+KeyA');
  await picked(8);
  const list = await page.locator('app-explorer-list .grid').boundingBox();
  const last = await page.locator('app-explorer-list [data-key]').last().boundingBox();
  await page.mouse.move(list.x + 300, last.y + last.height + 60);
  await page.mouse.down();
  await page.mouse.move(list.x + 200, last.y - 20, { steps: 6 });
  await page.mouse.up();
  await picked(2);
});

await step('add documents', async () => {
  await node('Διάφορα').click();
  await title('Διάφορα');
  await count(2);
  await page.getByRole('button', { name: 'Προσθήκη εγγράφων' }).click();
  await page.locator('app-add-documents-dialog li label').nth(1).waitFor();
  await page.locator('app-add-documents-dialog input[type=search]').fill('τεστ 44');
  await page.locator('app-add-documents-dialog li', { hasText: 'τεστ 44' }).locator('input').check();
  await shot('p9-add');
  await axe('add documents');
  await page.getByRole('button', { name: 'Προσθήκη: 1 έγγραφο' }).click();
  await row('τεστ 44').waitFor();
});

await step('remove from the folder does not ask; deleting a folder does', async () => {
  await row('τεστ 44').click();
  await page.keyboard.press('Delete');
  await toast('Αφαιρέθηκε 1 στοιχείο');
  await count(2);
  await node('Διάφορα').click();
  await page.keyboard.press('Delete');
  await page.locator('dialog[open]', { hasText: 'Τα έγγραφα δεν διαγράφονται' }).waitFor();
  await shot('p10-delete');
  await axe('delete');
  await page.locator('dialog[open]').getByRole('button', { name: 'Διαγραφή' }).click();
  await title('Ο φάκελός μου');
  await count(4);
});

await step('sharing', async () => {
  await row('Προς μελέτη').click();
  await page.getByRole('button', { name: 'Κοινή χρήση' }).click();
  await page.locator('app-share-dialog input[type=search]').fill('Ελένη');
  await page.locator('app-share-dialog li', { hasText: 'Ελένη Δημητρίου' }).locator('input').first().check();
  await shot('p11-share');
  await axe('share');
  await page.locator('app-share-dialog').getByRole('button', { name: 'Αποθήκευση' }).click();
  await toast('Η κοινή χρήση αποθηκεύτηκε');
  await row('Προς μελέτη').locator('.badge-shared').waitFor();
});

await step('read-only folders do not change', async () => {
  await node('Κοινόχρηστοι με εμένα').locator('.twisty').click();
  await node('Οδηγίες').click();
  await title('Οδηγίες');
  await count(2);
  expect(await page.getByRole('button', { name: 'Νέος φάκελος' }).isDisabled(), 'no new folder');
  await page.locator('app-explorer-list [data-key]').first().click();
  await picked(1);
  expect(await page.getByRole('button', { name: 'Αποκοπή' }).isDisabled(), 'no cut');
  expect(await page.getByRole('button', { name: 'Αντιγραφή' }).isEnabled(), 'copy');
});

await step('search in all folders', async () => {
  await page.keyboard.press('/');
  await page.keyboard.type('μελ');
  await row('Προς μελέτη').waitFor();
  await page.waitForURL(/q=/);
  expect(await page.locator('app-explorer-list .place').first().innerText(), 'place of a result');
  await shot('p12-search');
  await row('Προς μελέτη').dblclick();
  await title('Προς μελέτη');
  expect(!new URL(page.url()).searchParams.get('q'), 'search closed');
});

await step('a document opens and Back returns to the folder', async () => {
  await page.locator('app-explorer-list [data-key^="d:"]').first().dblclick();
  await page.waitForURL(/\/documents\/\d+/);
  await page.waitForSelector('app-document-detail');
  await page.goBack();
  await title('Προς μελέτη');
});

await step('a wrong folder says so', async () => {
  await page.goto(BASE + '/personal?f=999999');
  await page.locator('app-file-explorer .note', { hasText: 'δεν υπάρχει πια' }).waitFor();
});
console.log('console errors (desktop):', errors.length ? errors : 'none');

// Phone
skip = false;
await fetch(`${BASE}/__mock/reset/?data=1`);
errors.length = 0;
const state = await page.evaluate(() => JSON.stringify(sessionStorage));
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'el-GR', storageState: await ctx.storageState() });
await phone.addInitScript((s) => { for (const [k, v] of Object.entries(JSON.parse(s))) sessionStorage.setItem(k, v); }, state);
page = await phone.newPage();
watch(page);
await step('phone: tap opens, tree as drawer, «⋯» menu', async () => {
  await page.goto(BASE + '/personal');
  await count(5);
  await shot('m1-root');
  const views = await page.getByRole('button', { name: 'Εικονίδια' }).boundingBox();
  expect(views.x + views.width <= 390, 'the commands fit');
  await axe('phone');
  await row('Έργα 2026').tap();
  await title('Έργα 2026');
  await page.getByRole('button', { name: 'Φάκελοι', exact: true }).tap();
  await node('Προσωπικό').waitFor();
  await shot('m2-tree');
  await node('Προσωπικό').tap();
  await title('Προσωπικό');
  await page.getByRole('button', { name: /^Ενέργειες: / }).first().tap();
  await page.getByRole('menuitem', { name: 'Μετονομασία' }).waitFor();
  await shot('m3-menu');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
});
console.log('console errors (phone):', errors.length ? errors : 'none');

await browser.close();
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
