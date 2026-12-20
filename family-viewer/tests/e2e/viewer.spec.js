import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

const custom = `0 HEAD\n1 SOUR TEST\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @C@ INDI\n1 NAME דנה /ישראלי/\n1 SEX F\n1 BIRT\n2 DATE 5 JAN 1990\n2 PLAC באר שבע, ישראל\n1 FAMC @F1@\n1 NOTE סיפור משפחתי מיוחד\n0 @P@ INDI\n1 NAME אריה /ישראלי/\n1 SEX M\n1 BIRT\n2 DATE ABT 1960\n0 @M@ INDI\n1 NAME עליזה /ישראלי/\n1 SEX F\n0 @S@ INDI\n1 NAME דניאל /ישראלי/\n1 SEX M\n0 @F1@ FAM\n1 HUSB @P@\n1 WIFE @M@\n1 CHIL @C@\n1 CHIL @S@\n0 TRLR`;
async function openUpload(page, mobile) {
  await (mobile ? page.locator('.mobile-upload') : page.locator('.sidebar-upload')).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}
async function chooseFile(page, content = custom, name = 'משפחת-ישראלי.ged') {
  await page.getByLabel('בחירת קובץ GEDCOM', {exact:true}).setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(content)});
}
test.beforeEach(async ({page}) => {
  await page.goto('/');
  await page.evaluate(()=>document.fonts.ready);
});

test('default demo family includes a bundled portrait', async ({page}) => {
  const portrait = page.locator('.fx-focus-identity img');
  await expect(portrait).toHaveAttribute('src', /^data:image\/svg\+xml,/);
  await expect.poll(() => portrait.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => portrait.evaluate(image => image.getBoundingClientRect().width)).toBeGreaterThanOrEqual(90);
});

test('focused tree, collapsed relatives, navigation and history work', async ({page}) => {
  await expect(page.locator('.focus-card h2')).toHaveText('תמר לוין');
  await expect(page.locator('.parent-card')).toHaveCount(2);
  await expect(page.locator('.relative-trigger[aria-expanded="false"]')).toHaveCount(3);
  const children = page.locator('.relative-section').filter({has:page.locator('#relatives-children')});
  await children.locator('.relative-trigger').click();
  await expect(children.locator('.relative-person')).toHaveCount(3);
  await children.getByRole('button').filter({hasText:'נועה כהן'}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('נועה כהן');
  await expect(page.locator('.parent-card')).toHaveText([/איתי כהן/,/תמר לוין/]);
  await page.getByRole('button',{name:'חזרה לאדם הקודם',exact:true}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('תמר לוין');
  await page.getByRole('button',{name:'מעבר למבט המשפחתי של דוד לוין',exact:true}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('דוד לוין');
  await expect(page.locator('.parent-card')).toHaveText([/יוסף לוין/,/מרים לוין/]);
});

test('family connection path can be found and opened from the result', async ({page}) => {
  await page.getByRole('button',{name:'מציאת מסלול',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'הקשר בין שני אנשים'});
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#fx-path-start')).toHaveValue('תמר לוין');
  await dialog.locator('#fx-path-end').fill('נועה');
  await dialog.getByRole('button').filter({hasText:'נועה כהן'}).click();
  await expect(dialog.locator('.fx-path-result li')).toHaveCount(2);
  await expect(dialog.locator('.fx-path-summary')).toContainText('1');
  await expect(dialog.locator('.fx-path-summary')).toContainText('צעד');
  await expect(dialog.locator('.fx-path-result')).toContainText('אמא של נועה כהן');
  await dialog.locator('.fx-path-person').last().click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.focus-card h2')).toHaveText('נועה כהן');
});

test('search by name, keyboard selection and searchable directory work', async ({page}) => {
  const input = page.getByRole('combobox');
  await input.fill('רחל');
  await expect(page.getByRole('option')).toHaveCount(1);
  await input.press('ArrowDown'); await input.press('Enter');
  await expect(page.locator('.focus-card h2')).toHaveText('רחל לוין');
  await expect(page.locator('.parent-card')).toHaveText([/משה שפירא/,/לאה שפירא/]);
  await input.fill('2014'); await input.press('Enter');
  await expect(page.locator('.directory-person')).toHaveCount(1);
  await expect(page.locator('.directory-person')).toContainText('יואב כהן');
  await page.getByRole('button',{name:'ניקוי החיפוש',exact:true}).last().click();
  await expect(page.locator('.directory-person')).toHaveCount(24);
  await page.getByRole('button',{name:/^נשים/}).click();
  await expect(page.locator('.directory-person')).toHaveCount(13);
  await page.getByLabel('מיון אנשים').selectOption('birth');
  await expect(page.locator('.directory-person').first()).toContainText('רבקה לוין');
});

const sharedKey = 'baobab:shared:export:v1';
for (const standalone of [false, true]) {
  test(`saved tree deletion removes its ${standalone ? 'legacy standalone' : 'identified'} shared export`, async ({page}) => {
    if (standalone) {
      const html = await fs.readFile(new URL('../../../anafim.html', import.meta.url), 'utf8');
      await page.route('**/anafim/standalone-test.html', route => route.fulfill({contentType:'text/html',body:html}));
      await page.goto('/anafim/standalone-test.html');
    }
    const errors = []; page.on('pageerror',e=>errors.push(e.message));
    const requests = []; page.on('request',r=>{if(r.method() === 'POST')requests.push(r.url());});
    await expect(page.getByRole('dialog')).toBeVisible();
    await chooseFile(page);
    await page.getByRole('checkbox').check();
    await page.getByRole('button',{name:'פתיחת האילן שלי',exact:true}).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(page.locator('.focus-card h2')).toHaveText('דנה ישראלי');
    await expect(page.locator('.parent-card')).toHaveCount(2);
    await expect(page.locator('.details-card')).toContainText('5 בינואר 1990');
    await expect(page.locator('.details-card')).toContainText('סיפור משפחתי מיוחד');
    const shared = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), sharedKey);
    expect(shared).toMatchObject({source:'anafim', filename:'משפחת-ישראלי.ged', gedcom:expect.stringContaining('סיפור משפחתי מיוחד')});
    expect(shared.bundleId).toBe(await page.evaluate(() => localStorage.getItem('anafim-active-file-id-v1')));
    if (standalone) {
      delete shared.bundleId;
      await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)), [sharedKey, shared]);
    }
    await page.reload();
    await expect(page.locator('.focus-card h2')).toHaveText('דנה ישראלי');
    await page.locator('.demo-badge').click();
    await expect(page.locator('.file-main-card')).toContainText('משפחת-ישראלי.ged');
    await page.getByRole('button',{name:'מחיקת קובץ',exact:true}).click();
    await expect(page.locator('.demo-badge')).toContainText('מציגים משפחה לדוגמה');
    expect(await page.evaluate(key => localStorage.getItem(key), sharedKey)).toBeNull();
    await page.reload();
    await expect(page.locator('.demo-badge')).toContainText('מציגים משפחה לדוגמה');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('.upload-shared')).toHaveCount(0);
    expect(errors).toEqual([]); expect(requests).toEqual([]);
  });
}

test('linked GEDCOM photos and manually added portraits persist locally', async ({page},testInfo) => {
  await openUpload(page,testInfo.project.name === 'mobile');
  const withPhoto = custom.replace('1 FAMC @F1@','1 OBJE\n2 FILE portraits/dana.png\n2 FILE portraits/dana-second.png\n1 FAMC @F1@');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfoAAAAASUVORK5CYII=','base64');
  await page.getByLabel('בחירת קובץ GEDCOM',{exact:true}).setInputFiles([
    {name:'family.ged',mimeType:'text/plain',buffer:Buffer.from(withPhoto)},
    {name:'dana.png',mimeType:'image/png',buffer:png},
    {name:'dana-second.png',mimeType:'image/png',buffer:png},
  ]);
  await page.getByRole('button',{name:'בדיקת הקובץ והתמונות',exact:true}).click();
  await expect(page.locator('.upload-match-summary')).toContainText('שויכו תמונות ל־1 אנשים');
  await page.getByRole('button',{name:'פתיחת האילן שלי',exact:true}).click();
  await expect(page.locator('.fx-focus-identity img')).toBeVisible();
  await page.getByRole('button',{name:/^פתיחת גלריית התמונות/}).click();
  const gallery = page.locator('.fx-gallery-dialog');
  await expect(gallery).toContainText('1 מתוך 2');
  await gallery.getByRole('button',{name:'התמונה הבאה',exact:true}).click();
  await expect(gallery).toContainText('2 מתוך 2');

  await gallery.getByRole('button',{name:'הוספת תמונות',exact:true}).click();
  await page.locator('.fx-photo-input').setInputFiles([
    {name:'extra-one.png',mimeType:'image/png',buffer:png},
    {name:'extra-two.png',mimeType:'image/png',buffer:png},
  ]);
  await expect(gallery).toContainText('2 מתוך 4');
  await page.reload();
  await expect(page.locator('.fx-focus-identity img')).toBeVisible();
  await page.getByRole('button',{name:/^פתיחת גלריית התמונות/}).click();
  await expect(page.locator('.fx-gallery-dialog')).toContainText('1 מתוך 4');
  await page.locator('.fx-gallery-dialog').getByRole('button',{name:'התמונה הבאה',exact:true}).click();
  await page.locator('.fx-gallery-dialog').getByRole('button',{name:'הסרת התמונה הזו',exact:true}).click();
  await expect(page.locator('.fx-gallery-dialog')).toContainText('3');
  await page.reload();
  await page.getByRole('button',{name:/פתיחת גלריית התמונות \(3\)/}).click();
  await expect(page.locator('.fx-gallery-dialog')).toContainText('1 מתוך 3');
  await expect(page.locator('.fx-focus-identity img')).toHaveCount(0);
});

test('invalid file reports an error and retry preserves current data', async ({page},testInfo) => {
  await openUpload(page,testInfo.project.name === 'mobile');
  await chooseFile(page,'not a GEDCOM','bad.ged');
  await page.getByRole('button',{name:'פתיחת האילן שלי',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('לא נמצאו אנשים');
  await chooseFile(page,'%PDF-1.4','wrong.pdf');
  await expect(page.getByRole('alert')).toContainText('GEDCOM');
  await page.getByRole('button',{name:'סגירה',exact:true}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('תמר לוין');
  await openUpload(page,testInfo.project.name === 'mobile');
  await chooseFile(page,custom.replace('1 WIFE @M@\n',''));
  await page.getByRole('button',{name:'פתיחת האילן שלי',exact:true}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('דנה ישראלי');
  await expect(page.locator('.parent-card')).toHaveCount(1);
  expect(await page.evaluate(()=>localStorage.getItem('anafim-gedcom-v1'))).toBeNull();
});

test('Hebrew Windows-1255 file is decoded locally', async ({page},testInfo) => {
  await openUpload(page,testInfo.project.name === 'mobile');
  const head = Buffer.from('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR WINDOWS-1255\n0 @I1@ INDI\n1 NAME ');
  const name = Buffer.from([0xf0,0xf2,0xee,0xe9]); // נעמי
  const buffer = Buffer.concat([head,name,Buffer.from('\n1 SEX F\n0 TRLR')]);
  await page.getByLabel('בחירת קובץ GEDCOM',{exact:true}).setInputFiles({name:'hebrew.ged',mimeType:'text/plain',buffer});
  await page.getByRole('button',{name:'פתיחת האילן שלי',exact:true}).click();
  await expect(page.locator('.focus-card h2')).toHaveText('נעמי');
  await expect(page.locator('.no-parents')).toBeVisible();
});

test('GEDCOM download and print/PDF action work', async ({page}) => {
  await page.locator('.demo-badge').click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button',{name:'הורדת קובץ GEDCOM',exact:true}).click();
  const download = await downloadPromise;
  const contents = await fs.readFile(await download.path(),'utf8');
  expect(contents).toContain('0 HEAD'); expect(contents).toContain('1 CHAR UTF-8'); expect(contents).toContain('תמר /לוין/');
  if (await page.locator('.mobile-bottom-nav').isVisible()) await page.locator('.mobile-bottom-nav button').first().click();
  else await page.locator('.brand-button').click();
  await page.evaluate(()=>{window.print=()=>{window.__printCalled=true;};});
  await page.locator('.print-button').click();
  expect(await page.evaluate(()=>window.__printCalled)).toBe(true);
  await page.emulateMedia({media:'print'});
  await expect(page.locator('#relatives-children')).toBeVisible();
  await expect(page.locator('.sidebar')).toBeHidden();
});

test('portrait layouts have no horizontal overflow', async ({page}) => {
  for (const width of [320,360,390,430,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),`width ${width}`).toBe(true);
  }
});
