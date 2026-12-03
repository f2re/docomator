import { expect, test } from "./fixtures/test.mjs";
import { installОформляторApiMock } from "./fixtures/docomator-api.mjs";
import { ОформляторPage } from "./pages/docomator-page.mjs";

function preview() {
  const rows = [{ "ФИО": "Иванов Иван", "Код": "001", "Возраст": "сорок два", "Телефон": "123", "Телефон #2": "456" }];
  return {
    fileName: "Люди.xlsx", fileFormat: "xlsx", sourceSha256: "a".repeat(64), previewToken: "b".repeat(64),
    headers: Object.keys(rows[0]), rows, sampleRows: rows, sourceRowNumbers: [17], sampleRowNumbers: [17], rowCount: 1, columnCount: 5, warnings: []
  };
}

async function openImport(page, source) {
  const app = new ОформляторPage(page);
  await app.open();
  await app.openView("employees");
  await page.locator("[data-bulk-import-open]:visible").first().click();
  if (source === "paste") {
    await page.locator('[data-bulk-import-source="paste"]').click();
    await page.locator("#bulkImportPaste").fill("ФИО\tКод\tВозраст\nИванов Иван\t001\tсорок два");
    await page.locator("#bulkImportPastePreview").click();
  } else {
    await page.locator("#bulkImportFile").setInputFiles({ name: "Люди.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("mock-workbook") });
  }
  await expect(page.locator("#bulkImportMappings")).toBeVisible();
}

async function expectNoHorizontalOverflow(page) {
  const layout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    width: document.documentElement.scrollWidth,
    outside: [...document.querySelectorAll("body *")].filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.right > window.innerWidth + 1 && !node.closest("table");
    }).slice(0, 16).map((node) => `${node.tagName}#${node.id}.${node.className}`)
  }));
  expect(layout.width, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewport + 1);
}

for (const source of ["file", "paste"]) {
  test(`${source}: исправление ячейки сохраняет источник, переживает ошибку и отменяется без загрузки файла`, async ({ page }) => {
    const sourcePreview = preview();
    await installОформляторApiMock(page, { importPreview: sourcePreview });
    const requests = [];
    let failCorrectionOnce = true;
    await page.route("**/data-import/plan", async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      const corrected = body.cellCorrections?.some((cell) => cell.rowNumber === 17 && cell.column === "Возраст" && cell.value === "42");
      if (corrected && failCorrectionOnce) {
        failCorrectionOnce = false;
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "unavailable", message: "Проверка временно недоступна. Настройки сохранены." } }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {
        rowCount: 1, createdCount: corrected ? 1 : 0, updatedCount: 0, unchangedCount: 0, skippedCount: 0, failedCount: corrected ? 0 : 1,
        errors: corrected ? [] : [{ rowNumber: 17, code: "invalid_integer", scope: "cell", blockingEffect: "row", column: "Возраст", rawValue: "сорок два", severity: "error", message: "Возраст должен быть целым числом.", suggestedAction: "Исправьте значение ячейки.", repair: { kind: "edit_cell", column: "Возраст" } }]
      } }) });
    });
    await openImport(page, source);
    const age = page.locator('[data-bulk-mapping-row][data-column="Возраст"]');
    await age.locator("[data-bulk-value-type]").selectOption("integer");
    await page.locator("#bulkImportPlanButton").click();
    const editor = page.getByRole("textbox", { name: "Строка 17, Возраст: новое значение" });
    await expect(editor).toHaveValue("сорок два");
    await editor.fill("42");
    await page.locator('[data-bulk-apply-cell="Возраст"]').click();
    await expect(page.locator("#bulkImportMessage")).toContainText("Настройки сохранены");
    await expect(age.locator("[data-bulk-value-type]")).toHaveValue("integer");
    await page.locator("#bulkImportPlanButton").click();
    await expect(page.locator("#bulkImportExecute")).toBeEnabled();
    await expect(page.locator("#bulkImportPlan")).toContainText("Исправлено ячеек: 1");
    const last = requests.at(-1);
    expect(last.rows).toEqual(sourcePreview.rows);
    expect(last.previewToken).toBe(sourcePreview.previewToken);
    expect(last.cellCorrections).toEqual([{ rowNumber: 17, column: "Возраст", value: "42" }]);
    await page.locator("[data-bulk-reset-corrections]").click();
    await expect(editor).toHaveValue("сорок два");
    expect(requests.at(-1).cellCorrections).toEqual([]);
    await expectNoHorizontalOverflow(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expectNoHorizontalOverflow(page);
  });
}

test("разные повторные колонки не сливаются, ФИО не выбирает второе option, сопоставления сохраняются", async ({ page }) => {
  await installОформляторApiMock(page, { importPreview: preview(), properties: [
    { key: "person.phone", label: "Телефон", valueType: "string", appliesTo: ["person"], aliases: [] },
    { key: "person.fio", label: "ФИО", valueType: "string", appliesTo: ["person"], aliases: [] }
  ] });
  await openImport(page, "paste");
  await expect(page.locator('[data-column="ФИО"] [data-bulk-mapping-mode]')).toHaveValue("skip");
  await expect(page.locator('[data-column="Телефон"] [data-bulk-mapping-mode]')).toHaveValue("existing:person.phone");
  await expect(page.locator('[data-column="Телефон #2"] [data-bulk-mapping-mode]')).toHaveValue("create");
  await expect(page.locator('[data-column="Код"] [data-bulk-value-type]')).toHaveValue("string");
  const age = page.locator('[data-bulk-mapping-row][data-column="Возраст"]');
  await age.locator("[data-bulk-property-label]").fill("Возраст по анкете");
  await age.locator("[data-bulk-value-type]").selectOption("integer");
  await page.locator("#bulkImportIdentityColumn").selectOption("Код");
  await page.locator("#bulkImportDisplayNameColumn").selectOption("Код");
  await expect(age.locator("[data-bulk-property-label]")).toHaveValue("Возраст по анкете");
  await expect(age.locator("[data-bulk-value-type]")).toHaveValue("integer");
});

test("частичный результат сохраняет сопоставления и позволяет исправить оставшуюся строку", async ({ page }) => {
  const sourcePreview = preview();
  sourcePreview.rows.push({ ...sourcePreview.rows[0], "ФИО": "Иванова Анна", "Код": "002", "Возраст": "35" });
  sourcePreview.rowCount = 2;
  sourcePreview.sourceRowNumbers = [17, 18];
  sourcePreview.sampleRowNumbers = [17, 18];
  await installОформляторApiMock(page, { importPreview: sourcePreview });
  const issue = { rowNumber: 17, code: "invalid_integer", scope: "cell", column: "Возраст", rawValue: "сорок два", message: "Возраст должен быть целым числом.", suggestedAction: "Исправьте значение ячейки." };
  let lastPlan;
  let executed = false;
  await page.route("**/data-import/plan", async (route) => {
    lastPlan = route.request().postDataJSON();
    const corrected = lastPlan.cellCorrections?.some((cell) => cell.column === "Возраст" && cell.value === "42");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {
      rowCount: 2, createdCount: corrected ? 1 : executed ? 0 : 1, updatedCount: 0, unchangedCount: executed ? 1 : 0,
      skippedCount: 0, failedCount: corrected ? 0 : 1, errors: corrected ? [] : [issue]
    } }) });
  });
  await page.route("**/data-import/execute", async (route) => {
    executed = true;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {
      state: "partial", rowCount: 2, createdCount: 1, updatedCount: 0, unchangedCount: 0, skippedCount: 0, failedCount: 1, errors: [issue]
    } }) });
  });
  await openImport(page, "paste");
  const age = page.locator('[data-bulk-mapping-row][data-column="Возраст"]');
  await age.locator("[data-bulk-value-type]").selectOption("integer");
  await page.locator("#bulkImportPlanButton").click();
  await page.locator("#bulkImportExecute").click();
  await expect(page.locator("#bulkImportPlan")).toContainText("Корректные строки сохранены");
  await expect(age.locator("[data-bulk-value-type]")).toHaveValue("integer");
  await page.getByRole("textbox", { name: "Строка 17, Возраст: новое значение" }).fill("42");
  await page.locator('[data-bulk-apply-cell="Возраст"]').click();
  await expect(page.locator("#bulkImportExecute")).toBeEnabled();
  await expect(page.locator("#bulkImportPlan")).toContainText("Исправлено ячеек: 1");
  expect(lastPlan.rows).toEqual(sourcePreview.rows);
  expect(lastPlan.previewToken).toBe(sourcePreview.previewToken);
  expect(lastPlan.cellCorrections).toEqual([{ rowNumber: 17, column: "Возраст", value: "42" }]);
});
