import type { BlockOf, SpecDocument } from "@jiku-lang/jiku/document";
import { importOpenApiToSpec, importSqlDdlToSpec } from "@jiku-lang/jiku/importers";

export type DriftFinding = {
  kind: "openapi" | "sql";
  severity: "error" | "warning";
  target: string;
  category:
    | "missing_in_actual"
    | "extra_in_actual"
    | "response_mismatch"
    | "parameter_mismatch"
    | "request_body_mismatch"
    | "schema_mismatch"
    | "column_missing"
    | "column_extra"
    | "column_mismatch"
    | "primary_key_mismatch"
    | "foreign_key_mismatch"
    | "index_mismatch"
    | "constraint_mismatch";
  message: string;
};

export type ContractDriftReport = {
  version: 1;
  kind: "openapi" | "sql";
  hasDrift: boolean;
  findings: DriftFinding[];
};

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function normalizeSqlType(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeSqlExpr(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function normalizeSchemaType(t: unknown): string | undefined {
  if (typeof t === "string") return t.toLowerCase();
  if (Array.isArray(t)) {
    return [...t].map(String).sort().join("|").toLowerCase();
  }
  return undefined;
}

function diffJsonSchemas(
  specSchema: unknown,
  actualSchema: unknown,
  target: string,
  path: string,
  findings: DriftFinding[],
): void {
  if (!isPlainRecord(specSchema) || !isPlainRecord(actualSchema)) return;

  const loc = path ? `${target} (${path})` : target;
  const specType = normalizeSchemaType(specSchema.type);
  const actualType = normalizeSchemaType(actualSchema.type);
  if (specType !== undefined && actualType !== undefined && specType !== actualType) {
    findings.push({
      kind: "openapi",
      severity: "error",
      target: loc,
      category: "schema_mismatch",
      message: `${loc}: スキーマ型が不一致です（仕様: ${specType}, OpenAPI: ${actualType}）。`,
    });
  }

  // Enum comparison
  if (Array.isArray(specSchema.enum) || Array.isArray(actualSchema.enum)) {
    const specEnum = new Set((Array.isArray(specSchema.enum) ? specSchema.enum : []).map((v) => JSON.stringify(v)));
    const actualEnum = new Set((Array.isArray(actualSchema.enum) ? actualSchema.enum : []).map((v) => JSON.stringify(v)));
    for (const val of specEnum) {
      if (!actualEnum.has(val)) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: loc,
          category: "schema_mismatch",
          message: `${loc}: 仕様の enum 値 ${val} が OpenAPI 側にありません。`,
        });
      }
    }
    for (const val of actualEnum) {
      if (!specEnum.has(val)) {
        findings.push({
          kind: "openapi",
          severity: "warning",
          target: loc,
          category: "schema_mismatch",
          message: `${loc}: OpenAPI 側に仕様未記載の enum 値 ${val} があります。`,
        });
      }
    }
  }

  // Required property comparison
  const specReq = new Set(
    Array.isArray(specSchema.required)
      ? specSchema.required.filter((r): r is string => typeof r === "string")
      : [],
  );
  const actualReq = new Set(
    Array.isArray(actualSchema.required)
      ? actualSchema.required.filter((r): r is string => typeof r === "string")
      : [],
  );
  for (const field of [...specReq].sort()) {
    if (!actualReq.has(field)) {
      findings.push({
        kind: "openapi",
        severity: "error",
        target: path ? `${target} (${path}.${field})` : `${target} (${field})`,
        category: "schema_mismatch",
        message: `${loc}: 仕様で必須のフィールド "${field}" が OpenAPI 側では必須ではありません。`,
      });
    }
  }
  for (const field of [...actualReq].sort()) {
    if (!specReq.has(field)) {
      findings.push({
        kind: "openapi",
        severity: "error",
        target: path ? `${target} (${path}.${field})` : `${target} (${field})`,
        category: "schema_mismatch",
        message: `${loc}: OpenAPI 側で必須のフィールド "${field}" が仕様では必須指定されていません。`,
      });
    }
  }

  // Properties comparison
  if (isPlainRecord(specSchema.properties) || isPlainRecord(actualSchema.properties)) {
    const specProps = isPlainRecord(specSchema.properties) ? specSchema.properties : {};
    const actualProps = isPlainRecord(actualSchema.properties) ? actualSchema.properties : {};
    for (const propName of Object.keys(specProps).sort()) {
      const childPath = path ? `${path}.${propName}` : propName;
      if (!Object.hasOwn(actualProps, propName)) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: `${target} (${childPath})`,
          category: "schema_mismatch",
          message: `${target}: 仕様のフィールド "${childPath}" が OpenAPI スキーマにありません。`,
        });
      } else {
        diffJsonSchemas(specProps[propName], actualProps[propName], target, childPath, findings);
      }
    }
    for (const propName of Object.keys(actualProps).sort()) {
      if (!Object.hasOwn(specProps, propName)) {
        const childPath = path ? `${path}.${propName}` : propName;
        findings.push({
          kind: "openapi",
          severity: "warning",
          target: `${target} (${childPath})`,
          category: "schema_mismatch",
          message: `${target}: OpenAPI スキーマに仕様未記載のフィールド "${childPath}" があります。`,
        });
      }
    }
  }

  // Array items comparison
  if (isPlainRecord(specSchema.items) && isPlainRecord(actualSchema.items)) {
    diffJsonSchemas(
      specSchema.items,
      actualSchema.items,
      target,
      path ? `${path}[]` : "[]",
      findings,
    );
  }
}

/**
 * Compares `api_operation` blocks in Jiku specs against an external OpenAPI
 * JSON/YAML contract to detect API drift (endpoints, parameters, request/response
 * media types, and recursive JSON Schema diffs).
 */
export function detectOpenApiDrift(
  input: SpecDocument | readonly SpecDocument[],
  openApiSource: string,
): ContractDriftReport {
  const docs = Array.isArray(input) ? input : [input];
  const imported = importOpenApiToSpec(openApiSource, {
    specKey: "ACTUAL-API",
    title: "Actual OpenAPI",
  });

  const specOps = new Map<string, BlockOf<"api_operation">>();
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type === "api_operation") {
        specOps.set(`${block.method} ${block.path}`, block);
      }
    }
  }

  const actualOps = new Map<string, BlockOf<"api_operation">>();
  for (const block of imported.document.blocks) {
    if (block.type === "api_operation") {
      actualOps.set(`${block.method} ${block.path}`, block);
    }
  }

  const findings: DriftFinding[] = [];
  for (const [key, specOp] of [...specOps.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const actualOp = actualOps.get(key);
    if (!actualOp) {
      findings.push({
        kind: "openapi",
        severity: "error",
        target: key,
        category: "missing_in_actual",
        message: `仕様に定義されたエンドポイント ${key} (#${specOp.id}) が OpenAPI 側に存在しません。`,
      });
      continue;
    }

    // Check response status codes and response schemas
    const specStatuses = new Set(Object.keys(specOp.responses));
    const actualStatuses = new Set(Object.keys(actualOp.responses));
    for (const status of [...specStatuses].sort()) {
      if (!actualStatuses.has(status)) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: `${key} [${status}]`,
          category: "response_mismatch",
          message: `${key}: 仕様に定義されたレスポンス ${status} が OpenAPI 側にありません。`,
        });
        continue;
      }
      const specResp = specOp.responses[status];
      const actualResp = actualOp.responses[status];
      const specContent = specResp?.content ?? {};
      const actualContent = actualResp?.content ?? {};
      for (const media of Object.keys(specContent).sort()) {
        if (!Object.hasOwn(actualContent, media)) {
          findings.push({
            kind: "openapi",
            severity: "error",
            target: `${key} [${status}] ${media}`,
            category: "response_mismatch",
            message: `${key}: レスポンス ${status} のメディア型 ${media} が OpenAPI 側にありません。`,
          });
          continue;
        }
        diffJsonSchemas(
          specContent[media]?.schema,
          actualContent[media]?.schema,
          `${key} [${status}] ${media}`,
          "",
          findings,
        );
      }
      for (const media of Object.keys(actualContent).sort()) {
        if (!Object.hasOwn(specContent, media)) {
          findings.push({
            kind: "openapi",
            severity: "warning",
            target: `${key} [${status}] ${media}`,
            category: "response_mismatch",
            message: `${key}: OpenAPI 側のレスポンス ${status} に仕様未記載のメディア型 ${media} があります。`,
          });
        }
      }
    }
    for (const status of [...actualStatuses].sort()) {
      if (!specStatuses.has(status)) {
        findings.push({
          kind: "openapi",
          severity: "warning",
          target: `${key} [${status}]`,
          category: "response_mismatch",
          message: `${key}: OpenAPI 側に仕様未記載のレスポンス ${status} があります。`,
        });
      }
    }

    // Check parameters by (in, name), required, and type
    const specParams = new Map(
      (specOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]),
    );
    const actualParams = new Map(
      (actualOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]),
    );
    for (const [pKey, sp] of specParams.entries()) {
      const ap = actualParams.get(pKey);
      if (!ap) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: `${key} (${pKey})`,
          category: "parameter_mismatch",
          message: `${key}: 仕様のパラメータ ${pKey} が OpenAPI 側にありません。`,
        });
      } else {
        if (ap.required !== sp.required) {
          findings.push({
            kind: "openapi",
            severity: "error",
            target: `${key} (${pKey})`,
            category: "parameter_mismatch",
            message: `${key}: パラメータ ${pKey} の required が不一致です（仕様: ${sp.required}, OpenAPI: ${ap.required}）。`,
          });
        }
        if (sp.type.trim().toLowerCase() !== ap.type.trim().toLowerCase()) {
          findings.push({
            kind: "openapi",
            severity: "error",
            target: `${key} (${pKey})`,
            category: "parameter_mismatch",
            message: `${key}: パラメータ ${pKey} の型が不一致です（仕様: ${sp.type}, OpenAPI: ${ap.type}）。`,
          });
        }
      }
    }
    for (const pKey of actualParams.keys()) {
      if (!specParams.has(pKey)) {
        findings.push({
          kind: "openapi",
          severity: "warning",
          target: `${key} (${pKey})`,
          category: "parameter_mismatch",
          message: `${key}: OpenAPI 側に仕様未記載のパラメータ ${pKey} があります。`,
        });
      }
    }

    // Check request_body presence, required flag, media types, and JSON Schemas
    if (Boolean(specOp.request_body) !== Boolean(actualOp.request_body)) {
      findings.push({
        kind: "openapi",
        severity: "error",
        target: key,
        category: "request_body_mismatch",
        message: `${key}: request_body の有無が不一致です（仕様: ${Boolean(specOp.request_body)}, OpenAPI: ${Boolean(actualOp.request_body)}）。`,
      });
    } else if (specOp.request_body && actualOp.request_body) {
      if (Boolean(specOp.request_body.required) !== Boolean(actualOp.request_body.required)) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: `${key} [request_body]`,
          category: "request_body_mismatch",
          message: `${key}: request_body.required が不一致です（仕様: ${Boolean(specOp.request_body.required)}, OpenAPI: ${Boolean(actualOp.request_body.required)}）。`,
        });
      }
      const specContent = specOp.request_body.content ?? {};
      const actualContent = actualOp.request_body.content ?? {};
      for (const media of Object.keys(specContent).sort()) {
        if (!Object.hasOwn(actualContent, media)) {
          findings.push({
            kind: "openapi",
            severity: "error",
            target: `${key} [request_body] ${media}`,
            category: "request_body_mismatch",
            message: `${key}: request_body のメディア型 ${media} が OpenAPI 側にありません。`,
          });
          continue;
        }
        diffJsonSchemas(
          specContent[media]?.schema,
          actualContent[media]?.schema,
          `${key} [request_body] ${media}`,
          "",
          findings,
        );
      }
      for (const media of Object.keys(actualContent).sort()) {
        if (!Object.hasOwn(specContent, media)) {
          findings.push({
            kind: "openapi",
            severity: "warning",
            target: `${key} [request_body] ${media}`,
            category: "request_body_mismatch",
            message: `${key}: OpenAPI 側の request_body に仕様未記載のメディア型 ${media} があります。`,
          });
        }
      }
    }
  }

  for (const key of [...actualOps.keys()].sort()) {
    if (!specOps.has(key)) {
      findings.push({
        kind: "openapi",
        severity: "warning",
        target: key,
        category: "extra_in_actual",
        message: `OpenAPI 側に仕様未記載のエンドポイント ${key} が存在します。`,
      });
    }
  }

  return {
    version: 1,
    kind: "openapi",
    hasDrift: findings.length > 0,
    findings,
  };
}

/**
 * Compares physical `data_model` tables in Jiku specs against an external SQL
 * DDL script to detect schema drift (tables, PKs, columns, defaults, checks/enums,
 * foreign keys, and indexes).
 */
export function detectSqlDdlDrift(
  input: SpecDocument | readonly SpecDocument[],
  sqlSource: string,
): ContractDriftReport {
  const docs = Array.isArray(input) ? input : [input];
  const imported = importSqlDdlToSpec(sqlSource, {
    specKey: "ACTUAL-DB",
    title: "Actual SQL DDL",
  });

  type PhysicalTable = Extract<
    BlockOf<"data_model">,
    { mode: "physical" }
  >["tables"][number];

  const specTables = new Map<string, PhysicalTable>();
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type === "data_model" && block.mode === "physical") {
        for (const t of block.tables) specTables.set(t.name, t);
      }
    }
  }

  const actualTables = new Map<string, PhysicalTable>();
  for (const block of imported.document.blocks) {
    if (block.type === "data_model" && block.mode === "physical") {
      for (const t of block.tables) actualTables.set(t.name, t);
    }
  }

  const findings: DriftFinding[] = [];
  for (const [tableName, specTable] of [...specTables.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const actualTable = actualTables.get(tableName);
    if (!actualTable) {
      findings.push({
        kind: "sql",
        severity: "error",
        target: tableName,
        category: "missing_in_actual",
        message: `仕様に定義されたテーブル ${tableName} が SQL DDL 側に存在しません。`,
      });
      continue;
    }

    if (JSON.stringify(specTable.primary_key) !== JSON.stringify(actualTable.primary_key)) {
      findings.push({
        kind: "sql",
        severity: "error",
        target: tableName,
        category: "primary_key_mismatch",
        message: `テーブル ${tableName} の主キーが不一致です（仕様: [${specTable.primary_key.join(", ")}], SQL: [${actualTable.primary_key.join(", ")}]）。`,
      });
    }

    const specCols = new Map(specTable.columns.map((c) => [c.name, c]));
    const actualCols = new Map(actualTable.columns.map((c) => [c.name, c]));
    for (const [colName, sc] of specCols.entries()) {
      const ac = actualCols.get(colName);
      if (!ac) {
        findings.push({
          kind: "sql",
          severity: "error",
          target: `${tableName}.${colName}`,
          category: "column_missing",
          message: `カラム ${tableName}.${colName} が SQL DDL 側に存在しません。`,
        });
        continue;
      }
      if (sc.nullable !== ac.nullable) {
        findings.push({
          kind: "sql",
          severity: "error",
          target: `${tableName}.${colName}`,
          category: "column_mismatch",
          message: `カラム ${tableName}.${colName} の nullable が不一致です（仕様: ${sc.nullable}, SQL: ${ac.nullable}）。`,
        });
      }
      if (normalizeSqlType(sc.type) !== normalizeSqlType(ac.type)) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName}.${colName}`,
          category: "column_mismatch",
          message: `カラム ${tableName}.${colName} の型表記が異なります（仕様: ${sc.type}, SQL: ${ac.type}）。`,
        });
      }
      if (sc.default !== undefined || ac.default !== undefined) {
        const sDef = sc.default !== undefined ? normalizeSqlExpr(sc.default) : "";
        const aDef = ac.default !== undefined ? normalizeSqlExpr(ac.default) : "";
        if (sDef !== aDef) {
          findings.push({
            kind: "sql",
            severity: "warning",
            target: `${tableName}.${colName}`,
            category: "constraint_mismatch",
            message: `カラム ${tableName}.${colName} の DEFAULT 値が不一致です（仕様: ${sc.default ?? "(なし)"}, SQL: ${ac.default ?? "(なし)"}）。`,
          });
        }
      }
      if (sc.check !== undefined || ac.check !== undefined) {
        const sChk = sc.check !== undefined ? normalizeSqlExpr(sc.check) : "";
        const aChk = ac.check !== undefined ? normalizeSqlExpr(ac.check) : "";
        if (sChk !== aChk) {
          findings.push({
            kind: "sql",
            severity: "warning",
            target: `${tableName}.${colName}`,
            category: "constraint_mismatch",
            message: `カラム ${tableName}.${colName} の CHECK 制約が不一致です（仕様: ${sc.check ?? "(なし)"}, SQL: ${ac.check ?? "(なし)"}）。`,
          });
        }
      }
    }
    for (const colName of actualCols.keys()) {
      if (!specCols.has(colName)) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName}.${colName}`,
          category: "column_extra",
          message: `SQL DDL 側に仕様未記載のカラム ${tableName}.${colName} が存在します。`,
        });
      }
    }

    // Foreign keys comparison
    const fkKey = (fk: NonNullable<PhysicalTable["foreign_keys"]>[number]) =>
      `${fk.columns.map((c) => c.toLowerCase()).join(",")}->${fk.table.toLowerCase()}(${fk.references.map((c) => c.toLowerCase()).join(",")})`;
    const specFks = new Map((specTable.foreign_keys ?? []).map((fk) => [fkKey(fk), fk]));
    const actualFks = new Map((actualTable.foreign_keys ?? []).map((fk) => [fkKey(fk), fk]));
    for (const [key, sfk] of [...specFks.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const afk = actualFks.get(key);
      if (!afk) {
        findings.push({
          kind: "sql",
          severity: "error",
          target: `${tableName} FK(${key})`,
          category: "foreign_key_mismatch",
          message: `テーブル ${tableName} の外部キー ${key} が SQL DDL 側に存在しません。`,
        });
        continue;
      }
      if ((sfk.on_delete ?? "").toLowerCase() !== (afk.on_delete ?? "").toLowerCase()) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} FK(${key})`,
          category: "foreign_key_mismatch",
          message: `テーブル ${tableName} の外部キー ${key} の ON DELETE が不一致です（仕様: ${sfk.on_delete ?? "(なし)"}, SQL: ${afk.on_delete ?? "(なし)"}）。`,
        });
      }
      if ((sfk.on_update ?? "").toLowerCase() !== (afk.on_update ?? "").toLowerCase()) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} FK(${key})`,
          category: "foreign_key_mismatch",
          message: `テーブル ${tableName} の外部キー ${key} の ON UPDATE が不一致です（仕様: ${sfk.on_update ?? "(なし)"}, SQL: ${afk.on_update ?? "(なし)"}）。`,
        });
      }
    }
    for (const key of [...actualFks.keys()].sort()) {
      if (!specFks.has(key)) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} FK(${key})`,
          category: "foreign_key_mismatch",
          message: `SQL DDL 側に仕様未記載の外部キー ${tableName} (${key}) が存在します。`,
        });
      }
    }

    // Indexes comparison
    const idxKey = (idx: NonNullable<PhysicalTable["indexes"]>[number]) =>
      idx.columns
        ? `cols:${idx.columns.map((c) => c.toLowerCase()).join(",")}`
        : `expr:${normalizeSqlExpr(idx.expression ?? "")}`;
    const specIdxs = new Map((specTable.indexes ?? []).map((idx) => [idxKey(idx), idx]));
    const actualIdxs = new Map((actualTable.indexes ?? []).map((idx) => [idxKey(idx), idx]));
    for (const [key, sidx] of [...specIdxs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const aidx = actualIdxs.get(key);
      if (!aidx) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} INDEX(${sidx.name})`,
          category: "index_mismatch",
          message: `テーブル ${tableName} のインデックス ${sidx.name} (${key}) が SQL DDL 側に存在しません。`,
        });
        continue;
      }
      if (Boolean(sidx.unique) !== Boolean(aidx.unique)) {
        findings.push({
          kind: "sql",
          severity: "error",
          target: `${tableName} INDEX(${sidx.name})`,
          category: "index_mismatch",
          message: `テーブル ${tableName} のインデックス ${sidx.name} の UNIQUE 指定が不一致です（仕様: ${Boolean(sidx.unique)}, SQL: ${Boolean(aidx.unique)}）。`,
        });
      }
      if (
        (sidx.where !== undefined || aidx.where !== undefined) &&
        normalizeSqlExpr(sidx.where ?? "") !== normalizeSqlExpr(aidx.where ?? "")
      ) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} INDEX(${sidx.name})`,
          category: "index_mismatch",
          message: `テーブル ${tableName} のインデックス ${sidx.name} の WHERE 条件が不一致です（仕様: ${sidx.where ?? "(なし)"}, SQL: ${aidx.where ?? "(なし)"}）。`,
        });
      }
    }
    for (const [key, aidx] of [...actualIdxs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (!specIdxs.has(key)) {
        findings.push({
          kind: "sql",
          severity: "warning",
          target: `${tableName} INDEX(${aidx.name})`,
          category: "index_mismatch",
          message: `SQL DDL 側に仕様未記載のインデックス ${tableName}.${aidx.name} (${key}) が存在します。`,
        });
      }
    }
  }

  for (const tableName of [...actualTables.keys()].sort()) {
    if (!specTables.has(tableName)) {
      findings.push({
        kind: "sql",
        severity: "warning",
        target: tableName,
        category: "extra_in_actual",
        message: `SQL DDL 側に仕様未記載のテーブル ${tableName} が存在します。`,
      });
    }
  }

  return {
    version: 1,
    kind: "sql",
    hasDrift: findings.length > 0,
    findings,
  };
}

/** Formats a contract drift report as human-readable text. */
export function formatDriftReportText(report: ContractDriftReport): string {
  if (!report.hasDrift) {
    return `${report.kind.toUpperCase()} 契約との乖離（ドリフト）はありません。\n`;
  }
  const lines = [
    `${report.kind.toUpperCase()} 契約との乖離が ${report.findings.length} 件検出されました:`,
    ...report.findings.map(
      (f) => `  [${f.severity}] ${f.target} (${f.category}): ${f.message}`,
    ),
  ];
  return `${lines.join("\n")}\n`;
}

/** Formats a contract drift report as one-line well-formed Unicode JSON. */
export function formatDriftReportJson(report: ContractDriftReport): string {
  return JSON.stringify(report, (_k, value) =>
    typeof value === "string" ? value.replace(loneSurrogate, "\uFFFD") : value,
  );
}
