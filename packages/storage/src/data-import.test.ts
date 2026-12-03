import assert from "node:assert/strict";
import test from "node:test";

import {
  DataImportConflictError,
  DataImportRegistry,
  type ExecuteDataImportInput
} from "./data-import.js";
import type { SqliteStore } from "./database.js";
import { KnowledgeNotFoundError, KnowledgeRegistry } from "./knowledge.js";
import { SpaceScopedKnowledgeRegistry } from "./space-scoped-knowledge.js";
import { SpaceRegistry } from "./spaces.js";
import { createMigratedTestStore } from "./test-helpers.js";

const NOW = "2026-07-15T10:00:00.000Z";

function context(correlationId: string) {
  return {
    correlationId,
    actorType: "test",
    actorId: "operator-1",
    now: NOW
  };
}

function employeeImport(
  rows: Array<Record<string, string>>,
  mappings: ExecuteDataImportInput["mappings"] = [
    {
      column: "Должность",
      createIfMissing: true,
      label: "Должность",
      valueType: "string"
    }
  ]
): ExecuteDataImportInput {
  return {
    fileName: "сотрудники.csv",
    fileFormat: "csv",
    sourceSha256: "a".repeat(64),
    identityColumn: "Табельный номер",
    displayNameColumn: "ФИО",
    headers: [
      "Табельный номер",
      "ФИО",
      ...mappings.map((mapping) => mapping.column)
    ],
    rows,
    mappings,
    group: { name: "Летний импорт" }
  };
}

function mutationCounts(store: SqliteStore) {
  return store.execute((database) => ({
    audit: Number(
      (database.prepare("SELECT COUNT(*) AS count FROM audit_log").get() as {
        count: number;
      }).count
    ),
    outbox: Number(
      (database.prepare("SELECT COUNT(*) AS count FROM domain_events").get() as {
        count: number;
      }).count
    ),
    runs: Number(
      (database.prepare("SELECT COUNT(*) AS count FROM data_import_runs").get() as {
        count: number;
      }).count
    )
  }));
}

test("keyless employee import plans without writes and creates personal fields and a named group", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const knowledge = new KnowledgeRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces, knowledge });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space")
    );
    const scopedKnowledge = new SpaceScopedKnowledgeRegistry(
      fixture.store,
      space.id,
      { spaces }
    );
    const input = employeeImport([
      {
        "Табельный номер": "001",
        "ФИО": "Иванов Иван Иванович",
        "Должность": "Инженер"
      },
      {
        "Табельный номер": "002",
        "ФИО": "Петрова Анна Сергеевна",
        "Должность": "Бухгалтер"
      }
    ]);

    const plan = imports.plan(space.id, input, context("corr-plan"));
    assert.deepEqual(
      {
        created: plan.createdCount,
        updated: plan.updatedCount,
        unchanged: plan.unchangedCount,
        failed: plan.failedCount
      },
      { created: 2, updated: 0, unchanged: 0, failed: 0 }
    );
    assert.equal(spaces.listEntities(space.id).length, 0);
    assert.equal(
      scopedKnowledge.listPropertyDefinitions().some((field) => field.label === "Должность"),
      false
    );
    assert.equal(spaces.listGroups(space.id).length, 0);

    const result = imports.execute(space.id, input, context("corr-execute"));
    assert.equal(result.createdCount, 2);
    assert.equal(result.failedCount, 0);
    assert.equal(result.groupName, "Летний импорт");
    const position = scopedKnowledge
      .listPropertyDefinitions()
      .find((field) => field.label === "Должность");
    assert.ok(position);
    assert.match(position.key, /^employee_field\.[a-f0-9]{32}$/u);
    assert.equal(position.sensitivity, "personal");
    assert.deepEqual(position.appliesTo, ["person"]);
    assert.match(spaces.listGroups(space.id)[0]?.key ?? "", /^employee_group\./u);

    const repeated = imports.execute(
      space.id,
      input,
      context("corr-execute-again")
    );
    assert.equal(repeated.createdCount, 0);
    assert.equal(repeated.updatedCount, 0);
    assert.equal(repeated.unchangedCount, 2);
    assert.equal(
      scopedKnowledge
        .listPropertyDefinitions()
        .filter((field) => field.label === "Должность").length,
      1
    );
  } finally {
    fixture.cleanup();
  }
});

test("same import field label is independent in two spaces", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const alpha = spaces.createSpace(
      { key: "alpha", name: "Альфа" },
      context("corr-alpha")
    );
    const beta = spaces.createSpace(
      { key: "beta", name: "Бета" },
      context("corr-beta")
    );
    const alphaKnowledge = new SpaceScopedKnowledgeRegistry(
      fixture.store,
      alpha.id,
      { spaces }
    );
    const betaKnowledge = new SpaceScopedKnowledgeRegistry(
      fixture.store,
      beta.id,
      { spaces }
    );

    imports.execute(
      alpha.id,
      employeeImport([
        {
          "Табельный номер": "001",
          "ФИО": "Иванов Иван",
          "Должность": "Инженер"
        }
      ]),
      context("corr-import-alpha")
    );
    imports.execute(
      beta.id,
      {
        ...employeeImport([
          {
            "Табельный номер": "001",
            "ФИО": "Иванов Иван",
            "Должность": "Бухгалтер"
          }
        ]),
        sourceSha256: "b".repeat(64)
      },
      context("corr-import-beta")
    );

    const alphaField = alphaKnowledge
      .listPropertyDefinitions()
      .find((field) => field.label === "Должность");
    const betaField = betaKnowledge
      .listPropertyDefinitions()
      .find((field) => field.label === "Должность");
    assert.ok(alphaField);
    assert.ok(betaField);
    assert.notEqual(alphaField.id, betaField.id);
    assert.notEqual(alphaField.key, betaField.key);
    assert.throws(
      () => alphaKnowledge.getPropertyDefinition(betaField.key),
      KnowledgeNotFoundError
    );
    assert.throws(
      () => betaKnowledge.getPropertyDefinition(alphaField.key),
      KnowledgeNotFoundError
    );
    assert.equal(spaces.listEntities(alpha.id).length, 1);
    assert.equal(spaces.listEntities(beta.id).length, 1);
  } finally {
    fixture.cleanup();
  }
});

test("duplicate identity returns typed coordinates and preview leaves no data", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space")
    );
    const plan = imports.plan(
      space.id,
      employeeImport([
        {
          "Табельный номер": "001",
          "ФИО": "Иванов Иван",
          "Должность": "Инженер"
        },
        {
          "Табельный номер": "001",
          "ФИО": "Петров Пётр",
          "Должность": "Мастер"
        }
      ]),
      context("corr-plan")
    );

    assert.equal(plan.createdCount, 1);
    assert.equal(plan.failedCount, 1);
    assert.deepEqual(
      {
        code: plan.errors[0]?.code,
        column: plan.errors[0]?.column,
        rawValue: plan.errors[0]?.rawValue,
        severity: plan.errors[0]?.severity,
        repair: plan.errors[0]?.repair.kind
      },
      {
        code: "duplicate_identity",
        column: "Табельный номер",
        rawValue: "001",
        severity: "error",
        repair: "choose_identity_column"
      }
    );
    assert.equal(spaces.listEntities(space.id).length, 0);
  } finally {
    fixture.cleanup();
  }
});

test("repeated columns coalesce equal and blank values while conflicting cells stay repairable and space isolated", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const alpha = spaces.createSpace({ key: "repeat-a", name: "A" }, context("space-a"));
    const beta = spaces.createSpace({ key: "repeat-b", name: "B" }, context("space-b"));
    const mappings = ["Должность", "Должность #2"].map((column) => ({ column, createIfMissing: true, label: "Должность", valueType: "string" }));
    const input = { ...employeeImport([
      { "Табельный номер": "001", "ФИО": "Иванов Иван", "Должность": "Инженер", "Должность #2": "Инженер" },
      { "Табельный номер": "002", "ФИО": "Петров Пётр", "Должность": "", "Должность #2": "Мастер" },
      { "Табельный номер": "003", "ФИО": "Сидоров Сидор", "Должность": "Инженер", "Должность #2": "Мастер" }
    ], mappings), sourceRowNumbers: [5, 9, 17] };
    const betaInput = employeeImport([{ "Табельный номер": "001", "ФИО": "Иванов Иван", "Должность": "Начальник" }]);
    imports.execute(beta.id, betaInput, context("execute-beta"));
    const beforePlan = mutationCounts(fixture.store);
    const plan = imports.plan(alpha.id, input, context("plan-repeat"));
    assert.equal(plan.createdCount, 2);
    assert.equal(plan.failedCount, 1);
    assert.deepEqual(mutationCounts(fixture.store), beforePlan);
    assert.equal(plan.errors[0]?.code, "conflicting_property_value");
    assert.equal(plan.errors[0]?.rowNumber, 17);
    assert.equal(plan.errors[0]?.column, "Должность #2");
    assert.equal(plan.errors[0]?.rawValue, "Мастер");
    assert.equal(plan.errors[0]?.repair.kind, "edit_cell");
    const result = imports.execute(alpha.id, input, context("execute-repeat"));
    assert.equal(result.propertyValueCount, 2);
    assert.equal(spaces.listEntities(alpha.id).length, 2);
    assert.equal(spaces.listEntities(beta.id).length, 1);
    assert.equal(imports.execute(beta.id, betaInput, context("beta-unchanged")).unchangedCount, 1);
    const repeated = imports.execute(alpha.id, input, context("repeat-again"));
    assert.equal(repeated.unchangedCount, 2);
    assert.equal(repeated.propertyValueCount, 0);
  } finally { fixture.cleanup(); }
});

test("identical duplicate rows are skipped once and an invalid row does not reserve the key", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const space = spaces.createSpace({ key: "duplicate-safe", name: "Повторы" }, context("space"));
    const row = { "Табельный номер": "001", "ФИО": "Иванов Иван", "Возраст": "42" };
    const input = employeeImport([
      { ...row, "Возраст": "не число" }, row, { ...row }
    ], [{ column: "Возраст", createIfMissing: true, label: "Возраст", valueType: "integer" }]);
    const result = imports.execute(space.id, input, context("execute"));
    assert.equal(result.createdCount, 1);
    assert.equal(result.failedCount, 1);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.errors[0]?.code, "invalid_integer");
    assert.equal(spaces.listEntities(space.id).length, 1);
  } finally { fixture.cleanup(); }
});

test("invalid number is reported by machine code without parsing its message", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space-number")
    );
    const input: ExecuteDataImportInput = {
      ...employeeImport(
        [
          {
            "Табельный номер": "001",
            "ФИО": "Иванов Иван",
            "Должность": "не число"
          }
        ],
        [
          {
            column: "Должность",
            createIfMissing: true,
            label: "Стаж",
            valueType: "number"
          }
        ]
      )
    };
    const plan = imports.plan(space.id, input, context("corr-plan-number"));
    assert.equal(plan.failedCount, 1);
    assert.equal(plan.errors[0]?.code, "invalid_number");
    assert.equal(plan.errors[0]?.column, "Должность");
    assert.equal(plan.errors[0]?.rawValue, "не число");
    assert.match(plan.errors[0]?.propertyKey ?? "", /^employee_field\./u);
    assert.equal(plan.errors[0]?.repair.kind, "change_field_type");
  } finally {
    fixture.cleanup();
  }
});

test("blank cells do not clear values and a failed new row is rolled back", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const knowledge = new KnowledgeRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces, knowledge });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space")
    );
    const scopedKnowledge = new SpaceScopedKnowledgeRegistry(
      fixture.store,
      space.id,
      { spaces }
    );
    const employmentStatus = scopedKnowledge.createPropertyDefinition(
      {
        key: "person.employment_status",
        label: "Состояние",
        valueType: "enum",
        appliesTo: ["person"],
        sensitivity: "personal",
        validation: { enum: ["Работает"] }
      },
      context("corr-field")
    );
    const mappings = [
      {
        column: "Должность",
        createIfMissing: true,
        label: "Должность",
        valueType: "string"
      },
      {
        column: "Состояние",
        propertyKey: employmentStatus.key
      }
    ];
    const firstInput: ExecuteDataImportInput = {
      ...employeeImport(
        [
          {
            "Табельный номер": "001",
            "ФИО": "Иванов Иван",
            "Должность": "Инженер",
            "Состояние": "Работает"
          }
        ],
        mappings
      ),
      headers: ["Табельный номер", "ФИО", "Должность", "Состояние"]
    };
    const first = imports.execute(space.id, firstInput, context("corr-first"));
    assert.equal(first.createdCount, 1);
    const employeeId = spaces.listEntities(space.id)[0]?.entityId;
    assert.ok(employeeId);
    const position = scopedKnowledge
      .listPropertyDefinitions()
      .find((field) => field.label === "Должность");
    assert.ok(position);

    const blankUpdate: ExecuteDataImportInput = {
      ...firstInput,
      rows: [
        {
          "Табельный номер": "001",
          "ФИО": "Иванов Иван",
          "Должность": "",
          "Состояние": ""
        }
      ]
    };
    const unchanged = imports.execute(
      space.id,
      blankUpdate,
      context("corr-blank-update")
    );
    assert.equal(unchanged.unchangedCount, 1);
    assert.equal(
      scopedKnowledge.listPropertyValueHistory(employeeId, {
        propertyKey: position.key
      })[0]?.value,
      "Инженер"
    );

    const invalidNewRow: ExecuteDataImportInput = {
      ...firstInput,
      rows: [
        {
          "Табельный номер": "002",
          "ФИО": "Ошибочная запись",
          "Должность": "Мастер",
          "Состояние": "Уволен"
        }
      ]
    };
    const failed = imports.execute(
      space.id,
      invalidNewRow,
      context("corr-invalid")
    );
    assert.equal(failed.failedCount, 1);
    assert.equal(failed.createdCount, 0);
    assert.equal(spaces.listEntities(space.id).length, 1);
    assert.equal(failed.errors[0]?.code, "property_value_invalid");
    assert.equal(failed.errors[0]?.column, "Состояние");
    assert.equal(failed.errors[0]?.rawValue, "Уволен");
    assert.equal(failed.errors[0]?.propertyKey, employmentStatus.key);
  } finally {
    fixture.cleanup();
  }
});

test("group conflict is validated before rows and leaves history, audit and outbox unchanged", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space")
    );
    for (const key of ["first-group", "second-group"]) {
      spaces.createGroup(
        space.id,
        { key, name: "Одинаковая группа" },
        context(`corr-${key}`)
      );
    }
    const before = mutationCounts(fixture.store);
    const input: ExecuteDataImportInput = {
      ...employeeImport([
        {
          "Табельный номер": "001",
          "ФИО": "Иванов Иван",
          "Должность": "Инженер"
        }
      ]),
      group: { name: "Одинаковая группа" }
    };

    assert.throws(
      () => imports.execute(space.id, input, context("corr-import")),
      DataImportConflictError
    );
    assert.equal(spaces.listEntities(space.id).length, 0);
    assert.equal(imports.list(space.id).length, 0);
    assert.deepEqual(mutationCounts(fixture.store), before);
  } finally {
    fixture.cleanup();
  }
});

test("finalization failure rolls back imported rows, history, audit and outbox", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const knowledge = new KnowledgeRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces, knowledge });
    const space = spaces.createSpace(
      { key: "staff", name: "Сотрудники" },
      context("corr-space")
    );
    const scopedKnowledge = new SpaceScopedKnowledgeRegistry(
      fixture.store,
      space.id,
      { spaces }
    );
    const before = mutationCounts(fixture.store);
    fixture.store.execute((database) =>
      database.exec(`
        CREATE TRIGGER reject_data_import_run
        BEFORE INSERT ON data_import_runs
        BEGIN
          SELECT RAISE(ABORT, 'forced import finalization failure');
        END;
      `)
    );

    assert.throws(
      () =>
        imports.execute(
          space.id,
          employeeImport([
            {
              "Табельный номер": "001",
              "ФИО": "Иванов Иван",
              "Должность": "Инженер"
            }
          ]),
          context("corr-import")
        ),
      /forced import finalization failure/u
    );
    assert.equal(spaces.listEntities(space.id).length, 0);
    assert.equal(imports.list(space.id).length, 0);
    assert.equal(
      scopedKnowledge
        .listPropertyDefinitions()
        .some((field) => field.label === "Должность"),
      false
    );
    assert.deepEqual(mutationCounts(fixture.store), before);
  } finally {
    fixture.cleanup();
  }
});

test("parses flexible date and number formats from Excel and clipboard", () => {
  const fixture = createMigratedTestStore();
  try {
    const spaces = new SpaceRegistry(fixture.store);
    const imports = new DataImportRegistry(fixture.store, { spaces });
    const space = spaces.createSpace(
      { key: "staff-dates", name: "Сотрудники и даты" },
      context("corr-space-dates")
    );
    const input: ExecuteDataImportInput = {
      ...employeeImport(
        [
          {
            "Табельный номер": "001",
            "ФИО": "Иванов Иван",
            "Оклад": "150 000,50 ₽",
            "Дата приема": "1.5.2024"
          },
          {
            "Табельный номер": "002",
            "ФИО": "Петрова Анна",
            "Оклад": "1,250.00",
            "Дата приема": "21/08/26"
          },
          {
            "Табельный номер": "003",
            "ФИО": "Сидоров Петр",
            "Оклад": "75 000 руб.",
            "Дата приема": "2024-11-15T10:30:00.000Z"
          }
        ],
        [
          {
            column: "Оклад",
            createIfMissing: true,
            label: "Оклад",
            valueType: "number"
          },
          {
            column: "Дата приема",
            createIfMissing: true,
            label: "Дата приема",
            valueType: "date"
          }
        ]
      )
    };
    const result = imports.execute(space.id, input, context("corr-import-dates"));
    assert.equal(result.createdCount, 3);
    assert.equal(result.failedCount, 0);
  } finally {
    fixture.cleanup();
  }
});
