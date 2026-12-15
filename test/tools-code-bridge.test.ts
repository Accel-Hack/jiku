import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "@jiku-lang/jiku/cli";
import {
  exportSpecToOpenApi,
  exportSpecToSqlDdl,
} from "@jiku-lang/jiku/exporters";
import {
  importOpenApiToSpec,
  importSqlDdlToSpec,
} from "@jiku-lang/jiku/importers";
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { checkCodeReferences } from "@jiku-lang/jiku/tools/code-refs";
import {
  detectOpenApiDrift,
  detectSqlDdlDrift,
  formatDriftReportJson,
  formatDriftReportText,
} from "@jiku-lang/jiku/tools/drift";
import {
  assertSpecOraclePassed,
  runSpecOracleSuite,
  verifyAcceptanceCasesImplementation,
  verifyDecisionTableImplementation,
  verifyPermissionMatrixImplementation,
  verifyStateMachineImplementation,
} from "@jiku-lang/jiku/tools/oracle-runner";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-bridge-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function invokeCli(argv: readonly string[], cwd = dir) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(argv, {
    cwd,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr };
}

const SAMPLE_API_SPEC = `[spec ORDERS-API] "注文 API 仕様"
version = 1

[[api_operation #create_order]] "注文を作成する"
method = POST
path = "/v1/orders"
authentication = "Bearer JWT"
description = "新しい注文を作成する"

[param "Idempotency-Key"] { in = header, type = "string", required = true, description = "冪等性キー" }

[request_body] "注文作成リクエスト"
required = true
content."application/json".schema = { type = "object", required = ["sku"], properties = { sku = { type = "string" } } }
content."application/json".example = { sku = "SKU-001" }

[response "201"] "作成成功"
content."application/json".schema = { type = "object", required = ["order_id"], properties = { order_id = { type = "string" } } }
content."application/json".example = { order_id = "ord_01" }

[response "400"] "入力エラー"

[[api_operation #get_order]] "注文を取得する"
method = GET
path = "/v1/orders/{order_id}"

[param "order_id"] { in = path, type = "string", required = true }

[response "200"] "取得成功"
content."application/json".schema = { type = "object", required = ["order_id"], properties = { order_id = { type = "string" } } }

[response "404"] "未検出"
`;

const SAMPLE_DB_SPEC = `[spec ORDERS-DB] "注文 DB 物理設計"
version = 1

[[data_model #schema]] "注文テーブル"
mode = physical

[table #orders]
description = "注文ヘッダ"
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文ID" |
| status | text | false | "ステータス" |
| note | text | true | "備考" |

[index #idx_orders_status] { columns = [status], unique = false }
`;

const SAMPLE_LOGIC_SPEC = `[spec ORDER-RULES] "注文業務ルール"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |

[[state_transitions #order_state]] "注文状態遷移"
mode = multi

[flag #cancelled] "キャンセル済"
default = false

[axis #status] "状態"
initial = draft
terminal = [shipped]
* -> draft : "注文作成"
draft -> paid : "決済完了" { requires.flags.cancelled = false }
paid -> shipped : "出荷確定" { requires.flags.cancelled = false, requires.axes.payment = [captured] }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "課金確定" { requires.flags.cancelled = false }

[invariant #no_ship_cancelled] "キャンセル済み注文は出荷しない"
forbid.axes.status = [shipped]
forbid.flags.cancelled = true

[[permission_matrix #rbac]] "注文操作権限"
[role #admin] "管理者"
[role #guest] "ゲスト"
[action] "承認" { resource = "order", permissions.admin = allow, permissions.guest = deny }
[action] "閲覧" { resource = "order", permissions.admin = allow, permissions.guest = conditional, condition = "自分の注文のみ" }

[[acceptance_criteria #ac]] "受入基準"
[scenario] "送料の計算"
given = "会員区分と購入金額が与えられる"
when = "送料を計算する"
then = "規定の送料を返す"
ref = &ORDER-RULES#shipping

[case #AC-1]
input."会員" = "有料"
input."金額" = "5000円未満"
expected = "無料"

[case #AC-2]
input."会員" = "無料"
input."金額" = "5000円未満"
expected = "550円"
`;

describe("PR 5: Exporters, Contract Drift Detection, Executable Oracle Runner, and code:// Verification", () => {
  test("exportSpecToOpenApi produces OpenAPI 3.1.0 JSON/YAML that round-trips with zero drift and detects contract drift", () => {
    const doc = parseSpecJiku(SAMPLE_API_SPEC);
    const jsonOut = exportSpecToOpenApi(doc, { format: "json", version: "2.0.0" });
    expect(jsonOut.operationCount).toBe(2);
    expect(jsonOut.document.openapi).toBe("3.1.0");
    expect((jsonOut.document.info as Record<string, unknown>).version).toBe("2.0.0");

    const yamlOut = exportSpecToOpenApi(doc, { format: "yaml" });
    expect(yamlOut.text).toContain("openapi: 3.1.0");
    expect(yamlOut.text).toContain("/v1/orders:");

    // Round-trip via importer succeeds and shows zero drift
    const reimported = importOpenApiToSpec(jsonOut.text, {
      specKey: "ROUNDTRIP-API",
      title: "Roundtrip API",
    });
    expect(reimported.document.blocks.filter((b) => b.type === "api_operation")).toHaveLength(2);

    const cleanDrift = detectOpenApiDrift(doc, jsonOut.text);
    expect(cleanDrift.hasDrift).toBe(false);
    expect(cleanDrift.findings).toHaveLength(0);
    expect(formatDriftReportText(cleanDrift)).toContain("乖離（ドリフト）はありません");

    // Mutate OpenAPI to introduce missing response, parameter required mismatch, missing requestBody, missing endpoint, and extra endpoint
    const mutated = JSON.parse(jsonOut.text) as Record<string, any>;
    delete mutated.paths["/v1/orders"].post.responses["400"];
    mutated.paths["/v1/orders"].post.responses["202"] = { description: "Accepted" };
    mutated.paths["/v1/orders"].post.parameters[0].required = false;
    delete mutated.paths["/v1/orders"].post.requestBody;
    delete mutated.paths["/v1/orders/{order_id}"];
    mutated.paths["/v1/health"] = {
      get: { operationId: "health", summary: "Health", responses: { "200": { description: "OK" } } },
    };

    const drift = detectOpenApiDrift(doc, JSON.stringify(mutated));
    expect(drift.hasDrift).toBe(true);
    const categories = new Set(drift.findings.map((f) => f.category));
    expect(categories.has("response_mismatch")).toBe(true);
    expect(
      drift.findings.some(
        (f) =>
          f.category === "response_mismatch" &&
          f.severity === "error" &&
          f.target.includes("[400]"),
      ),
    ).toBe(true);
    expect(
      drift.findings.some(
        (f) =>
          f.category === "response_mismatch" &&
          f.severity === "warning" &&
          f.target.includes("[202]"),
      ),
    ).toBe(true);
    expect(categories.has("parameter_mismatch")).toBe(true);
    expect(categories.has("request_body_mismatch")).toBe(true);
    expect(categories.has("missing_in_actual")).toBe(true);
    expect(categories.has("extra_in_actual")).toBe(true);

    expect(formatDriftReportText(drift)).toContain("OPENAPI 契約との乖離");
    const parsedJson = JSON.parse(formatDriftReportJson(drift));
    expect(parsedJson.version).toBe(1);
    expect(parsedJson.hasDrift).toBe(true);
  });

  test("exportSpecToSqlDdl produces Postgres/MySQL/SQLite DDL that round-trips with zero drift and detects schema drift", () => {
    const doc = parseSpecJiku(SAMPLE_DB_SPEC);
    const pgOut = exportSpecToSqlDdl(doc, { dialect: "postgres" });
    expect(pgOut.tableCount).toBe(1);
    expect(pgOut.sql).toContain('CREATE TABLE "orders"');
    expect(pgOut.sql).toContain('PRIMARY KEY ("id")');
    expect(pgOut.sql).toContain('CREATE INDEX "idx_orders_status" ON "orders" ("status");');

    const mysqlOut = exportSpecToSqlDdl(doc, { dialect: "mysql" });
    expect(mysqlOut.sql).toContain("CREATE TABLE `orders`");

    const sqliteOut = exportSpecToSqlDdl(doc, { dialect: "sqlite" });
    expect(sqliteOut.sql).toContain('CREATE TABLE "orders"');

    // Round-trip via importer succeeds and has zero drift
    const reimported = importSqlDdlToSpec(pgOut.sql, {
      specKey: "ROUNDTRIP-DB",
      title: "Roundtrip DB",
    });
    expect(reimported.document.blocks).toHaveLength(1);

    const cleanDrift = detectSqlDdlDrift(doc, pgOut.sql);
    expect(cleanDrift.hasDrift).toBe(false);
    expect(cleanDrift.findings).toHaveLength(0);

    // Mutate SQL DDL: change nullability, drop column, change type, add extra column & extra table
    const driftedSql = `
CREATE TABLE "orders" (
  "id" uuid NOT NULL,
  "status" varchar(32),
  "extra_col" integer NOT NULL,
  PRIMARY KEY ("id", "extra_col")
);
CREATE TABLE "audit_logs" (
  "id" uuid NOT NULL,
  PRIMARY KEY ("id")
);
`;
    const drift = detectSqlDdlDrift(doc, driftedSql);
    expect(drift.hasDrift).toBe(true);
    const categories = new Set(drift.findings.map((f) => f.category));
    expect(categories.has("primary_key_mismatch")).toBe(true);
    expect(categories.has("column_missing")).toBe(true);
    expect(categories.has("column_mismatch")).toBe(true);
    expect(categories.has("column_extra")).toBe(true);
    expect(categories.has("extra_in_actual")).toBe(true);
    expect(drift.findings.some((f) => f.message.includes("nullable"))).toBe(true);
  });

  test("Oracle runner verifies conforming implementations and catches injected bugs across all 4 block types", () => {
    const doc = parseSpecJiku(SAMPLE_LOGIC_SPEC);
    const oracle = extractSpecTestOracle(doc);

    const calcShipping = (inputs: Record<string, string>) => {
      if (inputs["会員"] === "有料") return "無料";
      return inputs["金額"] === "5000円以上" ? "無料" : "550円";
    };

    const orderMachine = {
      init: (snap: { currentByAxis: Record<string, string | null>; flags: Record<string, boolean> }) => ({
        status: snap.currentByAxis.status ?? "draft",
        payment: snap.currentByAxis.payment ?? "unpaid",
        cancelled: Boolean(snap.flags.cancelled),
      }),
      step: (
        state: { status: string; payment: string; cancelled: boolean },
        ev: { axisId: string; kind: "create" | "transition"; from: string | null; to: string; flags: Record<string, boolean> },
      ) => {
        const cancelled = ev.flags.cancelled ?? state.cancelled;
        if (ev.axisId === "status" && ev.kind === "create" && ev.to === "draft") {
          return { ok: true as const, state: { ...state, status: "draft", cancelled } };
        }
        if (cancelled) return { ok: false as const };
        if (ev.axisId === "payment" && state.payment === "unpaid" && ev.from === "unpaid" && ev.to === "captured") {
          return { ok: true as const, state: { ...state, payment: "captured", cancelled } };
        }
        if (ev.axisId === "status" && state.status === "draft" && ev.from === "draft" && ev.to === "paid") {
          return { ok: true as const, state: { ...state, status: "paid", cancelled } };
        }
        if (
          ev.axisId === "status" &&
          state.status === "paid" &&
          ev.from === "paid" &&
          ev.to === "shipped" &&
          state.payment === "captured"
        ) {
          return { ok: true as const, state: { ...state, status: "shipped", cancelled } };
        }
        return { ok: false as const };
      },
    };

    const checkPerm = ({ roleId, action }: { roleId: string; action: string }) => {
      if (roleId === "admin") return "allow";
      return action === "閲覧" ? "conditional" : "deny";
    };

    const checkAc = (c: { inputs?: Record<string, unknown> }) => {
      if (c.inputs?.["会員"] === "有料") return "無料";
      return c.inputs?.["金額"] === "5000円以上" ? "無料" : "550円";
    };

    // Individual verifiers pass
    expect(verifyDecisionTableImplementation(oracle.decisionTables[0]!, calcShipping).failed).toBe(0);
    expect(verifyStateMachineImplementation(oracle.stateMachines[0]!, orderMachine).failed).toBe(0);
    expect(verifyPermissionMatrixImplementation(oracle.permissionChecks, checkPerm).failed).toBe(0);
    expect(verifyAcceptanceCasesImplementation(oracle.acceptanceCases, checkAc).failed).toBe(0);

    // Suite runner passes and assertSpecOraclePassed does not throw
    const suitePass = runSpecOracleSuite(oracle, {
      decisionTables: { shipping: calcShipping },
      stateMachines: { order_state: orderMachine },
      permissionMatrices: { rbac: checkPerm },
      acceptanceCases: { ac: checkAc },
    });
    expect(suitePass.total).toBeGreaterThan(0);
    expect(suitePass.failed).toBe(0);
    expect(() => assertSpecOraclePassed(suitePass)).not.toThrow();

    // Inject bugs into each implementation and confirm oracle runner catches all 4!
    const buggyMachine = {
      init: orderMachine.init,
      // Bug: forgets to reject transitions when cancelled = true (violates negativeCases!)
      step: (
        state: { status: string; cancelled: boolean },
        ev: { to: string },
      ) => ({ ok: true as const, state: { ...state, status: ev.to } }),
    };

    const suiteFail = runSpecOracleSuite(oracle, {
      decisionTables: { shipping: () => "無料" }, // wrong for 無料 + 5000円未満
      stateMachines: { order_state: buggyMachine }, // allows blocked negative transition
      permissionMatrices: { rbac: () => "allow" }, // allows guest 承認
      acceptanceCases: { ac: () => "0円" }, // mismatches AC-1 & AC-2
    });
    expect(suiteFail.failed).toBeGreaterThanOrEqual(4);
    expect(new Set(suiteFail.failures.map((f) => f.kind))).toEqual(
      new Set(["decision_table", "state_machine", "permission_matrix", "acceptance_case"]),
    );
    expect(() => assertSpecOraclePassed(suiteFail)).toThrow("Jiku oracle verification failed");
  });

  test("checkCodeReferences validates code:// file existence and line range bounds with exact spans", async () => {
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(
      join(dir, "src/orders.ts"),
      "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n",
      "utf8",
    );

    const specSource = `[spec CODE-LINKS] "実装対応"
version = 1

[[acceptance_criteria #links]] "コード参照"
[scenario] "正常"
given = "g"
when = "w"
then = "t"
ref = &code:src/orders.ts#L1-L3

[case #c1]
input.k = "a"
expected = "ok"
requirement_ref = &code:src/does-not-exist.ts

[case #c2]
input.k = "b"
expected = "ok"
requirement_ref = &code:src/orders.ts#L1-L99
`;

    const diags = checkCodeReferences(
      [{ file: "CODE-LINKS.jiku", source: specSource }],
      { codeRoot: dir },
    );
    expect(diags.map((d) => d.code)).toEqual([
      "JIKU_CODE_REF_NOT_FOUND",
      "JIKU_CODE_REF_OUT_OF_RANGE",
    ]);
    expect(diags[0]?.span?.start.line).toBe(14);
    expect(diags[1]?.span?.start.line).toBe(19);
  });

  test("Scenario: CLI jiku export, jiku drift, and jiku lint --check-code-refs end-to-end", async () => {
    await mkdir(join(dir, "specs"), { recursive: true });
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(join(dir, "specs/orders-api.jiku"), SAMPLE_API_SPEC, "utf8");
    await writeFile(join(dir, "specs/orders-db.jiku"), SAMPLE_DB_SPEC, "utf8");
    await writeFile(join(dir, "src/handler.ts"), "line1\nline2\n", "utf8");
    await writeFile(
      join(dir, "specs/trace.jiku"),
      `[spec TRACE] "トレース"\nversion = 1\n\n[[acceptance_criteria #m]] "実装"\n[scenario] "ハンドラ"\ngiven = "g"\nwhen = "w"\nthen = "t"\nref = &code:src/handler.ts#L1-L5\n`,
      "utf8",
    );

    // 1. Export OpenAPI & SQL DDL via CLI
    const expApi = await invokeCli([
      "export",
      "openapi",
      "specs/orders-api.jiku",
      "-o",
      "openapi.json",
    ]);
    expect(expApi.code).toBe(0);
    const openApiText = await readFile(join(dir, "openapi.json"), "utf8");
    expect(openApiText).toContain("/v1/orders");

    const expSql = await invokeCli([
      "export",
      "sql",
      "specs/orders-db.jiku",
      "--dialect",
      "postgres",
      "-o",
      "schema.sql",
    ]);
    expect(expSql.code).toBe(0);

    // 2. Drift check returns 0 when specs and exported contracts match
    const driftApiOk = await invokeCli([
      "drift",
      "--openapi",
      "openapi.json",
      "specs/orders-api.jiku",
    ]);
    expect(driftApiOk.code).toBe(0);

    const driftSqlOk = await invokeCli([
      "drift",
      "--sql",
      "schema.sql",
      "specs/orders-db.jiku",
    ]);
    expect(driftSqlOk.code).toBe(0);

    // 3. Introduce drift in openapi.json -> jiku drift exits 1 and outputs JSON report
    const parsed = JSON.parse(openApiText);
    delete parsed.paths["/v1/orders/{order_id}"];
    await writeFile(join(dir, "openapi.json"), JSON.stringify(parsed, null, 2), "utf8");

    const driftApiFail = await invokeCli([
      "drift",
      "--openapi",
      "openapi.json",
      "--format",
      "json",
      "specs/orders-api.jiku",
    ]);
    expect(driftApiFail.code).toBe(1);
    const driftJson = JSON.parse(driftApiFail.stdout);
    expect(driftJson.hasDrift).toBe(true);
    expect(driftJson.findings[0]?.category).toBe("missing_in_actual");

    // 4. jiku lint --check-code-refs flags out-of-range line reference in trace.jiku
    const lintCode = await invokeCli([
      "lint",
      "--check-code-refs",
      "--code-root",
      ".",
      "--format",
      "json",
      "specs/trace.jiku",
    ]);
    expect(lintCode.code).toBe(0); // warning severity
    const lintJson = JSON.parse(lintCode.stdout);
    expect(
      lintJson.diagnostics.some(
        (d: { code: string }) => d.code === "JIKU_CODE_REF_OUT_OF_RANGE",
      ),
    ).toBe(true);
  });
});
