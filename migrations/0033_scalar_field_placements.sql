-- A field ID identifies one placement; its key identifies a reusable data source.
-- Preserve every historical row and immutable tested/released contract verbatim.
-- Rebuild only the three source-key uniqueness constraints; coordinates and IDs
-- remain unique. Foreign keys stay enabled and are checked before commit.
-- SAVEPOINT also makes direct SQL application atomic outside the migration runner.

SAVEPOINT scalar_field_placements;
PRAGMA defer_foreign_keys = ON;

CREATE TEMP TABLE migration0033_template_draft_fields AS SELECT * FROM template_draft_fields;
CREATE TEMP TABLE migration0033_template_multi_test_version_fields AS SELECT * FROM template_multi_test_version_fields;
CREATE TEMP TABLE migration0033_template_release_candidate_fields AS SELECT * FROM template_release_candidate_fields;

DROP TABLE template_release_candidate_fields;
DROP TABLE template_multi_test_version_fields;
DROP TABLE template_draft_fields;

CREATE TABLE template_draft_fields (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL REFERENCES template_drafts(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (
    value_type IN ('string', 'text', 'number', 'integer', 'boolean', 'date', 'date-time')
  ),
  required INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1)),
  element_id TEXT NOT NULL,
  element_kind TEXT NOT NULL CHECK (element_kind IN ('paragraph', 'cell')),
  binding_json TEXT NOT NULL,
  original_preview TEXT NOT NULL DEFAULT '',
  structure_sha256 TEXT NOT NULL CHECK (length(structure_sha256) = 64),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by TEXT,
  correlation_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, formatter_json TEXT NOT NULL
  DEFAULT '{"version":1,"kind":"legacy"}'
  CHECK (
    json_valid(formatter_json)
    AND json_type(formatter_json) = 'object'
    AND length(CAST(formatter_json AS BLOB)) <= 2000
  ),
  UNIQUE(draft_id, element_id)
);

INSERT INTO template_draft_fields(id, draft_id, field_key, label, value_type, required, element_id, element_kind, binding_json, original_preview, structure_sha256, version, created_by, correlation_id, created_at, updated_at, formatter_json)
SELECT id, draft_id, field_key, label, value_type, required, element_id, element_kind, binding_json, original_preview, structure_sha256, version, created_by, correlation_id, created_at, updated_at, formatter_json FROM migration0033_template_draft_fields;

CREATE TABLE template_multi_test_version_fields (
  test_version_id TEXT NOT NULL REFERENCES template_multi_test_versions(id) ON DELETE CASCADE,
  field_id TEXT NOT NULL REFERENCES template_draft_fields(id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  field_key TEXT NOT NULL,
  field_label TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (
    value_type IN ('string', 'text', 'number', 'integer', 'boolean', 'date', 'date-time')
  ),
  required INTEGER NOT NULL CHECK (required IN (0, 1)),
  binding_json TEXT NOT NULL,
  technical_binding_json TEXT NOT NULL,
  sample_value_json TEXT NOT NULL,
  rendered_value TEXT NOT NULL,
  read_back_value TEXT NOT NULL,
  verification_json TEXT NOT NULL, formatter_json TEXT NOT NULL
  DEFAULT '{"version":1,"kind":"legacy"}'
  CHECK (
    json_valid(formatter_json)
    AND json_type(formatter_json) = 'object'
    AND length(CAST(formatter_json AS BLOB)) <= 2000
  ),
  PRIMARY KEY(test_version_id, field_id),
  UNIQUE(test_version_id, ordinal)
);

INSERT INTO template_multi_test_version_fields(test_version_id, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, sample_value_json, rendered_value, read_back_value, verification_json, formatter_json)
SELECT test_version_id, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, sample_value_json, rendered_value, read_back_value, verification_json, formatter_json FROM migration0033_template_multi_test_version_fields;

CREATE TABLE template_release_candidate_fields (
  candidate_id TEXT NOT NULL REFERENCES template_release_candidates(id),
  field_id TEXT NOT NULL REFERENCES template_draft_fields(id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  field_key TEXT NOT NULL,
  field_label TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (
    value_type IN ('string', 'text', 'number', 'integer', 'boolean', 'date', 'date-time')
  ),
  required INTEGER NOT NULL CHECK (required IN (0, 1)),
  binding_json TEXT NOT NULL,
  technical_binding_json TEXT NOT NULL, formatter_json TEXT NOT NULL
  DEFAULT '{"version":1,"kind":"legacy"}'
  CHECK (
    json_valid(formatter_json)
    AND json_type(formatter_json) = 'object'
    AND length(CAST(formatter_json AS BLOB)) <= 2000
  ),
  PRIMARY KEY(candidate_id, field_id),
  UNIQUE(candidate_id, ordinal)
);

INSERT INTO template_release_candidate_fields(candidate_id, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, formatter_json)
SELECT candidate_id, field_id, ordinal, field_key, field_label, value_type, required, binding_json, technical_binding_json, formatter_json FROM migration0033_template_release_candidate_fields;

CREATE INDEX idx_template_draft_fields_draft
  ON template_draft_fields(draft_id, created_at, id);

CREATE TRIGGER trg_template_draft_fields_structure_insert
BEFORE INSERT ON template_draft_fields
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM template_drafts d
      WHERE d.id = NEW.draft_id
        AND d.structure_sha256 = NEW.structure_sha256
        AND d.status = 'draft'
    )
    THEN RAISE(ABORT, 'template draft field must match the current structure')
  END;
END;

CREATE INDEX idx_template_multi_test_version_fields_version
  ON template_multi_test_version_fields(test_version_id, ordinal, field_id);

CREATE TRIGGER trg_template_multi_test_field_insert
BEFORE INSERT ON template_multi_test_version_fields
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM template_multi_test_versions v
      JOIN template_draft_fields f ON f.draft_id = v.draft_id
      WHERE v.id = NEW.test_version_id
        AND f.id = NEW.field_id
        AND f.field_key = NEW.field_key
        AND f.label = NEW.field_label
        AND f.value_type = NEW.value_type
        AND f.required = NEW.required
        AND f.binding_json = NEW.binding_json
        AND f.formatter_json = NEW.formatter_json
    )
    THEN RAISE(ABORT, 'multi-field tested field must belong to the same draft')
  END;
END;

CREATE TRIGGER trg_template_multi_test_field_release_candidate
AFTER INSERT ON template_multi_test_version_fields
BEGIN
  INSERT INTO template_release_candidate_fields(
    candidate_id, field_id, ordinal, field_key, field_label,
    value_type, required, binding_json, formatter_json, technical_binding_json
  ) VALUES (
    NEW.test_version_id, NEW.field_id, NEW.ordinal, NEW.field_key, NEW.field_label,
    NEW.value_type, NEW.required, NEW.binding_json, NEW.formatter_json,
    NEW.technical_binding_json
  );
END;

CREATE TRIGGER trg_template_multi_test_fields_immutable_delete
BEFORE DELETE ON template_multi_test_version_fields
BEGIN
  SELECT RAISE(ABORT, 'multi-field tested fields are immutable');
END;

CREATE TRIGGER trg_template_multi_test_fields_immutable_update
BEFORE UPDATE ON template_multi_test_version_fields
BEGIN
  SELECT RAISE(ABORT, 'multi-field tested fields are immutable');
END;

CREATE INDEX idx_template_release_candidate_fields_candidate
  ON template_release_candidate_fields(candidate_id, ordinal, field_id);

CREATE TRIGGER trg_template_release_candidate_field_insert
BEFORE INSERT ON template_release_candidate_fields
BEGIN
  SELECT CASE
    WHEN EXISTS (
      SELECT 1
      FROM template_release_candidates c
      WHERE c.id = NEW.candidate_id
        AND c.kind = 'single'
    ) AND NOT EXISTS (
      SELECT 1
      FROM template_release_candidates c
      JOIN template_test_versions v
        ON v.id = c.id
       AND v.field_id = NEW.field_id
      JOIN template_draft_fields f
        ON f.id = v.field_id
       AND f.draft_id = c.draft_id
      WHERE c.id = NEW.candidate_id
        AND NEW.ordinal = 0
        AND f.field_key = NEW.field_key
        AND f.label = NEW.field_label
        AND f.value_type = NEW.value_type
        AND f.required = NEW.required
        AND f.binding_json = NEW.binding_json
        AND f.formatter_json = NEW.formatter_json
        AND v.technical_binding_json = NEW.technical_binding_json
    )
    THEN RAISE(ABORT, 'single release candidate field must match its tested version')
  END;
  SELECT CASE
    WHEN EXISTS (
      SELECT 1
      FROM template_release_candidates c
      WHERE c.id = NEW.candidate_id
        AND c.kind = 'multi'
    ) AND NOT EXISTS (
      SELECT 1
      FROM template_release_candidates c
      JOIN template_multi_test_version_fields f
        ON f.test_version_id = c.id
       AND f.field_id = NEW.field_id
      WHERE c.id = NEW.candidate_id
        AND f.ordinal = NEW.ordinal
        AND f.field_key = NEW.field_key
        AND f.field_label = NEW.field_label
        AND f.value_type = NEW.value_type
        AND f.required = NEW.required
        AND f.binding_json = NEW.binding_json
        AND f.formatter_json = NEW.formatter_json
        AND f.technical_binding_json = NEW.technical_binding_json
    )
    THEN RAISE(ABORT, 'multi release candidate field must match its tested version')
  END;
END;

CREATE TRIGGER trg_template_release_candidate_fields_immutable_delete
BEFORE DELETE ON template_release_candidate_fields
BEGIN
  SELECT RAISE(ABORT, 'template release candidate fields are immutable');
END;

CREATE TRIGGER trg_template_release_candidate_fields_immutable_update
BEFORE UPDATE ON template_release_candidate_fields
BEGIN
  SELECT RAISE(ABORT, 'template release candidate fields are immutable');
END;

CREATE TEMP TABLE migration0033_foreign_key_guard (violations INTEGER NOT NULL CHECK (violations = 0));
INSERT INTO migration0033_foreign_key_guard SELECT COUNT(*) FROM pragma_foreign_key_check;
DROP TABLE migration0033_foreign_key_guard;
DROP TABLE migration0033_template_draft_fields;
DROP TABLE migration0033_template_multi_test_version_fields;
DROP TABLE migration0033_template_release_candidate_fields;

RELEASE scalar_field_placements;
