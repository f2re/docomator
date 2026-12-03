import type { FastifyInstance, FastifyRequest } from "fastify";

import { DocumentPreflightRegistry, toJsonValue, type ValidateDocumentFieldValue } from "@docomator/storage";
import { normalizeScalarValueForRendering, PersonNameDeclensionError, TemplateCompilerError } from "@docomator/template-compiler";

import { correlationId } from "./request-context.js";

interface SpaceParams {
  spaceId: string;
}

interface PreflightBody {
  activeReleaseId: string;
  snapshotId: string;
}

const idSchema = {
  type: "string",
  minLength: 1,
  maxLength: 160
} as const;

function responseEnvelope<T>(request: FastifyRequest, data: T) {
  return { data, correlationId: correlationId(request) };
}

export const validateDocumentFieldValue: ValidateDocumentFieldValue = (field, value) => {
  try {
    normalizeScalarValueForRendering(field.valueType, value, field.formatter);
    return null;
  } catch (error) {
    if (!(error instanceof TemplateCompilerError)) throw error;
    return {
      code: error.code,
      message: error.userMessage,
      ...(error instanceof PersonNameDeclensionError ? { details: toJsonValue(error.details) } : {})
    };
  }
};

export function registerDocumentPreflightRoutes(
  app: FastifyInstance,
  registry: DocumentPreflightRegistry
): void {
  app.post<{ Params: SpaceParams; Body: PreflightBody }>(
    "/api/v1/spaces/:spaceId/document-jobs/preflight",
    {
      schema: {
        params: {
          type: "object",
          additionalProperties: false,
          required: ["spaceId"],
          properties: { spaceId: idSchema }
        },
        body: {
          type: "object",
          additionalProperties: false,
          required: ["activeReleaseId", "snapshotId"],
          properties: {
            activeReleaseId: idSchema,
            snapshotId: idSchema
          }
        }
      }
    },
    async (request, reply) => {
      const result = registry.inspect(
        request.params.spaceId,
        request.body.activeReleaseId,
        request.body.snapshotId,
        validateDocumentFieldValue
      );
      reply.header("cache-control", "no-store");
      return responseEnvelope(request, result);
    }
  );
}
