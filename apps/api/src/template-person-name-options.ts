import {
  parseScalarFormatter,
  PERSON_NAME_CASES,
  type FamilyNameRule,
  type PersonNameCase,
  type PersonNameGender
} from "@docomator/template-compiler";

export interface PersonNameOptions {
  sourceOrder: "family-given-patronymic" | "given-patronymic-family" | "family-given" | "given-family";
  pattern: string;
  grammaticalCase?: PersonNameCase;
  gender?: PersonNameGender;
  familyNameRule?: FamilyNameRule;
}

export const personNameOptionsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["sourceOrder", "pattern"],
  properties: {
    sourceOrder: {
      type: "string",
      enum: ["family-given-patronymic", "given-patronymic-family", "family-given", "given-family"]
    },
    pattern: { type: "string", minLength: 1, maxLength: 160 },
    grammaticalCase: { type: "string", enum: PERSON_NAME_CASES },
    gender: { type: "string", enum: ["auto", "male", "female"] },
    familyNameRule: { type: "string", enum: ["auto", "indeclinable", "noun", "adjective"] }
  }
} as const;

export function personNameFormatter(valueType: "string" | "text" | "enum" | "number" | "integer" | "boolean" | "date" | "date-time", options: PersonNameOptions) {
  // Existing requests keep their immutable v1 formatting behavior. A case or
  // explicit rule opts in to the v2 declension contract stored in the release.
  return parseScalarFormatter(valueType, {
    version: options.grammaticalCase === undefined && options.gender === undefined && options.familyNameRule === undefined ? 1 : 2,
    kind: "person-name.ru",
    ...options
  });
}
