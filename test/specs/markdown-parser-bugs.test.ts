import { describe, expect, test } from "bun:test";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { inlineMarkdownLinks } from "@jiku-lang/jiku/inline-markdown";
import { importMarkdownToSpec } from "@jiku-lang/jiku/importers/markdown";
import { renderSpecMarkdown } from "@jiku-lang/jiku/markdown";
import { parseSpecMarkdown } from "@jiku-lang/jiku/markdown-parser";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  InlineRichText,
  RichText,
} from "../../src/renderer/components/blocks/content";

describe("markdown parser and exporter bug regressions", () => {
  test("inlineMarkdownLinks recurses into nested autolinks inside link labels", () => {
    expect(
      inlineMarkdownLinks("[<spec://inner>](javascript:alert(1))"),
    ).toEqual(["javascript:alert(1)", "spec://inner"]);
    expect(
      inlineMarkdownLinks("[<https://inner.example>](https://outer.example)"),
    ).toEqual(["https://outer.example", "https://inner.example"]);
  });

  test("InlineRichText keeps inner autolinks inert inside rejected outer links", () => {
    const html = renderToStaticMarkup(
      createElement(InlineRichText, {
        body: "[<spec://inner>](javascript:alert(1))",
        resolveLink: (href) => href.replace("spec://", "/specs/"),
      }),
    );
    expect(html).not.toContain("<a ");
    expect(html).toContain("spec://inner");
  });

  test("RichText does not emit invalid nested <a> tags for autolinks inside links", () => {
    const html = renderToStaticMarkup(
      createElement(RichText, {
        body: "[<spec://inner>](https://outer.example)",
        resolveLink: (href) => href.replace("spec://", "/specs/"),
      }),
    );
    expect(html.match(/<a\b/g)?.length).toBe(1);
    expect(html).toContain("spec://inner");
  });

  test("renderSpecMarkdown does not double-escape already-escaped table cell pipes", () => {
    const doc: SpecDocument = {
      version: 1,
      spec_key: "TBL-01",
      title: "表",
      blocks: [
        {
          id: "t",
          type: "table",
          title: "条件",
          columns: ["A", "B"],
          rows: [
            ["a|b", "c1"],
            ["a\\|b", "c2"],
            ["a\\\\|b", "c3"],
          ],
        },
      ],
    };
    const md = renderSpecMarkdown(doc);
    const tree = parseSpecMarkdown(md);
    const table = tree.children.find((n) => n.type === "table");
    expect(table?.type).toBe("table");
    if (table && table.type === "table") {
      // Header + 3 body rows; every row must keep both columns intact (c1, c2, c3 not dropped).
      expect(table.children.length).toBe(4);
      for (const row of table.children) {
        expect(row.children.length).toBe(2);
      }
      const cellText = (cell: (typeof table.children)[number]["children"][number] | undefined) =>
        cell?.children.map((c) => ("value" in c ? c.value : "")).join("") ?? "";
      const firstCols = table.children.slice(1).map((row) => cellText(row.children[0]));
      const secondCols = table.children.slice(1).map((row) => cellText(row.children[1]));
      expect(firstCols).toEqual(["a|b", "a|b", "a\\|b"]);
      expect(secondCols).toEqual(["c1", "c2", "c3"]);
    }
  });

  test("renderSpecMarkdown escapes brackets and backslashes in link labels and encodes unsafe link destinations", () => {
    const doc: SpecDocument = {
      version: 1,
      spec_key: "LNK-01",
      title: "リンク",
      blocks: [
        {
          id: "m",
          type: "markdown",
          title: "本文",
          body: "[参照](spec://other) [末尾](spec://trail) [spec://trail](spec://trail)",
        },
        {
          id: "l",
          type: "links",
          title: "関連",
          items: [
            { title: "Doc ] 1", href: "https://example.com/a)b" },
            { title: "Path foo\\\\]bar", href: "https://example.com/a\\" },
            { title: "Trailing\\", href: "https://example.com/a\\)b" },
            { title: "Multiline", href: "https://example.com/a\nb" },
          ],
        },
      ],
    };
    const md = renderSpecMarkdown(doc, {
      linkLabels: {
        "spec://other": "foo\\]bar",
        "spec://trail": "trailing\\",
      },
    });
    const tree = parseSpecMarkdown(md);
    const textOf = (node: { value?: string; children?: unknown[] }): string =>
      (node.value ?? "") +
      (node.children ?? [])
        .map((c) => textOf(c as { value?: string; children?: unknown[] }))
        .join("");
    const foundLinks: Array<{ label: string; url: string }> = [];
    const visit = (node: { type: string; url?: string; value?: string; children?: unknown[] }) => {
      if (node.type === "link" && node.url) {
        foundLinks.push({ label: textOf(node), url: node.url });
      }
      for (const child of node.children ?? []) {
        visit(child as { type: string; url?: string; value?: string; children?: unknown[] });
      }
    };
    visit(tree);
    expect(foundLinks).toContainEqual({
      label: "参照（foo\\]bar）",
      url: "spec://other",
    });
    expect(foundLinks).toContainEqual({
      label: "末尾（trailing\\）",
      url: "spec://trail",
    });
    expect(foundLinks).toContainEqual({
      label: "trailing\\",
      url: "spec://trail",
    });
    expect(foundLinks).toContainEqual({
      label: "Doc ] 1",
      url: "https://example.com/a)b",
    });
    expect(foundLinks).toContainEqual({
      label: "Path foo\\\\]bar",
      url: "https://example.com/a%5C",
    });
    expect(foundLinks).toContainEqual({
      label: "Trailing\\",
      url: "https://example.com/a%5C)b",
    });
    expect(foundLinks).toContainEqual({
      label: "Multiline",
      url: "https://example.com/a%0Ab",
    });
  });

  test("renderSpecMarkdown keeps standalone CR lines inside callout blockquote", () => {
    const doc: SpecDocument = {
      version: 1,
      spec_key: "CO-01",
      title: "注意",
      blocks: [
        {
          id: "c",
          type: "callout",
          title: "補足",
          tone: "info",
          body: "line1\r\nline2\rline3",
        },
      ],
    };
    const md = renderSpecMarkdown(doc);
    expect(md).toContain("> line1\n> line2\n> line3");
  });

  test("importMarkdownToSpec preserves imageReference alt text and spaces Setext hard line breaks in headings", () => {
    const refImg = importMarkdownToSpec("# ![製品ロゴ][logo]\n\n本文\n\n[logo]: https://example.com/a.png", {
      specKey: "IMG-01",
    });
    expect(refImg.document.title).toBe("製品ロゴ");
    expect(
      refImg.warnings.some((w) => w.includes("先頭に # 見出しがない")),
    ).toBe(false);

    const setext = importMarkdownToSpec("Line1\\\nLine2\n=====\n\n本文", {
      specKey: "STX-01",
    });
    expect(setext.document.title).toBe("Line1 Line2");

    const badSvg = importMarkdownToSpec("# Title\n\n![x](asset:bad!.svg)", {
      specKey: "SVG-01",
    });
    expect(badSvg.warnings.some((w) => w.includes("SVG"))).toBe(true);
  });
});
