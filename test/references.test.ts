import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
import { renderSpecMarkdown } from "@jiku-lang/jiku/markdown";
import { DocumentView } from "@jiku-lang/jiku/renderer";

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

  // Invalid forms: numeric start, traversal, extra slash, 4-level anchor, control chars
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

[[markdown #intro]] "概要"
body = """markdown
手数料は 3%。根拠は [手数料マスタ](ref://fee-table) および [料率シート](ref://fee-table/sheet1#rates) を参照する。
"""

[[links #refs]] "関連資料"

[link] "料金表"
href = "ref://fee-table"

[link] "エラーコード一覧"
href = "ref://error-codes"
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
    ["intro", "ref://fee-table"],
    ["intro", "ref://fee-table/sheet1#rates"],
    ["refs", "ref://fee-table"],
    ["refs", "ref://error-codes"],
  ]);

  const formatted = formatSpecJiku(doc);
  expect(formatted).toContain('href = "ref://fee-table"');
  expect(formatted).toContain('href = "ref://error-codes"');
  expect(formatted).not.toContain("&ref:");
  expect(parseSpecJiku(formatted)).toEqual(doc);
});

test("existing &ref:... literal resolution and formatting remain unchanged (table regression)", () => {
  const source = `[spec REV] "Review"
version = 1

[[table #fees]] "Fees"
| "Evidence" |
| --- |
| &ref:fee-table |
`;
  const doc = parseSpecJiku(source);
  expect(doc.blocks[0]).toEqual({
    id: "fees",
    title: "Fees",
    type: "table",
    columns: ["Evidence"],
    rows: [["spec://ref:fee-table"]],
  });
  expect(externalReferences(doc)).toEqual([]);
  const formatted = formatSpecJiku(doc);
  expect(formatted).toContain('| "spec://ref:fee-table" |');
  expect(parseSpecJiku(formatted)).toEqual(doc);
});

test("ref:// resolves link labels in Markdown export and renders safely in DocumentView", () => {
  const doc = parseSpecJiku(`[spec ORD-2] "手数料計算"
version = 1

[[markdown #body]] "本文"
body = "手数料は 3%。根拠は [手数料マスタ](ref://fee-table) を参照。"

[[links #lnk]] "外部資料"

[link] "ref://fee-table"
href = "ref://fee-table"
`);

  const md = renderSpecMarkdown(doc, {
    linkLabels: {
      "ref://fee-table": "加盟店手数料マスタ v2",
    },
  });
  expect(md).toContain("[手数料マスタ（加盟店手数料マスタ v2）](ref://fee-table)");
  expect(md).toContain("[加盟店手数料マスタ v2](ref://fee-table)");

  // Member view: linkTarget returns safe relative path -> clickable link with data-external-ref
  const memberHtml = renderToStaticMarkup(
    createElement(DocumentView, {
      spec: doc,
      resources: {
        imageSource: () => "",
        linkTarget: (href) =>
          href.startsWith("ref://")
            ? `/projects/p1/references/${href.slice("ref://".length)}`
            : href,
      },
    }),
  );
  expect(memberHtml).toContain('href="/projects/p1/references/fee-table"');
  expect(memberHtml).toContain('data-external-ref="ref://fee-table"');

  // Markdown block alone must preserve ref:// through react-markdown urlTransform
  const markdownOnlyDoc = parseSpecJiku(`[spec ORD-2M] "Markdown内参照"
version = 1

[[markdown #body]] "本文"
body = "詳細は [手数料マスタ](ref://fee-table) を参照。"
`);
  const markdownOnlyHtml = renderToStaticMarkup(
    createElement(DocumentView, {
      spec: markdownOnlyDoc,
      resources: {
        imageSource: () => "",
        linkTarget: (href) =>
          href.startsWith("ref://")
            ? `/projects/p1/references/${href.slice("ref://".length)}`
            : href,
      },
    }),
  );
  expect(markdownOnlyHtml).toContain('href="/projects/p1/references/fee-table"');
  expect(markdownOnlyHtml).toContain('data-external-ref="ref://fee-table"');

  // Shared view (fail-closed): linkTarget returns "" -> rendered as non-link span
  const sharedHtml = renderToStaticMarkup(
    createElement(DocumentView, {
      spec: doc,
      resources: {
        imageSource: () => "",
        linkTarget: (href) => (href.startsWith("ref://") ? "" : href),
      },
    }),
  );
  expect(sharedHtml).not.toContain('href="/projects/p1/references/fee-table"');
  expect(sharedHtml).toContain('class="external-ref-plain"');
  expect(sharedHtml).toContain('data-external-ref="ref://fee-table"');
});

test("unresolved ? is rejected unless allowTbd is set (lowering.md 2.1)", () => {
  const source = '[spec T-1] "未決"\nversion = 1\n\n[[markdown #body]] "本文"\nbody = ? "あとで"\n';
  const strict = validateSpecJiku(source);
  expect(strict.valid).toBe(false);
  expect(strict.diagnostics.map((d) => d.code)).toContain("JIKU_UNRESOLVED_TBD");
  const draft = validateSpecJiku(source, { allowTbd: true });
  expect(draft.diagnostics.map((d) => d.code)).not.toContain("JIKU_UNRESOLVED_TBD");
  expect(draft.tbdItems).toHaveLength(1);
});
