import assert from "node:assert/strict";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { loadApiConfig } from "@docomator/config";
import {
  buildZipFixture,
  minimalDocxEntries,
  type ZipFixtureEntry
} from "@docomator/document-intake/testing";
import {
  packageEntry,
  readOoxmlPackage,
  verifyXlsxMetadata
} from "@docomator/template-compiler";
import { DEFAULT_SPACE_ID } from "@docomator/storage";

import { buildApp } from "./app.js";

function applyMigrations(dataDir: string): void {
  const database = new DatabaseSync(path.join(dataDir, "docomator.db"));
  database.exec("PRAGMA foreign_keys = ON;");
  const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
  const migrationsDirectory = path.resolve(currentDirectory, "../../../migrations");
  for (const migration of fs
    .readdirSync(migrationsDirectory)
    .filter((name) => /^\d{4}_.+\.sql$/u.test(name))
    .sort()) {
    database.exec(fs.readFileSync(path.join(migrationsDirectory, migration), "utf8"));
  }
  database.close();
}

async function testApp() {
  const dataDir = await fsPromises.mkdtemp(
    path.join(os.tmpdir(), "docomator-multi-field-api-")
  );
  applyMigrations(dataDir);
  const app = buildApp(
    loadApiConfig({
      DOCOMATOR_DATA_DIR: dataDir,
      DOCOMATOR_LOG_LEVEL: "fatal"
    })
  );
  return { app, dataDir };
}

function sourceDocx(): Buffer {
  return buildZipFixture(
    minimalDocxEntries().map((entry) =>
      entry.name === "word/document.xml"
        ? {
            ...entry,
            content:
              '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>ФИО получателя</w:t></w:r></w:p><w:p><w:r><w:t>Должность получателя</w:t></w:r></w:p><w:p><w:r><w:t>Неизменяемый текст</w:t></w:r></w:p></w:body></w:document>'
          }
        : entry
    )
  );
}

function repeatSourceDocx(): Buffer {
  return buildZipFixture(
    minimalDocxEntries().map((entry) =>
      entry.name === "word/document.xml"
        ? {
            ...entry,
            content:
              '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Сводный список</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ФИО</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Должность</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:p><w:r><w:t>____</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>____</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>Конец списка</w:t></w:r></w:p></w:body></w:document>'
          }
        : entry
    )
  );
}

function repeatSourceXlsx(): Buffer {
  const entries: ZipFixtureEntry[] = [
    {
      name: "[Content_Types].xml",
      content:
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    },
    {
      name: "_rels/.rels",
      content:
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    },
    {
      name: "xl/workbook.xml",
      content:
        '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Сотрудники" sheetId="1" r:id="rId1"/></sheets></workbook>'
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content:
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
    },
    {
      name: "xl/worksheets/sheet1.xml",
      content:
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="B2:D2"/><sheetData><row r="2" ht="20" customHeight="1"><c r="B2" t="inlineStr"><is><t>ФИО</t></is></c><c r="C2"><v>10</v></c><c r="D2"><f>C2*2</f><v>20</v></c></row></sheetData></worksheet>'
    }
  ];
  return buildZipFixture(entries);
}

async function createDraftWithFields(app: ReturnType<typeof buildApp>, repeatedSource = false) {
  const source = await app.inject({
    method: "POST",
    url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/quarantine?fileName=${encodeURIComponent("Письмо.docx")}`,
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    },
    payload: sourceDocx()
  });
  assert.equal(source.statusCode, 201, source.body);
  const sourceId = source.json().data.id as string;

  const draftResponse = await app.inject({
    method: "POST",
    url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/${sourceId}/draft`,
    headers: { "content-type": "application/json" },
    payload: { title: "Официальное письмо" }
  });
  assert.equal(draftResponse.statusCode, 201, draftResponse.body);
  const draft = draftResponse.json().data as {
    id: string;
    structure: {
      elements: Array<{ id: string; kind: string; text: string }>;
    };
  };

  const definitions = [
    {
      text: "ФИО получателя",
      key: "recipient.full_name",
      label: "ФИО получателя",
      valueType: "string"
    },
    {
      text: "Должность получателя",
      key: "recipient.position",
      label: "Должность получателя",
      valueType: "string"
    }
  ] as const;
  const fields: Array<{ id: string; key: string }> = [];
  for (const [index, definition] of definitions.entries()) {
    const element = draft.structure.elements.find(
      (candidate) =>
        candidate.kind === "paragraph" && candidate.text === definition.text
    );
    assert.ok(element);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${draft.id}/fields`,
      headers: { "content-type": "application/json" },
      payload: {
        key: repeatedSource ? "person.recipient" : definition.key,
        label: definition.label,
        valueType: definition.valueType,
        required: true,
        elementId: element.id,
        ...(repeatedSource ? { personName: { sourceOrder: "family-given", pattern: "{Фамилия} {Имя}", grammaticalCase: index === 0 ? "nominative" : "dative", gender: "auto", familyNameRule: "auto" } } : {})
      }
    });
    assert.equal(response.statusCode, 201, response.body);
    fields.push(response.json().data.field);
  }
  return { draftId: draft.id, fields };
}

test("API saves repeated custom source placements independently and preserves space boundaries", async () => {
  const { app, dataDir } = await testApp();
  try {
    const setup = await createDraftWithFields(app, true);
    assert.equal(new Set(setup.fields.map((field) => field.id)).size, 2);
    assert.deepEqual(setup.fields.map((field) => field.key), ["person.recipient", "person.recipient"]);
    const payload = { values: setup.fields.map((field) => ({ fieldId: field.id, value: "Иванов Иван" })) };
    const url = `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`;
    const response = await app.inject({ method: "POST", url, payload });
    assert.equal(response.statusCode, 201, response.body);
    const version = response.json().data.version;
    assert.equal(version.fieldCount, 2);
    assert.equal(version.sampleValues.version, 2);
    assert.equal(Object.keys(version.sampleValues.byFieldId).length, 2);
    assert.deepEqual(new Set(version.fields.map((field: { readBackValue: string }) => field.readBackValue)), new Set(["Иванов Иван", "Иванову Ивану"]));
    const repeated = await app.inject({ method: "POST", url, payload });
    assert.equal(repeated.statusCode, 201, repeated.body);
    assert.equal(repeated.json().data.version.id, version.id);
    const otherSpace = await app.inject({ method: "POST", url: "/api/v1/spaces", payload: { key: "other-repeated", name: "Другой раздел" } });
    assert.equal(otherSpace.statusCode, 201, otherSpace.body);
    const other = otherSpace.json().data.id;
    const denied = await app.inject({ method: "POST", url: url.replace(DEFAULT_SPACE_ID, other), payload });
    assert.equal(denied.statusCode, 404, denied.body);
    const deniedUpdate = await app.inject({ method: "PUT", url: `/api/v1/spaces/${other}/template-drafts/${setup.draftId}/fields/${setup.fields[0]?.id}`, payload: { key: "person.recipient", label: "Другой получатель", valueType: "string", required: true } });
    assert.equal(deniedUpdate.statusCode, 404, deniedUpdate.body);
    const draft = await app.inject({ method: "GET", url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}` });
    assert.deepEqual(draft.json().data.fields.map((field: { formatter: { grammaticalCase: string } }) => field.formatter.grammaticalCase).sort(), ["dative", "nominative"]);
  } finally { await app.close(); await fsPromises.rm(dataDir, { recursive: true, force: true }); }
});

test("API creates, reads and downloads a complete multi-field tested version", async () => {
  const { app, dataDir } = await testApp();
  try {
    const setup = await createDraftWithFields(app);
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`,
      headers: {
        "content-type": "application/json",
        "x-actor-id": "editor-1",
        "x-correlation-id": "corr-multi-api"
      },
      payload: {
        values: [
          { fieldId: setup.fields[1]?.id, value: "Ведущий инженер" },
          { fieldId: setup.fields[0]?.id, value: "Иванов Иван Иванович" }
        ]
      }
    });
    assert.equal(response.statusCode, 201, response.body);
    const body = response.json() as {
      data: {
        version: {
          id: string;
          fieldCount: number;
          fields: Array<{
            fieldKey: string;
            renderedValue: string;
            readBackValue: string;
          }>;
        };
        verification: { fieldCount: number; allMatched: boolean };
        downloads: { compiled: string; trial: string };
      };
      correlationId: string;
    };
    assert.equal(body.data.version.fieldCount, 2);
    assert.equal(body.data.verification.allMatched, true);
    assert.equal(body.correlationId, "corr-multi-api");
    assert.deepEqual(
      body.data.version.fields.map((field) => [field.fieldKey, field.readBackValue]),
      [
        ["recipient.full_name", "Иванов Иван Иванович"],
        ["recipient.position", "Ведущий инженер"]
      ]
    );

    const compiled = await app.inject({
      method: "GET",
      url: body.data.downloads.compiled
    });
    const trial = await app.inject({
      method: "GET",
      url: body.data.downloads.trial
    });
    assert.equal(compiled.statusCode, 200, compiled.body);
    assert.equal(trial.statusCode, 200, trial.body);
    const compiledXml = packageEntry(
      await readOoxmlPackage(compiled.rawPayload),
      "word/document.xml"
    ).content.toString("utf8");
    const trialXml = packageEntry(
      await readOoxmlPackage(trial.rawPayload),
      "word/document.xml"
    ).content.toString("utf8");
    assert.equal((compiledXml.match(/aifield:/gu) ?? []).length, 2);
    assert.match(trialXml, /Иванов Иван Иванович/u);
    assert.match(trialXml, /Ведущий инженер/u);
    assert.match(trialXml, /Неизменяемый текст/u);

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/multi-test-versions`
    });
    assert.equal(list.statusCode, 200, list.body);
    assert.equal(list.json().data.length, 1);

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: {
        values: [
          { fieldId: setup.fields[0]?.id, value: "Иванов Иван Иванович" },
          { fieldId: setup.fields[1]?.id, value: "Ведущий инженер" }
        ]
      }
    });
    assert.equal(duplicate.statusCode, 201, duplicate.body);
    assert.equal(duplicate.json().data.version.id, body.data.version.id);
  } finally {
    await app.close();
    await fsPromises.rm(dataDir, { recursive: true, force: true });
  }
});

test("API compiles and freezes a DOCX audience repeat row", async () => {
  const { app, dataDir } = await testApp();
  try {
    const source = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/quarantine?fileName=${encodeURIComponent("Сводный список.docx")}`,
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      },
      payload: repeatSourceDocx()
    });
    assert.equal(source.statusCode, 201, source.body);
    const draftResponse = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/${source.json().data.id}/draft`,
      headers: { "content-type": "application/json" },
      payload: { title: "Сводный список" }
    });
    const draft = draftResponse.json().data as {
      id: string;
      structure: {
        elements: Array<{
          id: string;
          kind: string;
          text: string;
          tableLocation: { rowIndex: number; columnIndex: number } | null;
        }>;
      };
    };
    const placeholders = draft.structure.elements
      .filter(
        (element) =>
          element.kind === "paragraph" &&
          element.text === "____" &&
          element.tableLocation?.rowIndex === 1
      )
      .sort(
        (left, right) =>
          (left.tableLocation?.columnIndex ?? 0) -
          (right.tableLocation?.columnIndex ?? 0)
      );
    assert.equal(placeholders.length, 2);
    const definitions = [
      { key: "person.full_name", label: "ФИО" },
      { key: "person.position", label: "Должность" }
    ];
    const fields: Array<{ id: string }> = [];
    for (const [index, definition] of definitions.entries()) {
      const element = placeholders[index];
      assert.ok(element);
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${draft.id}/fields`,
        headers: { "content-type": "application/json" },
        payload: {
          ...definition,
          valueType: "string",
          required: true,
          elementId: element.id,
          textRange: { startOffset: 0, endOffset: 4 },
          ...(index === 0 ? { repeatRow: true } : {})
        }
      });
      assert.equal(response.statusCode, 201, response.body);
      fields.push(response.json().data.field);
    }

    const trialResponse = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${draft.id}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: {
        values: [
          { fieldId: fields[0]?.id, value: "Иванов Иван" },
          { fieldId: fields[1]?.id, value: "Инженер" }
        ]
      }
    });
    assert.equal(trialResponse.statusCode, 201, trialResponse.body);
    const version = trialResponse.json().data.version;
    assert.equal(version.repeatContract.kind, "docx.repeat-row-contract");
    assert.equal(
      version.repeatContract.technicalBinding.kind,
      "docx.repeat-sdt"
    );
    const compiled = await app.inject({
      method: "GET",
      url: trialResponse.json().data.downloads.compiled
    });
    const xml = packageEntry(
      await readOoxmlPackage(compiled.rawPayload),
      "word/document.xml"
    ).content.toString("utf8");
    assert.equal((xml.match(/airepeat:/gu) ?? []).length, 1);
    assert.equal((xml.match(/aifield:/gu) ?? []).length, 2);
    assert.match(xml, /Сводный список/u);
    assert.match(xml, /Конец списка/u);
  } finally {
    await app.close();
    await fsPromises.rm(dataDir, { recursive: true, force: true });
  }
});

test("API compiles and freezes an XLSX audience repeat row", async () => {
  const { app, dataDir } = await testApp();
  try {
    const source = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/quarantine?fileName=${encodeURIComponent("Сводный список.xlsx")}`,
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      },
      payload: repeatSourceXlsx()
    });
    assert.equal(source.statusCode, 201, source.body);
    const draftResponse = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/document-sources/${source.json().data.id}/draft`,
      headers: { "content-type": "application/json" },
      payload: { title: "Сводный список XLSX" }
    });
    assert.equal(draftResponse.statusCode, 201, draftResponse.body);
    const draft = draftResponse.json().data as {
      id: string;
      structure: {
        elements: Array<{
          id: string;
          kind: string;
          address: string;
        }>;
      };
    };
    const byAddress = new Map(
      draft.structure.elements.map((element) => [element.address, element])
    );
    const definitions = [
      { address: "B2", key: "person.full_name", label: "ФИО", valueType: "string" },
      { address: "C2", key: "person.experience_years", label: "Стаж", valueType: "integer" }
    ] as const;
    const fields: Array<{ id: string }> = [];
    for (const [index, definition] of definitions.entries()) {
      const element = byAddress.get(definition.address);
      assert.ok(element);
      const response = await app.inject({
        method: "POST",
        url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${draft.id}/fields`,
        headers: { "content-type": "application/json" },
        payload: {
          key: definition.key,
          label: definition.label,
          valueType: definition.valueType,
          required: true,
          elementId: element.id,
          ...(index === 0
            ? { repeatArea: { selection: "used-row" } }
            : {})
        }
      });
      assert.equal(response.statusCode, 201, response.body);
      fields.push(response.json().data.field);
    }
    assert.ok(fields[0]?.id);
    assert.ok(fields[1]?.id);
    const trialPayload = {
      values: [
        { fieldId: fields[0]?.id, value: "Иванов Иван" },
        { fieldId: fields[1]?.id, value: 12 }
      ]
    };
    const trialResponse = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${draft.id}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: trialPayload
    });
    assert.equal(
      trialResponse.statusCode,
      201,
      `${JSON.stringify(trialPayload)} ${trialResponse.body}`
    );
    const version = trialResponse.json().data.version;
    assert.equal(version.repeatContract.kind, "xlsx.repeat-row-contract");
    assert.equal(
      version.repeatContract.technicalBinding.kind,
      "xlsx.repeat-defined-name"
    );
    const compiled = await app.inject({
      method: "GET",
      url: trialResponse.json().data.downloads.compiled
    });
    const entries = await readOoxmlPackage(compiled.rawPayload);
    const workbook = packageEntry(entries, "xl/workbook.xml").content.toString("utf8");
    const worksheet = packageEntry(
      entries,
      "xl/worksheets/sheet1.xml"
    ).content.toString("utf8");
    assert.match(workbook, /_DOCOMATOR_REPEAT_/u);
    assert.equal((workbook.match(/_DOCOMATOR_/gu) ?? []).length, 3);
    assert.match(worksheet, /<f>C2\*2<\/f>/u);
    const metadata = verifyXlsxMetadata(entries, {
      definedNames: "present"
    });
    assert.deepEqual(
      metadata.map((record) => record.kind),
      ["field", "field", "repeat"]
    );
    assert.ok(
      version.fields.every(
        (field: { technicalBinding: { metadataVersion?: number } }) =>
          field.technicalBinding.metadataVersion === 1
      )
    );
  } finally {
    await app.close();
    await fsPromises.rm(dataDir, { recursive: true, force: true });
  }
});

test("API rejects incomplete, duplicate and foreign field sets", async () => {
  const { app, dataDir } = await testApp();
  try {
    const setup = await createDraftWithFields(app);
    const incomplete = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: {
        values: [{ fieldId: setup.fields[0]?.id, value: "Иванов" }]
      }
    });
    assert.equal(incomplete.statusCode, 400, incomplete.body);

    const duplicate = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: {
        values: [
          { fieldId: setup.fields[0]?.id, value: "Иванов" },
          { fieldId: setup.fields[0]?.id, value: "Петров" }
        ]
      }
    });
    assert.equal(duplicate.statusCode, 400, duplicate.body);

    const foreign = await app.inject({
      method: "POST",
      url: `/api/v1/spaces/${DEFAULT_SPACE_ID}/template-drafts/${setup.draftId}/trial-all`,
      headers: { "content-type": "application/json" },
      payload: {
        values: [
          { fieldId: setup.fields[0]?.id, value: "Иванов" },
          { fieldId: "foreign-field", value: "Инженер" }
        ]
      }
    });
    assert.equal(foreign.statusCode, 400, foreign.body);
    assert.match(foreign.json().error.message, /состав полей черновика/ui);
  } finally {
    await app.close();
    await fsPromises.rm(dataDir, { recursive: true, force: true });
  }
});
