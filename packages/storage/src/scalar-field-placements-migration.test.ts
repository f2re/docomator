import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { SqliteStore } from "./database.js";
import { DocumentQuarantineRegistry } from "./document-quarantine.js";
import { MultiFieldTestVersionRegistry } from "./multi-field-test-versions.js";
import { ContentAddressedObjectStore } from "./object-store.js";
import { DEFAULT_SPACE_ID } from "./spaces.js";
import { TemplateDraftRegistry } from "./template-drafts.js";
import { TemplateReleaseRegistry } from "./template-releases.js";

const migrationDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../migrations");
const migrationSql = fs.readFileSync(path.join(migrationDirectory, "0033_scalar_field_placements.sql"), "utf8");
const context = { correlationId: "placements-upgrade", actorType: "test", actorId: "operator", now: "2026-12-03T00:00:00.000Z" };
const tableNames = ["template_draft_fields", "template_test_versions", "template_multi_test_versions", "template_multi_test_version_fields", "template_release_candidates", "template_release_candidate_fields", "template_releases", "template_release_pointers"];

function snapshot(db: DatabaseSync) {
  return Object.fromEntries(tableNames.map((name) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]));
}

async function legacyFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "docomator-placements-upgrade-"));
  const databasePath = path.join(directory, "docomator.db");
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA foreign_keys=ON;");
  for (const name of fs.readdirSync(migrationDirectory).filter((name) => /^\d{4}_.+\.sql$/u.test(name) && name < "0033_").sort()) {
    database.exec(fs.readFileSync(path.join(migrationDirectory, name), "utf8"));
  }
  database.close();
  const store = new SqliteStore({ databasePath });
  const objects = new ContentAddressedObjectStore(path.join(directory, "objects"));
  const source = await new DocumentQuarantineRegistry(store, objects).saveAcceptedDocument({ spaceId: DEFAULT_SPACE_ID, fileName: "Письмо.docx", mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", format: "docx", decision: "accepted", buffer: Buffer.from("historical-source"), report: { decision: "accepted" } }, context);
  const drafts = new TemplateDraftRegistry(store);
  const structureSha256 = "a".repeat(64);
  const draft = drafts.createOrGetDraft({ spaceId: DEFAULT_SPACE_ID, sourceRecordId: source.id, title: "Письмо", format: "docx", sourceSha256: source.sha256, structureSha256, structure: { elements: [{ id: "p1" }, { id: "p2" }] }, structureTruncated: false }, context);
  const field = drafts.createField(DEFAULT_SPACE_ID, draft.id, { key: "person.recipient", label: "Получатель", valueType: "string", required: true, elementId: "p1", elementKind: "paragraph", binding: { version: 1, kind: "docx.paragraph", elementId: "p1", part: "word/document.xml", index: 0 }, originalPreview: "Получатель", structureSha256 }, context);
  const input = { spaceId: DEFAULT_SPACE_ID, draftId: draft.id, format: "docx" as const, compiledBuffer: Buffer.from("historical-compiled"), trialBuffer: Buffer.from("historical-trial"), fields: [{ fieldId: field.id, fieldKey: field.key, fieldLabel: field.label, valueType: field.valueType, required: field.required, binding: field.binding, formatter: field.formatter, technicalBinding: { kind: "docx.sdt", identifier: `aifield:${field.id}`, part: "word/document.xml", target: "абзац 1" }, sampleValue: "Иванов Иван", renderedValue: "Иванов Иван", readBackValue: "Иванов Иван", verification: { matched: true } }], verification: { matched: true } };
  const versions = new MultiFieldTestVersionRegistry(store, objects);
  const current = await versions.recordTestedVersion(input, context);
  // Seed the exact legacy write shape as a separate immutable historical version.
  const legacyId = "legacy-placement-version";
  store.transaction((db) => {
    db.prepare(`INSERT INTO template_multi_test_versions(id, space_id, draft_id, version_number, format, compiled_file_id, trial_file_id, compiled_sha256, trial_sha256, sample_values_json, verification_json, field_count, status, created_by, correlation_id, created_at, repeat_contract_json)
      SELECT ?, space_id, draft_id, 2, format, compiled_file_id, trial_file_id, compiled_sha256, trial_sha256, ?, verification_json, field_count, status, created_by, correlation_id, created_at, repeat_contract_json FROM template_multi_test_versions WHERE id = ?`).run(legacyId, JSON.stringify({ [field.key]: "Иванов Иван" }), current.id);
    db.prepare(`INSERT INTO template_multi_test_version_fields(test_version_id, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, sample_value_json, rendered_value, read_back_value, verification_json, formatter_json)
      SELECT ?, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, sample_value_json, rendered_value, read_back_value, verification_json, formatter_json FROM template_multi_test_version_fields WHERE test_version_id = ?`).run(legacyId, current.id);
    db.prepare(`INSERT INTO template_test_versions(id, space_id, draft_id, field_id, version_number, format, compiled_file_id, trial_file_id, compiled_sha256, trial_sha256, technical_binding_json, sample_value_json, rendered_value, read_back_value, verification_json, status, created_by, correlation_id, created_at)
      SELECT 'legacy-single-placement', v.space_id, v.draft_id, f.field_id, 3, v.format, v.compiled_file_id, v.trial_file_id, v.compiled_sha256, v.trial_sha256, f.technical_binding_json, f.sample_value_json, f.rendered_value, f.read_back_value, f.verification_json, v.status, v.created_by, v.correlation_id, v.created_at
      FROM template_multi_test_versions v JOIN template_multi_test_version_fields f ON f.test_version_id=v.id WHERE v.id=?`).run(legacyId);
  });
  const release = new TemplateReleaseRegistry(store, objects).activateVersionWithoutPreview({ spaceId: DEFAULT_SPACE_ID, versionId: legacyId, versionKind: "multi" }, context);
  store.close();
  return { directory, databasePath, objects, draft, field, input, release, legacyId, structureSha256, cleanup: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

test("0033 preserves active legacy versions, all rows and guards while enabling repeated sources", async () => {
  const setup = await legacyFixture();
  const db = new DatabaseSync(setup.databasePath);
  db.exec("PRAGMA foreign_keys=ON;");
  try {
    const before = snapshot(db);
    const triggers = db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name").all();
    db.exec("BEGIN IMMEDIATE;");
    db.exec(migrationSql);
    db.exec("COMMIT;");
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name").all(), triggers);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    assert.throws(() => db.prepare("UPDATE template_release_candidate_fields SET field_key='other'").run(), /immutable/u);
    assert.throws(() => db.prepare("DELETE FROM template_multi_test_version_fields").run(), /immutable/u);
    assert.throws(() => db.prepare("UPDATE template_draft_fields SET formatter_json='[]'").run(), /CHECK/u);

    const store = new SqliteStore({ databasePath: setup.databasePath });
    try {
      const versions = new MultiFieldTestVersionRegistry(store, setup.objects);
      const legacy = versions.getVersion(DEFAULT_SPACE_ID, setup.legacyId);
      const samples = legacy.sampleValues as { version: number; byFieldId: Record<string, unknown> };
      assert.equal(samples.version, 2);
      assert.deepEqual(samples.byFieldId, { [setup.field.id]: "Иванов Иван" });
      assert.deepEqual(new TemplateReleaseRegistry(store, setup.objects).getActiveTemplate(DEFAULT_SPACE_ID, setup.release.id), setup.release);
      const repeated = await versions.recordTestedVersion(setup.input, context);
      assert.ok([legacy.id, (before.template_multi_test_versions?.[0] as { id: string }).id].includes(repeated.id));
      const drafts = new TemplateDraftRegistry(store);
      const second = drafts.createField(DEFAULT_SPACE_ID, setup.draft.id, { key: setup.field.key, label: "Получатель повторно", valueType: "string", elementId: "p2", elementKind: "paragraph", binding: { version: 1, kind: "docx.paragraph", elementId: "p2", part: "word/document.xml", index: 1 }, originalPreview: "Повтор", structureSha256: setup.structureSha256 }, context);
      assert.notEqual(second.id, setup.field.id);
      assert.throws(() => drafts.createField(DEFAULT_SPACE_ID, setup.draft.id, { ...second, id: "third", elementId: "p2" }, context), /already has/u);
      assert.equal(drafts.getDraft(DEFAULT_SPACE_ID, setup.draft.id).fields.length, 2);
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    } finally { store.close(); }
  } finally { db.close(); setup.cleanup(); }
});

test("0033 rolls back schema, active versions and foreign keys after a forced rebuild failure", async () => {
  const setup = await legacyFixture();
  const db = new DatabaseSync(setup.databasePath);
  db.exec("PRAGMA foreign_keys=ON;");
  try {
    const before = snapshot(db);
    const schema = db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name").all();
    db.exec("BEGIN IMMEDIATE;");
    assert.throws(() => db.exec(migrationSql.replace("RELEASE scalar_field_placements;", "SELECT * FROM forced_migration_failure;")), /forced_migration_failure/u);
    db.exec("ROLLBACK;");
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name").all(), schema);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    assert.throws(() => db.prepare("DELETE FROM template_release_candidate_fields").run(), /immutable/u);
  } finally { db.close(); setup.cleanup(); }
});
