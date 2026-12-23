import { test, expect } from '@playwright/test';

const key = 'baobab:shared:export:v1';
const raw = '0 HEAD\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Synthetic /Genealogy/\n0 TRLR';
const readShared = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

for (const remember of [false, true]) {
  test(`GEDCOM sharing honors local saving (${remember ? 'remembered' : 'session only'})`, async ({ page }) => {
    await page.addInitScript(({ key, raw, remember }) => {
      if (!sessionStorage.getItem('fixture-seeded')) {
        // Anafim must remove its unmarked exports without touching other apps' exports.
        localStorage.setItem(key, JSON.stringify({ version: 1, source: remember ? 'genea-net' : 'anafim', gedcom: raw }));
        sessionStorage.setItem('fixture-seeded', 'true');
      }
      window.open = url => { window.openedCompanion = url; };
    }, { key, raw, remember });
    await page.goto('/anafim/');
    const demoName = await page.locator('.focus-card h2').innerText();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('בחירת קובץ GEDCOM', { exact: true })
      .setInputFiles({ name: 'synthetic.ged', mimeType: 'text/plain', buffer: Buffer.from(raw) });
    if (!remember) await dialog.getByRole('checkbox', { name: /^שמירת הקובץ והתמונות/ }).uncheck();
    await dialog.getByRole('button', { name: 'פתיחת האילן שלי', exact: true }).click();
    await expect(page.locator('.focus-card h2')).toContainText('Synthetic Genealogy');
    expect((await readShared(page))?.source ?? null).toBe(remember ? 'genea-net' : null);

    const mobile = await page.locator('.mobile-bottom-nav').isVisible();
    await (mobile ? page.locator('.mobile-bottom-nav button').last()
      : page.locator('.main-nav').getByRole('button', { name: 'פרטי הקובץ' })).click();
    await page.locator('.file-tools-grid .file-tool-card').first().click();
    if (remember) {
      expect(await readShared(page)).toMatchObject({ source: 'anafim', gedcom: raw });
      expect(await page.evaluate(() => window.openedCompanion)).toContain('baobab=shared');
      await page.getByRole('button', { name: 'מחיקת קובץ', exact: true }).click();
      await expect.poll(() => readShared(page)).toBeNull();
    } else {
      expect(await readShared(page)).toBeNull();
      expect(await page.evaluate(() => window.openedCompanion)).toBeUndefined();
      await page.reload();
      await expect(page.locator('.focus-card h2')).toHaveText(demoName);
      expect(await readShared(page)).toBeNull();
    }
  });
}
