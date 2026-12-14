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
    | "column_missing"
    | "column_extra"
    | "column_mismatch"
    | "primary_key_mismatch";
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

/**
 * Compares `api_operation` blocks in Jiku specs against an external OpenAPI
 * JSON/YAML contract to detect API drift.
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

    // Check response status codes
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

    // Check parameters by (in, name)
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
      } else if (ap.required !== sp.required) {
        findings.push({
          kind: "openapi",
          severity: "error",
          target: `${key} (${pKey})`,
          category: "parameter_mismatch",
          message: `${key}: パラメータ ${pKey} の required が不一致です（仕様: ${sp.required}, OpenAPI: ${ap.required}）。`,
        });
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

    // Check request_body presence
    if (Boolean(specOp.request_body) !== Boolean(actualOp.request_body)) {
      findings.push({
        kind: "openapi",
        severity: "error",
        target: key,
        category: "request_body_mismatch",
        message: `${key}: request_body の有無が不一致です（仕様: ${Boolean(specOp.request_body)}, OpenAPI: ${Boolean(actualOp.request_body)}）。`,
      });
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
 * DDL script to detect schema drift.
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
