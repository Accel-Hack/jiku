import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { diffJikuAst } from "../src/core/diff";
import { parseJikuCore } from "../src/core/parser";
import { renderFile } from "../src/render";
import {
  buildErExplorerIndex,
  computeDeleteCascade,
  computeHopNeighborhood,
} from "../src/renderer/er-explorer";
import { buildDocumentPeekIndex } from "../src/renderer/inspector-model";
import type { BlockOf, SpecDocument } from "../src/specs/document";
import {
  documentJsonSchema,
  getDocumentJsonSchema,
  specBlockTypes,
} from "../src/specs/document-json-schema";
import { findNonOverlappingTermMatches } from "../src/specs/glossary-text";
import { parseInlineMarkdownLines } from "../src/specs/inline-markdown";
import {
  equalValue,
  mergeOrderedKeys,
  resolveThreeWayOrder,
} from "../src/specs/merge/block-merge";

describe("jiku wave 2 performance optimizations", () => {
  test("documentJsonSchema lazy proxy matches getDocumentJsonSchema and specBlockTypes is non-empty", () => {
    const realized = getDocumentJsonSchema();
    expect(specBlockTypes.length).toBeGreaterThan(20);
    expect(documentJsonSchema.$schema).toBe(realized.$schema);
    expect(JSON.stringify(documentJsonSchema)).toBe(JSON.stringify(realized));
    expect(Object.keys(documentJsonSchema)).toEqual(Object.keys(realized));
  });

  test("equalValue matches JSON.stringify equality semantics including key order and undefined", () => {
    expect(equalValue({ b: 2, a: 1 }, { a: 1, b: 2 })).toBe(true);
    expect(equalValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(equalValue([1, undefined, null], [1, null, Number.NaN])).toBe(true);
    expect(equalValue({ a: [1, 2] }, { a: [1, 3] })).toBe(false);
    expect(equalValue({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });

  test("mergeOrderedKeys preserves O(N) three-way insertion order accurately", () => {
    const base = new Map([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    const proposal = new Map([
      ["a", 1],
      ["p1", 10],
      ["b", 2],
      ["c", 3],
    ]);
    const current = new Map([
      ["a", 1],
      ["b", 2],
      ["c1", 20],
      ["c", 3],
    ]);
    const order = resolveThreeWayOrder(base, proposal, current);
    expect(order.conflict).toBe(false);
    const surviving = new Map([
      ["a", 1],
      ["p1", 10],
      ["b", 2],
      ["c1", 20],
      ["c", 3],
    ]);
    expect(mergeOrderedKeys(order, surviving)).toEqual([
      "a",
      "p1",
      "b",
      "c1",
      "c",
    ]);
  });

  test("findNonOverlappingTermMatches Aho-Corasick honors longest-first, non-overlap, and ASCII word boundaries", () => {
    const entries = [
      { term: "API" },
      { term: "API Key" },
      { term: "受注" },
      { term: "受注番号" },
    ];
    const text = "MYAPI と API Key と API を使い、受注番号と受注を確認する";
    const matches = findNonOverlappingTermMatches(text, entries);
    expect(
      matches.map((m) => ({
        term: m.entry.term,
        slice: text.slice(m.start, m.end),
      })),
    ).toEqual([
      { term: "API Key", slice: "API Key" },
      { term: "API", slice: "API" },
      { term: "受注番号", slice: "受注番号" },
      { term: "受注", slice: "受注" },
    ]);
  });

  test("parseInlineMarkdownLines fast path preserves plain text and parses inline syntax", () => {
    const plain = parseInlineMarkdownLines("注文を確定する\n在庫を引き当てる");
    expect(plain).toEqual([
      [{ type: "text", value: "注文を確定する" }],
      [{ type: "text", value: "在庫を引き当てる" }],
    ]);
    const formatted = parseInlineMarkdownLines("**重要** `order_id`");
    expect(formatted[0]?.some((n) => n.type === "strong")).toBe(true);
    expect(formatted[0]?.some((n) => n.type === "code")).toBe(true);
  });

  test("buildErExplorerIndex produces identical delete cascade and hop neighborhood results", () => {
    const dataModel: Extract<BlockOf<"data_model">, { mode: "physical" }> = {
      id: "dm",
      type: "data_model",
      title: "物理データモデル",
      mode: "physical",
      tables: [
        {
          name: "users",
          primary_key: ["id"],
          columns: [{ name: "id", type: "uuid", nullable: false }],
        },
        {
          name: "orders",
          primary_key: ["id"],
          columns: [
            { name: "id", type: "uuid", nullable: false },
            { name: "user_id", type: "uuid", nullable: false },
          ],
          foreign_keys: [
            {
              columns: ["user_id"],
              table: "users",
              references: ["id"],
              on_delete: "CASCADE",
            },
          ],
        },
        {
          name: "order_items",
          primary_key: ["id"],
          columns: [
            { name: "id", type: "uuid", nullable: false },
            { name: "order_id", type: "uuid", nullable: false },
          ],
          foreign_keys: [
            {
              columns: ["order_id"],
              table: "orders",
              references: ["id"],
              on_delete: "RESTRICT",
            },
          ],
        },
      ],
    };
    const index = buildErExplorerIndex(dataModel);
    expect(computeDeleteCascade(dataModel, "users", index)).toEqual(
      computeDeleteCascade(dataModel, "users"),
    );
    expect(computeHopNeighborhood(dataModel, "orders", 1, index)).toEqual(
      computeHopNeighborhood(dataModel, "orders", 1),
    );
  });

  test("buildDocumentPeekIndex deduplicateLocalKeys omits duplicate #anchor aliases", () => {
    const doc: SpecDocument = parseSpecJiku(`[spec TEST-1] "テスト仕様"
version = 1

[[markdown #ov]] "概要"
body = "本文"
`);
    const full = buildDocumentPeekIndex(doc, (href) => href);
    const dedup = buildDocumentPeekIndex(doc, (href) => href, {
      deduplicateLocalKeys: true,
    });
    expect(full["spec://TEST-1#ov"]).toBeDefined();
    expect(full["#ov"]).toBeDefined();
    expect(dedup["spec://TEST-1#ov"]).toEqual(full["spec://TEST-1#ov"]);
    expect(dedup["#ov"]).toBeUndefined();
  });

  test("diffJikuAst resolves TBD values only for previously open TBDs without regressions", () => {
    const before = parseJikuCore(`[spec DIFF-1] "差分テスト"
version = 1

[[markdown #ov]] "概要"
body = ?("確定待ち")
`).ast;
    const after = parseJikuCore(`[spec DIFF-1] "差分テスト"
version = 1

[[markdown #ov]] "概要"
body = "確定した本文"
`).ast;
    const diff = diffJikuAst(before, after);
    expect(diff.tbdChanges).toHaveLength(1);
    expect(diff.tbdChanges[0]?.action).toBe("resolved");
    expect(diff.tbdChanges[0]?.resolvedValue).toContain("確定した本文");
  });

  test("renderFile omits @mermaid-js/tiny when all diagrams render as modern SVG", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jiku-wave2-"));
    try {
      const input = join(dir, "spec.jiku");
      const output = join(dir, "spec.html");
      await writeFile(
        input,
        `[spec DIAG-1] "図付き仕様"
version = 1

[[diagram #flow]] "処理フロー"
source = """mermaid
flowchart TD
  A[開始] --> B[終了]
"""
`,
        "utf8",
      );
      await renderFile(input, output);
      const html = await readFile(output, "utf8");
      expect(html).toContain("data-diagram-svg=");
      expect(html.length).toBeLessThan(400_000);
      expect(html).not.toContain("content-visibility: auto");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("renderFile accepts a plain function component for View", async () => {
    const { createElement } = await import("react");
    const { DocumentView } = await import("@jiku-lang/jiku/renderer");
    const dir = await mkdtemp(join(tmpdir(), "jiku-view-fn-"));
    try {
      const input = join(dir, "spec.jiku");
      const output = join(dir, "spec.html");
      await writeFile(
        input,
        `[spec VIEW-1] "カスタムビュー"
version = 1

[[markdown #ov]] "概要"
body = "本文"
`,
        "utf8",
      );
      function PlainView(
        props: import("react").ComponentProps<typeof DocumentView>,
      ) {
        return createElement(DocumentView, props);
      }
      await renderFile(input, output, { View: PlainView });
      const html = await readFile(output, "utf8");
      expect(html).toContain("カスタムビュー");
      expect(html).toContain("本文");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
