import { expect, test } from "bun:test";
import { collectSpecLintWarnings } from "../src/specs/lint";
import { validateSpecJiku } from "../src/specs/jiku";
import { lintSources } from "../src/tools/lint";
import { JikuMcpServer } from "../src/tools/mcp";
import { validateJikuWasm } from "../src/wasm";

const HAS_JAPANESE_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;

const multiRuleSpec = `[spec BILINGUAL] "Bilingual Spec"
version = 1

[[decision_table #shipping]] "Shipping"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= 50", "< 50"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "*" | "< 50" => "5" |

[[state_transitions #single_flow]] "Single Flow"
mode = single
initial = start
terminal = [done]
[transitions]
start -> stuck : "freeze"
start -> loop_a : "enter_loop"
loop_a -> loop_b : "step"
loop_b -> loop_a : "back"
start -> done : "finish"

[[state_transitions #multi_flow]] "Multi Flow"
mode = multi
[axis #order] "Order"
initial = draft
terminal = [shipped, cancelled]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"
draft -> cancelled : "cancel" { requires.axes.payment = [paid] }
[axis #payment] "Payment"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay" { requires.axes.order = [cancelled] }
[invariant #no_unpaid_ship] "No unpaid shipment"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[acceptance_criteria #ac]] "Checkout AC"
[scenario] "Free tier check"
given = "Free tier under 50"
when = "Calculate shipping"
then = "Should be 99"
ref = &BILINGUAL#shipping
[case #AC-1]
input.tier = "free"
input.total = "< 50"
expected = "99"

[[api_operation #create_order]] "Create Order"
method = POST
path = "/orders"
[request_body] "Payload"
content."application/json".schema = {
  type = "object",
  required = ["customer_id"],
  properties = { customer_id = { type = "string" } },
}
content."application/json".example = { customer_id = 42 }
[response "201"] "Created"
content."application/json".schema = {
  type = "object",
  properties = { id = { type = "string" } },
}

[[data_model #db]] "Orders DB"
mode = physical
[group #unused_grp] "Unused Group"
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID\u200B" |
`;

test("collectSpecLintWarnings emits zero Japanese in locale:'en' and preserves Japanese by default across all rules", () => {
  const validated = validateSpecJiku(multiRuleSpec);
  expect(validated.document).toBeDefined();

  const enWarnings = collectSpecLintWarnings(validated.document!, { locale: "en" });
  const jaWarnings = collectSpecLintWarnings(validated.document!);

  const expectedRules = [
    "decision_table_conflict",
    "decision_table_gap",
    "state_deadlock",
    "state_cycle_without_terminal",
    "state_unreachable_transition",
    "state_invariant_violation",
    "acceptance_case_mismatch",
    "api_example_invalid",
    "unused_group",
    "invisible_character",
  ];

  const foundRules = new Set(enWarnings.map((w) => w.rule));
  for (const rule of expectedRules) {
    expect(foundRules.has(rule as any), `missing expected rule: ${rule}`).toBe(true);
  }
  expect(enWarnings.length).toBe(jaWarnings.length);

  for (const w of enWarnings) {
    expect(
      HAS_JAPANESE_RE.test(w.message),
      `English warning for ${w.rule} contained Japanese: ${w.message}`,
    ).toBe(false);
  }
  for (const w of jaWarnings) {
    expect(
      HAS_JAPANESE_RE.test(w.message),
      `Japanese warning for ${w.rule} lacked Japanese: ${w.message}`,
    ).toBe(true);
  }
});

test("lintSources localizes duplicate spec_key, missing refs, and cross-page acceptance checks for locale:'en'", () => {
  const pageA = `[spec PAGE-A] "Page A"
version = 1

[[decision_table #fee]] "Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
`;
  const pageADup = `[spec PAGE-A] "Duplicate Page A"
version = 1

[[decision_table #fee2]] "Fee 2"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
`;
  const pageB = `[spec PAGE-B] "Page B"
version = 1

[[acceptance_criteria #ac]] "AC"
[scenario] "Check"
given = "pro"
when = "fee"
then = "wrong"
ref = &PAGE-A#fee
[case #C1]
input.tier = "pro"
expected = "99"

[[acceptance_criteria #bad_ref]] "Broken"
[scenario] "Missing"
given = "x"
when = "y"
then = "z"
ref = &PAGE-B#does_not_exist
`;

  const res = lintSources(
    [
      { file: "a.jiku", source: pageA },
      { file: "a2.jiku", source: pageADup },
      { file: "b.jiku", source: pageB },
    ],
    { locale: "en" },
  );

  const codes = new Set(res.diagnostics.map((d) => d.code));
  expect(codes.has("JIKU_DUPLICATE_SPEC_KEY")).toBe(true);
  expect(codes.has("JIKU_REF_NOT_FOUND")).toBe(true);
  expect(codes.has("JIKU_LINT_ACCEPTANCE_CASE_MISMATCH")).toBe(true);
  for (const d of res.diagnostics) {
    expect(
      HAS_JAPANESE_RE.test(d.message),
      `lintSources(locale:'en') diagnostic ${d.code} contained Japanese: ${d.message}`,
    ).toBe(false);
  }
});

test("validateJikuWasm and JikuMcpServer support bilingual locale:'en' and locale:'ja'", () => {
  const enWasm = validateJikuWasm(multiRuleSpec, true, "en");
  const jaWasm = validateJikuWasm(multiRuleSpec, true, "ja");
  expect(enWasm.warnings.length).toBeGreaterThanOrEqual(4);
  expect(enWasm.warnings.length).toBe(jaWasm.warnings.length);
  for (const w of enWasm.warnings) {
    expect(HAS_JAPANESE_RE.test(w.message), `WASM en leaked Japanese: ${w.message}`).toBe(false);
  }
  for (const w of jaWasm.warnings) {
    expect(HAS_JAPANESE_RE.test(w.message), `WASM ja lacked Japanese: ${w.message}`).toBe(true);
  }

  const server = new JikuMcpServer();
  const enMcp = server.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "jiku_lint", arguments: { source: multiRuleSpec, locale: "en" } },
  }) as any;
  const enParsed = JSON.parse(enMcp.result.content[0].text);
  for (const w of enParsed.warnings) {
    expect(HAS_JAPANESE_RE.test(w.message)).toBe(false);
  }

  const jaMcp = server.handleMessage({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "jiku_lint", arguments: { source: multiRuleSpec, locale: "ja" } },
  }) as any;
  const jaParsed = JSON.parse(jaMcp.result.content[0].text);
  for (const w of jaParsed.warnings) {
    expect(HAS_JAPANESE_RE.test(w.message)).toBe(true);
  }
});
