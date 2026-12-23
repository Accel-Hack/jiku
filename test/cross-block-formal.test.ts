import { describe, expect, test } from "bun:test";
import { verifyCrossBlock } from "@jiku-lang/jiku/formal";
import { collectProjectLintWarnings, collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { diffSpecSources } from "@jiku-lang/jiku/tools/diff";
import { validateJikuWasm } from "@jiku-lang/jiku/wasm";

describe("PR 3: cross-block formal verification and JSON Schema subtyping", () => {
  test("state_transitions × decision_table catches subsumed and missing decision_outcome guards", () => {
    const buggy = `[spec CB-DT] "判定表ガード検証"
version = 1

[[decision_table #approval]] "承認判定"
hit_policy = first
| "会員" | "金額" => "判定" |
| --- | --- => --- |
| "有料" | "*" => "自動承認" |
| "有料" | ">= 5000" => "特別承認" |
| "無料" | "*" => "手動審査" |

[[state_transitions #order]] "注文"
mode = single
initial = draft
terminal = [approved, rejected]
draft -> approved : "auto_approve" { decision_ref = &CB-DT#approval, decision_outcome = "自動承認" }
draft -> approved : "special_approve" { decision_ref = &CB-DT#approval, decision_outcome = "特別承認" }
draft -> rejected : "ghost_reject" { decision_ref = &CB-DT#approval, decision_outcome = "存在しない結果" }
`;
    const doc = parseSpecJiku(buggy);
    // Round-trip formatting preserves decision_ref and decision_outcome idempotently.
    expect(parseSpecJiku(formatSpecJiku(doc))).toEqual(doc);

    const report = verifyCrossBlock(doc);
    expect(report.checkedGuards).toBe(3);
    const guardTargets = report.findings
      .filter((f) => f.rule === "cross_block_unsatisfiable_guard")
      .map((f) => f.targetId)
      .sort();
    expect(guardTargets).toEqual([
      "main:draft->approved:special_approve",
      "main:draft->rejected:ghost_reject",
    ]);

    // Native WASM lint and TS lint agree 100%.
    const tsTargets = collectSpecLintWarnings(doc, { locale: "en" })
      .filter((w) => w.rule === "cross_block_unsatisfiable_guard")
      .map((w) => w.targetId)
      .sort();
    const wasmTargets = validateJikuWasm(buggy, false, "en")
      .warnings.filter((w) => w.rule === "cross_block_unsatisfiable_guard")
      .map((w) => w.target_id)
      .sort();
    expect(tsTargets).toEqual(guardTargets);
    expect(wasmTargets).toEqual(guardTargets);
  });

  test("state_transitions × permission_matrix proves per-role reachability, dead transitions, and SoD violations", () => {
    const clean = `[spec CB-RBAC] "職務分離検証"
version = 1

[[state_transitions #expense]] "経費申請"
mode = single
initial = draft
terminal = [approved]
draft -> submitted : "submit" { allowed_roles = [applicant] }
submitted -> approved : "approve" { allowed_roles = [approver] }

[[permission_matrix #rbac]] "権限表"
[role #applicant] "申請者"
[role #approver] "承認者"

[action] "submit"
permissions.applicant = allow
permissions.approver = deny
ref = &CB-RBAC#expense

[action] "approve"
permissions.applicant = deny
permissions.approver = allow
ref = &CB-RBAC#expense
`;
    const cleanDoc = parseSpecJiku(clean);
    expect(parseSpecJiku(formatSpecJiku(cleanDoc))).toEqual(cleanDoc);

    const cleanReport = verifyCrossBlock(cleanDoc);
    expect(cleanReport.findings).toEqual([]);
    const byRole = new Map(cleanReport.roleReachability.map((r) => [r.roleId, r]));
    // Neither role can single-handedly reach terminal `approved`!
    expect(byRole.get("applicant")?.canReachTerminal).toBe(false);
    expect(byRole.get("applicant")?.reachableStates).toEqual(["draft", "submitted"]);
    expect(byRole.get("approver")?.canReachTerminal).toBe(false);
    expect(byRole.get("approver")?.reachableStates).toEqual(["draft"]);

    // Case 1: SoD violation — applicant mistakenly granted `approve` as well!
    const sodBuggy = clean.replace(
      "[action] \"approve\"\npermissions.applicant = deny",
      "[action] \"approve\"\npermissions.applicant = allow",
    );
    const sodDoc = parseSpecJiku(sodBuggy);
    const sodReport = verifyCrossBlock(sodDoc);
    const sod = sodReport.findings.find((f) => f.rule === "cross_block_sod_violation");
    expect(sod).toBeDefined();
    expect(sod?.roleId).toBe("applicant");
    expect(sod?.trace?.map((s) => s.event)).toEqual(["submit", "approve"]);

    // Native WASM and TS lint agree on SoD violation.
    const wasmSod = validateJikuWasm(sodBuggy, false, "en")
      .warnings.filter((w) => w.rule === "cross_block_sod_violation");
    const tsSod = collectSpecLintWarnings(sodDoc, { locale: "en" })
      .filter((w) => w.rule === "cross_block_sod_violation");
    expect(wasmSod).toHaveLength(1);
    expect(tsSod).toHaveLength(1);
    expect(wasmSod[0]?.target_id).toBe(tsSod[0]?.targetId);

    // Case 2: Dead transition — approver denied on `approve` (nobody can execute it!).
    const deadBuggy = clean.replace(
      "permissions.approver = allow",
      "permissions.approver = deny",
    );
    const deadDoc = parseSpecJiku(deadBuggy);
    const tsDead = collectSpecLintWarnings(deadDoc, { locale: "en" })
      .filter((w) => w.rule === "cross_block_permission_dead_transition");
    const wasmDead = validateJikuWasm(deadBuggy, false, "en")
      .warnings.filter((w) => w.rule === "cross_block_permission_dead_transition");
    expect(tsDead.map((w) => w.targetId)).toEqual(["main:submitted->approved:approve"]);
    expect(wasmDead.map((w) => w.target_id)).toEqual(["main:submitted->approved:approve"]);
  });

  test("state_transitions × data_model verifies physical column enum covers all reachable states (same-page and cross-page)", () => {
    const statePage = `[spec ST-1] "注文ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文状態"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [completed, cancelled]
draft -> confirmed : "confirm"
confirmed -> completed : "complete"
confirmed -> cancelled : "cancel"

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"
`;
    const dbPage = `[spec DB-1] "注文DB"
version = 1

[[data_model #er]] "物理ER"
mode = physical

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |
| status | "varchar(32)" | false | "状態" | { enum = ["draft", "confirmed", "completed"], ref = &ST-1#lifecycle.order }
`;
    const stDoc = parseSpecJiku(statePage);
    const dbDoc = parseSpecJiku(dbPage);
    expect(parseSpecJiku(formatSpecJiku(dbDoc))).toEqual(dbDoc);

    // Cross-page verification catches missing `cancelled` in DB column enum!
    const crossReport = verifyCrossBlock(dbDoc, [stDoc]);
    expect(crossReport.checkedEnums).toBe(1);
    expect(crossReport.findings).toHaveLength(1);
    expect(crossReport.findings[0]?.rule).toBe("cross_block_state_enum_mismatch");
    expect(crossReport.findings[0]?.targetId).toBe("orders.status");
    expect(crossReport.findings[0]?.missingValues).toEqual(["cancelled"]);

    // Cross-page project lint also reports it cleanly on DB-1!
    const projectWarnings = collectProjectLintWarnings([stDoc, dbDoc], { locale: "en" });
    const dbWarnings = projectWarnings.get("DB-1") ?? [];
    expect(dbWarnings.map((w) => `${w.rule}:${w.targetId}`)).toEqual([
      "cross_block_state_enum_mismatch:orders.status",
    ]);

    // Same-page verification with Native/WASM parity.
    const samePage = `[spec SAME-1] "同一ページ"
version = 1

[[state_transitions #lifecycle]] "状態"
mode = single
initial = open
terminal = [closed, archived]
open -> closed : "close"
open -> archived : "archive"

[[data_model #er]] "ER"
mode = physical
[table #tickets]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |
| status | "varchar(32)" | false | "状態" | { enum = ["open", "closed"], ref = &SAME-1#lifecycle }
`;
    const sameDoc = parseSpecJiku(samePage);
    const tsEnum = collectSpecLintWarnings(sameDoc, { locale: "en" })
      .filter((w) => w.rule === "cross_block_state_enum_mismatch");
    const wasmEnum = validateJikuWasm(samePage, false, "en")
      .warnings.filter((w) => w.rule === "cross_block_state_enum_mismatch");
    expect(tsEnum.map((w) => w.targetId)).toEqual(["tickets.status"]);
    expect(wasmEnum.map((w) => w.target_id)).toEqual(["tickets.status"]);
  });

  test("expanded JSON Schema subtyping handles union types, const, additionalProperties, uniqueItems, minProperties, and allOf/anyOf/oneOf", () => {
    const mkApi = (reqSchema: string, resSchema = '{ type = "object" }') => `[spec API-SUB] "Subtyping"
version = 1

[[api_operation #op]] "Op"
method = POST
path = "/items"

[request_body] "Req"
required = true
content."application/json".schema = ${reqSchema}

[response "200"] "OK"
content."application/json".schema = ${resSchema}
`;
    const diff = (before: string, after: string) =>
      diffSpecSources([{ file: "api.jiku", source: before }], [{ file: "api.jiku", source: after }]).review;

    // 1. Union type widening on request: string -> [string, null] is safe (impact, complete)!
    const widenUnion = diff(
      mkApi('{ type = "string" }'),
      mkApi('{ type = ["string", "null"] }'),
    );
    expect(widenUnion.complete).toBe(true);
    expect(widenUnion.impact).toBe("impact");

    // 2. Union type narrowing on request: [string, null] -> string is BREAKING!
    const narrowUnion = diff(
      mkApi('{ type = ["string", "null"] }'),
      mkApi('{ type = "string" }'),
    );
    expect(narrowUnion.complete).toBe(true);
    expect(narrowUnion.impact).toBe("breaking");

    // 3. const -> enum widening on request is safe; enum -> const narrowing is breaking!
    const constToEnum = diff(
      mkApi('{ const = "v1" }'),
      mkApi('{ enum = ["v1", "v2"] }'),
    );
    expect(constToEnum.complete).toBe(true);
    expect(constToEnum.impact).toBe("impact");

    const enumToConst = diff(
      mkApi('{ enum = ["v1", "v2"] }'),
      mkApi('{ const = "v1" }'),
    );
    expect(enumToConst.complete).toBe(true);
    expect(enumToConst.impact).toBe("breaking");

    // 4. additionalProperties: true -> false on request is BREAKING; false -> true is safe!
    const closeAddl = diff(
      mkApi('{ type = "object", properties = { a = { type = "string" } } }'),
      mkApi('{ type = "object", properties = { a = { type = "string" } }, additionalProperties = false }'),
    );
    expect(closeAddl.complete).toBe(true);
    expect(closeAddl.impact).toBe("breaking");

    const openAddl = diff(
      mkApi('{ type = "object", properties = { a = { type = "string" } }, additionalProperties = false }'),
      mkApi('{ type = "object", properties = { a = { type = "string" } }, additionalProperties = true }'),
    );
    expect(openAddl.complete).toBe(true);
    expect(openAddl.impact).toBe("impact");

    // 5. uniqueItems + minProperties/maxProperties: adding uniqueItems = true on request is BREAKING!
    const addUnique = diff(
      mkApi('{ type = "array", items = { type = "string" } }'),
      mkApi('{ type = "array", items = { type = "string" }, uniqueItems = true }'),
    );
    expect(addUnique.complete).toBe(true);
    expect(addUnique.impact).toBe("breaking");

    const tightenMinProps = diff(
      mkApi('{ type = "object", minProperties = 1 }'),
      mkApi('{ type = "object", minProperties = 2 }'),
    );
    expect(tightenMinProps.complete).toBe(true);
    expect(tightenMinProps.impact).toBe("breaking");

    // 6. anyOf / oneOf / allOf combinators:
    // Request widening `string` -> `anyOf: [string, integer]` is safe!
    const widenAnyOf = diff(
      mkApi('{ type = "string" }'),
      mkApi('{ anyOf = [{ type = "string" }, { type = "integer" }] }'),
    );
    expect(widenAnyOf.complete).toBe(true);
    expect(widenAnyOf.impact).toBe("impact");

    // Response strengthening `anyOf: [string, integer]` -> `integer` is safe!
    const narrowResAnyOf = diff(
      mkApi('{ type = "object" }', '{ anyOf = [{ type = "string" }, { type = "integer" }] }'),
      mkApi('{ type = "object" }', '{ type = "integer" }'),
    );
    expect(narrowResAnyOf.complete).toBe(true);
    expect(narrowResAnyOf.impact).toBe("impact");

    // Response widening `oneOf: [string, integer]` -> `oneOf: [string, integer, boolean]` is BREAKING!
    const widenResOneOf = diff(
      mkApi('{ type = "object" }', '{ oneOf = [{ type = "string" }, { type = "integer" }] }'),
      mkApi('{ type = "object" }', '{ oneOf = [{ type = "string" }, { type = "integer" }, { type = "boolean" }] }'),
    );
    expect(widenResOneOf.complete).toBe(true);
    expect(widenResOneOf.impact).toBe("breaking");

    // allOf intersection on request: adding extra required field via allOf is BREAKING!
    const addAllOfReq = diff(
      mkApi('{ type = "object", required = ["a"], properties = { a = { type = "string" } } }'),
      mkApi('{ allOf = [{ type = "object", required = ["a"], properties = { a = { type = "string" } } }, { required = ["b"] }] }'),
    );
    expect(addAllOfReq.complete).toBe(true);
    expect(addAllOfReq.impact).toBe("breaking");
  });
});
