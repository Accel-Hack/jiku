import YAML from "yaml";
import type { BlockOf, SpecDocument } from "../document";

export type OpenApiExportOptions = {
  title?: string;
  version?: string;
  format?: "json" | "yaml";
};

export type OpenApiExportResult = {
  document: Record<string, unknown>;
  text: string;
  operationCount: number;
};

function buildOperationObject(block: BlockOf<"api_operation">): Record<string, unknown> {
  const op: Record<string, unknown> = {
    operationId: block.id,
    summary: block.title,
  };
  if (block.description) op.description = block.description;
  if (block.authentication) op["x-jiku-authentication"] = block.authentication;
  if (block.parameters && block.parameters.length > 0) {
    op.parameters = block.parameters.map((param) => {
      const entry: Record<string, unknown> = {
        name: param.name,
        in: param.in,
        required: param.required,
        schema: { type: param.type },
      };
      if (param.description) entry.description = param.description;
      if (param.example !== undefined) entry.example = param.example;
      return entry;
    });
  }
  if (block.request_body) {
    const rbContent: Record<string, unknown> = {};
    for (const [mediaType, media] of Object.entries(block.request_body.content)) {
      const item: Record<string, unknown> = { schema: media.schema };
      if (media.example !== undefined) item.example = media.example;
      rbContent[mediaType] = item;
    }
    const rb: Record<string, unknown> = { content: rbContent };
    if (block.request_body.description) rb.description = block.request_body.description;
    if (block.request_body.required !== undefined) rb.required = block.request_body.required;
    op.requestBody = rb;
  }

  const responses: Record<string, unknown> = {};
  for (const [status, res] of Object.entries(block.responses)) {
    const resObj: Record<string, unknown> = { description: res.description };
    if (res.headers && res.headers.length > 0) {
      const headers: Record<string, unknown> = {};
      for (const h of res.headers) {
        headers[h.name] = {
          ...(h.description ? { description: h.description } : {}),
          schema: { type: h.type },
          ...(h.example !== undefined ? { example: h.example } : {}),
        };
      }
      resObj.headers = headers;
    }
    if (res.content) {
      const resContent: Record<string, unknown> = {};
      for (const [mediaType, media] of Object.entries(res.content)) {
        const item: Record<string, unknown> = { schema: media.schema };
        if (media.example !== undefined) item.example = media.example;
        resContent[mediaType] = item;
      }
      resObj.content = resContent;
    }
    responses[status] = resObj;
  }
  op.responses = responses;
  return op;
}

/**
 * Exports all `api_operation` blocks across one or more `SpecDocument`s into
 * a deterministic OpenAPI 3.1.0 document (JSON or YAML).
 */
export function exportSpecToOpenApi(
  input: SpecDocument | readonly SpecDocument[],
  options: OpenApiExportOptions = {},
): OpenApiExportResult {
  const docs = Array.isArray(input) ? input : [input];
  const paths: Record<string, Record<string, unknown>> = {};
  let operationCount = 0;

  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type !== "api_operation") continue;
      const pathItem = (paths[block.path] ??= {});
      const methodKey = block.method.toLowerCase();
      pathItem[methodKey] = buildOperationObject(block);
      operationCount += 1;
    }
  }

  // Sort paths and methods deterministically.
  const sortedPaths: Record<string, Record<string, unknown>> = {};
  for (const pathKey of Object.keys(paths).sort()) {
    const methods = paths[pathKey]!;
    const sortedMethods: Record<string, unknown> = {};
    for (const methodKey of Object.keys(methods).sort()) {
      sortedMethods[methodKey] = methods[methodKey];
    }
    sortedPaths[pathKey] = sortedMethods;
  }

  const first = docs[0];
  const document: Record<string, unknown> = {
    openapi: "3.1.0",
    info: {
      title: options.title ?? first?.title ?? "Jiku API Specification",
      version: options.version ?? "1.0.0",
    },
    paths: sortedPaths,
  };

  const format = options.format ?? "json";
  const text =
    format === "yaml"
      ? YAML.stringify(document)
      : `${JSON.stringify(document, null, 2)}\n`;

  return { document, text, operationCount };
}
