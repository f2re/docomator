import assert from "node:assert/strict";
import test from "node:test";
import type { DocumentGenerationField } from "@docomator/storage";
import { validateDocumentFieldValue } from "./document-preflight-routes.js";

const field: DocumentGenerationField = {
  id: "name-field", ordinal: 0, key: "recipient.full_name", label: "Кому", valueType: "string", required: true,
  binding: {}, technicalBinding: {},
  formatter: { version: 2, kind: "person-name.ru", sourceOrder: "family-given", pattern: "{Фамилия} {Имя}", grammaticalCase: "dative", gender: "auto", familyNameRule: "auto" }
};

test("preflight uses exact rendering validation and returns machine-readable name repair", () => {
  assert.equal(validateDocumentFieldValue(field, "Иванов Иван"), null);
  const issue = validateDocumentFieldValue(field, "Шмидт Саша");
  assert.equal(issue?.code, "person_name_ambiguous");
  assert.deepEqual(issue?.details, { part: "family", rawValue: "Шмидт", reason: "gender_unknown", grammaticalCase: "dative", severity: "error", repair: { kind: "review-person-name", options: ["male", "female"] } });
  assert.equal(validateDocumentFieldValue({ ...field, valueType: "date", formatter: { version: 1, kind: "date.ru" } }, "2026-02-30")?.code, "invalid_trial_value");
  assert.equal(validateDocumentFieldValue({ ...field, valueType: "integer", formatter: { version: 1, kind: "number.ru", fractionDigits: 0 } }, 2.5)?.code, "invalid_trial_value");
});

test("preflight does not mutate values or the immutable field formatter", () => {
  const before = JSON.stringify(field);
  assert.equal(validateDocumentFieldValue(field, "Иванов Иван"), null);
  assert.ok(validateDocumentFieldValue(field, "Шмидт Саша"));
  assert.equal(JSON.stringify(field), before);
});
