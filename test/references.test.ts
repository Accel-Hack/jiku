import { expect, test } from "bun:test";
import {
  formatExternalReference,
  isExtendedReference,
  parseCodeReference,
  parseExternalReference,
} from "@jiku-lang/jiku/spec-uri";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import {
  collectExternalReferences,
  collectExternalReferencesByBlock,
  externalReferences,
} from "@jiku-lang/jiku/references";

test("code:// URIs are at most 500 characters (references.md 4)", () => {
  const uri = (length: number) => `code://${"a".repeat(length - "code://".length)}`;
  expect(parseCodeReference(uri(500))).toBeDefined();
  expect(parseCodeReference(uri(501))).toBeUndefined();
});

test("ref:// URIs parse key, optional subkey, optional anchor, and enforce 500-char limit (references.md 5.1)", () => {
  expect(parseExternalReference("ref://fee-table")).toEqual({
    href: "ref://fee-table",
    key: "fee-table",
  });
  expect(parseExternalReference("ref://auth/API-001#token.claim")).toEqual({
    href: "ref://auth/API-001#token.claim",
    key: "auth",
    subkey: "API-001",
    anchor: "token.claim",
  });
  expect(
    formatExternalReference("auth", { subkey: "API-001", anchor: "token.claim" }),
  ).toBe("ref://auth/API-001#token.claim");
  expect(formatExternalReference("fee-table")).toBe("ref://fee-table");

  const uri = (length: number) => `ref://${"a".repeat(length - "ref://".length)}`;
  expect(parseExternalReference(uri(500))).toBeDefined();
  expect(parseExternalReference(uri(501))).toBeUndefined();

  expect(parseExternalReference("ref://1bad")).toBeUndefined();
  expect(parseExternalReference("ref://../secret")).toBeUndefined();
  expect(parseExternalReference("ref://a/b/c")).toBeUndefined();
  expect(parseExternalReference("ref://a#b.c.d.e")).toBeUndefined();
  expect(parseExternalReference("ref://a\nb")).toBeUndefined();
  expect(isExtendedReference("ref://fee-table")).toBe(true);
  expect(isExtendedReference("ref://a/b/c")).toBe(false);
});

test("ref:// round-trips as JSON strings and collects per-block references", () => {
  const source = `[spec ORD-1] "注文"
version = 1

[[acceptance_criteria #ac]] "手数料根拠"

[scenario] "手数料の適用"
given = "注文金額が確定している"
when = "手数料を計算する"
then = "3% を適用する"
ref = "ref://fee-table"

[case #c1]
input.amount = 1000
expected = "30"
requirement_ref = "ref://fee-table/sheet1#rates"

[[permission_matrix #rbac]] "権限"
[role #admin] "管理者"
[action] "料率変更"
permissions.admin = allow
ref = "ref://error-codes"
`;
  const doc = parseSpecJiku(source);
  expect(externalReferences(doc)).toEqual([
    "ref://fee-table",
    "ref://fee-table/sheet1#rates",
    "ref://error-codes",
  ]);
  expect(collectExternalReferences(doc).map((r) => [r.key, r.subkey, r.anchor])).toEqual([
    ["fee-table", undefined, undefined],
    ["fee-table", "sheet1", "rates"],
    ["error-codes", undefined, undefined],
  ]);
  expect(
    collectExternalReferencesByBlock(doc).map((r) => [r.blockId, r.reference.href]),
  ).toEqual([
    ["ac", "ref://fee-table"],
    ["ac", "ref://fee-table/sheet1#rates"],
    ["rbac", "ref://error-codes"],
  ]);

  const formatted = formatSpecJiku(doc);
  expect(formatted).toContain('ref = "ref://fee-table"');
  expect(formatted).toContain('ref = "ref://error-codes"');
  expect(formatted).not.toContain("&ref:");
  expect(parseSpecJiku(formatted)).toEqual(doc);
});

test("unresolved ? is rejected unless allowTbd is set (lowering.md 2.1)", () => {
  const source = `[spec T-1] "未決"
version = 1

[[decision_table #rules]] "ルール"
| "条件" => "結果" |
| --- => --- |
| "a" => ? "あとで" |
`;
  const strict = validateSpecJiku(source);
  expect(strict.valid).toBe(false);
  expect(strict.diagnostics.map((d) => d.code)).toContain("JIKU_UNRESOLVED_TBD");
  const draft = validateSpecJiku(source, { allowTbd: true });
  expect(draft.diagnostics.map((d) => d.code)).not.toContain("JIKU_UNRESOLVED_TBD");
  expect(draft.tbdItems).toHaveLength(1);
});
