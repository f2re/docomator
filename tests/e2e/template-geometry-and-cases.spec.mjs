import { expect, test } from './fixtures/test.mjs';
import { installОформляторApiMock } from './fixtures/docomator-api.mjs';
import { ОформляторPage } from './pages/docomator-page.mjs';
import { buildTemplateVisualLayoutCss } from '../../apps/api/dist/template-visual-layout-css.js';

const sourceSha256 = 'a'.repeat(64);
const layout = {
  format: 'docx', sourceSha256, warnings: [], xlsx: null,
  docx: {
    page: { widthPt: 612, heightPt: 792, margins: { topPt: 36, rightPt: 54, bottomPt: 36, leftPt: 54 } },
    paragraphs: [{
      elementId: 'word/document.xml#paragraph:1', images: [],
      paragraphStyle: { alignment: 'right', marginLeftPt: 12, marginRightPt: 0, spaceBeforePt: 6, spaceAfterPt: 9, lineHeightMultiple: 1.5 },
      runs: [{ fontFamily: 'Liberation Serif', fontSizePt: 18, color: '#112233', bold: false, italic: false }]
    }], tables: []
  }
};

async function openStudio(page, options = {}) {
  const scenario = await installОформляторApiMock(page, { ...options, sourceSha256 });
  const documentLayout = options.visualLayout || layout;
  await page.route('**/template-drafts/*/visual-layout', (route) => route.fulfill({ json: { data: documentLayout } }));
  await page.route('**/template-drafts/*/visual-layout.css?*', (route) => route.fulfill({ contentType: 'text/css', body: buildTemplateVisualLayoutCss(documentLayout) }));
  const app = new ОформляторPage(page);
  await app.open(); await app.openView('templates');
  await page.locator('#documentIntakeFile').setInputFiles({ name: `Служебный документ.${documentLayout.format}`, mimeType: 'application/octet-stream', buffer: Buffer.from('controlled-source-geometry') });
  await page.locator('#documentQuarantineButton').click();
  if (documentLayout.format === 'docx') await expect(page.locator('[data-visual-style="docx-p-0-r-0"]')).toHaveCSS('font-size', '24px');
  else await expect(page.locator('.template-xlsx-grid')).toBeVisible();
  return scenario;
}

async function selectPlaceholder(page) {
  await page.locator('.template-visual-target').first().click();
  await page.locator('#documentFieldTextRange').evaluate((element) => {
    const start = element.value.indexOf('______');
    element.focus(); element.setSelectionRange(start, start + 6);
    element.dispatchEvent(new Event('select', { bubbles: true }));
  });
}

async function geometry(page) {
  return page.locator('.template-visual-page').evaluate((element) => {
    const paragraph = element.querySelector('.template-visual-target');
    const run = element.querySelector('.template-visual-run');
    const css = getComputedStyle(element);
    return {
      width: element.offsetWidth, visibleWidth: element.getBoundingClientRect().width,
      paddingLeft: css.paddingLeft, paddingTop: css.paddingTop,
      paragraphHeight: paragraph.offsetHeight, paragraphWidth: paragraph.offsetWidth,
      fontSize: getComputedStyle(run).fontSize, marginTop: getComputedStyle(paragraph).marginTop,
      textAlign: getComputedStyle(paragraph).textAlign, scale: element.dataset.studioZoomSurface
    };
  });
}

test('масштаб меняет изображение листа, сохраняя исходные размеры, отступы и оформление', async ({ page }) => {
  const violations = [];
  page.on('console', (message) => { if (/Content-Security-Policy|Refused to apply inline style/u.test(message.text())) violations.push(message.text()); });
  await openStudio(page);
  await page.locator('[data-studio-zoom]').selectOption('100');
  const original = await geometry(page);
  expect(original).toMatchObject({ width: 816, paddingLeft: '72px', paddingTop: '48px', fontSize: '24px', marginTop: '8px', textAlign: 'right' });
  for (const zoom of ['125', '150']) {
    await page.locator('[data-studio-zoom]').selectOption(zoom);
    const actual = await geometry(page);
    expect(actual.width).toBe(original.width);
    expect(actual.paragraphHeight).toBe(original.paragraphHeight);
    expect(Math.abs(actual.paragraphWidth - original.paragraphWidth)).toBeLessThanOrEqual(1);
    expect(actual.fontSize).toBe(original.fontSize);
    expect(actual.visibleWidth / original.visibleWidth).toBeCloseTo(Number(zoom) / 100, 2);
  }
  await page.locator('[data-studio-zoom]').selectOption('fit');
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => (await geometry(page)).visibleWidth).toBeLessThanOrEqual(await page.locator('.template-visual-canvas').evaluate((element) => element.clientWidth));
    const fitted = await geometry(page);
    expect(fitted.width).toBe(original.width);
    expect(fitted.paddingLeft).toBe(original.paddingLeft);
    expect(fitted.paragraphHeight).toBe(original.paragraphHeight);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    // The responsive toolbar must not inherit the generic header's column
    // direction: its width basis would otherwise add 12rem of empty height.
    expect(await page.locator('.studio-document-title').evaluate((element) => element.offsetHeight)).toBeLessThan(100);
    await page.screenshot({ path: test.info().outputPath(`document-fit-${width}.png`), fullPage: true });
    await page.screenshot({ path: test.info().outputPath(`document-viewport-${width}.png`) });
  }
  // Playwright full-page screenshots can leave empty style attributes behind.
  expect(await page.locator('[style]').evaluateAll((items) => items.map((item) => item.getAttribute('style').trim()).filter(Boolean))).toEqual([]);
  expect(violations).toEqual([]);
});

test('назначение поля не добавляет строку к исходному абзацу', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-zoom]').selectOption('100');
  await selectPlaceholder(page);
  const original = await geometry(page);
  await page.locator('#documentFieldSave').click();
  await expect(page.locator('#studioFieldCount')).toHaveText('1');
  const bound = await geometry(page);
  expect(bound.paragraphHeight).toBe(original.paragraphHeight);
  expect(bound.paragraphWidth).toBe(original.paragraphWidth);
  await expect(page.locator('.studio-binding-label')).toHaveCSS('position', 'absolute');
});

test('дательный падеж сохраняется при ошибке и редактировании назначения', async ({ page }) => {
  const scenario = await openStudio(page);
  await selectPlaceholder(page);
  await page.locator('.studio-output-options > summary').click();
  await page.locator('#documentFieldNameSourceOrder').selectOption('family-given');
  await page.locator('#documentFieldNameCase').selectOption('dative');
  await expect(page.locator('#documentFieldNamePreview')).toContainText('Иванову Ивану');
  let failed = false;
  await page.route('**/template-drafts/*/fields', async (route) => {
    if (!failed && route.request().method() === 'POST') {
      failed = true;
      return route.fulfill({ status: 503, json: { error: { message: 'Сервер временно занят' }, correlationId: 'case-retry' } });
    }
    return route.fallback();
  });
  await page.locator('#documentFieldSave').click();
  await expect(page.locator('#documentFieldMessage')).toContainText('case-retry');
  await expect(page.locator('#documentFieldNameCase')).toHaveValue('dative');
  await expect(page.locator('#documentFieldNameSourceOrder')).toHaveValue('family-given');
  await page.locator('#documentFieldSave').click();
  await expect(page.locator('#studioFieldCount')).toHaveText('1');
  expect(scenario.fieldRequests[0].personName).toMatchObject({ grammaticalCase: 'dative', gender: 'auto', familyNameRule: 'auto' });
  await page.locator('[data-studio-fields]').click();
  await page.locator('[data-studio-field]').first().click();
  await expect(page.locator('#studioEditNameCase')).toHaveValue('dative');
  await page.locator('#studioEditRequired').check();
  await page.locator('#studioEditForm button[type=submit]').click();
  await expect(page.locator('#studioEditStatus')).toContainText('Назначение сохранено');
  expect(scenario.primary.drafts[0].fields[0].formatter).toMatchObject({ version: 2, grammaticalCase: 'dative' });
  await page.locator('#studioEditNameCase').selectOption('instrumental');
  await expect(page.locator('#studioEditNamePreview')).toContainText('Ивановым Иваном');
  await page.locator('#studioEditForm button[type=submit]').click();
  await expect(page.locator('#studioEditStatus')).toContainText('Назначение сохранено');
  expect(scenario.primary.drafts[0].fields[0].formatter.grammaticalCase).toBe('instrumental');
  await page.locator('.template-visual-workspace').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('name-case-inspector.png') });
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await expect(page.locator('.template-visual-page')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('[data-visual-style="docx-p-0-r-0"]')).toHaveCSS('color', 'rgb(17, 34, 51)');
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { styleSheetId } = await cdp.send('CSS.createStyleSheet', { frameId: frameTree.frame.id });
  await cdp.send('CSS.setStyleSheetText', { styleSheetId, text: 'html { font-size: 200% !important; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.locator('#studioEditNameCase').scrollIntoViewIfNeeded();
  await expect(page.locator('#studioEditNameCase')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('name-case-200-dark.png') });
});

test('XLSX сохраняет пустую строку и колонку, масштаб и безопасный выбор ячейки', async ({ page }) => {
  const style = { font: { fontFamily: 'Liberation Sans', fontSizePt: 11, bold: false, italic: false }, borders: { top: {}, right: {}, bottom: {}, left: {} }, fillColor: null, horizontalAlign: 'left', verticalAlign: 'center', wrapText: false };
  const sheet = {
    path: 'xl/worksheets/sheet1.xml', name: 'Сотрудники', merges: [], images: [], header: null, footer: null,
    rows: [{ row: 1, heightPt: 5 }, { row: 2, heightPt: 30 }],
    columns: [1, 24, 8, 80].map((widthChars, index) => ({ column: index + 1, widthChars })),
    cells: ['ФИО сотрудника', '10', '20'].map((displayValue, index) => ({ row: 2, column: index + 2, displayValue, style, elementId: `xl/worksheets/sheet1.xml#cell:${['B', 'C', 'D'][index]}2` }))
  };
  const scenario = await openStudio(page, { visualLayout: { format: 'xlsx', sourceSha256, warnings: [], docx: null, xlsx: { sheets: [sheet] } } });
  await page.locator('[data-studio-zoom]').selectOption('100');
  const grid = page.locator('.template-xlsx-grid');
  await expect(grid.locator('tbody tr')).toHaveCount(2);
  await expect(grid.locator('thead th')).toHaveCount(5);
  await expect(grid.locator('tbody tr').first().locator('td')).toHaveCount(4);
  await expect(page.locator('[data-visual-style="xlsx-s-0-col-1"]')).toHaveCSS('width', '7px');
  await expect(page.locator('[data-visual-style="xlsx-s-0-col-2"]')).toHaveCSS('width', '168px');
  await expect(page.locator('[data-visual-style="xlsx-s-0-col-4"]')).toHaveCSS('width', '560px');
  await expect(page.locator('[data-visual-style="xlsx-s-0-r-2-c-2"]')).toHaveCSS('white-space', 'nowrap');
  const emptyRow = grid.locator('tbody tr').first();
  expect(await emptyRow.locator('td').first().evaluate((element) => element.getBoundingClientRect().width)).toBeCloseTo(7, 0);
  expect(await emptyRow.evaluate((element) => element.getBoundingClientRect().height)).toBeCloseTo(5 * 4 / 3, 0);
  const initial = await grid.evaluate((element) => ({ width: element.offsetWidth, height: element.offsetHeight }));
  await page.locator('[data-studio-zoom]').selectOption('150');
  const scaled = await grid.evaluate((element) => ({ width: element.offsetWidth, height: element.offsetHeight }));
  expect(Math.abs(scaled.width - initial.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(scaled.height - initial.height)).toBeLessThanOrEqual(2);
  await page.locator('[data-studio-zoom]').selectOption('fit');
  const target = page.locator('[data-structure-id="xl/worksheets/sheet1.xml#cell:B2"]');
  await target.focus(); await page.keyboard.press('Enter');
  await page.locator('#documentFieldSave').click();
  await expect(page.locator('#studioFieldCount')).toHaveText('1');
  expect(scenario.fieldRequests[0].elementId).toBe('xl/worksheets/sheet1.xml#cell:B2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});

test('сохранение ФИО с нейтральным названием использует исходный порядок и выбранный пол', async ({ page }) => {
  const scenario = await openStudio(page, { properties: [{ key: 'recipient', label: 'Получатель', valueType: 'string', sensitivity: 'personal', appliesTo: ['person'], aliases: [], validation: {} }] });
  await selectPlaceholder(page);
  await page.locator('#documentFieldProperty').selectOption('recipient', { force: true });
  await page.locator('.studio-output-options > summary').click();
  await page.locator('#documentFieldTextPresentation').selectOption('family-given');
  await page.locator('#documentFieldNameSourceOrder').selectOption('given-family');
  await page.locator('#documentFieldNameCase').selectOption('dative');
  await page.locator('#documentFieldNameOptions .structure-name-exceptions > summary').click();
  await page.locator('#documentFieldNameGender').selectOption('female');
  await expect(page.locator('#documentFieldNamePreview')).toContainText('Ивановой Анне');
  await page.locator('#documentFieldSave').click();
  await expect(page.locator('#studioFieldCount')).toHaveText('1');
  let trial = null;
  await page.route('**/template-drafts/*/trial', async (route) => {
    if (route.request().method() === 'POST') trial = route.request().postDataJSON();
    await route.fallback();
  });
  await page.locator('#documentTemplateSave').click();
  await expect(page.locator('#configuredTemplateSaveStatus')).toContainText('Шаблон сохранён');
  expect(trial).toMatchObject({ value: 'Анна Иванова' });
  const field = scenario.primary.drafts[0].fields[0];
  expect(field.formatter).toMatchObject({ version: 2, sourceOrder: 'given-family', grammaticalCase: 'dative', gender: 'female' });
});
