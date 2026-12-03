import { expect, test } from './fixtures/test.mjs';
import { installОформляторApiMock } from './fixtures/docomator-api.mjs';
import { installVisualLayoutApiMock } from './fixtures/visual-layout-api.mjs';
import { ОформляторPage } from './pages/docomator-page.mjs';

for (const source of [
  { choice: 'recipient', key: 'recipient', label: 'пользовательское поле' },
  { choice: '__system_display_name__', key: 'subject.display_name', label: 'ФИО сотрудника' }
]) test(`${source.label}: один источник в двух местах сохраняет отдельные падежи и примеры при обновлении формы`, async ({ page }) => {
  const scenario = await installОформляторApiMock(page, {
    properties: [{ key: 'recipient', label: 'Получатель', valueType: 'string', appliesTo: ['person'], aliases: [], validation: {} }]
  });
  await installVisualLayoutApiMock(page);
  const app = new ОформляторPage(page);
  await app.open(); await app.openView('templates');
  await page.locator('#documentIntakeFile').setInputFiles({ name: 'Повторяющиеся поля.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('controlled-repeated-source') });
  await page.locator('#documentQuarantineButton').click();
  for (const [index, grammaticalCase] of ['dative', 'instrumental'].entries()) {
    await page.locator('.structure-element:visible').nth(index).click();
    await page.locator('#documentFieldProperty').selectOption(source.choice, { force: true });
    await page.locator('.studio-output-options > summary').click();
    await page.locator('#documentFieldTextPresentation').selectOption('family-given');
    await page.locator('#documentFieldNameSourceOrder').selectOption('family-given');
    await page.locator('#documentFieldNameCase').selectOption(grammaticalCase);
    await page.locator('#documentFieldSave').click();
    await expect(page.locator('#studioFieldCount')).toHaveText(String(index + 1));
  }
  const fields = scenario.primary.drafts[0].fields;
  expect(fields.map((field) => field.key)).toEqual([source.key, source.key]);
  expect(new Set(fields.map((field) => field.elementId)).size).toBe(2);
  expect(fields.map((field) => field.formatter.grammaticalCase)).toEqual(['dative', 'instrumental']);
  await page.locator('[data-studio-fields]').click();
  await expect(page.locator('[data-studio-field]').nth(0)).toContainText('B2');
  await expect(page.locator('[data-studio-field]').nth(0)).toContainText('дательный');
  await expect(page.locator('[data-studio-field]').nth(1)).toContainText('C2');
  await expect(page.locator('[data-studio-field]').nth(1)).toContainText('творительный');
  await page.locator('#documentFieldsContinue').click();
  await expect(page.locator('#templateMultiTrialForm')).toBeVisible();
  const controls = page.locator('#templateMultiTrialFields [data-field-id]');
  await expect(controls).toHaveCount(2);
  await controls.nth(0).fill('Иванов Иван');
  await controls.nth(1).fill('Петров Пётр');
  await page.locator('#templateMultiTrialDraft').selectOption(scenario.primary.drafts[0].id, { force: true });
  await expect(controls.nth(0)).toHaveValue('Иванов Иван');
  await expect(controls.nth(1)).toHaveValue('Петров Пётр');
  await page.locator('#templateMultiTrialSubmit').click();
  await expect(page.locator('#templateMultiTrialResult')).toContainText('Шаблон прошёл общую проверку');
  expect(scenario.multiTrialBodies.at(-1).values).toEqual([
    { fieldId: fields[0].id, value: 'Иванов Иван' }, { fieldId: fields[1].id, value: 'Петров Пётр' }
  ]);
});
