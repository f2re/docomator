export const E2E_SPACE_ID = "00000000-0000-4000-8000-000000000001";
export const E2E_SECOND_SPACE_ID = "00000000-0000-4000-8000-000000000002";

const JSON_HEADERS = {
  "cache-control": "no-store",
  "content-type": "application/json; charset=utf-8",
  "x-correlation-id": "e2e-correlation-id"
};

function envelope(data, correlationId = "e2e-correlation-id") {
  return { data, correlationId };
}

function employeeFixture(position) {
  const id = `employee-e2e-${position}`;
  return {
    id,
    entityId: id,
    displayName: `Сотрудник ${position}`,
    status: "active",
    fields: []
  };
}

function activeTemplateFixture(format = "docx", title = "Личная карточка сотрудника") {
  return {
    id: "active-release-e2e",
    title,
    format,
    fieldCount: 1,
    versionNumber: 1,
    versionKind: "single",
    activatedAt: "2026-07-15T08:00:00.000Z"
  };
}

function createSpaceState(employeeCount = 0, activeTemplate = false) {
  const employees = Array.from({ length: employeeCount }, (_, index) =>
    employeeFixture(index + 1)
  );
  return {
    employees,
    entities: employees.map((employee) => ({
      entityId: employee.entityId,
      displayName: employee.displayName,
      entityTypeKey: "person",
      entityTypeLabel: "Человек",
      status: employee.status
    })),
    activeTemplates: activeTemplate ? [activeTemplateFixture()] : [],
    documentSources: [],
    drafts: [],
    trialVersions: [],
    multiTrialVersions: [],
    groups: [],
    previewRequest: null,
    propertyValues: new Map(),
    generationCreated: false,
    resultCollected: false,
    operations: []
  };
}

function generationPayload(space, spaceId = E2E_SPACE_ID) {
  const secondary = spaceId === E2E_SECOND_SPACE_ID;
  const format = space.activeTemplates[0]?.format || "docx";
  const jobId = secondary ? "document-job-e2e-secondary" : "document-job-e2e";
  const resultId = secondary
    ? "document-result-e2e-secondary"
    : "document-result-e2e";
  const units = space.entities.map((entity, position) => ({
    id: `${secondary ? "secondary-" : ""}output-e2e-${position + 1}`,
    position,
    state: "completed",
    outputName: `${entity.displayName}.${format}`
  }));
  const resultUrl = `/api/v1/spaces/${encodeURIComponent(spaceId)}/document-results/${encodeURIComponent(resultId)}`;
  return {
    job: {
      id: jobId,
      spaceId,
      templateTitle: "Личная карточка сотрудника",
      targetMode: "one_per_member",
      memberCount: units.length,
      expectedCount: units.length,
      generatedCount: units.length,
      failedCount: 0,
      state: "completed",
      units,
      archiveSha256: "e2e-archive-sha256",
      createdAt: "2026-07-15T09:00:00.000Z"
    },
    resultId,
    resultUrl,
    downloadUrl: `${resultUrl}/download`
  };
}

function sharedResultFixture(space, spaceId = E2E_SPACE_ID) {
  const secondary = spaceId === E2E_SECOND_SPACE_ID;
  return {
    id: secondary ? "document-result-e2e-secondary" : "document-result-e2e",
    templateTitle: "Личная карточка сотрудника",
    origin: "manual",
    spaceName: secondary ? "Отдел эксплуатации" : "Отдел разработки",
    targetMode: "one_per_member",
    generatedCount: space.entities.length,
    failedCount: 0,
    state: space.resultCollected ? "collected" : "new",
    format: space.activeTemplates[0]?.format || "docx",
    archiveSha256: "e2e-archive-sha256",
    availableAt: "2026-07-15T09:00:00.000Z"
  };
}

function structureReport(fileName, repeatTemplate = false, studentRosterTemplate = false, sourceSha256 = null) {
  const format = fileName.toLowerCase().endsWith(".xlsx") ? "xlsx" : "docx";
  const common = {
    fileName,
    format,
    sourceSha256: sourceSha256 || `e2e-${format}-source-sha256`,
    structureSha256: `e2e-${format}-structure-sha256`,
    truncated: false
  };
  if (format === "docx" && studentRosterTemplate) {
    const labels = ["№", "ФИО студента", "Тема научной работы", "Научный руководитель"];
    const elements = [
      ...labels.map((text, columnIndex) => ({
        id: `word/document.xml#paragraph:header-${columnIndex + 1}`,
        kind: "paragraph",
        part: "word/document.xml",
        index: columnIndex,
        text,
        runsTruncated: false,
        tableLocation: { tableIndex: 0, rowIndex: 0, columnIndex }
      })),
      ...labels.map((_text, columnIndex) => ({
        id: `word/document.xml#paragraph:data-${columnIndex + 1}`,
        kind: "paragraph",
        part: "word/document.xml",
        index: labels.length + columnIndex,
        text: "",
        runsTruncated: false,
        tableLocation: { tableIndex: 0, rowIndex: 1, columnIndex }
      }))
    ];
    return {
      ...common,
      summary: {
        paragraphs: elements.length,
        runs: elements.length,
        partsRead: 1,
        shownElements: elements.length,
        totalElements: elements.length
      },
      elements
    };
  }
  if (format === "xlsx") {
    return {
      ...common,
      summary: {
        sheets: 1,
        cells: 3,
        formulas: 1,
        shownElements: 3,
        totalElements: 3
      },
      elements: [
        {
          id: "xl/worksheets/sheet1.xml#cell:B2",
          kind: "cell",
          sheetName: "Сотрудники",
          sheetPath: "xl/worksheets/sheet1.xml",
          address: "B2",
          value: "ФИО сотрудника",
          formula: null
        },
        {
          id: "xl/worksheets/sheet1.xml#cell:C2",
          kind: "cell",
          sheetName: "Сотрудники",
          sheetPath: "xl/worksheets/sheet1.xml",
          address: "C2",
          value: "10",
          formula: null
        },
        {
          id: "xl/worksheets/sheet1.xml#cell:D2",
          kind: "cell",
          sheetName: "Сотрудники",
          sheetPath: "xl/worksheets/sheet1.xml",
          address: "D2",
          value: "20",
          formula: "C2*2"
        }
      ]
    };
  }
  return {
    ...common,
    summary: {
      paragraphs: 2,
      runs: 2,
      partsRead: 1,
      shownElements: 1,
      totalElements: 1
    },
    elements: [
      {
        id: "word/document.xml#paragraph:1",
        kind: "paragraph",
        part: "word/document.xml",
        index: 0,
        text: "ФИО: ______",
        runsTruncated: false,
        ...(repeatTemplate
          ? {
              tableLocation: {
                tableIndex: 0,
                rowIndex: 1,
                columnIndex: 0
              }
            }
          : {})
      }
    ]
  };
}

async function jsonBody(request) {
  try {
    return await request.postDataJSON();
  } catch {
    return {};
  }
}

function fieldFormatter(payload) {
  if (payload.personName) {
    const v2 = ["grammaticalCase", "gender", "familyNameRule"].some((key) => payload.personName[key] !== undefined);
    return {
      version: v2 ? 2 : 1,
      kind: "person-name.ru",
      sourceOrder: payload.personName.sourceOrder,
      pattern: payload.personName.pattern,
      ...(v2 ? { grammaticalCase: payload.personName.grammaticalCase || "nominative", gender: payload.personName.gender || "auto", familyNameRule: payload.personName.familyNameRule || "auto" } : {})
    };
  }
  if (payload.valueType === "number") {
    return {
      version: 1,
      kind: "number.ru",
      fractionDigits:
        payload.decimalPlaces === undefined ? null : payload.decimalPlaces
    };
  }
  if (payload.valueType === "integer") {
    return { version: 1, kind: "number.ru", fractionDigits: 0 };
  }
  if (payload.valueType === "date") return { version: 1, kind: "date.ru" };
  if (payload.valueType === "date-time") {
    return {
      version: 1,
      kind: "date-time.ru",
      timeZone: payload.timeZone || "Europe/Moscow"
    };
  }
  if (payload.valueType === "boolean") {
    return { version: 1, kind: "boolean.ru" };
  }
  return { version: 1, kind: "identity" };
}

function pathSpaceId(path) {
  return path.match(/^\/api\/v1\/spaces\/([^/]+)/)?.[1] || E2E_SPACE_ID;
}

export function createОформляторScenario(options = {}) {
  const primary = createSpaceState(
    options.employeeCount || 0,
    Boolean(options.activeTemplate)
  );
  const secondary = createSpaceState(
    options.secondaryEmployeeCount || 0,
    Boolean(options.secondaryActiveTemplate)
  );
  primary.operations = Array.isArray(options.operations)
    ? options.operations.map((operation) => ({ ...operation }))
    : [];
  secondary.operations = Array.isArray(options.secondaryOperations)
    ? options.secondaryOperations.map((operation) => ({ ...operation }))
    : [];
  if (options.activeTemplateRepeat && primary.activeTemplates[0]) {
    primary.activeTemplates[0].manifest = {
      version: 4,
      compatibilityLevel: "structured",
      repeats: [{ kind: "docx.repeat-row-contract" }]
    };
  }
  return {
    ...primary,
    primary,
    secondary,
    includeSecondSpace: Boolean(options.secondSpace),
    entityTypes: Array.isArray(options.entityTypes)
      ? options.entityTypes.map((type) => structuredClone(type))
      : [{ key: "person", label: "Человек", description: "Сотрудник" }],
    properties: Array.isArray(options.properties) ? options.properties.map((property) => structuredClone(property)) : [],
    failTrialRemaining: options.failTrialOnce ? 1 : 0,
    failOperationsRemaining: options.failOperationsOnce ? 1 : 0,
    operationRequests: [],
    importBodies: [],
    importRuns: [],
    importPreview: options.importPreview
      ? structuredClone(options.importPreview)
      : null,
    resultDownloadPaths: [],
    resultRequestPaths: [],
    resultListDelayMs: Number(options.resultListDelayOnceMs || 0),
    resultListDelayRemaining: options.resultListDelayOnceMs ? 1 : 0,
    resultListRequests: 0,
    directAnalyzeCalls: 0,
    draftRequests: [],
    fieldRequests: [],
    fieldUpdateRequests: [],
    fieldDeleteRequests: [],
    multiTrialBodies: [],
    groupMemberRequests: [],
    inspectedFileName: "Личная карточка.docx",
    format: "docx",
    repeatTemplate: Boolean(options.repeatTemplate),
    studentRosterTemplate: Boolean(options.studentRosterTemplate),
    sourceSha256: options.sourceSha256 || null
  };
}

export async function installОформляторApiMock(page, options = {}) {
  const state = createОформляторScenario(options);

  await page.route("**/e2e-template-preview.pdf", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: "%PDF-1.4\n%e2e\n"
    });
  });

  await page.route("**/readyz", async (route) => {
    await route.fulfill({
      status: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({ status: "ok" })
    });
  });

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const spaceId = decodeURIComponent(pathSpaceId(path));
    const space = spaceId === E2E_SECOND_SPACE_ID ? state.secondary : state.primary;
    let data;

    if (/\/operations$/.test(path) && method === "GET") {
      state.operationRequests.push({ method, path, spaceId });
      if (state.failOperationsRemaining > 0) {
        state.failOperationsRemaining -= 1;
        await route.fulfill({
          status: 500,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            error: { message: "Операции временно недоступны." },
            correlationId: "e2e-operations-error"
          })
        });
        return;
      }
      data = space.operations;
    } else if (path === "/api/v1/operations/readiness" && method === "GET") {
      data = {
        status: "ready",
        generatedAt: "2026-07-15T09:00:00.000Z",
        version: "0.1.0-e2e",
        summary: { ok: 2, warning: 0, error: 0, disabled: 0 },
        checks: [
          {
            id: "database",
            title: "Локальная база",
            state: "ok",
            required: true,
            summary: "База готова",
            detail: "Миграции применены, запись доступна.",
            remediation: null,
            data: {}
          },
          {
            id: "disk",
            title: "Хранилище файлов",
            state: "ok",
            required: true,
            summary: "Место доступно",
            detail: "Проверочная запись завершена.",
            remediation: null,
            data: { freeBytes: 10_737_418_240, totalBytes: 21_474_836_480, freePercent: 50 }
          }
        ]
      };
    } else if (path === "/api/v1/storage/usage" && method === "GET") {
      data = {
        objectCount: 8,
        objectBytes: 1_048_576,
        referencedCount: 8,
        referencedBytes: 1_048_576,
        cleanupCandidateCount: 0,
        cleanupCandidateBytes: 0,
        cutoff: "2026-07-09T09:00:00.000Z"
      };
    } else if (
      path === "/api/v1/knowledge/entity-types" &&
      method === "POST"
    ) {
      const payload = await jsonBody(request);
      const type = {
        key: `entity_type_e2e_${state.entityTypes.length + 1}`,
        label: payload.label,
        description: payload.description || null
      };
      state.entityTypes.push(type);
      data = type;
    } else if (path === "/api/v1/knowledge/entity-types") {
      data = state.entityTypes;
    } else if (
      path === "/api/v1/knowledge/property-definitions" &&
      method === "GET"
    ) {
      data = state.properties;
    } else if (
      path === "/api/v1/knowledge/property-definitions" &&
      method === "POST"
    ) {
      const payload = await jsonBody(request);
      const typeKey = payload.appliesTo?.[0] || "person";
      const definition = {
        key: `${typeKey}.e2e_field_${state.properties.length + 1}`,
        label: payload.label,
        valueType: payload.valueType || "string",
        sensitivity: payload.sensitivity || "personal",
        appliesTo: payload.appliesTo || ["person"],
        aliases: payload.aliases || [],
        validation: payload.validation || {},
        description: payload.description || null,
        unit: payload.unit || null
      };
      state.properties.push(definition);
      data = definition;
    } else if (
      /\/knowledge\/property-definitions\/[^/]+$/.test(path) &&
      method === "PUT"
    ) {
      const key = decodeURIComponent(path.split("/").pop());
      const payload = await jsonBody(request);
      const definition = state.properties.find((candidate) => candidate.key === key);
      if (definition) {
        if (payload.label !== undefined) definition.label = payload.label;
        if (payload.description !== undefined) definition.description = payload.description;
        if (payload.unit !== undefined) definition.unit = payload.unit;
        if (payload.sensitivity !== undefined) definition.sensitivity = payload.sensitivity;
        if (payload.aliases !== undefined) definition.aliases = payload.aliases;
        if (payload.validation !== undefined) {
          definition.validation = {
            ...(definition.validation || {}),
            ...payload.validation
          };
        }
      }
      data = definition;
    } else if (
      /\/knowledge\/property-definitions\/[^/]+\/group$/.test(path) &&
      method === "PUT"
    ) {
      const key = decodeURIComponent(path.split("/").at(-2));
      const payload = await jsonBody(request);
      const definition = state.properties.find((candidate) => candidate.key === key);
      if (definition) {
        definition.validation = {
          ...(definition.validation || {}),
          uiGroup: payload.uiGroup
        };
      }
      data = definition;
    } else if (path === "/api/v1/spaces") {
      data = [
        {
          id: E2E_SPACE_ID,
          name: "Отдел разработки",
          description: "Тестовый локальный раздел",
          entityCount: state.primary.entities.length,
          groupCount: state.primary.groups.filter((group) => group.status === "active").length
        },
        ...(state.includeSecondSpace
          ? [
              {
                id: E2E_SECOND_SPACE_ID,
                name: "Отдел эксплуатации",
                description: "Второй изолированный раздел",
                entityCount: state.secondary.entities.length,
                groupCount: state.secondary.groups.filter((group) => group.status === "active").length
              }
            ]
          : [])
      ];
    } else if (/\/employees$/.test(path) && method === "GET") {
      data = space.employees;
    } else if (/\/employees$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      const fields = (Array.isArray(payload.fields) ? payload.fields : []).map(
        (field, index) => {
          if (field.definition) {
            const definition = {
              key: `person.e2e_field_${state.properties.length + index + 1}`,
              label: field.definition.label,
              valueType: field.definition.valueType,
              sensitivity: "personal",
              appliesTo: ["person"],
              validation: {
                uiGroup: field.definition.uiGroup || "unassigned"
              }
            };
            state.properties.push(definition);
            return {
              propertyKey: definition.key,
              label: definition.label,
              valueType: definition.valueType,
              value: field.value,
              definition
            };
          }
          const definition = state.properties.find(
            (candidate) => candidate.key === field.propertyKey
          );
          return {
            propertyKey: field.propertyKey,
            label: definition?.label || "Поле",
            valueType: definition?.valueType || "string",
            value: field.value
          };
        }
      );
      const id = `employee-e2e-${space.employees.length + 1}`;
      const employee = {
        id,
        entityId: id,
        displayName: payload.displayName,
        status: payload.status || "active",
        fields
      };
      space.employees.push(employee);
      space.entities.push({
        entityId: id,
        displayName: employee.displayName,
        entityTypeKey: "person",
        entityTypeLabel: "Человек",
        status: employee.status
      });
      data = employee;
    } else if (/\/employees\/[^/]+$/.test(path) && method === "GET") {
      const id = decodeURIComponent(path.split("/").pop());
      data = space.employees.find((employee) => employee.id === id) || null;
    } else if (/\/groups\/[^/]+\/members$/.test(path) && method === "GET") {
      const groupId = decodeURIComponent(path.split("/").at(-2));
      const group = space.groups.find((candidate) => candidate.id === groupId);
      data = (group?.memberIds || []).map((entityId, position) => {
        const entity = space.entities.find((candidate) => candidate.entityId === entityId);
        return {
          entityId,
          position,
          displayName: entity?.displayName || entityId,
          entityTypeKey: entity?.entityTypeKey || "person",
          entityTypeLabel: entity?.entityTypeLabel || "Человек",
          status: entity?.status || "active"
        };
      });
    } else if (/\/groups\/[^/]+\/members$/.test(path) && method === "PUT") {
      const groupId = decodeURIComponent(path.split("/").at(-2));
      const payload = await jsonBody(request);
      const group = space.groups.find((candidate) => candidate.id === groupId);
      if (group) {
        group.memberIds = [...new Set(payload.entityIds || [])];
        group.memberCount = group.memberIds.length;
        const firstEntity = space.entities.find(
          (entity) => entity.entityId === group.memberIds[0]
        );
        group.entityTypeKey = firstEntity?.entityTypeKey || null;
        group.entityTypeLabel = firstEntity?.entityTypeLabel || null;
        group.version += 1;
      }
      state.groupMemberRequests.push({
        groupId,
        entityIds: [...new Set(payload.entityIds || [])]
      });
      data = (group?.memberIds || []).map((entityId, position) => {
        const entity = space.entities.find((candidate) => candidate.entityId === entityId);
        return {
          entityId,
          position,
          displayName: entity?.displayName || entityId,
          entityTypeKey: entity?.entityTypeKey || "person",
          entityTypeLabel: entity?.entityTypeLabel || "Человек",
          status: entity?.status || "active"
        };
      });
    } else if (/\/groups\/[^/]+$/.test(path) && method === "PUT") {
      const groupId = decodeURIComponent(path.split("/").pop());
      const payload = await jsonBody(request);
      const group = space.groups.find((candidate) => candidate.id === groupId);
      if (group) {
        if (payload.name !== undefined) group.name = payload.name;
        if (payload.description !== undefined) group.description = payload.description;
        if (payload.status !== undefined) group.status = payload.status;
        group.version += 1;
      }
      data = group;
    } else if (/\/groups$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      const group = {
        id: `group-e2e-${space.groups.length + 1}`,
        spaceId,
        key: `group_e2e_${space.groups.length + 1}`,
        name: payload.name,
        description: payload.description || null,
        status: "active",
        version: 1,
        memberCount: 0,
        entityTypeKey: null,
        entityTypeLabel: null,
        memberIds: []
      };
      space.groups.push(group);
      data = group;
    } else if (/\/groups$/.test(path) && method === "GET") {
      data = space.groups.map(({ memberIds: _memberIds, ...group }) => group);
    } else if (
      /\/knowledge\/entities\/[^/]+\/property-values$/.test(path) &&
      method === "GET"
    ) {
      const entityId = decodeURIComponent(path.split("/").at(-2));
      data = state.primary.propertyValues.get(entityId) || [];
    } else if (
      /\/knowledge\/entities\/[^/]+\/properties\/[^/]+$/.test(path) &&
      method === "PUT"
    ) {
      const entityId = decodeURIComponent(path.split("/").at(-3));
      const propertyKey = decodeURIComponent(path.split("/").pop());
      const payload = await jsonBody(request);
      const values = state.primary.propertyValues.get(entityId) || [];
      const record = {
        id: `property-value-e2e-${values.length + 1}`,
        entityId,
        propertyKey,
        propertyLabel:
          state.properties.find((property) => property.key === propertyKey)?.label ||
          propertyKey,
        value: payload.value,
        valueType:
          state.properties.find((property) => property.key === propertyKey)?.valueType ||
          "string",
        createdAt: "2026-07-28T06:00:00.000Z"
      };
      values.unshift(record);
      state.primary.propertyValues.set(entityId, values);
      data = record;
    } else if (/\/entities$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      const entity = {
        entityId: `entity-e2e-${space.entities.length + 1}`,
        displayName: payload.displayName,
        entityTypeKey: payload.entityTypeKey,
        entityTypeLabel:
          state.entityTypes.find((type) => type.key === payload.entityTypeKey)?.label ||
          payload.entityTypeKey,
        status: payload.status || "active"
      };
      space.entities.push(entity);
      data = entity;
    } else if (/\/entities$/.test(path) && method === "GET") {
      data = space.entities;
    } else if (/\/audience-snapshots$/.test(path) && method === "GET") {
      data = [];
    } else if (/\/active-templates$/.test(path)) {
      data = space.activeTemplates;
    } else if (/\/data-import\/preview$/.test(path) && method === "POST") {
      data =
        state.importPreview ||
        {
          fileName: url.searchParams.get("fileName") || "Сотрудники.csv",
          fileFormat: "csv",
          sourceSha256: "e2e-import-source-sha256",
          previewToken: "e2e-import-preview-token",
          headers: ["ФИО", "Табельный номер", "Должность"],
          columnCount: 3,
          rowCount: 2,
          rows: [
            {
              "ФИО": "Анна Смирнова",
              "Табельный номер": "T-001",
              "Должность": "Инженер"
            },
            {
              "ФИО": "Иван Петров",
              "Табельный номер": "T-002",
              "Должность": "Аналитик"
            }
          ],
          sampleRows: [
            {
              "ФИО": "Анна Смирнова",
              "Табельный номер": "T-001",
              "Должность": "Инженер"
            },
            {
              "ФИО": "Иван Петров",
              "Табельный номер": "T-002",
              "Должность": "Аналитик"
            }
          ]
        };
    } else if (/\/data-import\/plan$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      data = {
        createdCount: payload.rows?.length || 0,
        updatedCount: 0,
        unchangedCount: 0,
        failedCount: 0,
        errors: []
      };
    } else if (/\/data-import\/execute$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      state.importBodies.push(payload);
      const importedIds = [];
      for (const row of payload.rows || []) {
        const typeKey = payload.entityTypeKey || "person";
        const id =
          typeKey === "person"
            ? `imported-employee-${space.employees.length + 1}`
            : `imported-entity-${space.entities.length + 1}`;
        const displayName = row[payload.displayNameColumn];
        if (typeKey === "person") {
          space.employees.push({
            id,
            entityId: id,
            displayName,
            status: "active",
            fields: []
          });
        }
        space.entities.push({
          entityId: id,
          displayName,
          entityTypeKey: typeKey,
          entityTypeLabel:
            state.entityTypes.find((type) => type.key === typeKey)?.label || typeKey,
          status: "active"
        });
        importedIds.push(id);
      }
      if (payload.group?.name) {
        space.groups.push({
          id: `group-e2e-${space.groups.length + 1}`,
          spaceId,
          key: `group_e2e_${space.groups.length + 1}`,
          name: payload.group.name,
          description: payload.group.description || null,
          status: "active",
          version: 1,
          memberCount: importedIds.length,
          entityTypeKey: payload.entityTypeKey || "person",
          entityTypeLabel:
            state.entityTypes.find(
              (type) => type.key === (payload.entityTypeKey || "person")
            )?.label || payload.entityTypeKey || "Человек",
          memberIds: importedIds
        });
      }
      const result = {
        id: "data-import-run-e2e",
        state: "completed",
        fileName: payload.fileName,
        createdCount: payload.rows?.length || 0,
        updatedCount: 0,
        unchangedCount: 0,
        failedCount: 0,
        errors: [],
        groupName: payload.group?.name || null,
        createdAt: "2026-07-15T08:45:00.000Z"
      };
      state.importRuns = [result];
      data = result;
    } else if (/\/data-import\/runs$/.test(path) && method === "GET") {
      data = state.importRuns;
    } else if (
      path === "/api/v1/document-intake/inspect" &&
      method === "POST"
    ) {
      state.inspectedFileName =
        url.searchParams.get("fileName") || "Личная карточка.docx";
      state.format = state.inspectedFileName.toLowerCase().endsWith(".xlsx")
        ? "xlsx"
        : "docx";
      data = {
        fileName: state.inspectedFileName,
        format: state.format,
        decision: "accepted",
        sha256: state.sourceSha256 || `e2e-${state.format}-source-sha256`,
        issues: [],
        summary: {
          fileCount: 8,
          entryCount: 8,
          compressedBytes: 2048,
          uncompressedBytes: 8192,
          relationshipFiles: 1,
          externalRelationships: 0
        }
      };
    } else if (
      path === "/api/v1/document-intake/analyze" &&
      method === "POST"
    ) {
      state.directAnalyzeCalls += 1;
      data = structureReport(
        url.searchParams.get("fileName") || state.inspectedFileName,
        state.repeatTemplate,
        state.studentRosterTemplate,
        state.sourceSha256
      );
    } else if (/\/document-sources\/quarantine$/.test(path) && method === "POST") {
      const fileName = url.searchParams.get("fileName") || state.inspectedFileName;
      const format = fileName.toLowerCase().endsWith(".xlsx") ? "xlsx" : "docx";
      const record = {
        id: `document-source-${format}-e2e`,
        spaceId,
        fileName,
        format,
        decision: "accepted",
        sizeBytes: request.postDataBuffer()?.length || 1,
        sha256: state.sourceSha256 || `e2e-${format}-source-sha256`,
        createdAt: "2026-07-15T08:30:00.000Z"
      };
      space.documentSources = [record];
      data = record;
    } else if (/\/document-sources\/[^/]+\/draft$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      const sourceId = decodeURIComponent(path.split("/").at(-2));
      const source = space.documentSources.find((record) => record.id === sourceId);
      state.draftRequests.push({
        contentType: request.headers()["content-type"] || "",
        payload,
        sourceId
      });
      const sourceStructure = structureReport(
        source?.fileName || state.inspectedFileName,
        state.repeatTemplate,
        state.studentRosterTemplate,
        state.sourceSha256
      );
      let draft = space.drafts[0];
      if (!draft) {
        draft = {
          id: `template-draft-${spaceId}`,
          spaceId,
          sourceRecordId: sourceId,
          title: payload.title || "Личная карточка",
          status: "draft",
          format: sourceStructure.format,
          sourceSha256: sourceStructure.sourceSha256,
          structureSha256: sourceStructure.structureSha256,
          structure: sourceStructure,
          structureTruncated: false,
          repeatBinding: null,
          fields: []
        };
        space.drafts.push(draft);
      }
      data = draft;
    } else if (/\/document-sources$/.test(path)) {
      data = space.documentSources;
    } else if (/\/document-sources\/[^/]+$/.test(path) && method === "GET") {
      const sourceId = decodeURIComponent(path.split("/").pop());
      data = space.documentSources.find((record) => record.id === sourceId) || null;
    } else if (/\/template-drafts\/[^/]+\/fields\/[^/]+$/.test(path) && method === "PUT") {
      const payload = await jsonBody(request);
      const fieldId = decodeURIComponent(path.split("/").pop());
      const draftId = decodeURIComponent(path.split("/").at(-3));
      const draft = space.drafts.find((candidate) => candidate.id === draftId);
      const field = draft?.fields.find((candidate) => candidate.id === fieldId);
      state.fieldUpdateRequests.push({ fieldId, ...payload });
      if (field) {
        field.key = payload.key;
        field.label = payload.label;
        field.valueType = payload.valueType;
        field.required = Boolean(payload.required);
        field.formatter = fieldFormatter(payload);
        field.version = (field.version || 1) + 1;
      }
      data = { field };
    } else if (/\/template-drafts\/[^/]+\/fields\/[^/]+$/.test(path) && method === "DELETE") {
      const fieldId = decodeURIComponent(path.split("/").pop());
      const draftId = decodeURIComponent(path.split("/").at(-3));
      const draft = space.drafts.find((candidate) => candidate.id === draftId);
      const previousCount = draft?.fields.length || 0;
      if (draft) draft.fields = draft.fields.filter((field) => field.id !== fieldId);
      const remainingFieldCount = draft?.fields.length || 0;
      const repeatBindingCleared =
        previousCount > 0 &&
        remainingFieldCount === 0 &&
        Boolean(draft?.repeatBinding);
      if (repeatBindingCleared && draft) draft.repeatBinding = null;
      state.fieldDeleteRequests.push({ fieldId, draftId });
      data = { fieldId, remainingFieldCount, repeatBindingCleared };
    } else if (/\/template-drafts\/[^/]+\/fields$/.test(path) && method === "POST") {
      const payload = await jsonBody(request);
      state.fieldRequests.push(payload);
      const draft = space.drafts[0];
      const field = {
        id: `template-field-${draft.fields.length + 1}`,
        key: payload.key,
        label: payload.label,
        valueType: payload.valueType,
        required: Boolean(payload.required),
        elementId: payload.elementId,
        elementKind:
          draft.structure.elements.find((element) => element.id === payload.elementId)
            ?.kind || "paragraph",
        textRange: payload.textRange || null,
        formatter: fieldFormatter(payload),
        version: 1
      };
      draft.fields.push(field);
      if (payload.repeatRow) {
        draft.repeatBinding = {
          version: 1,
          kind: "docx.repeat-row",
          source: "audience.members",
          anchorElementId: payload.elementId,
          part: "word/document.xml",
          tableIndex: 0,
          rowIndex: 1
        };
      } else if (payload.repeatArea) {
        const elements = draft.structure.elements;
        const start =
          payload.repeatArea.selection === "range"
            ? elements.find(
                (element) => element.id === payload.repeatArea.startElementId
              )
            : elements[0];
        const end =
          payload.repeatArea.selection === "range"
            ? elements.find(
                (element) => element.id === payload.repeatArea.endElementId
              )
            : elements.at(-1);
        draft.repeatBinding = {
          version: 1,
          kind: "xlsx.repeat-row",
          source: "audience.members",
          selection: payload.repeatArea.selection,
          sheetName: "Сотрудники",
          sheetPath: "xl/worksheets/sheet1.xml",
          rowNumber: 2,
          startAddress: start.address,
          endAddress: end.address,
          startElementId: start.id,
          endElementId: end.id
        };
      }
      data = { field, repeatBinding: draft.repeatBinding };
    } else if (/\/template-drafts$/.test(path) && method === "GET") {
      data = space.drafts;
    } else if (/\/template-drafts\/[^/]+$/.test(path) && method === "GET") {
      const draftId = decodeURIComponent(path.split("/").pop());
      data = space.drafts.find((draft) => draft.id === draftId) || null;
    } else if (/\/template-drafts\/[^/]+\/trial-all$/.test(path) && method === "POST") {
      const draftId = decodeURIComponent(path.split("/").at(-2));
      const draft = space.drafts.find((candidate) => candidate.id === draftId);
      const payload = await jsonBody(request);
      const provided = new Set((payload.values || []).map((item) => item.fieldId));
      const missing = (draft?.fields || []).filter((field) => !provided.has(field.id));
      const extra = (payload.values || []).filter(
        (item) => !(draft?.fields || []).some((field) => field.id === item.fieldId)
      );
      if (missing.length > 0 || extra.length > 0) {
        await route.fulfill({
          status: 400,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            error: {
              message:
                "Состав полей черновика изменился после открытия формы. Обновите форму и повторите проверку."
            },
            correlationId: "e2e-stale-multi-trial"
          })
        });
        return;
      }
      state.multiTrialBodies.push(payload);
      const values = new Map(
        (payload.values || []).map((item) => [item.fieldId, item.value])
      );
      const version = {
        id: `template-multi-version-${space.multiTrialVersions.length + 1}`,
        versionNumber: space.multiTrialVersions.length + 1,
        format: draft?.format || "docx",
        fieldCount: draft?.fields.length || 0,
        fields: (draft?.fields || []).map((field) => ({
          fieldId: field.id,
          fieldKey: field.key,
          fieldLabel: field.label,
          readBackValue: String(values.get(field.id) ?? "")
        })),
        compiledSha256: "e2e-multi-compiled-sha256",
        trialSha256: "e2e-multi-trial-sha256"
      };
      space.multiTrialVersions.push(version);
      data = {
        version,
        verification: { fieldCount: version.fieldCount, allMatched: true },
        downloads: {
          compiled: "/api/v1/e2e/multi-compiled",
          trial: "/api/v1/e2e/multi-trial"
        }
      };
    } else if (/\/multi-test-versions$/.test(path) && method === "GET") {
      data = space.multiTrialVersions;
    } else if (/\/test-versions$/.test(path) && method === "GET") {
      data = space.trialVersions;
    } else if (/\/template-drafts\/[^/]+\/trial$/.test(path) && method === "POST") {
      if (state.failTrialRemaining > 0) {
        state.failTrialRemaining -= 1;
        await route.fulfill({
          status: 500,
          headers: { ...JSON_HEADERS, "x-correlation-id": "e2e-trial-error-id" },
          body: JSON.stringify({
            error: { message: "Пробная копия временно недоступна." },
            correlationId: "e2e-trial-error-id"
          })
        });
        return;
      }
      const payload = await jsonBody(request);
      const renderedValue = String(payload.value);
      const version = {
        id: `template-test-version-${space.trialVersions.length + 1}`,
        versionNumber: space.trialVersions.length + 1,
        format: state.format,
        renderedValue,
        compiledSha256: "e2e-compiled-sha256",
        trialSha256: "e2e-trial-sha256"
      };
      space.trialVersions.push(version);
      data = {
        version,
        verification: { renderedValue, readBackValue: renderedValue },
        downloads: {
          compiled: "/api/v1/e2e/compiled",
          trial: "/api/v1/e2e/trial"
        }
      };
    } else if (/\/template-(?:multi-)?test-versions\/[^/]+\/activate$/.test(path) && method === "POST") {
      const draft = space.drafts[0];
      const active = activeTemplateFixture(
        draft?.format || state.format,
        draft?.title || "Личная карточка сотрудника"
      );
      active.previewMode = "skipped";
      active.manifest = { ...(active.manifest || {}), previewMode: "skipped" };
      space.activeTemplates = [active];
      data = {
        active,
        previewUrl: null,
        compiledUrl: "/api/v1/e2e/compiled"
      };
    } else if (/\/template-(?:multi-)?test-versions\/[^/]+\/preview$/.test(path) && method === "POST") {
      space.previewRequest = {
        id: "template-preview-e2e",
        state: "ready",
        workerJobState: "completed",
        requestAttempt: 1,
        correlationId: "e2e-preview-correlation-id",
        previewSha256: "e2e-preview-sha256",
        converter: { converter: "LibreOffice" },
        versionKind: "single",
        fieldCount: 1
      };
      data = { request: space.previewRequest };
    } else if (/\/template-previews\/[^/]+\/activate$/.test(path) && method === "POST") {
      const draft = space.drafts[0];
      const active = activeTemplateFixture(
        draft?.format || state.format,
        draft?.title || "Личная карточка сотрудника"
      );
      space.activeTemplates = [active];
      data = {
        active,
        previewUrl: "/e2e-template-preview.pdf",
        compiledUrl: "/api/v1/e2e/compiled"
      };
    } else if (/\/template-previews\/[^/]+$/.test(path) && method === "GET") {
      data = {
        request: space.previewRequest,
        previewUrl: "/e2e-template-preview.pdf"
      };
    } else if (/\/audience-snapshots$/.test(path) && method === "POST") {
      data = {
        snapshot: {
          id: `audience-snapshot-e2e-${spaceId}`,
          memberCount: space.entities.length
        },
        plan: {
          documentCount: space.entities.length,
          targetMode: "one_per_member"
        }
      };
    } else if (/\/document-jobs\/preflight$/.test(path) && method === "POST") {
      data = {
        targetMode: "one_per_member",
        memberCount: space.entities.length,
        readyMemberCount: space.entities.length,
        missingMemberCount: 0,
        missingValueCount: 0,
        canStart: true,
        members: space.entities.map((entity, position) => ({
          position,
          displayName: entity.displayName,
          ready: true,
          missingRequired: []
        }))
      };
    } else if (/\/document-jobs$/.test(path) && method === "POST") {
      space.generationCreated = true;
      data = generationPayload(space, spaceId);
    } else if (/\/document-jobs$/.test(path) && method === "GET") {
      data = space.generationCreated ? [generationPayload(space, spaceId)] : [];
    } else if (/\/document-jobs\/[^/]+\/download$/.test(path) && method === "GET") {
      await route.fulfill({
        status: 200,
        headers: {
          "cache-control": "no-store",
          "content-disposition": 'attachment; filename="docomator-e2e.zip"',
          "content-type": "application/zip"
        },
        body: "PK\u0003\u0004e2e-zip"
      });
      return;
    } else if (/\/document-jobs\/[^/]+$/.test(path) && method === "GET") {
      data = generationPayload(space, spaceId);
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results\/[^/]+\/download$/.test(path) &&
      method === "GET"
    ) {
      state.resultRequestPaths.push(path);
      state.resultDownloadPaths.push(path);
      space.resultCollected = true;
      await route.fulfill({
        status: 200,
        headers: {
          "cache-control": "no-store",
          "content-disposition": 'attachment; filename="docomator-e2e.zip"',
          "content-type": "application/zip"
        },
        body: "PK\u0003\u0004e2e-zip"
      });
      return;
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results\/summary$/.test(path) &&
      method === "GET"
    ) {
      state.resultRequestPaths.push(path);
      const available = space.generationCreated && !space.resultCollected;
      data = {
        newCount: available ? 1 : 0,
        availableCount: available ? 1 : 0,
        collectedCount: space.resultCollected ? 1 : 0,
        automaticNewCount: 0,
        latestAvailableAt: space.generationCreated
          ? "2026-07-15T09:00:00.000Z"
          : null
      };
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results\/view-all$/.test(path) &&
      method === "POST"
    ) {
      state.resultRequestPaths.push(path);
      data = { changed: space.generationCreated && !space.resultCollected ? 1 : 0 };
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results\/[^/]+\/view$/.test(path) &&
      method === "POST"
    ) {
      state.resultRequestPaths.push(path);
      data = sharedResultFixture(space, spaceId);
      data.state = "viewed";
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results\/[^/]+$/.test(path) &&
      method === "DELETE"
    ) {
      state.resultRequestPaths.push(path);
      space.generationCreated = false;
      data = { id: path.split("/").pop(), state: "deleted" };
    } else if (
      /^\/api\/v1\/spaces\/[^/]+\/document-results$/.test(path) &&
      method === "GET"
    ) {
      state.resultRequestPaths.push(path);
      state.resultListRequests += 1;
      const filter = url.searchParams.get("state") || "available";
      const matchesFilter =
        filter === "all" ||
        (filter === "collected" && space.resultCollected) ||
        (["available", "new"].includes(filter) && !space.resultCollected);
      data = space.generationCreated && matchesFilter
        ? [sharedResultFixture(space, spaceId)]
        : [];
      if (state.resultListDelayRemaining > 0) {
        state.resultListDelayRemaining -= 1;
        await new Promise((resolve) => setTimeout(resolve, state.resultListDelayMs));
      }
    }

    if (data === undefined) {
      await route.fulfill({
        status: 404,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          error: { message: `E2E-маршрут не описан: ${method} ${path}` },
          correlationId: "e2e-unhandled-route"
        })
      });
      return;
    }

    await route.fulfill({
      status: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify(envelope(data))
    });
  });

  return state;
}
