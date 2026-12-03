import { expect, test } from "./fixtures/test.mjs";

import { installОформляторApiMock } from "./fixtures/docomator-api.mjs";
import { ОформляторPage } from "./pages/docomator-page.mjs";

for (const readyMemberCount of [0, 1]) {
  test(`неоднозначное ФИО: исходное значение сохранено, готовых документов ${readyMemberCount}`, async ({ page }) => {
    const rawValue = "Белых Саша";
    const scenario = await installОформляторApiMock(page, {
      employeeCount: readyMemberCount + 1,
      activeTemplate: true,
      properties: [{ key: "person.full_name", label: "ФИО", valueType: "string", appliesTo: ["person"], aliases: [] }]
    });
    const originalValues = [{ entityId: "employee-e2e-1", propertyKey: "person.full_name", valueType: "string", value: rawValue }];
    scenario.primary.propertyValues.set("employee-e2e-1", structuredClone(originalValues));
    const valueWrites = [];
    const starts = [];
    page.on("request", (request) => {
      if (request.method() === "PUT" && request.url().includes("/properties/")) valueWrites.push(request.postDataJSON());
      if (request.method() === "POST" && request.url().endsWith("/document-jobs")) starts.push(request.postDataJSON());
    });
    await page.route("**/document-jobs/preflight", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {
        activeReleaseId: "active-release-e2e", targetMode: "one_per_member", memberCount: readyMemberCount + 1,
        readyMemberCount, missingMemberCount: 1, missingValueCount: 0, invalidValueCount: 1, canStart: readyMemberCount > 0,
        members: [{ entityId: "employee-e2e-1", position: 0, displayName: rawValue, ready: false, missingRequired: [],
          invalidValues: [{ key: "person.full_name", label: "ФИО", rawValue, code: "person_name_ambiguous", message: "Уточните род в настройках ФИО шаблона." }]
        }, ...(readyMemberCount ? [{ entityId: "employee-e2e-2", position: 1, displayName: "Иванов Иван", ready: true, missingRequired: [], invalidValues: [] }] : [])]
      } }) });
    });

    const app = new ОформляторPage(page);
    await app.open();
    await app.openView("generation");
    await page.locator("#generationSubmit").click();
    const status = page.locator("#documentGenerationStatus");
    await expect(status).toContainText("Нужно проверить значения и оформление");
    await expect(status).toContainText(`ФИО: «${rawValue}»`);
    await expect(status).toContainText("Исходные данные сохранены");
    await expect(status.locator('[data-view-target="templates"]').first()).toBeVisible();
    await expect(status.locator("[data-correction-value]")).toHaveValue(rawValue);
    expect(valueWrites).toEqual([]);
    expect(scenario.primary.propertyValues.get("employee-e2e-1")).toEqual(originalValues);
    expect(starts).toEqual([]);
    expect(scenario.primary.generationCreated).toBe(false);

    if (readyMemberCount === 0) {
      await expect(page.locator("#generationStartPrepared")).toHaveCount(0);
      await page.locator("#generationPreflightRefresh").click();
      await expect(status.locator("[data-correction-value]")).toHaveValue(rawValue);
      expect(starts).toEqual([]);
    } else {
      await expect(page.locator("#generationStartPrepared")).toHaveText("Сформировать готовые документы (1)");
      await page.locator("#generationStartPrepared").click();
      await expect.poll(() => scenario.primary.generationCreated).toBe(true);
      expect(starts).toHaveLength(1);
      expect(starts[0].snapshotId).toContain("audience-snapshot-e2e-");
      expect(scenario.primary.propertyValues.get("employee-e2e-1")).toEqual(originalValues);
      expect(valueWrites).toEqual([]);
    }
  });
}
