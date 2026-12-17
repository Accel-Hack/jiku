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
