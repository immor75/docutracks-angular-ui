// Smoke test of the ΡΑΕ licensing actions in the folder panel, against the mock API (stateful).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const BASE = process.env.BASE ?? 'http://localhost:4300';
const OUT = process.env.OUT ?? '.';
const axeSrc = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'el-GR', acceptDownloads: true });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
let failures = 0;

const step = async (name, fn) => {
  const t = Date.now();
  try {
    await fn();
    console.log(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: `${OUT}/fail-${name.replace(/\W+/g, '_')}.png` });
    // Do not let one failure cascade: close any dialog or menu left open.
    for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
  }
};
const dialog = () => page.locator('dialog[open]');
const toast = (re) => page.locator('app-toasts .toast', { hasText: re }).first().waitFor();
const axe = async (label) => {
  await page.addScriptTag({ content: axeSrc });
  const r = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return res.violations.map((v) => `${v.impact} ${v.id} (${v.nodes.length}): ${v.help} -> ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  });
  console.log(`axe ${label}: ${r.length ? '\n  ' + r.join('\n  ') : 'no violations'}`);
};
const menuItem = async (name) => {
  await page.locator('app-folder-detail app-action-menu button[popovertarget]').click();
  await page.getByRole('menuitem', { name, exact: typeof name === 'string' }).click();
};

const run = (path) => page.waitForRequest((r) => r.url().includes('/services/Licensing/' + path)).then((r) => r.postDataJSON());
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const status = (text) => page.waitForFunction((t) => document.querySelector('app-folder-detail')?.textContent?.includes(t), text);
/** Searches for a document in the open dialog and picks the first result. */
const pickDocument = async (label) => {
  await dialog().getByLabel(label).fill('/2026');
  await dialog().locator('[data-field="document"] app-lookup-picker button', { hasText: '/2026' }).first().click();
};
const openCase = async (id) => {
  const loaded = page.waitForResponse((r) => r.url().includes('/services/Licensing/Actions'));
  await page.locator(`a.row-link[href*="${id}"]`).click();
  await loaded;
  await page.locator('app-folder-detail app-action-menu button[popovertarget]').waitFor();
};

await fetch(`${BASE}/__mock/reset/?data=1`);
await page.goto(BASE + '/login?returnUrl=%2Ffolders');
await page.fill('input[name=username]', 'admin');
await page.fill('input[name=password]', 'admin');
await page.click('button[type=submit]');
await page.waitForSelector('app-type-nav a');
await page.getByRole('link', { name: 'Άδειες ΡΑΕ', exact: true }).click();
await page.waitForFunction(() => document.querySelector('app-pager')?.textContent?.includes('24'));

// Ids follow the generation order, so the id tells licences from exemptions (id % 4 === 3).
const ids = await page.locator('a.row-link').evaluateAll((l) => l.map((a) => Number(/folders\/.*?(\d+)(?:\?|$)/.exec(a.getAttribute('href'))[1])));
const licence = ids.find((id) => id % 4 !== 3);
const exemption = ids.find((id) => id % 4 === 3);

await step('a licence shows the licensing actions, without duplicates', async () => {
  await openCase(licence);
  await page.locator('app-folder-detail app-action-menu button[popovertarget]').click();
  await page.getByRole('menuitem', { name: 'Κατάτμηση' }).waitFor();
  const names = (await page.getByRole('menuitem').allTextContents()).map((t) => t.trim());
  expect(names.filter((n) => n.startsWith('Αποστολή για αξιολόγηση')).length === 0, 'an action of other services is shown');
  expect(new Set(names).size === names.length, 'duplicates: ' + names.join(', '));
  await page.screenshot({ path: `${OUT}/lic-01-menu.png` });
  await page.keyboard.press('Escape');
});

await step('new version: a decision with ΑΔΑ is required', async () => {
  await menuItem('Νέα έκδοση');
  await dialog().getByLabel(/νέα έκδοση/).waitFor();
  await dialog().getByRole('button', { name: 'Δημιουργία', exact: true }).click();
  await dialog().getByText('Επιλέξτε έγγραφο.').waitFor();
  await axe('new version, with an error');
  await dialog().getByLabel(/νέα έκδοση/).fill('120');
  await dialog().getByRole('button', { name: /1201\/2026/ }).waitFor();
  expect((await dialog().getByRole('button', { name: /1203\/2026/ }).count()) === 0, 'a document without ΑΔΑ is offered');
  await dialog().getByRole('button', { name: /1201\/2026/ }).click();
  await page.screenshot({ path: `${OUT}/lic-02-version.png` });
  const sent = run('NewVersion');
  await dialog().getByRole('button', { name: 'Δημιουργία', exact: true }).click();
  const b = await sent;
  expect(b.IdDocument === 9001 && b.IdLicense > 0 && b.UserId > 0 && b.GroupId > 0, JSON.stringify(b));
  await toast(/Νέα έκδοση: ολοκληρώθηκε/);
});

await step('partition: number of new cases; a refusal of the server stays in the dialog', async () => {
  await menuItem('Κατάτμηση');
  await pickDocument(/κατάτμηση/);
  await dialog().getByLabel('Αριθμός νέων υποθέσεων').selectOption('3');
  await dialog().locator('textarea').fill('#fail');
  await dialog().getByRole('button', { name: 'Κατάτμηση', exact: true }).click();
  await dialog().getByText(/απορρίφθηκε από τον server/).waitFor();
  await dialog().locator('textarea').fill('');
  const sent = run('Partition');
  await dialog().getByRole('button', { name: 'Επανάληψη', exact: true }).click();
  const b = await sent;
  expect(b.Partitions === 3 && b.DocumentId > 0, JSON.stringify(b));
  await toast(/Κατάτμηση: ολοκληρώθηκε/);
});

await step('union: other active licences', async () => {
  await menuItem('Συνένωση Αδειών');
  await pickDocument(/συνένωση/);
  const box = dialog().getByLabel('Άδειες που θα συνενωθούν');
  for (let i = 0; i < 2; i++) {
    await box.fill('ΑΔ-0');
    await dialog().locator('[data-field="licenses"] app-lookup-picker button', { hasText: 'ΑΔ-0' }).first().click();
    await page.waitForFunction((n) => document.querySelectorAll('dialog[open] [data-field="licenses"] .picked li').length === n, i + 1);
  }
  await page.screenshot({ path: `${OUT}/lic-03-union.png` });
  await axe('union');
  const sent = run('Union');
  await dialog().getByRole('button', { name: 'Συνένωση', exact: true }).click();
  const b = await sent;
  expect(new Set(b.LicenseIds).size === 2 && !b.LicenseIds.includes(b.IdLicense), JSON.stringify(b));
  await toast(/Συνένωση αδειών: ολοκληρώθηκε/);
});

await step('assign and send', async () => {
  await page.locator('app-folder-detail app-action-menu').getByRole('button', { name: 'Χρέωση' }).click();
  await dialog().locator('input[type=search]').fill('μαρια');
  await dialog().getByRole('checkbox', { name: /Μαρία Παπαδοπούλου/ }).first().check();
  let sent = run('License/Assign');
  await dialog().getByRole('button', { name: 'Χρέωση', exact: true }).click();
  expect((await sent).Asignees.includes(11), 'Μαρία is not among the handlers');
  await toast(/Χρέωση: ολοκληρώθηκε/);
  await page.locator('app-folder-detail app-action-menu').getByRole('button', { name: 'Αποστολή' }).click();
  await dialog().locator('input[type=search]').fill('τμημα');
  await dialog().getByLabel(/Τμήμα Προσωπικού/).check();
  await axe('send');
  sent = run('License/Send');
  await dialog().getByRole('button', { name: 'Αποστολή', exact: true }).click();
  expect((await sent).GroupToSendId > 0, 'no group');
  await toast(/Αποστολή: ολοκληρώθηκε/);
});

await step('pause with any document, then activate again', async () => {
  await menuItem('Παύση - Ανάκληση');
  await dialog().getByLabel('Παύση', { exact: true }).check();
  await dialog().getByLabel(/πραγματοποιηθεί η ενέργεια/).fill('1203');
  await dialog().getByRole('button', { name: /1203\/2026/ }).click();
  await page.screenshot({ path: `${OUT}/lic-04-pause.png` });
  await axe('pause');
  const sent = run('LicenseRevocted');
  await dialog().getByRole('button', { name: 'Συνέχεια', exact: true }).click();
  expect((await sent).Action === 'licensePaused', 'wrong action');
  await toast(/Ανάκληση - Παύση: ολοκληρώθηκε/);
  await status('Σε παύση');
  await menuItem('Ενεργοποίηση');
  await dialog().getByLabel(/ενεργοποιηθεί/).fill('1203');
  await dialog().getByRole('button', { name: /1203\/2026/ }).click();
  await dialog().getByRole('button', { name: 'Ενεργοποίηση', exact: true }).click();
  await toast(/Ενεργοποίηση: ολοκληρώθηκε/);
});

await step('exemption: archive and bring back', async () => {
  await openCase(exemption);
  const archive = async (name, path) => {
    const direct = page.locator('app-folder-detail app-action-menu > button', { hasText: name });
    await page.locator('app-folder-detail app-action-menu button[popovertarget]').waitFor();
    if (await direct.count()) await direct.first().click();
    else await menuItem(name);
    const sent = run(path);
    await dialog().locator('button[type=submit]').click();
    expect((await sent).IdExclusion > 0, 'no IdExclusion');
  };
  await archive('Αρχειοθέτηση', 'Exclusion/Archive');
  await toast(/Αρχειοθέτηση: ολοκληρώθηκε/);
  await status('Αρχειοθετήθηκε');
  await archive('Επαναφορά από Αρχειοθέτηση', 'Exclusion/UnArchive');
  await toast(/Επαναφορά από αρχειοθέτηση: ολοκληρώθηκε/);
});

await page.setViewportSize({ width: 390, height: 844 });
await step('phone', async () => {
  await menuItem('Νέα έκδοση');
  await dialog().getByLabel(/νέα έκδοση/).waitFor();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/lic-05-phone.png` });
  await page.keyboard.press('Escape');
});

console.log('console errors:', errors.length ? errors : 'none');
console.log(failures ? `${failures} FAILED` : 'ALL OK');
await browser.close();
