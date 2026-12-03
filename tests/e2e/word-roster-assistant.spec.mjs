import { expect, test } from "./fixtures/test.mjs";

import { installОформляторApiMock } from "./fixtures/docomator-api.mjs";
import { installVisualLayoutApiMock } from "./fixtures/visual-layout-api.mjs";
import { ОформляторPage } from "./pages/docomator-page.mjs";

const DOCX = {
  name: "Темы студентов.docx",
  mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  buffer: Buffer.from("controlled-student-roster-docx")
};

test("повторяемую строку Word можно сохранить, повторно открыть и изменить", async ({
  page
}) => {
  const scenario = await installОформляторApiMock(page, {
    studentRosterTemplate: true
  });
  await installVisualLayoutApiMock(page);
  const app = new ОформляторPage(page);
  await app.open();
  await app.openView("templates");

  await page.locator("#documentIntakeFile").setInputFiles(DOCX);
  await expect(page.locator("#documentIntakeStatusTitle")).toHaveText(
    "Структура прошла проверку"
  );
  await page.locator("#documentQuarantineButton").click();

  await expect(page.locator(".structure-table-row")).toHaveCount(2);
  await expect(
    page.locator(".structure-table-row").nth(1).locator(".structure-table-cell-stack")
  ).toHaveCount(4);

  const sampleCell = page.locator(".structure-element").filter({
    hasText: "Таблица 1, строка 2, ячейка 1"
  });
  await sampleCell.click();
  await expect(page.locator(".placement-guidance-card")).toContainText(
    "Выбрана пустая ячейка таблицы"
  );
  await expect(page.locator("#rowEditorEntry")).toContainText(
    "Строка таблицы"
  );
  await page.locator("#rowEditorEntry > summary").click();
  await page.locator("#rowEditorOpen").click();

  const panel = page.locator("#rowEditorPanel");
  await expect(panel).toBeVisible();
  await expect(page.locator("#documentFieldForm")).toBeHidden();
  await expect(page.locator(".structure-report")).toHaveClass(
    /is-row-editor-open/u
  );
  await expect(page.locator(".structure-element-list")).toBeHidden();
  await expect(panel.locator(".roster-assistant-heading")).toContainText(
    "4 ячейки"
  );
  expect(
    await panel.evaluate((element) => {
      const panelBounds = element.getBoundingClientRect();
      return [...element.querySelectorAll("[data-row-editor-column]")].every(
        (card) => {
          const bounds = card.getBoundingClientRect();
          return (
            bounds.left >= panelBounds.left - 1 &&
            bounds.right <= panelBounds.right + 1
          );
        }
      );
    })
  ).toBe(true);
  await expect(panel.locator("[data-row-editor-column]")).toHaveCount(4);
  await expect(
    panel.locator("[data-row-editor-column]").nth(0).locator("[data-row-editor-mode]")
  ).toHaveValue("system:position");
  await expect(
    panel.locator("[data-row-editor-column]").nth(1).locator("[data-row-editor-mode]")
  ).toHaveValue("system:name");
  const nameCard = panel.locator("[data-row-editor-column]").nth(1);
  await nameCard.locator("[data-row-name-source]").selectOption("given-family");
  await nameCard.locator("[data-person-name-case]").selectOption("dative");
  await nameCard.locator(".structure-name-exceptions > summary").click();
  await nameCard.locator("[data-person-name-gender]").selectOption("female");

  await panel.locator("#rowEditorSave").click();
  await expect(panel).toContainText("Строка сохранена");
  expect(scenario.fieldRequests).toHaveLength(4);
  await expect(page.locator("#studioFieldCount")).toHaveText("4");
  await expect(page.locator("#documentTemplateSave")).toBeEnabled();
  expect(scenario.fieldRequests[0]).toMatchObject({
    key: "subject.position",
    repeatRow: true
  });
  expect(scenario.primary.drafts[0].repeatBinding).toMatchObject({
    kind: "docx.repeat-row",
    source: "audience.members",
    tableIndex: 0,
    rowIndex: 1
  });

  await panel.locator("#rowEditorContinueEditing").click();
  await expect(panel.locator("#rowEditorSave")).toBeEnabled();
  await expect(nameCard.locator("[data-row-name-source]")).toHaveValue("given-family");
  await expect(nameCard.locator("[data-person-name-case]")).toHaveValue("dative");
  await expect(nameCard.locator("[data-person-name-gender]")).toHaveValue("female");
  await nameCard
    .locator("[data-row-name-presentation]")
    .selectOption("family-initials");
  const supervisorCard = panel.locator("[data-row-editor-column]").nth(3);
  await supervisorCard.locator("[data-row-editor-mode]").selectOption("skip", { force: true });
  await panel.locator("#rowEditorSave").click();

  await expect(panel).toContainText("Строка сохранена");
  expect(scenario.fieldUpdateRequests).toHaveLength(3);
  expect(scenario.fieldDeleteRequests).toHaveLength(1);
  expect(
    scenario.fieldUpdateRequests.find((request) => request.personName)
  ).toMatchObject({
    personName: {
      sourceOrder: "given-family",
      pattern: "{Фамилия} {И}.{О}.",
      grammaticalCase: "dative", gender: "female", familyNameRule: "auto"
    }
  });
  expect(scenario.primary.drafts[0].fields).toHaveLength(3);
  expect(scenario.primary.drafts[0].repeatBinding).not.toBeNull();
  const nameField = scenario.primary.drafts[0].fields.find((field) => field.formatter?.kind === "person-name.ru");
  await panel.locator("#rowEditorContinueTrial").click();
  await expect(page.locator("#templateMultiTrialForm")).toBeVisible();
  await page.locator("#templateMultiTrialFillExamples").click();
  await expect(page.locator(`#templateMultiTrialFields [data-field-id="${nameField.id}"]`)).toHaveValue("Анна Иванова");
  await page.locator('[data-template-wizard-go="2"]').click();
  await page.locator("#documentTemplateSave").click();
  await expect(page.locator("#configuredTemplateSaveStatus")).toContainText("Шаблон сохранён");
  expect(scenario.multiTrialBodies.at(-1).values.find((item) => item.fieldId === nameField.id).value).toBe("Анна Иванова");
});
