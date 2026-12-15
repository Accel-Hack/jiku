import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";
import { exportSpecToOpenApi, exportSpecToSqlDdl } from "@jiku-lang/jiku/exporters";
import {
  analyzeStateMachine,
  applyStateTransition,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  diffDecisionTableBehavior,
  evaluateDecisionTable,
  extractSpecTestOracle,
  initialStateMachineSnapshot,
  verifyAcceptanceAgainstDecisionTables,
} from "@jiku-lang/jiku/logic";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { formatCodeReference, parseCodeReference } from "@jiku-lang/jiku/spec-uri";
import { checkCodeReferences } from "@jiku-lang/jiku/tools/code-refs";
import { detectOpenApiDrift, detectSqlDdlDrift } from "@jiku-lang/jiku/tools/drift";
import { verifyDecisionTableImplementation } from "@jiku-lang/jiku/tools/oracle-runner";

describe("Phase 2.1 & 2.2: Comparison Predicates, Ranges, and Interval Verification", () => {
  test("parses and canonically round-trips comparison predicates and closed/half-open numeric ranges", () => {
    const src = `[spec SHIP-INTERVAL] "Numeric Shipping Rules"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["gold", "standard"]
condition_domains.amount = [>= 0]
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "gold" | "*" => "0" |
| "standard" | >= 5000 => "0" |
| "standard" | 0..<5000 => "550" |
`;
    const core = parseJikuCore(src);
    expect(core.diagnostics).toEqual([]);
    expect(formatJikuCore(core.ast)).toBe(src);

    const doc = parseSpecJiku(src);
    expect(formatSpecJiku(doc)).toBe(src);

    const dt = doc.blocks[0];
    if (dt?.type !== "decision_table") throw new Error("expected decision_table");

    // Zero conflicts & zero gaps on [0, +Inf)
    expect(detectDecisionTableConflicts(dt)).toEqual([]);
    const gaps = detectDecisionTableGaps(dt);
    expect(gaps.checked).toBe(true);
    expect(gaps.uncoveredCount).toBe(0);

    // Concrete numeric evaluation
    expect(evaluateDecisionTable(dt, ["standard", "5000"]).outcomes).toEqual([["0"]]);
    expect(evaluateDecisionTable(dt, ["standard", "4999"]).outcomes).toEqual([["550"]]);
    expect(evaluateDecisionTable(dt, ["standard", "0"]).outcomes).toEqual([["550"]]);
    expect(evaluateDecisionTable(dt, ["gold", "100"]).outcomes).toEqual([["0"]]);
  });

  test("catches boundary overlap (<= 5000 vs >= 5000 at 5000) and boundary gap (< 5000 vs > 5000 missing 5000)", () => {
    const overlapDoc = parseSpecJiku(`[spec OV-1] "Overlap"
version = 1

[[decision_table #dt]] "Overlap"
hit_policy = unique
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "standard" | <= 5000 => "550" |
| "standard" | >= 5000 => "0" |
`);
    const ovBlock = overlapDoc.blocks[0];
    if (ovBlock?.type !== "decision_table") throw new Error("expected dt");
    const conflicts = detectDecisionTableConflicts(ovBlock);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.witness).toEqual(["standard", "5000"]);

    const gapDoc = parseSpecJiku(`[spec GAP-1] "Gap"
version = 1

[[decision_table #dt]] "Gap"
hit_policy = unique
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "standard" | < 5000 => "550" |
| "standard" | > 5000 => "0" |
`);
    const gapBlock = gapDoc.blocks[0];
    if (gapBlock?.type !== "decision_table") throw new Error("expected dt");
    const gap = detectDecisionTableGaps(gapBlock);
    expect(gap.checked).toBe(true);
    expect(gap.uncoveredCount).toBe(1);
    expect(gap.sampleUncovered).toEqual([["standard", "5000"]]);
  });

  test("behavioral diff, acceptance cross-check, and oracle-runner work with numeric intervals and != predicates", () => {
    const beforeDoc = parseSpecJiku(`[spec DIFF-NUM] "Fee"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
condition_domains.tier = ["gold", "standard", "banned"]
condition_domains.amount = [>= 0]
| "tier" | "amount" => "fee" |
| --- | --- => --- |
| "banned" | "*" => "reject" |
| "gold" | "*" => "0" |
| != "banned" | >= 5000 => "0" |
| "standard" | 0..<5000 => "550" |
`);
    // gold + >= 5000 conflicts with != "banned" + >= 5000!
    const beforeDt = beforeDoc.blocks[0];
    if (beforeDt?.type !== "decision_table") throw new Error("expected dt");
    const neqConflict = detectDecisionTableConflicts(beforeDt);
    expect(neqConflict.some((c) => c.witness[0] === "gold")).toBe(true);

    const v1 = parseSpecJiku(`[spec DIFF-V] "Fee"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
condition_domains.amount = [>= 0]
| "amount" => "fee" |
| --- => --- |
| 0..<5000 => "550" |
| >= 5000 => "0" |

[[acceptance_criteria #ac]] "AC"
[scenario] "Threshold"
given = "amount is given"
when = "calculating fee"
then = "returns fee"
ref = &#fee

[case #c1]
input.amount = 5000
expected = "0"

[case #c2]
input.amount = 4999
expected = "550"
`);
    const acReport = verifyAcceptanceAgainstDecisionTables(v1);
    expect(acReport.passedCount).toBe(2);
    expect(acReport.failedCount).toBe(0);

    const v2 = parseSpecJiku(`[spec DIFF-V] "Fee"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
condition_domains.amount = [>= 0]
| "amount" => "fee" |
| --- => --- |
| 0..<6000 => "550" |
| >= 6000 => "0" |
`);
    const b1 = v1.blocks[0];
    const b2 = v2.blocks[0];
    if (b1?.type !== "decision_table" || b2?.type !== "decision_table") {
      throw new Error("expected dt");
    }
    const bDiff = diffDecisionTableBehavior(b1, b2);
    expect(bDiff.comparable).toBe(true);
    expect(
      bDiff.changedOutcomes.some(
        (c) =>
          c.inputs[0] === "5000" &&
          c.beforeOutcomes[0]?.[0] === "0" &&
          c.afterOutcomes[0]?.[0] === "550",
      ),
    ).toBe(true);

    // Executable oracle runner tests concrete numeric boundaries (0, 4999, 5000, 5001)
    const oracle = extractSpecTestOracle(v1);
    const dtOracle = oracle.decisionTables[0]!;
    const okRun = verifyDecisionTableImplementation(dtOracle, ({ amount }) =>
      Number(amount) >= 5000 ? "0" : "550",
    );
    expect(okRun.failed).toBe(0);
    expect(okRun.passed).toBeGreaterThanOrEqual(4);

    // Off-by-one bug (> 5000 instead of >= 5000) MUST be caught at amount=5000!
    const buggyRun = verifyDecisionTableImplementation(dtOracle, ({ amount }) =>
      Number(amount) > 5000 ? "0" : "550",
    );
    expect(buggyRun.failed).toBeGreaterThanOrEqual(1);
    expect(buggyRun.failures.some((f) => f.caseLabel.includes('"5000"'))).toBe(
      true,
    );
  });
});

describe("Phase 2.3: State Machine set_flags & Atomic sync", () => {
  test("tracks set_flags dynamically in BFS and proves flag-guarded invariants", () => {
    const safeSrc = `[spec SM-FLAG] "Flag Mutation"
version = 1

[[state_transitions #order]] "Order"
mode = single
initial = draft
terminal = [shipped]
draft -> confirmed : "Confirm and Pay" { set_flags.paid = true }
confirmed -> shipped : "Ship" { requires.flags.paid = true }

[flag #paid] "Paid" { default = false }

[invariant #no_unpaid_ship] "Never ship unpaid"
forbid.states = [shipped]
forbid.flags.paid = false
`;
    const doc = parseSpecJiku(safeSrc);
    expect(formatSpecJiku(doc)).toContain("set_flags.paid = true");
    const block = doc.blocks[0];
    if (block?.type !== "state_transitions") throw new Error("expected sm");

    const analysis = analyzeStateMachine(block);
    expect(analysis.reachableByAxis.main).toContain("shipped");
    expect(analysis.deadlockSnapshots).toEqual([]);
    expect(analysis.invariantViolations).toEqual([]);

    // Step-by-step replay updates flags via set_flags
    const s0 = initialStateMachineSnapshot(block);
    expect(s0.flags.paid).toBe(false);
    const s1 = applyStateTransition(block, s0, "main", "Confirm and Pay");
    expect(s1.applied).toBe(true);
    expect(s1.next.flags.paid).toBe(true);
    const s2 = applyStateTransition(block, s1.next, "main", "Ship");
    expect(s2.applied).toBe(true);
    expect(s2.next.currentByAxis.main).toBe("shipped");

    // Add an unguarded ship edge that clears paid -> violates #no_unpaid_ship!
    const violating = parseSpecJiku(`[spec SM-FLAG-BAD] "Bad"
version = 1

[[state_transitions #order]] "Order"
mode = single
initial = draft
terminal = [shipped]
draft -> confirmed : "Pay" { set_flags.paid = true }
confirmed -> shipped : "Refund and Ship" { set_flags.paid = false }

[flag #paid] "Paid" { default = false }

[invariant #no_unpaid_ship] "Never ship unpaid"
forbid.states = [shipped]
forbid.flags.paid = false
`);
    const vBlock = violating.blocks[0];
    if (vBlock?.type !== "state_transitions") throw new Error("expected sm");
    const vAnalysis = analyzeStateMachine(vBlock);
    expect(vAnalysis.invariantViolations).toHaveLength(1);
    expect(vAnalysis.invariantViolations[0]?.invariantId).toBe("no_unpaid_ship");

    // Undeclared flag in set_flags is rejected by Layer 2 schema validation
    const invalidFlag = validateSpecJiku(
      safeSrc.replace("set_flags.paid = true", "set_flags.unknown = true"),
    );
    expect(invalidFlag.valid).toBe(false);
  });

  test("executes multi-axis sync transitions atomically without visiting inconsistent intermediate states", () => {
    const syncSrc = `[spec SM-SYNC] "Atomic Cancel"
version = 1

[[state_transitions #lifecycle]] "Order & Payment"
mode = multi

[axis #order] "Order"
initial = confirmed
terminal = [cancelled]
confirmed -> cancelled : "Cancel Order" { sync = cancel_all }

[axis #payment] "Payment"
initial = authorized
terminal = [voided]
authorized -> voided : "Void Auth" { sync = cancel_all }

[invariant #no_partial_cancel] "Order cannot be cancelled while payment is still authorized"
forbid.axes.order = [cancelled]
forbid.axes.payment = [authorized]
`;
    const doc = parseSpecJiku(syncSrc);
    expect(formatSpecJiku(doc)).toContain("sync = cancel_all");
    const block = doc.blocks[0];
    if (block?.type !== "state_transitions") throw new Error("expected sm");

    const analysis = analyzeStateMachine(block);
    expect(analysis.reachableStateCount).toBe(2);
    expect(analysis.deadlockSnapshots).toEqual([]);
    expect(analysis.invariantViolations).toEqual([]);
    expect(analysis.unreachableTransitions).toEqual([]);

    // Step-by-step replay transitions both axes together
    const s0 = initialStateMachineSnapshot(block);
    const s1 = applyStateTransition(block, s0, "order", "Cancel Order");
    expect(s1.applied).toBe(true);
    expect(s1.next.currentByAxis).toEqual({ order: "cancelled", payment: "voided" });

    // Without sync, cancelling order independently violates #no_partial_cancel
    const unsynced = parseSpecJiku(syncSrc.replaceAll(" { sync = cancel_all }", ""));
    const uBlock = unsynced.blocks[0];
    if (uBlock?.type !== "state_transitions") throw new Error("expected sm");
    const uAnalysis = analyzeStateMachine(uBlock);
    expect(uAnalysis.invariantViolations).toHaveLength(1);
    expect(uAnalysis.invariantViolations[0]?.invariantId).toBe("no_partial_cancel");
  });
});

describe("Phase 2.4 & 2.5: Deep Drift, code://#symbol, and Core 3-Way Element Merge", () => {
  test("detectOpenApiDrift catches deep schema & parameter type drift; detectSqlDdlDrift catches FK/index/default drift", () => {
    const apiDoc = parseSpecJiku(`[spec API-DEEP] "API"
version = 1

[[api_operation #create]] "Create"
method = POST
path = "/v1/items"
[param "limit"] { in = query, type = "integer", required = false }
[request_body] "Body"
required = true
content."application/json".schema = { type = "object", required = ["sku", "qty"], properties = { sku = { type = "string" }, qty = { type = "integer" } } }
[response "200"] "OK"
content."application/json".schema = { type = "object", required = ["status"], properties = { status = { type = "string", enum = ["ok", "queued"] } } }
`);
    const exportedApi = exportSpecToOpenApi(apiDoc, { format: "json" });
    expect(detectOpenApiDrift(apiDoc, exportedApi.text).hasDrift).toBe(false);

    const mutatedApi = JSON.parse(exportedApi.text) as any;
    mutatedApi.paths["/v1/items"].post.parameters[0].schema.type = "string";
    mutatedApi.paths["/v1/items"].post.requestBody.content["application/json"].schema.properties.qty.type = "string";
    delete mutatedApi.paths["/v1/items"].post.requestBody.content["application/json"].schema.properties.sku;
    mutatedApi.paths["/v1/items"].post.responses["200"].content["application/json"].schema.properties.status.enum = ["ok"];

    const apiDrift = detectOpenApiDrift(apiDoc, JSON.stringify(mutatedApi));
    expect(apiDrift.hasDrift).toBe(true);
    expect(apiDrift.findings.some((f) => f.category === "parameter_mismatch")).toBe(true);
    expect(apiDrift.findings.filter((f) => f.category === "schema_mismatch").length).toBeGreaterThanOrEqual(3);

    const dbDoc = parseSpecJiku(`[spec DB-DEEP] "DB"
version = 1

[[data_model #m]] "Schema"
mode = physical

[table #users]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |
| user_id | uuid | false | "User" |
| status | text | false | "Status" | { default = "'open'" }

[fk] { columns = [user_id], table = users, references = [id], on_delete = CASCADE }
[index #idx_orders_user] { columns = [user_id], unique = true }
`);
    const exportedSql = exportSpecToSqlDdl(dbDoc, { dialect: "postgres" });
    expect(detectSqlDdlDrift(dbDoc, exportedSql.sql).hasDrift).toBe(false);

    const mutatedSql = `
CREATE TABLE "users" ("id" uuid NOT NULL, PRIMARY KEY ("id"));
CREATE TABLE "orders" (
  "id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "status" text NOT NULL DEFAULT 'draft',
  PRIMARY KEY ("id")
);
CREATE INDEX "idx_orders_user" ON "orders" ("user_id");
`;
    const sqlDrift = detectSqlDdlDrift(dbDoc, mutatedSql);
    expect(sqlDrift.hasDrift).toBe(true);
    expect(sqlDrift.findings.some((f) => f.category === "foreign_key_mismatch")).toBe(true);
    expect(sqlDrift.findings.some((f) => f.category === "index_mismatch")).toBe(true);
    expect(sqlDrift.findings.some((f) => f.category === "constraint_mismatch")).toBe(true);
  });

  test("code://#symbol:<name> parses, formats, and verifies symbols against real source files", async () => {
    const parsed = parseCodeReference("code://src/shipping.ts#symbol:ShippingService.calcFee");
    expect(parsed).toEqual({
      href: "code://src/shipping.ts#symbol:ShippingService.calcFee",
      path: "src/shipping.ts",
      symbol: "ShippingService.calcFee",
    });
    expect(formatCodeReference(parsed!)).toBe("src/shipping.ts#symbol:ShippingService.calcFee");

    const dir = await mkdtemp(join(tmpdir(), "jiku-sym-"));
    try {
      await writeFile(
        join(dir, "shipping.ts"),
        "export class ShippingService { calcFee(amount: number) { return amount >= 5000 ? 0 : 550; } }\n",
        "utf8",
      );
      const spec = `[spec SYM-1] "Symbols"
version = 1

[[acceptance_criteria #impl]] "Implementation"
[scenario] "Exists"
given = "g"
when = "w"
then = "t"
ref = &code:shipping.ts#symbol:ShippingService.calcFee

[case #c1]
input.k = "a"
expected = "ok"
requirement_ref = &code:shipping.ts#symbol:deletedHelper
`;
      const diags = checkCodeReferences([{ file: "sym.jiku", source: spec }], {
        codeRoot: dir,
      });
      expect(diags).toHaveLength(1);
      expect(diags[0]?.code).toBe("JIKU_CODE_REF_SYMBOL_NOT_FOUND");
      expect(diags[0]?.message).toContain("deletedHelper");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("element-level 3-way merge cleanly merges non-conflicting edits in decision_table and acceptance_criteria", () => {
    const base = parseSpecJiku(`[spec MERGE-CORE] "Core Merge"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |
| "standard" => "500" |

[[acceptance_criteria #ac]] "AC"
[scenario] "Shipping"
given = "tier"
when = "calc"
then = "fee"

[case #c1]
input.tier = "gold"
expected = "0"

[case #c2]
input.tier = "standard"
expected = "500"
`);
    const proposal = parseSpecJiku(`[spec MERGE-CORE] "Core Merge"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |
| "standard" => "600" |

[[acceptance_criteria #ac]] "AC"
[scenario] "Shipping"
given = "tier"
when = "calc"
then = "fee"

[case #c1]
input.tier = "gold"
expected = "0"

[case #c2]
input.tier = "standard"
expected = "600"
`);
    const current = parseSpecJiku(`[spec MERGE-CORE] "Core Merge"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "gold" => "0" |
| "standard" => "500" |
| "vip" => "0" |

[[acceptance_criteria #ac]] "AC"
[scenario] "Shipping"
given = "tier"
when = "calc"
then = "fee"

[case #c1]
input.tier = "gold"
expected = "0"

[case #c2]
input.tier = "standard"
expected = "500"

[case #c3]
input.tier = "vip"
expected = "0"
`);
    const merged = mergeSpecDocuments(base, proposal, current);
    expect(merged.conflicts).toEqual([]);
    const dt = merged.result.blocks[0];
    if (dt?.type !== "decision_table") throw new Error("expected dt");
    expect(dt.rules).toHaveLength(3);
    expect(dt.rules.find((r) => r.values[0] === "standard")?.outcomes).toEqual(["600"]);
    expect(dt.rules.find((r) => r.values[0] === "vip")?.outcomes).toEqual(["0"]);

    const ac = merged.result.blocks[1];
    if (ac?.type !== "acceptance_criteria") throw new Error("expected ac");
    expect(ac.scenarios[0]?.cases?.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(ac.scenarios[0]?.cases?.find((c) => c.id === "c2")?.expected).toBe("600");
  });
});
