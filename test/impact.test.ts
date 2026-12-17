import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { diffSpecSources, formatSpecDiffMarkdown } from "@jiku-lang/jiku/tools/diff";
const read = (name: string) => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");
const compare = (before: string, after: string, file = "shop.md") =>
  diffSpecSources([{ file, source: before }], [{ file, source: after }]);
const shipping = read("review/approved/shipping.md");
const order = read("order-spec.md");

test("report names affected inputs, the original Markdown block line and a regression test", () => {
  const diff = compare(shipping, read("review/proposed/shipping.md"));
  expect(diff.review.impact).toBe("impact");
  const sample = diff.review.findings.find(f => f.example.includes("total=55"));
  expect(sample).toMatchObject({ file: "shop.md", line: 6, blockId: "shipping", side: "after" });
  expect(sample?.example).toContain("tier=free");
  expect(sample?.test).toContain("boundary");
  expect(formatSpecDiffMarkdown(diff)).toContain("shop.md:6");
  expect(compare(order, order).review.impact).toBe("unchanged");
});

test("a known forbidden state never conceals an incomplete decision comparison", () => {
  const diff = compare(order, order.replace(" { requires.axes.payment = [captured] }", "").replaceAll("total", "weight"));
  expect(diff.review.impact).toBe("breaking");
  expect(diff.review.complete).toBe(false);
  expect(diff.review.unchecked).toContain("condition_columns_changed");
  expect(diff.review.findings.find(f => f.reason === "invariant_violated")?.example).toContain("ship");
  expect(formatSpecDiffMarkdown(diff)).toContain("未検証");
});

test("a malformed baseline cannot produce a clean report", () => {
  const diff = compare(shipping.replace("unique", "invalid"), shipping);
  expect(diff.review.impact).toBe("incomplete");
  expect(diff.review.findings[0]).toMatchObject({ side: "before", reason: "invalid_source" });
});

test("removing a response, route or previously granted right breaks the previous contract", () => {
  const api = `[spec STORE] "Store"
version = 1

[[api_operation #orders]] "Orders"
method = GET
path = "/orders"
[response "200"] "OK"
[response "404"] "Missing"
`;
  for (const after of [api.replace('/orders','/v2/orders'), api.replace('[response "404"] "Missing"', '')]) {
    expect(compare(api, after, "a.jiku").review.findings[0]).toMatchObject({ impact: "breaking", reason: "api_contract_removed" });
  }
  const access = `[spec STORE] "Store"
version = 1

[[permission_matrix #roles]] "Roles"
[role #buyer] "Buyer"
[action] "View"
permissions.buyer = allow
`;
  expect(compare(access, access.replace("allow", "deny"), "a.jiku").review.findings[0]).toMatchObject({
    impact: "breaking", reason: "permission_revoked",
  });
});

test("removing or editing the old protection cannot hide a newly reachable unpaid shipment", () => {
  const allow = order.replace(" { requires.axes.payment = [captured] }", "")
    .replace("requires.axes.order = [confirmed]", "requires.axes.order = [confirmed, shipped]");
  const remove = (s: string) => s.replace(/\[invariant #[^\n]*\nforbid[^\n]*\nforbid[^\n]*\n/, "");
  for (const proposed of [remove(allow), allow.replace("forbid.axes.order = [shipped]", "forbid.axes.order = [draft]").replace("forbid.axes.payment = [unpaid]", "forbid.axes.payment = [captured]")]) {
    const r = compare(order, proposed).review;
    expect(r.impact).toBe("breaking");
    expect(r.findings.some(f => f.reason === "baseline_invariant_violated" && f.example.includes("confirm → ship"))).toBe(true);
  }
  const deleted = compare(order, remove(order)).review;
  expect(deleted.impact).toBe("impact");
  expect(deleted.approvals).toContain("invariant_removed");
  expect(compare(order, order.replace("Never ship", "Do not ship")).review.approvals).toEqual([]);
});

test("granting access requests explicit approval", () => {
  const old = read("spec-catalog/RULE-001.jiku");
  const r = compare(old, old.replace("applicant = deny", "applicant = allow"), "roles.jiku").review;
  expect(r.approvals).toContain("permission_escalated");
  expect(r.findings.some(f => f.example.includes("deny → allow"))).toBe(true);
});

test("request inputs can widen and response guarantees can strengthen, not vice versa", () => {
  const old = read("spec-catalog/API-001.jiku");
  for (const changed of [
    old.replace("minimum = 1", "minimum = 2"),
    old.replace('"id", "status", "version"', '"id", "version"'),
    old.replace('enum = ["approved"]', 'enum = ["approved", "pending"]'),
    old.replace('type = "integer"', 'type = "string"'),
    old.replace('required = ["expected_version"]', 'required = ["expected_version", "token"]'),
  ]) {
    const r = compare(old, changed, "api.jiku").review;
    expect(r.findings.some(f => f.reason === "api_schema_incompatible")).toBe(true);
    expect(r.impact).toBe("breaking");
  }
  expect(compare(old, old.replace("minimum = 1", "minimum = 0"), "api.jiku").review.impact).toBe("impact");
  expect(compare(old, old.replace("minimum = 1", "minimum = 1, multipleOf = 2"), "api.jiku").review.complete).toBe(false);
});

test("English review labels leave user-provided Japanese strings intact", () => {
  const diff = compare(shipping, read("review/proposed/shipping.md"));
  const en = formatSpecDiffMarkdown(diff, "en");
  expect(en).toContain("Affected input");
  expect(en).not.toMatch(/[一-龯ぁ-ん]/);
  expect(formatSpecDiffMarkdown(diff, "ja")).toContain("境界の両側");
  const user = compare(shipping, read("review/proposed/shipping.md").replace("Shipping policy","送料の変更"));
  expect(formatSpecDiffMarkdown(user, "en")).toContain("送料の変更");
});

test("an unmatched protected block still needs approval and reports the missing mapping", () => {
  const old = read("review/approved/payment.md");
  const changed = read("review/proposed/payment.md").replace("#lifecycle", "#next");
  for (const result of [compare(old, changed), diffSpecSources([{ file: "order.md", source: old }], [])]) {
    expect(result.review.approvals).toContain("invariant_removed");
    expect(result.review.unchecked).toContain("baseline_unmapped");
    expect(result.review.findings.find(f => f.reason === "invariant_removed")).toMatchObject({
      example: "no_unpaid_ship", side: "before",
    });
  }
});

test("a replacement matrix lists removed and added grants without inferring identity", () => {
  const old = read("spec-catalog/RULE-001.jiku");
  const next = old.replace("#rbac", "#fresh").replace("applicant = deny", "applicant = allow");
  const report = compare(old, next, "role.jiku").review;
  expect(report.approvals).toContain("permission_grant_added");
  expect(report.findings.some(f => f.reason === "permission_grant_removed" && f.side === "before")).toBe(true);
  expect(report.findings.some(f => f.reason === "permission_grant_added" && f.example.includes("applicant") && f.example.includes("承認"))).toBe(true);
  const addition = diffSpecSources([], [{ file: "role.jiku", source: old }]).review;
  expect(addition.findings.some(f => f.reason === "permission_grant_added" && f.example.includes("conditional"))).toBe(true);
  expect(addition.findings.some(f => f.reason === "permission_grant_added" && f.example.includes("deny"))).toBe(false);
});

test("condition text is reviewed without guessing whether it widens access", () => {
  const old = read("spec-catalog/RULE-001.jiku");
  const next = old.replace("申請者本人以外かつ", "");
  const report = compare(old, next, "role.jiku").review;
  expect(report.approvals).toEqual(["permission_condition_changed"]);
  expect(report.findings[0]?.example).toContain("申請者本人以外かつ");
  expect(report.findings[0]?.example).toContain("→ 「申請中」");
  expect(compare(old, old, "role.jiku").review.approvals).toEqual([]);
});

test("a renamed action or matrix cannot drop the approved condition from review", () => {
  const old = read("spec-catalog/RULE-001.jiku");
  for (const source of [old.replace("#rbac", "#other"), old.replace("申請を承認・差し戻しする", "承認する")]) {
    const r = compare(old, source.replace("申請者本人以外かつ", ""), "rule.jiku").review;
    expect(r.approvals).toContain("permission_condition_changed");
    const condition = r.findings.find(f => f.reason === "permission_condition_changed");
    expect(condition?.example).toContain("申請者本人以外かつ");
    expect(condition?.example.endsWith("→ —")).toBe(true);
  }
});
