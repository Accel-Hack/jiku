import type { BlockOf } from "@jiku-lang/jiku/document";

export {
  analyzeStateMachine,
  applyStateTransition,
  buildStateMachineModel,
  collectConditionChoices,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  evaluateDecisionTable,
  evaluateStateMachine,
  initialStateMachineSnapshot,
  isDecisionWildcard,
  type DecisionConditionChoice,
  type DecisionTableConflict,
  type DecisionTableEvaluation,
  type DecisionTableGapSummary,
  type StateMachineAnalysis,
  type StateMachineAxisEvaluation,
  type StateMachineAxisModel,
  type StateMachineDeadlockWitness,
  type StateMachineEvaluation,
  type StateMachineFlagModel,
  type StateMachineInvariantViolation,
  type StateMachineModel,
  type StateMachineSnapshot,
  type StateTransitionAction,
} from "@jiku-lang/jiku/logic";

// ============================================================================
// JSON Schema Tree & API Operation curl Generator
// ============================================================================

export type JsonSchemaRow = {
  path: string;
  name: string;
  depth: number;
  type: string;
  required: boolean;
  constraints: string[];
  description?: string;
  example?: string;
};

const MAX_SCHEMA_ROWS = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function summarizeSchemaType(schema: Record<string, unknown>): string {
  const rawType = schema.type;
  const format = typeof schema.format === "string" ? schema.format : undefined;
  let base = Array.isArray(rawType)
    ? rawType.map(String).join(" | ")
    : typeof rawType === "string"
      ? rawType
      : undefined;

  if (!base) {
    if (Array.isArray(schema.enum)) base = "enum";
    else if (isRecord(schema.properties)) base = "object";
    else if (isRecord(schema.items)) base = "array";
    else if (Array.isArray(schema.oneOf)) base = "oneOf";
    else if (Array.isArray(schema.anyOf)) base = "anyOf";
    else if (Array.isArray(schema.allOf)) base = "allOf";
    else base = "any";
  }

  if (base === "array" && isRecord(schema.items)) {
    const itemType = summarizeSchemaType(schema.items);
    base = `array<${itemType}>`;
  }
  if (format && !base.includes(format)) {
    base = `${base} (${format})`;
  }
  if (schema.nullable === true && !base.includes("null")) {
    base = `${base} | null`;
  }
  return base;
}

function collectSchemaConstraints(schema: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const values = schema.enum.slice(0, 6).map((v) => JSON.stringify(v));
    out.push(
      `列挙: ${values.join(" / ")}${schema.enum.length > 6 ? " …" : ""}`,
    );
  }
  if ("const" in schema && schema.const !== undefined) {
    out.push(`固定値: ${JSON.stringify(schema.const)}`);
  }
  if (
    typeof schema.minLength === "number" ||
    typeof schema.maxLength === "number"
  ) {
    const min = typeof schema.minLength === "number" ? schema.minLength : "";
    const max = typeof schema.maxLength === "number" ? schema.maxLength : "";
    out.push(`文字数: ${min}..${max}`);
  }
  if (
    typeof schema.minimum === "number" ||
    typeof schema.maximum === "number"
  ) {
    const min = typeof schema.minimum === "number" ? schema.minimum : "";
    const max = typeof schema.maximum === "number" ? schema.maximum : "";
    out.push(`範囲: ${min}..${max}`);
  }
  if (
    typeof schema.minItems === "number" ||
    typeof schema.maxItems === "number"
  ) {
    const min = typeof schema.minItems === "number" ? schema.minItems : "";
    const max = typeof schema.maxItems === "number" ? schema.maxItems : "";
    out.push(`件数: ${min}..${max}`);
  }
  if (typeof schema.pattern === "string") {
    out.push(`形式: /${schema.pattern}/`);
  }
  if ("default" in schema && schema.default !== undefined) {
    out.push(`既定: ${JSON.stringify(schema.default)}`);
  }
  return out;
}

export function buildJsonSchemaRows(
  schema: unknown,
  maxDepth = 5,
): JsonSchemaRow[] {
  if (!isRecord(schema)) return [];
  const rows: JsonSchemaRow[] = [];
  const visited = new Set<unknown>();

  const visitObjectProperties = (
    obj: Record<string, unknown>,
    prefix: string,
    depth: number,
  ) => {
    if (depth > maxDepth || rows.length >= MAX_SCHEMA_ROWS) return;
    const props = isRecord(obj.properties) ? obj.properties : null;
    const reqSet = new Set(
      Array.isArray(obj.required)
        ? obj.required.filter((v): v is string => typeof v === "string")
        : [],
    );

    if (props) {
      for (const [key, child] of Object.entries(props)) {
        if (rows.length >= MAX_SCHEMA_ROWS) break;
        const path = prefix ? `${prefix}.${key}` : key;
        if (!isRecord(child)) {
          rows.push({
            path,
            name: key,
            depth,
            type: child === true ? "any" : "never",
            required: reqSet.has(key),
            constraints: [],
          });
          continue;
        }
        rows.push({
          path,
          name: key,
          depth,
          type: summarizeSchemaType(child),
          required: reqSet.has(key),
          constraints: collectSchemaConstraints(child),
          description:
            typeof child.description === "string"
              ? child.description
              : undefined,
          example:
            child.example !== undefined
              ? JSON.stringify(child.example)
              : undefined,
        });
        if (!visited.has(child)) {
          visited.add(child);
          if (isRecord(child.properties)) {
            visitObjectProperties(child, path, depth + 1);
          } else if (
            isRecord(child.items) &&
            isRecord(child.items.properties)
          ) {
            visitObjectProperties(child.items, `${path}[]`, depth + 1);
          } else if (Array.isArray(child.allOf)) {
            for (const sub of child.allOf) {
              if (isRecord(sub) && isRecord(sub.properties)) {
                visitObjectProperties(sub, path, depth + 1);
              }
            }
          }
          visited.delete(child);
        }
      }
    } else if (isRecord(obj.items)) {
      const items = obj.items;
      const itemPath = prefix ? `${prefix}[]` : "[]";
      if (isRecord(items.properties)) {
        visitObjectProperties(items, itemPath, depth);
      } else {
        rows.push({
          path: itemPath,
          name: "[]",
          depth,
          type: summarizeSchemaType(items),
          required: false,
          constraints: collectSchemaConstraints(items),
          description:
            typeof items.description === "string"
              ? items.description
              : undefined,
        });
      }
    } else if (Array.isArray(obj.allOf)) {
      for (const sub of obj.allOf) {
        if (isRecord(sub)) visitObjectProperties(sub, prefix, depth);
      }
    }
  };

  visitObjectProperties(schema, "", 0);
  return rows;
}

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function synthesizeExampleFromSchema(schema: unknown, depth = 0): unknown {
  if (depth > 3 || !isRecord(schema)) return undefined;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  if (isRecord(schema.properties)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out[k] = synthesizeExampleFromSchema(v, depth + 1);
    }
    return out;
  }
  if (schema.type === "array") {
    const item = synthesizeExampleFromSchema(schema.items, depth + 1);
    return item === undefined ? [] : [item];
  }
  if (schema.type === "integer" || schema.type === "number") return 0;
  if (schema.type === "boolean") return true;
  if (schema.type === "string") {
    if (schema.format === "date-time") return "2026-01-01T00:00:00Z";
    if (schema.format === "date") return "2026-01-01";
    if (schema.format === "email") return "user@example.com";
    if (schema.format === "uuid") return "00000000-0000-4000-8000-000000000000";
    return "string";
  }
  return undefined;
}

export function generateApiCurl(
  block: BlockOf<"api_operation">,
  baseUrl = "https://api.example.com",
): string {
  const params = block.parameters ?? [];
  let path = block.path;
  for (const param of params) {
    if (param.in !== "path") continue;
    const replacement = encodeURIComponent(param.example ?? `<${param.name}>`);
    path = path.replaceAll(`{${param.name}}`, replacement);
  }

  const queryParts: string[] = [];
  for (const param of params) {
    if (param.in !== "query") continue;
    if (!param.required && !param.example) continue;
    queryParts.push(
      `${encodeURIComponent(param.name)}=${encodeURIComponent(param.example ?? `<${param.name}>`)}`,
    );
  }
  const url = `${baseUrl.replace(/\/$/, "")}${path}${queryParts.length ? `?${queryParts.join("&")}` : ""}`;

  const lines: string[] = [`curl -X ${block.method} ${shellSingleQuote(url)}`];

  const hasAuthHeader = params.some(
    (p) => p.in === "header" && p.name.toLowerCase() === "authorization",
  );
  if (block.authentication && !hasAuthHeader) {
    lines.push(`  -H 'Authorization: Bearer <TOKEN>'`);
  }

  for (const param of params) {
    if (param.in === "header") {
      lines.push(
        `  -H ${shellSingleQuote(`${param.name}: ${param.example ?? `<${param.name}>`}`)}`,
      );
    } else if (param.in === "cookie") {
      lines.push(
        `  -b ${shellSingleQuote(`${param.name}=${param.example ?? `<${param.name}>`}`)}`,
      );
    }
  }

  if (block.request_body) {
    const content = block.request_body.content;
    const mediaType = Object.hasOwn(content, "application/json")
      ? "application/json"
      : Object.keys(content).sort()[0];
    if (mediaType !== undefined) {
      const media = content[mediaType]!;
      lines.push(`  -H ${shellSingleQuote(`Content-Type: ${mediaType}`)}`);
      const bodyValue =
        media.example !== undefined
          ? media.example
          : synthesizeExampleFromSchema(media.schema);
      if (bodyValue !== undefined) {
        const serialized =
          mediaType !== "application/json" && typeof bodyValue === "string"
            ? bodyValue
            : JSON.stringify(bodyValue, null, 2);
        lines.push(`  -d ${shellSingleQuote(serialized)}`);
      }
    }
  }

  return lines.join(" \\\n");
}
