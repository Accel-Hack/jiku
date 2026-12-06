import { LineCounter, parseDocument, visit } from "yaml";
import {
  apiParameterKey,
  apiParameterLocations,
  type ApiParameterLocation,
  extractApiPathParams,
  httpMethods,
  isPlainObject,
  mediaTypePattern,
  responseStatusPattern,
} from "../contracts";
import type { BlockOf } from "../document";
import {
  buildPageMetadata,
  finalizeSpecDocument,
  makeUniqueId,
  maxImportSourceLength,
  nonEmptyString,
  type OpenApiImportOptions,
  type SpecImportResult,
} from "./shared";

function parseOpenApiYamlWithoutAliases(source: string): unknown {
  if (source.length > maxImportSourceLength) {
    throw new Error("入力が 100 万文字を超えています。");
  }
  const lineCounter = new LineCounter();
  const document = parseDocument(source, { lineCounter });
  const problem = document.errors[0] ?? document.warnings[0];
  if (problem) {
    throw new Error(`入力の解析に失敗しました: ${problem.message}`);
  }
  visit(document, {
    Alias(_key, node) {
      const offset = node.range?.[0];
      const pos =
        offset !== undefined ? lineCounter.linePos(offset) : undefined;
      const loc = pos ? `${pos.line}行目${pos.col}列目: ` : "";
      throw new Error(
        `${loc}YAML エイリアス（*${node.source}）は使用できません。JSON Pointer の $ref または展開済み形式を使用してください。`,
      );
    },
  });
  return document.toJS({ maxAliasCount: 0 });
}

const maxRefDepth = 16;
const maxSchemaNodes = 5000;
const openApiMethodEntries = httpMethods.map(
  (method) => [method.toLowerCase(), method] as const,
);
const apiParameterLocationSet = new Set<string>(apiParameterLocations);

type ApiMethod = BlockOf<"api_operation">["method"];
type ApiOperationBlock = BlockOf<"api_operation">;
type ApiParameter = NonNullable<ApiOperationBlock["parameters"]>[number];
type ApiMedia = NonNullable<
  ApiOperationBlock["request_body"]
>["content"][string];
type ApiResponse = ApiOperationBlock["responses"][string];
type ApiHeader = NonNullable<ApiResponse["headers"]>[number];

type SchemaBudget = {
  remaining: number;
  warned: boolean;
};

function setOwnProp(
  obj: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(obj, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function consumeSchemaBudget(
  budget: SchemaBudget,
  warnings: string[],
): boolean {
  budget.remaining -= 1;
  if (budget.remaining >= 0) return true;
  if (!budget.warned) {
    budget.warned = true;
    warnings.push(
      `スキーマ展開ノード数の上限（${maxSchemaNodes}）に達したため、以降の展開を省略しました。`,
    );
  }
  return false;
}

function lookupJsonPointer(
  root: Record<string, unknown>,
  ref: string,
): unknown {
  if (!ref.startsWith("#/")) return undefined;
  const segments = ref
    .slice(2)
    .split("/")
    .map((s) => {
      let decoded = s;
      try {
        decoded = decodeURIComponent(s);
      } catch {
        decoded = s;
      }
      return decoded.replaceAll("~1", "/").replaceAll("~0", "~");
    });
  let current: unknown = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined;
      current = current[Number(segment)];
    } else if (isPlainObject(current) && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

function resolveComponentRef(
  value: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  seen = new Set<string>(),
): unknown {
  if (!isPlainObject(value) || typeof value.$ref !== "string") return value;
  const ref = value.$ref;
  if (!ref.startsWith("#/")) {
    warnings.push(`外部参照（${ref}）は展開できないためスキップしました。`);
    return undefined;
  }
  if (seen.has(ref) || seen.size >= maxRefDepth) {
    warnings.push(`循環または深すぎる参照（${ref}）をスキップしました。`);
    return undefined;
  }
  const target = lookupJsonPointer(root, ref);
  if (target === undefined) {
    warnings.push(`参照先（${ref}）が見つかりません。`);
    return undefined;
  }
  const nextSeen = new Set(seen);
  nextSeen.add(ref);
  return resolveComponentRef(target, root, warnings, nextSeen);
}

function sanitizeJsonValue(
  value: unknown,
  warnings: string[],
  budget: SchemaBudget,
  depth = 0,
): unknown {
  if (depth > maxRefDepth * 2 || !consumeSchemaBudget(budget, warnings)) {
    return null;
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      warnings.push("非有限数値を null に置き換えました。");
      return null;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeJsonValue(item, warnings, budget, depth + 1),
    );
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      setOwnProp(out, k, sanitizeJsonValue(v, warnings, budget, depth + 1));
    }
    return out;
  }
  return String(value);
}

function resolveSchemaFields(
  entries: readonly [string, unknown][],
  out: Record<string, unknown>,
  root: Record<string, unknown>,
  warnings: string[],
  seen: Set<string>,
  depth: number,
  budget: SchemaBudget,
): void {
  for (const [key, val] of entries) {
    if (val === undefined) continue;
    if (
      (key === "properties" ||
        key === "$defs" ||
        key === "definitions" ||
        key === "patternProperties") &&
      isPlainObject(val)
    ) {
      const existing =
        Object.hasOwn(out, key) && isPlainObject(out[key])
          ? out[key]
          : undefined;
      const props: Record<string, unknown> = {};
      if (existing) {
        for (const [ek, ev] of Object.entries(existing)) {
          setOwnProp(props, ek, ev);
        }
      }
      for (const [propName, propSchema] of Object.entries(val)) {
        setOwnProp(
          props,
          propName,
          resolveSchema(propSchema, root, warnings, budget, seen, depth + 1),
        );
      }
      setOwnProp(out, key, props);
    } else if (
      key === "items" ||
      key === "additionalProperties" ||
      key === "not" ||
      key === "contains"
    ) {
      setOwnProp(
        out,
        key,
        typeof val === "boolean" || isPlainObject(val)
          ? resolveSchema(val, root, warnings, budget, seen, depth + 1)
          : sanitizeJsonValue(val, warnings, budget, depth + 1),
      );
    } else if (
      (key === "allOf" ||
        key === "anyOf" ||
        key === "oneOf" ||
        key === "prefixItems") &&
      Array.isArray(val)
    ) {
      setOwnProp(
        out,
        key,
        val.map((item) =>
          resolveSchema(item, root, warnings, budget, seen, depth + 1),
        ),
      );
    } else {
      setOwnProp(out, key, sanitizeJsonValue(val, warnings, budget, depth + 1));
    }
  }
}

function resolveSchema(
  schema: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  budget: SchemaBudget,
  seen = new Set<string>(),
  depth = 0,
): Record<string, unknown> | boolean {
  if (typeof schema === "boolean") return schema;
  if (!isPlainObject(schema)) return {};
  if (!consumeSchemaBudget(budget, warnings)) {
    return { description: "展開ノード数上限により省略" };
  }
  if (depth > maxRefDepth) {
    warnings.push("スキーマのネストが深いため展開を打ち切りました。");
    return { description: "ネスト上限により省略" };
  }
  if (typeof schema.$ref === "string") {
    const ref = schema.$ref;
    if (!ref.startsWith("#/")) {
      warnings.push(`外部スキーマ参照（${ref}）は説明のみ保持しました。`);
      return { description: `外部参照: ${ref}` };
    }
    if (seen.has(ref)) {
      warnings.push(`循環スキーマ参照（${ref}）を展開せずに保持しました。`);
      return { description: `循環参照: ${ref}` };
    }
    const target = lookupJsonPointer(root, ref);
    if (target === undefined) {
      warnings.push(`スキーマ参照先（${ref}）が見つかりません。`);
      return { description: `未解決参照: ${ref}` };
    }
    const nextSeen = new Set(seen);
    nextSeen.add(ref);
    const resolved = resolveSchema(
      target,
      root,
      warnings,
      budget,
      nextSeen,
      depth + 1,
    );
    if (typeof resolved === "boolean") return resolved;
    const siblings = Object.entries(schema).filter(([k]) => k !== "$ref");
    if (siblings.length === 0) return resolved;
    const merged: Record<string, unknown> = {};
    for (const [rk, rv] of Object.entries(resolved)) {
      setOwnProp(merged, rk, rv);
    }
    resolveSchemaFields(
      siblings,
      merged,
      root,
      warnings,
      nextSeen,
      depth + 1,
      budget,
    );
    return merged;
  }
  const out: Record<string, unknown> = {};
  resolveSchemaFields(
    Object.entries(schema),
    out,
    root,
    warnings,
    seen,
    depth,
    budget,
  );
  return out;
}

function formatResolvedSchemaType(
  resolved: Record<string, unknown> | boolean,
  depth = 0,
): string {
  if (typeof resolved === "boolean") return resolved ? "any" : "never";
  if (depth > maxRefDepth) return "object";
  const rawType = resolved.type;
  const singleType = nonEmptyString(rawType);
  if (singleType) {
    if (singleType === "array") {
      if (
        typeof resolved.items === "boolean" ||
        isPlainObject(resolved.items)
      ) {
        return `${formatResolvedSchemaType(resolved.items, depth + 1)}[]`;
      }
      return "array";
    }
    const format = nonEmptyString(resolved.format);
    return format ? `${singleType} (${format})` : singleType;
  }
  if (Array.isArray(rawType)) {
    const types = rawType
      .map(nonEmptyString)
      .filter((t): t is string => Boolean(t));
    if (types.length > 0) return types.join(" | ");
  }
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0) {
    return `enum(${resolved.enum.map(String).join(" | ")})`;
  }
  if (Array.isArray(resolved.oneOf) || Array.isArray(resolved.anyOf)) {
    return "union";
  }
  return "string";
}

function formatSchemaType(
  schema: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  budget: SchemaBudget,
): string {
  return formatResolvedSchemaType(
    resolveSchema(schema, root, warnings, budget),
  );
}

function describeSecurityScheme(
  name: string,
  schemes: Record<string, unknown> | undefined,
): string {
  const scheme = schemes && Object.hasOwn(schemes, name) ? schemes[name] : null;
  if (!isPlainObject(scheme)) return name;
  const type = nonEmptyString(scheme.type);
  if (type === "http") {
    const httpScheme = nonEmptyString(scheme.scheme);
    const bearerFormat = nonEmptyString(scheme.bearerFormat);
    if (httpScheme?.toLowerCase() === "bearer") {
      return bearerFormat ? `Bearer (${bearerFormat})` : "Bearer";
    }
    return httpScheme ? `HTTP ${httpScheme}` : name;
  }
  if (type === "apiKey") {
    const location = nonEmptyString(scheme.in);
    const keyName = nonEmptyString(scheme.name);
    return location && keyName
      ? `API Key (${location}: ${keyName})`
      : `API Key (${name})`;
  }
  if (type === "oauth2") return `OAuth 2.0 (${name})`;
  if (type === "openIdConnect") return `OpenID Connect (${name})`;
  return name;
}

function resolveAuthentication(
  operation: Record<string, unknown>,
  root: Record<string, unknown>,
  defaultAuth: string | undefined,
  warnings: string[],
  opLabel: string,
): string | undefined {
  const security = Array.isArray(operation.security)
    ? operation.security
    : Array.isArray(root.security)
      ? root.security
      : undefined;
  if (security !== undefined) {
    if (security.length === 0) return "認証不要";
    const components = isPlainObject(root.components)
      ? root.components
      : undefined;
    const schemes =
      components && isPlainObject(components.securitySchemes)
        ? components.securitySchemes
        : undefined;
    const options: string[] = [];
    for (const req of security) {
      if (!isPlainObject(req)) continue;
      const rawKeys = Object.keys(req);
      if (rawKeys.length === 0) {
        options.push("認証不要");
      } else {
        const keys = rawKeys
          .map(nonEmptyString)
          .filter((k): k is string => Boolean(k));
        if (keys.length > 0) {
          options.push(
            keys.map((k) => describeSecurityScheme(k, schemes)).join(" + "),
          );
        }
      }
    }
    if (options.length > 0) return [...new Set(options)].join(" / ");
  }
  const fallback = nonEmptyString(defaultAuth);
  if (fallback) return fallback;
  warnings.push(
    `${opLabel}: security が未指定のため authentication は未記載（省略）にしました。`,
  );
  return undefined;
}

function extractExampleValue(
  obj: Record<string, unknown>,
  warnings: string[],
  budget: SchemaBudget,
): unknown {
  if (obj.example !== undefined) {
    return sanitizeJsonValue(obj.example, warnings, budget);
  }
  if (isPlainObject(obj.examples)) {
    for (const entry of Object.values(obj.examples)) {
      if (isPlainObject(entry) && entry.value !== undefined) {
        return sanitizeJsonValue(entry.value, warnings, budget);
      }
    }
  }
  return undefined;
}

function formatInlineExample(
  obj: Record<string, unknown>,
  warnings: string[],
  budget: SchemaBudget,
): string | undefined {
  const rawExample = extractExampleValue(obj, warnings, budget);
  if (rawExample === undefined) return undefined;
  return nonEmptyString(
    typeof rawExample === "string" ? rawExample : JSON.stringify(rawExample),
  );
}

function extractMediaContent(
  rawContent: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  contextLabel: string,
  budget: SchemaBudget,
): Record<string, ApiMedia> | undefined {
  if (!isPlainObject(rawContent)) return undefined;
  const content: Record<string, ApiMedia> = {};
  for (const [rawKey, rawMedia] of Object.entries(rawContent)) {
    const mediaType = rawKey.split(";")[0]?.trim() ?? "";
    if (!mediaTypePattern.test(mediaType)) {
      warnings.push(
        `${contextLabel}: メディアタイプ「${rawKey}」は未対応形式のためスキップしました。`,
      );
      continue;
    }
    if (!isPlainObject(rawMedia)) continue;
    const schema =
      rawMedia.schema !== undefined
        ? resolveSchema(rawMedia.schema, root, warnings, budget)
        : {};
    const example = extractExampleValue(rawMedia, warnings, budget);
    setOwnProp(content, mediaType, {
      schema,
      ...(example !== undefined ? { example } : {}),
    });
  }
  return Object.keys(content).length > 0 ? content : undefined;
}

function extractParameters(
  rawParams: unknown[],
  root: Record<string, unknown>,
  warnings: string[],
  opLabel: string,
  budget: SchemaBudget,
): ApiParameter[] | undefined {
  const byKey = new Map<string, ApiParameter>();
  for (const rawItem of rawParams) {
    const resolved = resolveComponentRef(rawItem, root, warnings);
    if (!isPlainObject(resolved)) continue;
    const paramName = nonEmptyString(resolved.name);
    const paramIn = nonEmptyString(resolved.in);
    if (!paramName || !paramIn) continue;
    if (!apiParameterLocationSet.has(paramIn)) {
      warnings.push(
        `${opLabel}: パラメータ ${paramName} の配置「${paramIn}」は未対応のためスキップしました。`,
      );
      continue;
    }
    const location = paramIn as ApiParameterLocation;
    let required = Boolean(resolved.required);
    if (location === "path" && !required) {
      warnings.push(
        `${opLabel}: パス引数 ${paramName} を required: true に補正しました。`,
      );
      required = true;
    }
    const type = formatSchemaType(resolved.schema, root, warnings, budget);
    const description = nonEmptyString(resolved.description);
    const example = formatInlineExample(resolved, warnings, budget);
    byKey.set(apiParameterKey({ in: location, name: paramName }), {
      name: paramName,
      in: location,
      type,
      required,
      ...(description ? { description } : {}),
      ...(example ? { example } : {}),
    });
  }
  const result = [...byKey.values()];
  return result.length > 0 ? result : undefined;
}

function reconcileApiPathParameters(
  pathKey: string,
  extracted: ApiParameter[] | undefined,
  warnings: string[],
  opLabel: string,
): ApiParameter[] | undefined {
  const templateNames = extractApiPathParams(pathKey);
  if (!templateNames) return extracted;
  const templateSet = new Set(templateNames);
  const nonPathParams: ApiParameter[] = [];
  const declaredPathByName = new Map<string, ApiParameter>();

  for (const param of extracted ?? []) {
    if (param.in === "path") {
      if (!templateSet.has(param.name)) {
        warnings.push(
          `${opLabel}: path パラメータ ${param.name} はパス ${pathKey} 内に存在しないため除外しました。`,
        );
        continue;
      }
      declaredPathByName.set(param.name, param);
    } else {
      nonPathParams.push(param);
    }
  }

  const orderedPathParams: ApiParameter[] = [];
  for (const name of templateNames) {
    const existing = declaredPathByName.get(name);
    if (existing) {
      orderedPathParams.push(existing);
    } else {
      warnings.push(
        `${opLabel}: パス内の {${name}} に対応する path パラメータ定義が不足していたため string として補完しました。`,
      );
      orderedPathParams.push({
        name,
        in: "path",
        type: "string",
        required: true,
      });
    }
  }

  const combined = [...orderedPathParams, ...nonPathParams];
  return combined.length > 0 ? combined : undefined;
}

function extractResponseHeaders(
  rawHeaders: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  budget: SchemaBudget,
): ApiHeader[] | undefined {
  if (!isPlainObject(rawHeaders)) return undefined;
  const headers: ApiHeader[] = [];
  for (const [headerName, rawHeader] of Object.entries(rawHeaders)) {
    const trimmedName = headerName.trim();
    if (!trimmedName) continue;
    const resolved = resolveComponentRef(rawHeader, root, warnings);
    if (!isPlainObject(resolved)) continue;
    const type = formatSchemaType(resolved.schema, root, warnings, budget);
    const description = nonEmptyString(resolved.description);
    const example = formatInlineExample(resolved, warnings, budget);
    headers.push({
      name: trimmedName,
      type,
      ...(description ? { description } : {}),
      ...(example ? { example } : {}),
    });
  }
  return headers.length > 0 ? headers : undefined;
}

function extractRequestBody(
  rawRequestBody: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  opLabel: string,
  budget: SchemaBudget,
): ApiOperationBlock["request_body"] {
  if (rawRequestBody === undefined) return undefined;
  const resolvedBody = resolveComponentRef(rawRequestBody, root, warnings);
  if (!isPlainObject(resolvedBody)) return undefined;
  const bodyContent = extractMediaContent(
    resolvedBody.content,
    root,
    warnings,
    `${opLabel} requestBody`,
    budget,
  );
  if (!bodyContent) {
    warnings.push(
      `${opLabel}: 有効な requestBody.content がないため省略しました。`,
    );
    return undefined;
  }
  const bodyDesc = nonEmptyString(resolvedBody.description);
  return {
    ...(bodyDesc ? { description: bodyDesc } : {}),
    ...(typeof resolvedBody.required === "boolean"
      ? { required: resolvedBody.required }
      : {}),
    content: bodyContent,
  };
}

function extractOperationResponses(
  rawResponses: unknown,
  root: Record<string, unknown>,
  warnings: string[],
  opLabel: string,
  budget: SchemaBudget,
): Record<string, ApiResponse> {
  const responses: Record<string, ApiResponse> = {};
  if (isPlainObject(rawResponses)) {
    for (const [statusKey, rawResp] of Object.entries(rawResponses)) {
      if (!responseStatusPattern.test(statusKey)) {
        warnings.push(
          `${opLabel}: 応答コード「${statusKey}」は未対応のためスキップしました。`,
        );
        continue;
      }
      const resolvedResp = resolveComponentRef(rawResp, root, warnings);
      if (!isPlainObject(resolvedResp)) continue;
      const respDesc =
        nonEmptyString(resolvedResp.description) ??
        (statusKey === "default" ? "既定の応答" : `HTTP ${statusKey} 応答`);
      const respContent = extractMediaContent(
        resolvedResp.content,
        root,
        warnings,
        `${opLabel} responses.${statusKey}`,
        budget,
      );
      const headers = extractResponseHeaders(
        resolvedResp.headers,
        root,
        warnings,
        budget,
      );
      setOwnProp(responses, statusKey, {
        description: respDesc,
        ...(respContent ? { content: respContent } : {}),
        ...(headers ? { headers } : {}),
      });
    }
  }
  if (Object.keys(responses).length === 0) {
    warnings.push(
      `${opLabel}: 有効な responses 定義がないため既定の 200 応答を補完しました。`,
    );
    responses["200"] = { description: "成功（要確認）" };
  }
  return responses;
}

function buildOperationBlock(params: {
  pathKey: string;
  methodKey: string;
  method: ApiMethod;
  operation: Record<string, unknown>;
  pathParams: unknown[];
  root: Record<string, unknown>;
  options: OpenApiImportOptions;
  usedBlockIds: Set<string>;
  warnings: string[];
  budget: SchemaBudget;
}): ApiOperationBlock {
  const {
    pathKey,
    methodKey,
    method,
    operation,
    pathParams,
    root,
    options,
    usedBlockIds,
    warnings,
    budget,
  } = params;
  const opLabel = `${method} ${pathKey}`;
  const operationId = nonEmptyString(operation.operationId);
  const id = makeUniqueId(
    operationId ?? `${methodKey}_${pathKey}`,
    usedBlockIds,
    "op",
    /[^A-Za-z0-9_-]+/g,
  );
  const title = nonEmptyString(operation.summary) ?? operationId ?? opLabel;
  const opDesc = nonEmptyString(operation.description);
  const description = opDesc && opDesc !== title ? opDesc : undefined;
  const firstTag = Array.isArray(operation.tags)
    ? operation.tags.map(nonEmptyString).find((t): t is string => Boolean(t))
    : undefined;
  const authentication = resolveAuthentication(
    operation,
    root,
    options.defaultAuth,
    warnings,
    opLabel,
  );
  const combinedParams = [
    ...pathParams,
    ...(Array.isArray(operation.parameters) ? operation.parameters : []),
  ];
  const rawExtractedParams = extractParameters(
    combinedParams,
    root,
    warnings,
    opLabel,
    budget,
  );
  const parameters = reconcileApiPathParameters(
    pathKey,
    rawExtractedParams,
    warnings,
    opLabel,
  );
  const requestBody = extractRequestBody(
    operation.requestBody,
    root,
    warnings,
    opLabel,
    budget,
  );
  const responses = extractOperationResponses(
    operation.responses,
    root,
    warnings,
    opLabel,
    budget,
  );

  return {
    id,
    type: "api_operation",
    title,
    ...(firstTag ? { display: { menu_group: firstTag } } : {}),
    ...(description ? { description } : {}),
    method,
    path: pathKey,
    ...(authentication !== undefined ? { authentication } : {}),
    ...(parameters ? { parameters } : {}),
    ...(requestBody ? { request_body: requestBody } : {}),
    responses,
  };
}

function parseOpenApiRoot(source: string): {
  root: Record<string, unknown>;
  paths: Record<string, unknown>;
} {
  const raw = parseOpenApiYamlWithoutAliases(source);
  if (!isPlainObject(raw)) {
    throw new Error(
      "OpenAPI ドキュメントのルートはオブジェクトである必要があります。",
    );
  }
  const version = nonEmptyString(raw.openapi);
  if (!version || !/^3\.\d+/.test(version)) {
    throw new Error(
      "OpenAPI 3.x（openapi: 3.x）のドキュメントを指定してください。",
    );
  }
  if (!isPlainObject(raw.paths) || Object.keys(raw.paths).length === 0) {
    throw new Error("OpenAPI ドキュメントに paths 定義が見つかりません。");
  }
  return { root: raw, paths: raw.paths };
}

export function importOpenApiToSpec(
  source: string,
  options: OpenApiImportOptions,
): SpecImportResult {
  const warnings: string[] = [];
  const budget: SchemaBudget = { remaining: maxSchemaNodes, warned: false };
  const { root, paths } = parseOpenApiRoot(source);
  const usedBlockIds = new Set<string>();
  const blocks: ApiOperationBlock[] = [];

  for (const [pathKey, rawPathItem] of Object.entries(paths)) {
    if (!pathKey.startsWith("/")) {
      warnings.push(
        `パス「${pathKey}」は / で始まらないためスキップしました。`,
      );
      continue;
    }
    if (extractApiPathParams(pathKey) === null) {
      warnings.push(
        `パス「${pathKey}」のテンプレート構文（{param}）が不正なためスキップしました。`,
      );
      continue;
    }
    const pathItem = resolveComponentRef(rawPathItem, root, warnings);
    if (!isPlainObject(pathItem)) continue;
    const pathParams = Array.isArray(pathItem.parameters)
      ? pathItem.parameters
      : [];

    for (const [methodKey, method] of openApiMethodEntries) {
      const operation = pathItem[methodKey];
      if (!isPlainObject(operation)) continue;
      blocks.push(
        buildOperationBlock({
          pathKey,
          methodKey,
          method,
          operation,
          pathParams,
          root,
          options,
          usedBlockIds,
          warnings,
          budget,
        }),
      );
    }
  }

  if (blocks.length === 0) {
    throw new Error("OpenAPI から取り込める API 操作が見つかりませんでした。");
  }

  const info = isPlainObject(root.info) ? root.info : undefined;
  const meta = buildPageMetadata(options, {
    title: nonEmptyString(info?.title) ?? `${options.specKey} API 仕様`,
    type: "api",
    description: nonEmptyString(info?.description),
  });

  return finalizeSpecDocument({ ...meta, blocks }, warnings);
}
