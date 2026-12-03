import { expect, test } from './fixtures/test.mjs';
import { installОформляторApiMock, E2E_SPACE_ID, E2E_SECOND_SPACE_ID } from './fixtures/docomator-api.mjs';
import { ОформляторPage } from './pages/docomator-page.mjs';

const properties = [
  { key: 'department', label: 'Отдел', valueType: 'string', appliesTo: ['person'], aliases: [] },
  { key: 'person.full_name', label: 'ФИО', valueType: 'string', appliesTo: ['person'], aliases: [] }
];

function preflight(ready = false) {
  return { activeReleaseId: 'active-release-e2e', targetMode: 'one_per_member', memberCount: 1,
    readyMemberCount: ready ? 1 : 0, missingMemberCount: ready ? 0 : 1,
    missingValueCount: ready ? 0 : 1, invalidValueCount: ready ? 0 : 2, canStart: ready,
    members: [{ entityId: 'employee-e2e-1', displayName: 'Белых Саша', position: 0, ready,
      missingRequired: ready ? [] : [{ key: 'department', label: 'Отдел' }],
      invalidValues: ready ? [] : ['dative', 'instrumental'].map((grammaticalCase) => ({
        key: 'person.full_name', label: 'ФИО', rawValue: 'Белых Саша', code: 'person_name_ambiguous',
        message: 'Уточните ФИО или настройки склонения.', details: { grammaticalCase }
      }))
    }] };
}

async function prepare(page) {
  const app = new ОформляторPage(page);
  await app.open(); await app.openView('generation');
  await page.locator('#generationSubmit').click();
  await expect(page.locator('[data-correction-row]')).toHaveCount(2);
}

test('повторяющееся поле исправляется один раз, частичный сбой сохраняет ввод и безопасный повтор', async ({ page }) => {
  await installОформляторApiMock(page, { employeeCount: 1, activeTemplate: true, properties });
  const saved = new Set(); const writes = []; let reads = 0; let failName = true;
  await page.route('**/document-jobs/preflight', (route) => {
    reads += 1;
    return route.fulfill({ json: { data: preflight(saved.size === 2) } });
  });
  await page.route('**/entities/*/properties/*', async (route) => {
    const key = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));
    writes.push({ key, value: route.request().postDataJSON().value });
    if (key === 'person.full_name' && failName) {
      failName = false;
      return route.fulfill({ status: 503, json: { error: { message: 'Значение временно не сохранено.' } } });
    }
    saved.add(key);
    return route.fulfill({ json: { data: { propertyKey: key } } });
  });
  await prepare(page);
  const department = page.locator('[data-correction-row][data-field-key="department"] [data-correction-value]');
  const name = page.locator('[data-correction-row][data-field-key="person.full_name"] [data-correction-value]');
  await expect(name).toHaveValue('Белых Саша');
  await department.fill('Учебный отдел'); await name.fill('Иванов Иван');
  const readsBeforeSave = reads;
  await page.locator('#generationCorrectionSave').click();
  await expect(page.locator('.generation-correction-description')).toContainText('Остальные введённые значения и ошибки сохранены в форме');
  await expect(department).toBeDisabled(); await expect(name).toBeEnabled();
  await expect(name).toHaveValue('Иванов Иван');
  await expect(page.locator('[data-field-key="person.full_name"] [data-correction-result]')).toContainText('Введённое значение сохранено в форме');
  expect(reads).toBe(readsBeforeSave);
  await page.locator('#generationCorrectionSave').click();
  await expect(page.locator('#generationStartPrepared')).toBeVisible();
  expect(writes).toEqual([
    { key: 'department', value: 'Учебный отдел' },
    { key: 'person.full_name', value: 'Иванов Иван' },
    { key: 'person.full_name', value: 'Иванов Иван' }
  ]);
});

test('смена пространства останавливает очередь исправлений прежнего документа', async ({ page }) => {
  await installОформляторApiMock(page, { employeeCount: 1, activeTemplate: true, properties, secondSpace: true });
  await page.route('**/document-jobs/preflight', (route) => route.fulfill({ json: { data: preflight() } }));
  let release; const held = new Promise((resolve) => { release = resolve; });
  const writes = [];
  await page.route('**/entities/*/properties/*', async (route) => {
    writes.push(new URL(route.request().url()).pathname);
    await held;
    await route.fulfill({ json: { data: {} } });
  });
  try {
    await prepare(page);
    await page.locator('[data-field-key="department"] [data-correction-value]').fill('Учебный отдел');
    await page.locator('[data-field-key="person.full_name"] [data-correction-value]').fill('Иванов Иван');
    await page.locator('#generationCorrectionSave').click();
    await expect.poll(() => writes.length).toBe(1);
    await page.locator('#currentSpaceChip').click();
    await page.locator(`[data-workspace-switcher-space="${E2E_SECOND_SPACE_ID}"]`).click();
    await expect(page.locator('#currentSpaceChipText')).toHaveText('Отдел эксплуатации');
    release();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(writes).toEqual([`/api/v1/spaces/${E2E_SPACE_ID}/entities/employee-e2e-1/properties/department`]);
    await expect(page.locator('[data-correction-row]')).toHaveCount(0);
  } finally { release(); }
});
