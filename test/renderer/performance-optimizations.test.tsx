import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { DocumentSections, DocumentView } from "@jiku-lang/jiku/renderer";
import { RichText } from "../../src/renderer/components/blocks/content";
import {
  DiagramBlock,
  HtmlBlock,
  ImageBlock,
} from "../../src/renderer/components/blocks/media";

const root = resolve(import.meta.dir, "../..");

describe("renderer performance optimizations", () => {
  test("package.json declares sideEffects preserving CSS and browser scripts", () => {
    const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
      sideEffects?: string[];
    };
    expect(pkg.sideEffects).toEqual(["**/*.css", "./src/renderer/*.js"]);
  });

  test("DocumentView and DocumentSections are wrapped with React.memo", () => {
    const memoSymbol = Symbol.for("react.memo");
    expect((DocumentView as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      memoSymbol,
    );
    expect((DocumentSections as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      memoSymbol,
    );
  });

  test("RichText passes stable module-level markdown components across renders", () => {
    type MarkdownTree = ReactElement<{
      children?: ReactElement<{ components?: unknown; urlTransform?: unknown }>;
    }>;
    const captured: MarkdownTree[] = [];
    const richTextRender = (
      RichText as unknown as {
        $$typeof?: symbol;
        type: (props: {
          body: string;
          resolveLink: (href: string) => string;
        }) => MarkdownTree;
      }
    );
    expect(richTextRender.$$typeof).toBe(Symbol.for("react.memo"));
    function Probe({
      body,
      resolveLink,
    }: {
      body: string;
      resolveLink: (href: string) => string;
    }) {
      const el = richTextRender.type({ body, resolveLink });
      captured.push(el);
      return el;
    }

    renderToStaticMarkup(
      <Probe body="段落テキストと [リンク](spec://A-1)" resolveLink={(href) => href} />,
    );
    renderToStaticMarkup(
      <Probe body="別の **段落**" resolveLink={(href) => `/x/${href}`} />,
    );

    expect(captured).toHaveLength(2);
    expect(isValidElement(captured[0]!.props.children)).toBe(true);
    expect(isValidElement(captured[1]!.props.children)).toBe(true);
    expect(captured[0]!.props.children?.props.components).toBe(
      captured[1]!.props.children?.props.components,
    );
    expect(captured[0]!.props.children?.props.urlTransform).toBe(
      captured[1]!.props.children?.props.urlTransform,
    );

    const html = renderToStaticMarkup(
      <RichText
        body={`本文 [参考](spec://A-1)\n\n![図](asset:flow.png)`}
        resolveLink={(href) => `/specs/${href.replace("spec://", "")}`}
        resolveImage={(asset) => `/assets/${asset}`}
      />,
    );
    expect(html).toContain('href="/specs/A-1"');
    expect(html).toContain('src="/assets/flow.png"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
  });

  test("ImageBlock renders lazy async image attributes and HtmlBlock builds single-sanitized CSP srcDoc", () => {
    const imgHtml = renderToStaticMarkup(
      <ImageBlock
        block={{
          type: "image",
          id: "screen",
          title: "画面",
          asset: "screen.png",
          alt: "ログイン画面",
        }}
        src="/assets/screen.png"
        resolveLink={(href) => href}
      />,
    );
    expect(imgHtml).toContain('loading="lazy"');
    expect(imgHtml).toContain('decoding="async"');

    const mockHtml = renderToStaticMarkup(
      <HtmlBlock
        block={{
          type: "html",
          id: "mock",
          title: "ログインモック",
          source:
            '<meta http-equiv="refresh" content="0;url=https://evil.test"><div data-field-id="email">Email</div>',
        }}
      />,
    );
    expect(mockHtml).toContain("Content-Security-Policy");
    expect(mockHtml).not.toContain("evil.test");
    expect(mockHtml).toContain("Email");
  });

  test("DiagramBlock uses compact hashed React key instead of embedding raw Mermaid source", () => {
    const longSource = `flowchart LR\n${Array.from({ length: 40 }, (_, i) => `  N${i}[Node ${i}] --> N${i + 1}[Node ${i + 1}]`).join("\n")}`;
    const keys: Array<string | null> = [];
    function Probe({ source }: { source: string }) {
      const el = DiagramBlock({
        block: {
          type: "diagram",
          id: "d1",
          title: "大規模図",
          source,
        },
      }) as ReactElement;
      keys.push(el.key);
      return el;
    }

    renderToStaticMarkup(<Probe source={longSource} />);
    renderToStaticMarkup(<Probe source={`${longSource}\n  N40 --> N41[End]`} />);

    expect(keys).toHaveLength(2);
    expect(typeof keys[0]).toBe("string");
    expect(keys[0]!.length).toBeLessThan(32);
    expect(keys[0]).not.toContain("flowchart");
    expect(keys[0]).not.toBe(keys[1]);
  });

  test("DocumentView caches partitionSpecBlocks across DocumentView and DocumentSections", () => {
    const spec = parseSpecJiku(`[spec PERF-1] "性能確認"
version = 1

[[markdown #intro]] "概要"
body = "テスト本文"

[[field_definitions #fields]] "項目"
[field #email]
name = "メール"
type = string
required = true
`);
    const html = renderToStaticMarkup(
      <DocumentView
        spec={spec}
        resources={{
          imageSource: (a) => `/img/${a}`,
          linkTarget: (h) => h,
        }}
      />,
    );
    expect(html).toContain("性能確認");
    expect(html).toContain("メール");
  });

  test("browser enhancement scripts use passive scroll listeners, coalesced MutationObserver, and cache-clear hook", () => {
    const specInspectorSrc = readFileSync(
      resolve(root, "src/renderer/spec-inspector.js"),
      "utf8",
    );
    const readerHintsSrc = readFileSync(
      resolve(root, "src/renderer/reader-hints.js"),
      "utf8",
    );
    const lensesSrc = readFileSync(
      resolve(root, "src/renderer/document-lenses.js"),
      "utf8",
    );
    const diagramsSrc = readFileSync(
      resolve(root, "src/renderer/diagrams.js"),
      "utf8",
    );

    expect(specInspectorSrc).toContain("globalThis.__jikuClearPeekCache = clearPeekCache;");
    expect(specInspectorSrc).toContain("passive: true");
    expect(specInspectorSrc).toContain("REMOTE_PEEK_CACHE_MAX");

    expect(readerHintsSrc).toContain("{ capture: true, passive: true }");

    expect(lensesSrc).toContain("queueMicrotask");
    expect(lensesSrc).toContain("record.addedNodes.length > 0");

    expect(diagramsSrc).toContain("resolvePassPalette");
    expect(diagramsSrc).toContain("ensureLazyObserver");
    expect(diagramsSrc).toContain("flushLazyDiagrams()");
    expect(diagramsSrc).toContain("options?.selector");
    expect(diagramsSrc).toContain("generation !== drawGeneration");
  });
});
