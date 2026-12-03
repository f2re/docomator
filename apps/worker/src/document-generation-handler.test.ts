import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { analyzeOoxmlBuffer } from "@docomator/document-intake";
import { buildZipFixture, minimalDocxEntries, minimalXlsxEntries } from "@docomator/document-intake/testing";

import {
  ContentAddressedObjectStore,
  DEFAULT_SPACE_ID,
  DocumentGenerationRegistry,
  DocumentPreflightRegistry,
  DocumentQuarantineRegistry,
  MultiFieldTestVersionRegistry,
  SpaceRegistry,
  SpaceScopedKnowledgeRegistry,
  SqliteStore,
  TemplateDraftRegistry,
  TemplateReleaseRegistry,
  TemplateTestVersionRegistry,
  WorkerQueue,
  toJsonValue,
  type JsonValue
} from "@docomator/storage";
import {
  readOoxmlPackage,
  writeOoxmlPackage,
  formatScalarDisplay,
  compileScalarFields,
  renderScalarValues,
  verifyXlsxMetadata,
  type ScalarFieldBinding,
  PersonNameDeclensionError,
  TemplateCompilerError
} from "@docomator/template-compiler";

import { createDocumentGenerationHandler } from "./document-generation-handler.js";
import { JobHandlerRegistry, processNextJob } from "./processor.js";

const BASE_TIME = Date.parse("2026-07-16T08:00:00.000Z");
const STRUCTURE_SHA = "d".repeat(64);

function repeatedPropertySource(format: "docx" | "xlsx"): Buffer {
  const entries = format === "docx" ? minimalDocxEntries() : [
    ...minimalXlsxEntries().map((entry) => entry.name === "[Content_Types].xml" ? { ...entry, content: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' }
      : entry.name === "xl/workbook.xml" ? { ...entry, content: '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Получатель" sheetId="1" r:id="rId1"/></sheets></workbook>' }
        : { ...entry, content: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' }),
    { name: "xl/_rels/workbook.xml.rels", content: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: "xl/worksheets/sheet1.xml", content: "" }
  ];
  const name = format === "docx" ? "word/document.xml" : "xl/worksheets/sheet1.xml";
  const content = format === "docx"
    ? '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Получатель</w:t></w:r></w:p><w:p><w:r><w:rPr><w:i/></w:rPr><w:t>Кому</w:t></w:r></w:p><w:p><w:r><w:t>Неизменная подпись</w:t></w:r></w:p></w:body></w:document>'
    : '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="2"><c r="B2" t="inlineStr"><is><t>Получатель</t></is></c><c r="C2" t="inlineStr"><is><t>Кому</t></is></c><c r="D2"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>';
  return buildZipFixture(entries.map((entry) => entry.name === name ? { ...entry, content } : entry));
}

function at(offsetMilliseconds: number): Date {
  return new Date(BASE_TIME + offsetMilliseconds);
}

function context(correlationId: string, offsetMilliseconds = 0) {
  return {
    correlationId,
    actorType: "test",
    actorId: "operator-1",
    now: at(offsetMilliseconds).toISOString()
  };
}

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

function repeatTechnicalIdentifier(): string {
  return `airepeat:${createHash("sha256")
    .update("word/document.xml")
    .update("\u0000")
    .update("0")
    .update("\u0000")
    .update("1")
    .update("\u0000")
    .update("audience.members")
    .digest("hex")
    .slice(0, 24)}`;
}

function xlsxFieldIdentifier(fieldId: string): string {
  return `_DOCOMATOR_${createHash("sha256")
    .update(fieldId)
    .digest("hex")
    .slice(0, 24)
    .toUpperCase()}`;
}

function xlsxRepeatTechnicalIdentifier(): string {
  return `_DOCOMATOR_REPEAT_${createHash("sha256")
    .update("xl/worksheets/sheet1.xml")
    .update("\u0000")
    .update("2")
    .update("\u0000")
    .update("B2")
    .update("\u0000")
    .update("C2")
    .update("\u0000")
    .update("audience.members")
    .digest("hex")
    .slice(0, 24)
    .toUpperCase()}`;
}

function repeatCompiledTemplate(fieldId: string): Buffer {
  const fieldIdentifier = `aifield:${fieldId}`;
  const repeatIdentifier = repeatTechnicalIdentifier();
  const documentXml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Пользовательский заголовок</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ФИО</w:t></w:r></w:p></w:tc></w:tr><w:sdt><w:sdtPr><w:tag w:val="${repeatIdentifier}"/><w:id w:val="100"/></w:sdtPr><w:sdtContent><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:sdt><w:sdtPr><w:tag w:val="${fieldIdentifier}"/><w:id w:val="101"/></w:sdtPr><w:sdtContent><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>____</w:t></w:r></w:p></w:sdtContent></w:sdt></w:tc></w:tr></w:sdtContent></w:sdt></w:tbl><w:p><w:r><w:t>Пользовательская подпись</w:t></w:r></w:p></w:body></w:document>`;
  return writeOoxmlPackage([
    {
      name: "[Content_Types].xml",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      )
    },
    {
      name: "_rels/.rels",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
      )
    },
    {
      name: "word/document.xml",
      isDirectory: false,
      content: Buffer.from(documentXml)
    }
  ]);
}

function xlsxRepeatCompiledTemplate(fieldId: string): Buffer {
  const fieldIdentifier = xlsxFieldIdentifier(fieldId);
  const repeatIdentifier = xlsxRepeatTechnicalIdentifier();
  return writeOoxmlPackage([
    {
      name: "[Content_Types].xml",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
      )
    },
    {
      name: "_rels/.rels",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
      )
    },
    {
      name: "xl/workbook.xml",
      isDirectory: false,
      content: Buffer.from(
        `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Сотрудники" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="${fieldIdentifier}">'Сотрудники'!$B$2</definedName><definedName name="${repeatIdentifier}">'Сотрудники'!$B$2:$C$2</definedName></definedNames></workbook>`
      )
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
      )
    },
    {
      name: "xl/worksheets/sheet1.xml",
      isDirectory: false,
      content: Buffer.from(
        '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="B2:C2"/><sheetData><row r="2" ht="20" customHeight="1"><c r="B2" t="inlineStr"><is><t>____</t></is></c><c r="C2"><f>B2</f><v>0</v></c></row></sheetData></worksheet>'
      )
    }
  ]);
}

async function fixture(
  options: { repeat?: boolean; repeatFormat?: "docx" | "xlsx"; formatter?: JsonValue; names?: readonly [string, string]; realScalar?: boolean } = {}
) {
  const format = options.repeatFormat ?? "docx";
  const dataDir = await fsPromises.mkdtemp(
    path.join(os.tmpdir(), "docomator-generation-handler-")
  );
  applyMigrations(dataDir);
  const store = new SqliteStore({ databasePath: path.join(dataDir, "docomator.db") });
  const objectStore = new ContentAddressedObjectStore(path.join(dataDir, "objects"));
  const queue = new WorkerQueue(store);
  const quarantine = new DocumentQuarantineRegistry(store, objectStore);
  const drafts = new TemplateDraftRegistry(store);
  const testedVersions = new TemplateTestVersionRegistry(store, objectStore);
  const multiTestedVersions = new MultiFieldTestVersionRegistry(
    store,
    objectStore
  );
  const releases = new TemplateReleaseRegistry(store, objectStore, { queue });
  const spaces = new SpaceRegistry(store);

  const source = await quarantine.saveAcceptedDocument(
    {
      spaceId: DEFAULT_SPACE_ID,
      fileName: `Список участников.${format}`,
      mediaType:
        format === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      format,
      decision: "accepted",
      buffer: Buffer.from("verified-source"),
      report: { decision: "accepted" }
    },
    context("corr-source")
  );
  const draft = drafts.createOrGetDraft(
    {
      spaceId: DEFAULT_SPACE_ID,
      sourceRecordId: source.id,
      title: "Список участников",
      format,
      sourceSha256: source.sha256,
      structureSha256: STRUCTURE_SHA,
      structure: {
        elements: [
          format === "docx"
            ? { id: "paragraph-1", kind: "paragraph" }
            : {
                id: "cell-b2",
                kind: "cell",
                sheetName: "Сотрудники",
                sheetPath: "xl/worksheets/sheet1.xml",
                address: "B2"
              }
        ]
      },
      structureTruncated: false
    },
    context("corr-draft", 1)
  );
  const field = drafts.createField(
    DEFAULT_SPACE_ID,
    draft.id,
    {
      key: "recipient.full_name",
      label: "ФИО участника",
      valueType: "string",
      required: true,
      ...(options.formatter === undefined ? {} : { formatter: options.formatter }),
      elementId: format === "docx" ? "paragraph-1" : "cell-b2",
      elementKind: format === "docx" ? "paragraph" : "cell",
      binding:
        format === "docx"
          ? {
              version: 1,
              kind: "docx.paragraph",
              elementId: "paragraph-1",
              part: "word/document.xml",
              index: options.repeat ? 2 : 0,
              ...(options.repeat
                ? {
                    tableLocation: {
                      tableIndex: 0,
                      rowIndex: 1,
                      columnIndex: 0
                    }
                  }
                : {})
            }
          : {
              version: 1,
              kind: "xlsx.cell",
              elementId: "cell-b2",
              sheetName: "Сотрудники",
              sheetPath: "xl/worksheets/sheet1.xml",
              address: "B2"
            },
      ...(options.repeat
        ? {
            repeatBinding:
              format === "docx"
                ? {
                    version: 1,
                    kind: "docx.repeat-row",
                    source: "audience.members",
                    anchorElementId: "paragraph-1",
                    part: "word/document.xml",
                    tableIndex: 0,
                    rowIndex: 1
                  }
                : {
                    version: 1,
                    kind: "xlsx.repeat-row",
                    source: "audience.members",
                    selection: "used-row",
                    sheetName: "Сотрудники",
                    sheetPath: "xl/worksheets/sheet1.xml",
                    rowNumber: 2,
                    startAddress: "B2",
                    endAddress: "C2",
                    startElementId: "cell-b2",
                    endElementId: "cell-c2"
                  }
          }
        : {}),
      originalPreview: "ФИО участника",
      structureSha256: STRUCTURE_SHA
    },
    context("corr-field", 2)
  );
  const compiled = options.repeat
    ? format === "docx"
      ? repeatCompiledTemplate(field.id)
      : xlsxRepeatCompiledTemplate(field.id)
    : options.realScalar ? writeOoxmlPackage([
      { name: "[Content_Types].xml", isDirectory: false, content: Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>') },
      { name: "_rels/.rels", isDirectory: false, content: Buffer.from('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>') },
      { name: "word/document.xml", isDirectory: false, content: Buffer.from(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:sdt><w:sdtPr><w:tag w:val="aifield:${field.id}"/></w:sdtPr><w:sdtContent><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>____</w:t></w:r></w:p></w:sdtContent></w:sdt><w:p><w:r><w:t>Неизменная подпись</w:t></w:r></w:p></w:body></w:document>`) }
    ]) : Buffer.from("compiled-template");
  const repeatContract =
    format === "docx"
      ? {
          version: 1 as const,
          kind: "docx.repeat-row-contract" as const,
          binding: {
            version: 1 as const,
            kind: "docx.repeat-row" as const,
            source: "audience.members" as const,
            anchorElementId: "paragraph-1",
            part: "word/document.xml",
            tableIndex: 0,
            rowIndex: 1
          },
          technicalBinding: {
            kind: "docx.repeat-sdt" as const,
            identifier: repeatTechnicalIdentifier(),
            part: "word/document.xml",
            target: "таблица 1, строка 2"
          }
        }
      : {
          version: 1 as const,
          kind: "xlsx.repeat-row-contract" as const,
          binding: {
            version: 1 as const,
            kind: "xlsx.repeat-row" as const,
            source: "audience.members" as const,
            selection: "used-row" as const,
            sheetName: "Сотрудники",
            sheetPath: "xl/worksheets/sheet1.xml",
            rowNumber: 2,
            startAddress: "B2",
            endAddress: "C2",
            startElementId: "cell-b2",
            endElementId: "cell-c2"
          },
          technicalBinding: {
            kind: "xlsx.repeat-defined-name" as const,
            identifier: xlsxRepeatTechnicalIdentifier(),
            part: "xl/workbook.xml" as const,
            target: "'Сотрудники'!$B$2:$C$2"
          }
        };
  const tested = options.repeat
    ? await multiTestedVersions.recordTestedVersion(
        {
          spaceId: DEFAULT_SPACE_ID,
          draftId: draft.id,
          format,
          compiledBuffer: compiled,
          trialBuffer: compiled,
          fields: [
            {
              fieldId: field.id,
              fieldKey: field.key,
              fieldLabel: field.label,
              valueType: field.valueType,
              required: field.required,
              binding: field.binding,
              formatter: field.formatter,
              technicalBinding:
                format === "docx"
                  ? {
                      kind: "docx.sdt",
                      identifier: `aifield:${field.id}`,
                      part: "word/document.xml",
                      target: "таблица 1, строка 2, ячейка 1"
                    }
                  : {
                      kind: "xlsx.defined-name",
                      identifier: xlsxFieldIdentifier(field.id),
                      part: "xl/workbook.xml",
                      target: "'Сотрудники'!$B$2"
                    },
              sampleValue: "Иванов Иван",
              renderedValue: "Иванов Иван",
              readBackValue: "Иванов Иван",
              verification: { matched: true }
            }
          ],
          repeatContract,
          verification: { matched: true }
        },
        context("corr-tested", 3)
      )
    : await testedVersions.recordTestedVersion({
      spaceId: DEFAULT_SPACE_ID,
      draftId: draft.id,
      fieldId: field.id,
      format,
      compiledBuffer: compiled,
      trialBuffer: Buffer.from("trial-template"),
      technicalBinding: {
        kind: "docx.sdt",
        identifier: `aifield:${field.id}`,
        part: "word/document.xml"
      },
      sampleValue: "Иванов Иван",
      renderedValue: "Иванов Иван",
      readBackValue: "Иванов Иван",
      verification: { matched: true }
    }, context("corr-tested", 3));
  const requested = releases.requestPreview(
    {
      spaceId: DEFAULT_SPACE_ID,
      versionId: tested.id,
      versionKind: options.repeat ? "multi" : "single"
    },
    context("corr-preview-request", 4)
  );
  await releases.completePreview(
    {
      requestId: requested.request.id,
      previewBuffer: Buffer.from("%PDF-1.4\n% generation test\n%%EOF\n"),
      converter: { converter: "test" }
    },
    context("corr-preview-ready", 5)
  );
  const previewJob = queue.claimNext({
    workerId: "preview-worker",
    leaseDurationMs: 1_000,
    now: at(5)
  });
  assert.equal(previewJob?.id, requested.request.workerJobId);
  queue.complete(requested.request.workerJobId, "preview-worker", at(6));
  const release = releases.activateVersion(
    {
      spaceId: DEFAULT_SPACE_ID,
      previewRequestId: requested.request.id
    },
    context("corr-activate", 7)
  );

  const anna = spaces.createEntity(
    DEFAULT_SPACE_ID,
    { entityTypeKey: "person", displayName: options.names?.[0] ?? "Анна Алексеева" },
    context("corr-anna", 8)
  );
  const boris = spaces.createEntity(
    DEFAULT_SPACE_ID,
    { entityTypeKey: "person", displayName: options.names?.[1] ?? "Борис Борисов" },
    context("corr-boris", 9)
  );
  const snapshot = spaces.createAudienceSnapshot(
    DEFAULT_SPACE_ID,
    {
      source: {
        kind: "selected",
        entityIds: [anna.entityId, boris.entityId]
      },
      targetMode: "aggregate"
    },
    context("corr-snapshot", 10)
  );
  const registry = new DocumentGenerationRegistry(store, objectStore, { queue });

  return {
    dataDir,
    store,
    objectStore,
    queue,
    registry,
    spaces,
    memberIds: [anna.entityId, boris.entityId],
    release,
    snapshot: snapshot.snapshot,
    repeat: Boolean(options.repeat),
    format,
    async cleanup() {
      store.close();
      await fsPromises.rm(dataDir, { recursive: true, force: true });
    }
  };
}

function handlers(
  setup: Awaited<ReturnType<typeof fixture>>,
  workerId: string,
  now: () => Date
): JobHandlerRegistry {
  const registry = new JobHandlerRegistry();
  registry.register(
    "document.generate",
    createDocumentGenerationHandler({
      registry: setup.registry,
      objectStore: setup.objectStore,
      workerId,
      now
    })
  );
  return registry;
}

async function assertGeneratedDocument(
  setup: Awaited<ReturnType<typeof fixture>>,
  documentJobId: string
): Promise<void> {
  const job = setup.registry.getJob(DEFAULT_SPACE_ID, documentJobId);
  assert.equal(job.state, "completed");
  assert.equal(job.generatedCount, 1);
  assert.equal(job.failedCount, 0);
  assert.equal(job.error, null);
  assert.equal(job.units.length, 1);
  const outputSha256 = job.units[0]?.outputSha256;
  assert.ok(outputSha256);

  const output = await setup.objectStore.getBuffer(outputSha256);
  assert.equal(output.subarray(0, 2).toString(), "PK");
  const entries = await readOoxmlPackage(output);
  if (setup.format === "xlsx") {
    const worksheet = entries.find(
      (entry) => entry.name === "xl/worksheets/sheet1.xml"
    );
    assert.ok(worksheet);
    const content = worksheet.content.toString("utf8");
    assert.match(content, /Анна Алексеева/u);
    assert.match(content, /Борис Борисов/u);
    assert.match(content, /<dimension ref="B2:C3"\/>/u);
    assert.match(content, /<f>B2<\/f>/u);
    assert.match(content, /<f>B3<\/f>/u);
    assert.doesNotMatch(content, /____/u);
  } else {
    const documentXml = entries.find(
      (entry) => entry.name === "word/document.xml"
    );
    assert.ok(documentXml);
    const content = documentXml.content.toString("utf8");
    assert.match(content, /Анна Алексеева/u);
    assert.match(content, /Борис Борисов/u);
    if (setup.repeat) {
      assert.match(content, /Пользовательский заголовок/u);
      assert.match(content, /Пользовательская подпись/u);
      assert.equal((content.match(/<w:tr>/gu) ?? []).length, 3);
      assert.equal((content.match(/<w:cantSplit\/>/gu) ?? []).length, 2);
      assert.doesNotMatch(content, /Участников: 2/u);
      assert.doesNotMatch(content, /____/u);
    }
  }

  const persisted = setup.store.execute((database) =>
    database
      .prepare(
        `
          SELECT
            (SELECT COUNT(*) FROM document_generation_units WHERE job_id = ?) AS unit_count,
            (SELECT COUNT(*) FROM files WHERE sha256 = ?) AS output_file_count,
            (SELECT COUNT(*) FROM domain_events
              WHERE dedupe_key = ?) AS finished_event_count
        `
      )
      .get(
        documentJobId,
        outputSha256,
        `document.generation.finished:${documentJobId}:completed`
      )
  ) as {
    unit_count: number;
    output_file_count: number;
    finished_event_count: number;
  };
  assert.equal(Number(persisted.unit_count), 1);
  assert.equal(Number(persisted.output_file_count), 1);
  assert.equal(Number(persisted.finished_event_count), 1);
}

test("expired document generation lease is reclaimed without duplicate output", async () => {
  const setup = await fixture();
  try {
    const created = setup.registry.createJob(
      {
        spaceId: DEFAULT_SPACE_ID,
        activeReleaseId: setup.release.id,
        snapshotId: setup.snapshot.id,
        idempotencyKey: "generation-after-crash"
      },
      context("corr-generate", 20)
    ).job;
    const queued = setup.queue.getById(created.workerJobId);
    assert.equal(queued?.maxAttempts, 5);

    const abandoned = setup.queue.claimNext({
      workerId: "worker-before-crash",
      leaseDurationMs: 1_000,
      now: at(20)
    });
    assert.equal(abandoned?.id, created.workerJobId);
    setup.registry.startJob(created.id, context("corr-start-before-crash", 21));

    const recoveryTime = at(1_021);
    const result = await processNextJob({
      queue: setup.queue,
      handlers: handlers(setup, "worker-after-crash", () => recoveryTime),
      workerId: "worker-after-crash",
      leaseDurationMs: 60_000,
      retryBaseMs: 100,
      retryMaxMs: 1_000,
      signal: new AbortController().signal,
      now: () => recoveryTime
    });
    assert.equal(result.status, "completed");
    assert.equal(result.job.id, created.workerJobId);
    assert.equal(result.job.attempts, 2);
    assert.equal(setup.queue.getById(created.workerJobId)?.state, "completed");
    await assertGeneratedDocument(setup, created.id);
  } finally {
    await setup.cleanup();
  }
});

test("graceful interruption keeps generation retryable and the next worker finishes it", async () => {
  const setup = await fixture();
  try {
    const created = setup.registry.createJob(
      {
        spaceId: DEFAULT_SPACE_ID,
        activeReleaseId: setup.release.id,
        snapshotId: setup.snapshot.id,
        idempotencyKey: "generation-after-interruption"
      },
      context("corr-generate", 20)
    ).job;
    let currentTime = at(20);
    const interrupted = new AbortController();
    interrupted.abort();
    const first = await processNextJob({
      queue: setup.queue,
      handlers: handlers(setup, "worker-interrupted", () => currentTime),
      workerId: "worker-interrupted",
      leaseDurationMs: 60_000,
      retryBaseMs: 100,
      retryMaxMs: 1_000,
      signal: interrupted.signal,
      now: () => currentTime
    });
    assert.equal(first.status, "retry");

    const retryable = setup.registry.getJob(DEFAULT_SPACE_ID, created.id);
    assert.equal(retryable.state, "running");
    assert.equal(retryable.error, null);
    assert.equal(retryable.units[0]?.state, "pending");
    assert.equal(setup.queue.getById(created.workerJobId)?.state, "retry");

    currentTime = at(120);
    const second = await processNextJob({
      queue: setup.queue,
      handlers: handlers(setup, "worker-recovery", () => currentTime),
      workerId: "worker-recovery",
      leaseDurationMs: 60_000,
      retryBaseMs: 100,
      retryMaxMs: 1_000,
      signal: new AbortController().signal,
      now: () => currentTime
    });
    assert.equal(second.status, "completed");
    assert.equal(second.job.attempts, 2);
    await assertGeneratedDocument(setup, created.id);
  } finally {
    await setup.cleanup();
  }
});

test("aggregate generation uses the activated user DOCX repeat row", async () => {
  const setup = await fixture({ repeat: true });
  try {
    const personal = setup.spaces.createAudienceSnapshot(
      DEFAULT_SPACE_ID,
      {
        source: { kind: "selected", entityIds: setup.memberIds },
        targetMode: "one_per_member"
      },
      context("corr-repeat-personal-snapshot", 19)
    );
    assert.throws(
      () =>
        setup.registry.createJob(
          {
            spaceId: DEFAULT_SPACE_ID,
            activeReleaseId: setup.release.id,
            snapshotId: personal.snapshot.id,
            idempotencyKey: "generation-repeat-personal"
          },
          context("corr-repeat-personal", 20)
        ),
      /aggregate audience snapshot/u
    );
    const created = setup.registry.createJob(
      {
        spaceId: DEFAULT_SPACE_ID,
        activeReleaseId: setup.release.id,
        snapshotId: setup.snapshot.id,
        idempotencyKey: "generation-user-repeat"
      },
      context("corr-repeat-generate", 20)
    ).job;
    const currentTime = at(20);
    const result = await processNextJob({
      queue: setup.queue,
      handlers: handlers(setup, "worker-repeat", () => currentTime),
      workerId: "worker-repeat",
      leaseDurationMs: 60_000,
      retryBaseMs: 100,
      retryMaxMs: 1_000,
      signal: new AbortController().signal,
      now: () => currentTime
    });
    assert.equal(result.status, "completed");
    await assertGeneratedDocument(setup, created.id);
  } finally {
    await setup.cleanup();
  }
});

test("aggregate generation uses the activated XLSX repeat row", async () => {
  const setup = await fixture({ repeat: true, repeatFormat: "xlsx" });
  try {
    const created = setup.registry.createJob(
      {
        spaceId: DEFAULT_SPACE_ID,
        activeReleaseId: setup.release.id,
        snapshotId: setup.snapshot.id,
        idempotencyKey: "generation-xlsx-repeat"
      },
      context("corr-xlsx-repeat-generate", 20)
    ).job;
    const currentTime = at(20);
    const result = await processNextJob({
      queue: setup.queue,
      handlers: handlers(setup, "worker-xlsx-repeat", () => currentTime),
      workerId: "worker-xlsx-repeat",
      leaseDurationMs: 60_000,
      retryBaseMs: 100,
      retryMaxMs: 1_000,
      signal: new AbortController().signal,
      now: () => currentTime
    });
    assert.equal(result.status, "completed");
    await assertGeneratedDocument(setup, created.id);
  } finally {
    await setup.cleanup();
  }
});

for (const format of ["docx", "xlsx"] as const) {
  test(`${format}: repeated custom property survives trial, release and worker restart with independent cases`, async () => {
    const setup = await fixture({ realScalar: true });
    let restarted: SqliteStore | undefined;
    try {
      const sourceBytes = repeatedPropertySource(format);
      const structure = await analyzeOoxmlBuffer({ buffer: sourceBytes, fileName: `Получатель.${format}`, maxElements: 2000 });
      const quarantine = new DocumentQuarantineRegistry(setup.store, setup.objectStore);
      const source = await quarantine.saveAcceptedDocument({ spaceId: DEFAULT_SPACE_ID, fileName: `Получатель.${format}`, format, mediaType: format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", decision: "accepted", buffer: sourceBytes, report: { decision: "accepted" } }, context("repeated-source", 30));
      const drafts = new TemplateDraftRegistry(setup.store);
      const draft = drafts.createOrGetDraft({ spaceId: DEFAULT_SPACE_ID, sourceRecordId: source.id, title: "Получатель", format, sourceSha256: structure.sourceSha256, structureSha256: structure.structureSha256, structure: toJsonValue(structure), structureTruncated: false }, context("repeated-draft", 31));
      const property = new SpaceScopedKnowledgeRegistry(setup.store, DEFAULT_SPACE_ID).createPropertyDefinition({ key: "person.recipient", label: "Получатель", valueType: "string", appliesTo: ["person"] }, context("repeated-property", 32));
      const elements = structure.elements.filter((element) => element.kind === "paragraph" ? ["Получатель", "Кому"].includes(element.text) : element.kind === "cell" && ["B2", "C2"].includes(element.address));
      assert.equal(elements.length, 2);
      const fields = elements.map((element, index) => {
        assert.ok(element.kind === "paragraph" || element.kind === "cell");
        const binding = element.kind === "paragraph"
          ? { version: 1, kind: "docx.paragraph", elementId: element.id, part: element.part, index: element.index }
          : { version: 1, kind: "xlsx.cell", elementId: element.id, sheetName: element.sheetName, sheetPath: element.sheetPath, address: element.address };
        return drafts.createField(DEFAULT_SPACE_ID, draft.id, { key: property.key, label: "Получатель", valueType: "string", required: true, elementId: element.id, elementKind: element.kind, binding, originalPreview: element.kind === "paragraph" ? element.text : String(element.value ?? ""), structureSha256: structure.structureSha256, formatter: { version: 2, kind: "person-name.ru", sourceOrder: "family-given", pattern: "{Фамилия} {Имя}", grammaticalCase: index === 0 ? "nominative" : "dative", gender: "auto", familyNameRule: "auto" } }, context(`repeated-field-${index}`, 33 + index));
      });
      const compiled = await compileScalarFields({ source: sourceBytes, fileName: `Получатель.${format}`, expectedSourceSha256: structure.sourceSha256, expectedStructureSha256: structure.structureSha256, fields });
      const compiledById = new Map(compiled.fields.map((field) => [field.fieldId, field]));
      const trial = await renderScalarValues({ compiled: compiled.output, fields: fields.map((field) => ({ fieldId: field.id, fieldKey: field.key, valueType: "string", value: "Иванов Иван", formatter: field.formatter, fieldBinding: field.binding as unknown as ScalarFieldBinding, technicalBinding: compiledById.get(field.id)!.technicalBinding })) });
      const trialById = new Map(trial.fields.map((field) => [field.fieldId, field]));
      const tested = await new MultiFieldTestVersionRegistry(setup.store, setup.objectStore).recordTestedVersion({ spaceId: DEFAULT_SPACE_ID, draftId: draft.id, format, compiledBuffer: compiled.output, trialBuffer: trial.output, fields: fields.map((field) => ({ fieldId: field.id, fieldKey: field.key, fieldLabel: field.label, valueType: field.valueType, required: field.required, binding: field.binding, formatter: field.formatter, technicalBinding: toJsonValue(compiledById.get(field.id)!.technicalBinding), sampleValue: "Иванов Иван", renderedValue: trialById.get(field.id)!.renderedValue, readBackValue: trialById.get(field.id)!.readBackValue, verification: { matched: true } })), verification: toJsonValue(trial.verification) }, context("repeated-trial", 35));
      const releases = new TemplateReleaseRegistry(setup.store, setup.objectStore, { queue: setup.queue });
      const release = releases.activateVersionWithoutPreview({ spaceId: DEFAULT_SPACE_ID, versionId: tested.id, versionKind: "multi" }, context("repeated-activate", 36));
      const manifest = release.manifest as { fields: Array<{ id: string; key: string; formatter: { grammaticalCase: string } }>; version: number };
      assert.equal(manifest.fields.length, 2);
      assert.equal(new Set(manifest.fields.map((field) => field.id)).size, 2);
      assert.deepEqual(new Set(manifest.fields.map((field) => field.key)), new Set([property.key]));
      assert.deepEqual(new Set(manifest.fields.map((field) => field.formatter.grammaticalCase)), new Set(["nominative", "dative"]));
      assert.equal(manifest.version, format === "xlsx" ? 5 : 4);
      const personId = setup.memberIds[0];
      assert.ok(personId);
      new SpaceScopedKnowledgeRegistry(setup.store, DEFAULT_SPACE_ID).appendPropertyValue({ entityId: personId, propertyKey: property.key, value: "Иванов Иван", sourceType: "manual" }, context("repeated-value", 37));
      const other = setup.spaces.createSpace({ key: `repeated-other-${format}`, name: "Другой раздел" }, context("repeated-other", 38));
      const otherPerson = setup.spaces.createEntity(other.id, { entityTypeKey: "person", displayName: "Другая карточка" }, context("other-person", 39));
      const otherKnowledge = new SpaceScopedKnowledgeRegistry(setup.store, other.id);
      assert.throws(() => otherKnowledge.getPropertyDefinition(property.key), { name: "KnowledgeNotFoundError" });
      const otherProperty = otherKnowledge.createPropertyDefinition({ key: "person.other_recipient", label: "Получатель", valueType: "string", appliesTo: ["person"] }, context("other-property", 40));
      otherKnowledge.appendPropertyValue({ entityId: otherPerson.entityId, propertyKey: otherProperty.key, value: "Петров Пётр", sourceType: "manual" }, context("other-value", 41));
      const snapshot = setup.spaces.createAudienceSnapshot(DEFAULT_SPACE_ID, { source: { kind: "selected", entityIds: [personId] }, targetMode: "one_per_member" }, context("repeated-snapshot", 42));
      const otherSnapshot = setup.spaces.createAudienceSnapshot(other.id, { source: { kind: "selected", entityIds: [otherPerson.entityId] }, targetMode: "one_per_member" }, context("other-snapshot", 43));
      assert.throws(() => setup.registry.createJob({ spaceId: other.id, activeReleaseId: release.id, snapshotId: otherSnapshot.snapshot.id, idempotencyKey: "foreign-repeat" }, context("foreign-repeat", 44)), { name: "DocumentGenerationNotFoundError" });
      assert.throws(() => drafts.getDraft(other.id, draft.id), { name: "TemplateDraftNotFoundError" });
      const preflight = new DocumentPreflightRegistry(setup.store).inspect(DEFAULT_SPACE_ID, release.id, snapshot.snapshot.id);
      assert.equal(preflight.readyMemberCount, 1);
      assert.equal(preflight.fieldCount, 2);
      const jobInput = { spaceId: DEFAULT_SPACE_ID, activeReleaseId: release.id, snapshotId: snapshot.snapshot.id, idempotencyKey: "repeated-after-restart" };
      const created = setup.registry.createJob(jobInput, context("repeated-job", 45));
      const oldRelease = releases.getActiveTemplate(DEFAULT_SPACE_ID, setup.release.id);
      setup.store.close();

      restarted = new SqliteStore({ databasePath: path.join(setup.dataDir, "docomator.db") });
      const queue = new WorkerQueue(restarted);
      const registry = new DocumentGenerationRegistry(restarted, setup.objectStore, { queue });
      const workerHandlers = new JobHandlerRegistry();
      let workerTick = 100;
      workerHandlers.register("document.generate", createDocumentGenerationHandler({ registry, objectStore: setup.objectStore, workerId: "repeated-worker", now: () => at(workerTick) }));
      const run = () => processNextJob({ queue, handlers: workerHandlers, workerId: "repeated-worker", leaseDurationMs: 60000, retryBaseMs: 100, retryMaxMs: 1000, signal: new AbortController().signal, now: () => at(workerTick) });
      assert.equal((await run()).status, "completed");
      const completed = registry.getJob(DEFAULT_SPACE_ID, created.job.id);
      assert.equal(completed.state, "completed", JSON.stringify(completed));
      const sha = completed.units[0]?.outputSha256;
      assert.ok(sha);
      const result = await readOoxmlPackage(await setup.objectStore.getBuffer(sha));
      const xml = result.find((entry) => entry.name === (format === "docx" ? "word/document.xml" : "xl/worksheets/sheet1.xml"))?.content.toString("utf8") ?? "";
      assert.match(xml, /Иванов Иван/u);
      assert.match(xml, /Иванову Ивану/u);
      assert.doesNotMatch(xml, /Петров/u);
      if (format === "docx") { assert.match(xml, /Неизменная подпись/u); assert.match(xml, /<w:b\/>/u); assert.match(xml, /<w:i\/>/u); }
      else { assert.match(xml, /<f>1\+2<\/f>/u); assert.equal(verifyXlsxMetadata(result, { definedNames: "present" }).length, 2); }
      assert.deepEqual(await setup.objectStore.getBuffer(source.sha256), sourceBytes);
      assert.equal(registry.createJob(jobInput, context("repeated-job-retry", 101)).job.id, created.job.id);
      assert.deepEqual(new TemplateReleaseRegistry(restarted, setup.objectStore).getActiveTemplate(DEFAULT_SPACE_ID, setup.release.id), oldRelease);
      const legacyJob = registry.createJob({ ...jobInput, activeReleaseId: setup.release.id, idempotencyKey: "legacy-after-placements" }, context("legacy-after-placements", 102));
      workerTick = 110;
      assert.equal((await run()).status, "completed");
      const legacyOutput = registry.getJob(DEFAULT_SPACE_ID, legacyJob.job.id);
      assert.equal(legacyOutput.state, "completed");
      const legacySha = legacyOutput.units[0]?.outputSha256;
      assert.ok(legacySha);
      assert.match((await readOoxmlPackage(await setup.objectStore.getBuffer(legacySha))).find((entry) => entry.name === "word/document.xml")?.content.toString("utf8") ?? "", /Анна Алексеева/u);
      assert.equal(new SpaceScopedKnowledgeRegistry(restarted, DEFAULT_SPACE_ID).listPropertyValueHistory(personId, { propertyKey: property.key })[0]?.value, "Иванов Иван");
      assert.equal(new SpaceScopedKnowledgeRegistry(restarted, other.id).listPropertyValueHistory(otherPerson.entityId, { propertyKey: otherProperty.key })[0]?.value, "Петров Пётр");
    } finally { restarted?.close(); await setup.cleanup(); }
  });
}

test("FIO preflight and worker isolate ambiguity, preserve valid output and retry only corrected members", async () => {
  const setup = await fixture({
    realScalar: true,
    names: ["Иванов Иван", "Шмидт Саша"],
    formatter: { version: 2, kind: "person-name.ru", sourceOrder: "family-given", pattern: "{Фамилия} {Имя}", grammaticalCase: "dative", gender: "auto", familyNameRule: "auto" }
  });
  try {
    const personal = setup.spaces.createAudienceSnapshot(DEFAULT_SPACE_ID, {
      source: { kind: "selected", entityIds: setup.memberIds }, targetMode: "one_per_member"
    }, context("corr-name-personal", 18));
    const preflight = new DocumentPreflightRegistry(setup.store).inspect(DEFAULT_SPACE_ID, setup.release.id, personal.snapshot.id, (field, value) => {
      try { formatScalarDisplay(field.valueType, value as string, field.formatter); return null; }
      catch (error) {
        if (!(error instanceof TemplateCompilerError)) throw error;
        return { code: error.code, message: error.userMessage, ...(error instanceof PersonNameDeclensionError ? { details: toJsonValue(error.details) } : {}) };
      }
    });
    assert.equal(preflight.canStart, true);
    assert.equal(preflight.startWouldBePartial, true);
    assert.equal(preflight.invalidValueCount, 1);
    assert.equal(preflight.readyMemberCount, 1);
    assert.equal(preflight.members[0]?.ready, true);
    assert.deepEqual(preflight.members[0]?.invalidValues, []);
    assert.equal(preflight.members[1]?.ready, false);
    assert.equal(preflight.members[1]?.invalidValues[0]?.code, "person_name_ambiguous");
    assert.equal(preflight.members[1]?.invalidValues[0]?.rawValue, "Шмидт Саша");
    assert.equal(preflight.members[1]?.invalidValues[0]?.key, "recipient.full_name");
    const original = setup.registry.createJob({ spaceId: DEFAULT_SPACE_ID, activeReleaseId: setup.release.id, snapshotId: personal.snapshot.id, idempotencyKey: "name-cases" }, context("corr-name-generation", 20)).job;
    let tick = 21;
    const run = () => processNextJob({
      queue: setup.queue, handlers: handlers(setup, "worker-name-cases", () => at(tick)), workerId: "worker-name-cases",
      leaseDurationMs: 60_000, retryBaseMs: 100, retryMaxMs: 1000, signal: new AbortController().signal, now: () => at(tick)
    });
    assert.equal((await run()).status, "completed");
    const partial = setup.registry.getJob(DEFAULT_SPACE_ID, original.id);
    assert.equal(partial.state, "partial", JSON.stringify(partial));
    assert.equal(partial.generatedCount, 1);
    assert.equal(partial.failedCount, 1);
    const valid = partial.units.find(unit => unit.state === "completed");
    const failed = partial.units.find(unit => unit.state === "failed");
    assert.ok(valid?.outputSha256);
    assert.ok(failed?.primaryEntityId);
    assert.equal(valid.primaryEntityId, setup.memberIds[0]);
    assert.deepEqual(failed.error, {
      code: "person_name_ambiguous",
      message: "Не удалось однозначно склонить «Шмидт». Исходное значение сохранено. Укажите мужской или женский род в настройках ФИО.",
      details: { part: "family", rawValue: "Шмидт", reason: "gender_unknown", grammaticalCase: "dative", severity: "error", repair: { kind: "review-person-name", options: ["male", "female"] } }
    });
    const validBytes = await setup.objectStore.getBuffer(valid.outputSha256);
    const validXml = (await readOoxmlPackage(validBytes)).find(part => part.name === "word/document.xml")?.content.toString("utf8") ?? "";
    assert.match(validXml, /Иванову Ивану/u);
    assert.match(validXml, /Неизменная подпись/u);
    assert.match(validXml, /<w:b\/>/u);
    assert.equal(setup.spaces.listEntities(DEFAULT_SPACE_ID).find(entity => entity.entityId === failed.primaryEntityId)?.displayName, "Шмидт Саша");

    // An explicit correction changes the value used for the failed member;
    // the audience snapshot and already produced document stay immutable.
    const knowledge = new SpaceScopedKnowledgeRegistry(setup.store, DEFAULT_SPACE_ID);
    const property = knowledge.createPropertyDefinition({ key: "recipient.full_name", label: "Полное ФИО", valueType: "string", appliesTo: ["person"] }, context("corr-confirm-name-property", 23));
    knowledge.appendPropertyValue({ entityId: failed.primaryEntityId, propertyKey: property.key, value: "Шмидт Александр", sourceType: "manual", confirmedBy: "operator-1" }, context("corr-confirm-name", 24));
    const retrySnapshot = setup.spaces.createAudienceSnapshot(DEFAULT_SPACE_ID, { source: { kind: "selected", entityIds: [failed.primaryEntityId] }, targetMode: "one_per_member" }, context("corr-name-retry-snapshot", 25));
    const retryInput = { spaceId: DEFAULT_SPACE_ID, activeReleaseId: setup.release.id, snapshotId: retrySnapshot.snapshot.id, idempotencyKey: "name-cases-failed-only" };
    const retried = setup.registry.createJob(retryInput, context("corr-name-retry", 26));
    assert.equal(retried.job.units.length, 1);
    assert.equal(retried.job.units[0]?.primaryEntityId, failed.primaryEntityId);
    tick = 27;
    assert.equal((await run()).status, "completed");
    const completed = setup.registry.getJob(DEFAULT_SPACE_ID, retried.job.id);
    assert.equal(completed.state, "completed");
    assert.equal(completed.generatedCount, 1);
    const retrySha = completed.units[0]?.outputSha256;
    assert.ok(retrySha);
    const retryXml = (await readOoxmlPackage(await setup.objectStore.getBuffer(retrySha))).find(part => part.name === "word/document.xml")?.content.toString("utf8") ?? "";
    assert.match(retryXml, /Шмидту Александру/u);
    assert.deepEqual(await setup.objectStore.getBuffer(valid.outputSha256), validBytes);
    const duplicate = setup.registry.createJob(retryInput, context("corr-name-retry-duplicate", 28));
    assert.equal(duplicate.created, false);
    assert.equal(duplicate.job.id, retried.job.id);
    assert.equal((await run()).status, "idle");
    assert.equal(setup.registry.getJob(DEFAULT_SPACE_ID, original.id).units[0]?.outputSha256, valid.outputSha256);
  } finally { await setup.cleanup(); }
});
