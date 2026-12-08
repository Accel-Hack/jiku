import { describe, expect, test } from "bun:test";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { stripInlineMarkdown } from "@jiku-lang/jiku/inline-markdown";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DocumentCover,
  DocumentView,
} from "../../src/renderer/components/document-view";
import { localTargetNames } from "../../src/renderer/document-navigation";
import { buildDocumentPeekIndex } from "../../src/renderer/inspector-model";

describe("cover inline markdown and plain-text stripping", () => {
  const spec: SpecDocument = {
    version: 1,
    spec_key: "JIKU-01",
    title: "Jiku 言語仕様 (`.jiku` / v1.0・**Jiku 0.3.0**)",
    description:
      "**Jiku（軸 / `.jiku`）** は、仕様書の執筆と差分レビューに特化したフォーマットです。",
    blocks: [{ id: "intro", type: "markdown", title: "概要", body: "本文" }],
  };

  test("renders inline code and bold markup inside DocumentCover h1 and .lead", () => {
    const html = renderToStaticMarkup(
      createElement(DocumentCover, { spec, chapter: "1.12" }),
    );
    expect(html).toContain("<code>.jiku</code>");
    expect(html).toContain("<strong>Jiku 0.3.0</strong>");
    expect(html).toContain("<strong>Jiku（軸 / <code>.jiku</code>）</strong>");
    expect(html).not.toContain("`.jiku`");
    expect(html).not.toContain("**Jiku");
  });

  test("does not emit anchor tags inside cover h1 even when title contains a markdown link", () => {
    const linkedSpec: SpecDocument = {
      ...spec,
      title: "参照 [詳細](https://example.com) ガイド",
    };
    const html = renderToStaticMarkup(
      createElement(DocumentCover, {
        spec: linkedSpec,
        resolveLink: (href) => href,
      }),
    );
    expect(html).toContain("参照 詳細 ガイド");
    expect(html).not.toContain("<a ");
  });

  test("resolves in-document glossary links inside DocumentCover .lead within DocumentView", () => {
    const glossarySpec: SpecDocument = {
      version: 1,
      spec_key: "GL-01",
      title: "用語テスト",
      description: "詳細は [用語A](#term:g:a) を参照してください。",
      blocks: [
        {
          id: "g",
          type: "glossary_items",
          title: "用語集",
          items: [{ id: "a", term: "用語A", definition: "定義A" }],
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(DocumentView, {
        spec: glossarySpec,
        resources: {
          imageSource: (a) => a,
          linkTarget: (h) => h,
        },
      }),
    );
    const leadMatch = html.match(/<p class="lead"[^>]*>([\s\S]*?)<\/p>/);
    expect(leadMatch?.[1]).toContain('href="#term:g:a"');
    expect(leadMatch?.[1]).toContain("用語A");
    expect(leadMatch?.[1]).not.toContain("用語未定義");
  });

  test("DocumentView keeps legacy block fallback working when blocks are malformed or null", () => {
    const malformed = {
      version: 1,
      spec_key: "LEG-01",
      title: "旧仕様 `.jiku`",
      description: "**概要**",
      blocks: [{ id: "g", type: "glossary_items", title: "G" }],
    } as unknown as SpecDocument;
    const html = renderToStaticMarkup(
      createElement(DocumentView, {
        spec: malformed,
        resources: { imageSource: (a) => a, linkTarget: (h) => h },
      }),
    );
    expect(html).toContain("<code>.jiku</code>");
    expect(html).toContain("<strong>概要</strong>");

    const nullBlocks = {
      ...malformed,
      blocks: null,
    } as unknown as SpecDocument;
    expect(() =>
      renderToStaticMarkup(
        createElement(DocumentView, {
          spec: nullBlocks,
          resources: { imageSource: (a) => a, linkTarget: (h) => h },
        }),
      ),
    ).not.toThrow();
  });

  test("stripInlineMarkdown flattens inline formatting cleanly while keeping plain text intact", () => {
    expect(stripInlineMarkdown(spec.title)).toBe(
      "Jiku 言語仕様 (.jiku / v1.0・Jiku 0.3.0)",
    );
    expect(stripInlineMarkdown(spec.description!)).toBe(
      "Jiku（軸 / .jiku） は、仕様書の執筆と差分レビューに特化したフォーマットです。",
    );
    expect(stripInlineMarkdown("通常のタイトル")).toBe("通常のタイトル");
    expect(stripInlineMarkdown("[リンク](https://example.com) と *斜体*")).toBe(
      "リンク と 斜体",
    );
  });

  test("localTargetNames and buildDocumentPeekIndex strip inline markdown markers and keep non-empty fallbacks", () => {
    const names = localTargetNames(spec);
    expect(names.get("spec://JIKU-01")).toBe(
      "Jiku 言語仕様 (.jiku / v1.0・Jiku 0.3.0)",
    );
    const peek = buildDocumentPeekIndex(spec, (href) => href);
    expect(peek["spec://JIKU-01"]?.title).toBe(
      "Jiku 言語仕様 (.jiku / v1.0・Jiku 0.3.0)",
    );
    expect(peek["spec://JIKU-01"]?.summary).toBe(
      "Jiku（軸 / .jiku） は、仕様書の執筆と差分レビューに特化したフォーマットです。",
    );
    const emptyDescPeek = buildDocumentPeekIndex(
      { ...spec, title: "[](https://example.com)", description: "![](x.png)" },
      (href) => href,
    );
    expect(emptyDescPeek["spec://JIKU-01"]?.title).toBe("JIKU-01");
    expect(emptyDescPeek["spec://JIKU-01"]?.summary).toBe(
      "1 ブロックで構成される仕様書",
    );
  });
});
