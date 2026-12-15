import { formatJikuValue } from "../../../core/formatter";
import type {
  JikuBlockNode,
  JikuDiagnostic,
  JikuEdgeStatement,
  JikuObjectValue,
  JikuPropertyEntry,
  JikuPropertyStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuTbdValue,
  JikuValue,
} from "../../../core/types";

export type JikuTbdItem = {
  path: string;
  note?: string;
  span?: JikuSpan;
};

export type JikuRefItem = {
  path: string;
  raw: string;
  resolved: string;
  span?: JikuSpan;
};

export type JikuConvertContext = {
  diagnostics: JikuDiagnostic[];
  tbdItems: JikuTbdItem[];
  references: JikuRefItem[];
  spanMap: Map<string, JikuSpan>;
  allowTbd: boolean;
  currentSpecKey?: string;
};

export function createConvertContext(
  allowTbd = false,
  currentSpecKey?: string,
): JikuConvertContext {
  return {
    diagnostics: [],
    tbdItems: [],
    references: [],
    spanMap: new Map(),
    allowTbd,
    ...(currentSpecKey ? { currentSpecKey } : {}),
  };
}

export function recordSpan(
  ctx: JikuConvertContext,
  path: string,
  span?: JikuSpan,
): void {
  if (span && !ctx.spanMap.has(path)) {
    ctx.spanMap.set(path, span);
  }
}

export function addConvertError(
  ctx: JikuConvertContext,
  code: string,
  message: string,
  path: string,
  span?: JikuSpan,
): void {
  ctx.diagnostics.push({
    code,
    severity: "error",
    message,
    path,
    ...(span ? { span } : {}),
  });
}

function isValidRefLiteralBody(body: string): boolean {
  const first = body[0];
  if (!first) return false;
  const startsIdent =
    (first >= "A" && first <= "Z") ||
    (first >= "a" && first <= "z") ||
    first === "_";
  if (!startsIdent) return false;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i] ?? "";
    if (
      ch <= " " ||
      ch === "\u007f" ||
      ch === "," ||
      ch === "]" ||
      ch === "}" ||
      ch === ")" ||
      ch === "{" ||
      ch === "|" ||
      ch === '"' ||
      ch === "'"
    ) {
      return false;
    }
  }
  return true;
}

export function resolveJikuRef(
  raw: string,
  asAsset = false,
  currentSpecKey?: string,
): string {
  if (raw.startsWith("#")) {
    return currentSpecKey ? `spec://${currentSpecKey}${raw}` : `spec://${raw}`;
  }
  if (raw.startsWith("asset:")) {
    return asAsset ? raw.slice("asset:".length) : raw;
  }
  if (raw.startsWith("code:")) {
    return `code://${raw.slice("code:".length)}`;
  }
  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }
  if (raw.startsWith("spec://")) {
    return raw;
  }
  return `spec://${raw}`;
}

export function encodeRefValue(uri: string): JikuValue {
  if (uri.startsWith("spec://")) {
    const body = uri.slice("spec://".length);
    if (
      isValidRefLiteralBody(body) &&
      !body.startsWith("asset:") &&
      !body.startsWith("code:") &&
      !/^https?:\/\//i.test(body) &&
      !body.startsWith("spec://")
    ) {
      return { kind: "ref", value: body };
    }
    return { kind: "string", value: uri };
  }
  if (uri.startsWith("code://")) {
    const body = `code:${uri.slice("code://".length)}`;
    if (isValidRefLiteralBody(body)) {
      return { kind: "ref", value: body };
    }
    return { kind: "string", value: uri };
  }
  return { kind: "string", value: uri };
}

export function encodeAssetValue(asset: string): JikuValue {
  const body = `asset:${asset}`;
  if (isValidRefLiteralBody(body)) {
    return { kind: "ref", value: body };
  }
  return { kind: "string", value: asset };
}

const SYMBOL_PATH_PATTERN =
  /^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)*$/;
const RESERVED_LITERALS = new Set(["true", "false", "null"]);
const MAX_VALUE_DEPTH = 64;

function joinDotPath(base: string, seg: string): string {
  return base ? `${base}.${seg}` : seg;
}

export function encodeSymbolOrString(value: string): JikuValue {
  if (SYMBOL_PATH_PATTERN.test(value) && !RESERVED_LITERALS.has(value)) {
    return { kind: "symbol", value };
  }
  return { kind: "string", value };
}

export function encodeString(
  value: string,
  options?: { raw?: boolean; lang?: string },
): JikuValue {
  if (options?.raw || value.includes("\n")) {
    return {
      kind: "string",
      value,
      raw: true,
      ...(options?.lang ? { lang: options.lang } : {}),
    };
  }
  return { kind: "string", value };
}

export function encodeJsonValue(value: unknown): JikuValue {
  if (value === null) return { kind: "null" };
  if (typeof value === "boolean") return { kind: "boolean", value };
  if (typeof value === "number") return { kind: "number", value };
  if (typeof value === "string") {
    return value.includes("\n")
      ? { kind: "string", value, raw: true }
      : { kind: "string", value };
  }
  if (Array.isArray(value)) {
    return { kind: "list", items: value.map(encodeJsonValue) };
  }
  if (typeof value === "object") {
    const entries: JikuPropertyEntry[] = Object.entries(
      value as Record<string, unknown>,
    ).map(([k, v]) => ({
      key: [k],
      value: encodeJsonValue(v),
    }));
    return { kind: "object", entries };
  }
  return { kind: "string", value: String(value) };
}

function defineProp(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

export function mergeSafeAttrs(
  target: Record<string, unknown>,
  attrs: Record<string, unknown>,
  ctx: JikuConvertContext,
  basePath: string,
  span?: JikuSpan,
  protectedKeys?: ReadonlySet<string>,
): void {
  for (const key of Object.keys(attrs)) {
    if (protectedKeys?.has(key)) {
      addConvertError(
        ctx,
        "JIKU_CONFLICTING_ATTR",
        `属性 ${key} は文の構造で既に指定されているため重複指定できません。`,
        joinDotPath(basePath, key),
        span,
      );
      continue;
    }
    defineProp(target, key, attrs[key]);
  }
}

export function setNestedPath(
  target: Record<string, unknown>,
  segments: readonly string[],
  value: unknown,
  ctx: JikuConvertContext,
  basePath: string,
  span?: JikuSpan,
): void {
  let cursor = target;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (seg === undefined) continue;
    const existing = Object.hasOwn(cursor, seg) ? cursor[seg] : undefined;
    if (existing === undefined) {
      const next: Record<string, unknown> = {};
      defineProp(cursor, seg, next);
      cursor = next;
    } else if (
      typeof existing === "object" &&
      existing !== null &&
      !Array.isArray(existing)
    ) {
      cursor = existing as Record<string, unknown>;
    } else {
      addConvertError(
        ctx,
        "JIKU_PATH_CONFLICT",
        `属性パス ${segments.join(".")} が既存のスカラー値と衝突しています。`,
        joinDotPath(basePath, segments.join(".")),
        span,
      );
      return;
    }
  }
  const leaf = segments[segments.length - 1];
  if (leaf === undefined) return;
  if (Object.hasOwn(cursor, leaf)) {
    addConvertError(
      ctx,
      "JIKU_DUPLICATE_KEY",
      `属性 ${segments.join(".")} が重複して指定されています。`,
      joinDotPath(basePath, segments.join(".")),
      span,
    );
    return;
  }
  defineProp(cursor, leaf, value);
}

const ASSET_KEYS = new Set(["asset"]);

export function jikuValueToJs(
  val: JikuValue,
  ctx: JikuConvertContext,
  path: string,
  options?: { asAsset?: boolean },
  depth = 0,
): unknown {
  recordSpan(ctx, path, val.span);
  if (depth > MAX_VALUE_DEPTH) {
    addConvertError(
      ctx,
      "JIKU_MAX_DEPTH",
      `値のネストが上限（${MAX_VALUE_DEPTH}階層）を超えています。`,
      path,
      val.span,
    );
    return null;
  }
  switch (val.kind) {
    case "string":
      return val.value;
    case "number":
      return val.value;
    case "boolean":
      return val.value;
    case "null":
      return null;
    case "symbol":
      return val.value;
    case "predicate":
    case "range":
      return formatJikuValue(val, { inline: true });
    case "ref": {
      const resolved = resolveJikuRef(
        val.value,
        options?.asAsset ?? false,
        ctx.currentSpecKey,
      );
      ctx.references.push({
        path,
        raw: `&${val.value}`,
        resolved,
        ...(val.span ? { span: val.span } : {}),
      });
      return resolved;
    }
    case "tbd":
      return handleTbd(val, ctx, path);
    case "list":
    case "tuple": {
      const out: unknown[] = [];
      for (const [idx, item] of val.items.entries()) {
        const converted = jikuValueToJs(
          item,
          ctx,
          joinDotPath(path, String(idx)),
          options,
          depth + 1,
        );
        if (converted !== TBD_SENTINEL) out.push(converted);
      }
      return out;
    }
    case "object": {
      const out: Record<string, unknown> = {};
      for (const entry of val.entries) {
        const entryPath = joinDotPath(path, entry.key.join("."));
        const leafKey = entry.key[entry.key.length - 1] ?? "";
        const converted = jikuValueToJs(
          entry.value,
          ctx,
          entryPath,
          { asAsset: ASSET_KEYS.has(leafKey) },
          depth + 1,
        );
        if (converted !== TBD_SENTINEL) {
          setNestedPath(out, entry.key, converted, ctx, path, entry.span);
        }
      }
      return out;
    }
  }
}

export const TBD_SENTINEL = Symbol("JIKU_TBD");

function handleTbd(
  val: JikuTbdValue,
  ctx: JikuConvertContext,
  path: string,
): unknown {
  ctx.tbdItems.push({
    path,
    ...(val.note !== undefined ? { note: val.note } : {}),
    ...(val.span ? { span: val.span } : {}),
  });
  if (!ctx.allowTbd) {
    const suffix = val.note ? `（${val.note}）` : "";
    addConvertError(
      ctx,
      "JIKU_UNRESOLVED_TBD",
      `未決項目（?）が残っています${suffix}。確定した値を指定してください。`,
      path,
      val.span,
    );
  }
  return TBD_SENTINEL;
}

/** Read a collection before adding entries lowered from child sections or statements. */
export function readArrayProperty(
  target: Record<string, unknown>,
  key: string,
  ctx: JikuConvertContext,
  basePath: string,
): unknown[] {
  const value = target[key];
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  const path = joinDotPath(basePath, key);
  addConvertError(
    ctx,
    "JIKU_INVALID_TYPE",
    `${key} には配列を指定してください。`,
    path,
    ctx.spanMap.get(path),
  );
  return [];
}

export function readObjectProperty(
  target: Record<string, unknown>,
  key: string,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const value = target[key];
  if (value === undefined) return {};
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  const path = joinDotPath(basePath, key);
  addConvertError(
    ctx,
    "JIKU_INVALID_TYPE",
    `${key} にはオブジェクトを指定してください。`,
    path,
    ctx.spanMap.get(path),
  );
  return {};
}

export function readRecordList(
  target: Record<string, unknown>,
  key: string,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [];
  const items = readArrayProperty(target, key, ctx, basePath);
  for (const [index, item] of items.entries()) {
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      records.push(item as Record<string, unknown>);
    } else {
      const path = `${basePath}.${key}.${index}`;
      addConvertError(
        ctx,
        "JIKU_INVALID_TYPE",
        `${key} の要素にはオブジェクトを指定してください。`,
        path,
        ctx.spanMap.get(path) ?? ctx.spanMap.get(`${basePath}.${key}`),
      );
    }
  }
  return records;
}

export function applyEntriesAndProperties(
  target: Record<string, unknown>,
  attrs: JikuObjectValue | undefined,
  statements: readonly JikuStatement[],
  ctx: JikuConvertContext,
  basePath: string,
  options?: {
    ignoreStatements?: boolean;
    allowedKinds?: ReadonlySet<JikuStatement["kind"]>;
  },
): void {
  if (attrs) {
    for (const entry of attrs.entries) {
      const entryPath = joinDotPath(basePath, entry.key.join("."));
      const leafKey = entry.key[entry.key.length - 1] ?? "";
      recordSpan(ctx, entryPath, entry.span);
      const val = jikuValueToJs(entry.value, ctx, entryPath, {
        asAsset: ASSET_KEYS.has(leafKey),
      });
      if (val !== TBD_SENTINEL) {
        setNestedPath(target, entry.key, val, ctx, basePath, entry.span);
      }
    }
  }
  for (const stmt of statements) {
    if (stmt.kind === "property") {
      const propPath = joinDotPath(basePath, stmt.key.join("."));
      const leafKey = stmt.key[stmt.key.length - 1] ?? "";
      recordSpan(ctx, propPath, stmt.span);
      const val = jikuValueToJs(stmt.value, ctx, propPath, {
        asAsset: ASSET_KEYS.has(leafKey),
      });
      if (val !== TBD_SENTINEL) {
        setNestedPath(target, stmt.key, val, ctx, basePath, stmt.span);
      }
    } else if (
      !options?.ignoreStatements &&
      !options?.allowedKinds?.has(stmt.kind)
    ) {
      addConvertError(
        ctx,
        "JIKU_UNEXPECTED_STATEMENT",
        `この場所では ${stmt.kind} 文を使用できません。`,
        basePath || "document",
        stmt.span,
      );
    }
  }
}

export function prop(
  key: string | string[],
  value: JikuValue,
): JikuPropertyStatement {
  return {
    kind: "property",
    key: Array.isArray(key) ? key : [key],
    value,
  };
}

export function entry(
  key: string | string[],
  value: JikuValue,
): JikuPropertyEntry {
  return {
    key: Array.isArray(key) ? key : [key],
    value,
  };
}

export function buildBaseBlockObject(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
  allowedKinds?: ReadonlySet<JikuStatement["kind"]>,
): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    id: node.id,
    type: node.type,
    title: node.title,
  };
  recordSpan(ctx, basePath, node.span);
  recordSpan(ctx, `${basePath}.id`, node.span);
  recordSpan(ctx, `${basePath}.type`, node.span);
  recordSpan(ctx, `${basePath}.title`, node.span);
  applyEntriesAndProperties(obj, node.attrs, node.statements, ctx, basePath, {
    allowedKinds,
  });
  return obj;
}

function emitDisplayProperties(
  display: Record<string, unknown> | undefined,
  out: JikuStatement[],
): void {
  if (!display) return;
  for (const [k, v] of Object.entries(display)) {
    if (v === undefined) continue;
    if (typeof v === "string") {
      out.push(
        prop(
          ["display", k],
          k === "menu_group" ? encodeString(v) : encodeSymbolOrString(v),
        ),
      );
    } else {
      out.push(prop(["display", k], encodeJsonValue(v)));
    }
  }
}

export function makeBlockNode(
  block: {
    id: string;
    type: string;
    title: string;
    display?: Record<string, unknown>;
  },
  statements: JikuStatement[] = [],
  sections: JikuBlockNode["sections"] = [],
): JikuBlockNode {
  const topStatements: JikuStatement[] = [];
  emitDisplayProperties(block.display, topStatements);
  topStatements.push(...statements);
  return {
    type: block.type,
    id: block.id,
    title: block.title,
    statements: topStatements,
    sections,
  };
}

export function parseInlineAttrsRecord(
  attrs: JikuObjectValue | undefined,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!attrs) return out;
  for (const e of attrs.entries) {
    const p = joinDotPath(basePath, e.key.join("."));
    const leaf = e.key[e.key.length - 1] ?? "";
    const val = jikuValueToJs(e.value, ctx, p, {
      asAsset: ASSET_KEYS.has(leaf),
    });
    if (val !== TBD_SENTINEL) {
      setNestedPath(out, e.key, val, ctx, basePath, e.span);
    }
  }
  return out;
}

export function formatInlineObjectFromEntries(
  entries: JikuPropertyEntry[],
): JikuObjectValue | undefined {
  return entries.length > 0 ? { kind: "object", entries } : undefined;
}

export type SectionHeaderFields = Partial<Record<"id" | "key" | "title", string>>;

export const idAndTitleFields = { id: "id", title: "title" } as const;

export function lowerSectionHeader(
  sec: JikuSectionNode,
  fields: SectionHeaderFields,
  ctx: JikuConvertContext,
  path: string,
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  recordSpan(ctx, path, sec.span);
  for (const field of ["id", "key", "title"] as const) {
    const value = sec[field];
    if (value === undefined) continue;
    const destination = fields[field];
    if (destination === undefined) {
      addConvertError(
        ctx,
        "JIKU_UNEXPECTED_SECTION",
        `[${sec.kind}] の見出しに ${field} は指定できません。`,
        path,
        sec.span,
      );
    } else {
      setNestedPath(record, [destination], value, ctx, path, sec.span);
    }
  }
  return record;
}

export function validateEdgeSectionHeader(
  sec: JikuSectionNode,
  ctx: JikuConvertContext,
  basePath: string,
): void {
  const path = `${basePath}.${sec.kind}`;
  if (sec.id !== undefined || sec.key !== undefined || sec.title !== undefined) {
    addConvertError(
      ctx,
      "JIKU_UNEXPECTED_SECTION",
      `[${sec.kind}] に ID・キー・タイトルは指定できません。`,
      path,
      sec.span,
    );
  }
  if (sec.attrs?.entries.length) {
    addConvertError(
      ctx,
      "JIKU_UNEXPECTED_SECTION",
      `[${sec.kind}] の見出しには属性を指定できません。属性は個々のエッジに指定してください。`,
      path,
      sec.attrs.span ?? sec.span,
    );
    parseInlineAttrsRecord(sec.attrs, ctx, path);
  }
}

export function requireDirectedEdge(
  stmt: JikuEdgeStatement,
  ctx: JikuConvertContext,
  path: string,
): boolean {
  if (stmt.op === "->") return true;
  addConvertError(
    ctx,
    "JIKU_UNEXPECTED_STATEMENT",
    "このブロックでは無向エッジ（--）は使用できません。有向エッジ（->）を指定してください。",
    path,
    stmt.span,
  );
  return false;
}
