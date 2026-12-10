import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageBlock } from "../src/renderer/components/blocks/media";
import {
  BlockContent,
  DocumentView,
  type DocumentResources,
} from "../src/renderer/components/document-view";
import {
  GlossaryContext,
  ReaderLink,
} from "../src/renderer/components/reader-links";
import {
  localTargetNames,
  readerHints,
} from "../src/renderer/document-navigation";
import {
  buildDiagramInspectorPayload,
  buildDocumentPeekIndex,
} from "../src/renderer/inspector-model";
import type { BlockOf, SpecDocument } from "../src/specs/document";
import {
  collectExternalReferences,
  collectExternalReferencesByBlock,
  collectSpecReferences,
  collectSpecReferencesByBlock,
} from "../src/specs/references";

const root = resolve(import.meta.dir, "..");

const defaultResources: DocumentResources = {
  imageSource: (asset) => `/assets/${asset}`,
  linkTarget: (href) => {
    if (href.startsWith("spec://")) return `/specs/${href.slice("spec://".length)}`;
    if (href.startsWith("ref://ok/")) return `/references/${href.slice("ref://".length)}`;
    if (href.startsWith("ref://ext/")) return "https://example.com/ref-doc";
    if (href.startsWith("ref://bad/")) return "javascript:alert(1)";
    if (href.startsWith("ref://ctrl/")) return "/references/line\nbreak";
    if (href.startsWith("ref://")) return "";
    return href;
  },
};

describe("jiku wave 3 PR-J1: renderer runtime, diagrams, and ref:// consistency", () => {
  test("ImageBlock renders ref:// annotations as links when resolved and fail-closed spans when unresolved", () => {
    const block: BlockOf<"image"> = {
      id: "img-ref",
      type: "image",
      title: "外部参照付き画像",
      asset: "screen.png",
      alt: "画面キャプチャ",
      annotations: [
        { number: 1, x: 10, y: 20, title: "内部参照", ref: "ref://ok/doc1" },
        { number: 2, x: 30, y: 40, title: "未解決参照", ref: "ref://missing" },
        { number: 3, x: 50, y: 60, title: "不正URL参照", ref: "ref://bad/xss" },
        { number: 4, x: 70, y: 80, title: "仕様参照", ref: "spec://OTHER#sec" },
      ],
    };

    const html = renderToStaticMarkup(
      <ImageBlock
        block={block}
        src={defaultResources.imageSource(block.asset)}
        resolveLink={defaultResources.linkTarget}
      />,
    );

    // Resolved ref:// becomes an anchor with data-external-ref and safe href
    expect(html).toContain('data-external-ref="ref://ok/doc1"');
    expect(html).toContain('href="/references/ok/doc1"');
    // Unresolved & unsafe ref:// fail closed as non-link spans with external-ref-plain
    expect(html).toContain(
      'class="annotation-code external-ref-plain"',
    );
    expect(html).toContain('data-external-ref="ref://missing"');
    expect(html).toContain('data-external-ref="ref://bad/xss"');
    expect(html).not.toContain("javascript:alert");
    // Ensure unresolved ref:// does not produce an <a ... href="">
    expect(html).not.toMatch(/<a[^>]*data-external-ref="ref:\/\/missing"/);
    expect(html).not.toMatch(/<a[^>]*data-external-ref="ref:\/\/bad\/xss"/);
    // Spec ref still renders with data-spec-ref
    expect(html).toContain('data-spec-ref="spec://OTHER#sec"');
  });

  test("inspector-model supports ref:// links with fail-closed validation", () => {
    const diagram: BlockOf<"diagram"> = {
      id: "flow-ref",
      type: "diagram",
      title: "参照付きフロー",
      source: "flowchart TD\n  A[開始] --> B[完了]",
      nodes: {
        A: { summary: "内部資料", ref: "ref://ok/api-guide#auth" },
        B: { summary: "未解決", ref: "ref://missing" },
        C: { summary: "不正URL", ref: "ref://bad/xss" },
        D: { summary: "制御文字", ref: "ref://ctrl/injected" },
        E: { summary: "外部資料", ref: "ref://ext/vendor" },
      },
    };

    const payload = buildDiagramInspectorPayload(
      diagram,
      defaultResources.linkTarget,
    );
    expect(payload).toBeDefined();
    expect(payload?.nodes.A?.links).toEqual([
      {
        label: "ok/api-guide#auth",
        href: "/references/ok/api-guide#auth",
        externalRef: "ref://ok/api-guide#auth",
        actionType: "ref",
      },
    ]);
    expect(payload?.nodes.B?.links).toEqual([
      {
        label: "missing",
        href: "",
        externalRef: "ref://missing",
        actionType: "ref",
      },
    ]);
    expect(payload?.nodes.C?.links).toEqual([
      {
        label: "bad/xss",
        href: "",
        externalRef: "ref://bad/xss",
        actionType: "ref",
      },
    ]);
    expect(payload?.nodes.D?.links).toEqual([
      {
        label: "ctrl/injected",
        href: "",
        externalRef: "ref://ctrl/injected",
        actionType: "ref",
      },
    ]);
    expect(payload?.nodes.E?.links).toEqual([
      {
        label: "ext/vendor",
        href: "https://example.com/ref-doc",
        externalRef: "ref://ext/vendor",
        actionType: "ref",
      },
    ]);

    const doc: SpecDocument = parseSpecJiku(`[spec REF-1] "外部参照仕様"
version = 1

[[diagram #flow]] "フロー"
source = """mermaid
flowchart TD
  A --> B
"""
nodes.A.summary = "API ガイド"
nodes.A.ref = "ref://ok/api-guide"
`);
    const peek = buildDocumentPeekIndex(doc, defaultResources.linkTarget);
    expect(peek["spec://REF-1#flow"]).toBeDefined();
  });

  test("document-navigation and references WeakMap caches preserve results and object identity", () => {
    const doc: SpecDocument = parseSpecJiku(`[spec CACHE-1] "キャッシュ検証"
version = 1

[[markdown #ov]] "概要"
body = "[他仕様](spec://OTHER#sec) と [外部資料](ref://ok/doc1) を参照"

[[links #refs]] "関連リンク"
items = [
  { title = "設計書", href = "spec://DESIGN" },
  { title = "外部資料", href = "ref://ok/doc2" },
]
`);

    const names1 = localTargetNames(doc);
    const names2 = localTargetNames(doc);
    expect(names1).toBe(names2);
    expect(names1.get("spec://CACHE-1#ov")).toBe("概要");

    const hints1 = readerHints(doc);
    const hints2 = readerHints(doc);
    expect(hints1).toBe(hints2);

    const specRefs1 = collectSpecReferences(doc);
    const specRefs2 = collectSpecReferences(doc);
    expect(specRefs1).toEqual(specRefs2);
    expect(specRefs1[0]).toBe(specRefs2[0]);
    expect(specRefs1.map((r) => r.href)).toEqual([
      "spec://OTHER#sec",
      "spec://DESIGN",
    ]);

    const specByBlock = collectSpecReferencesByBlock(doc);
    expect(
      specByBlock
        .filter((e) => e.blockId === "ov")
        .map((e) => e.reference.href),
    ).toEqual(["spec://OTHER#sec"]);

    const extRefs1 = collectExternalReferences(doc);
    const extRefs2 = collectExternalReferences(doc);
    expect(extRefs1).toEqual(extRefs2);
    expect(extRefs1[0]).toBe(extRefs2[0]);
    expect(extRefs1.map((r) => r.href)).toEqual([
      "ref://ok/doc1",
      "ref://ok/doc2",
    ]);

    const extByBlock = collectExternalReferencesByBlock(doc);
    expect(
      extByBlock
        .filter((e) => e.blockId === "refs")
        .map((e) => e.reference.href),
    ).toEqual(["ref://ok/doc2"]);
  });

  test("ReaderLink resolves glossary hints via O(1) WeakMap index preserving first-match order", async () => {
    const { glossaryAnchor } = await import("@jiku-lang/jiku/glossary-text");
    const glossary = [
      {
        term: "受注番号",
        termId: "order-no",
        definition: "受注を一意に識別する番号",
        specKey: "GLOSSARY",
        blockId: "terms",
      },
      {
        term: "受注番号（別定義）",
        termId: "order-no",
        definition: "後続の重複定義",
        specKey: "GLOSSARY-2",
        blockId: "terms",
      },
      {
        term: "在庫引当",
        termId: "alloc",
        definition: "注文に対して在庫を確保する処理",
        specKey: "GLOSSARY",
        blockId: "terms",
      },
    ] as const;

    const anchor = `#${glossaryAnchor("terms", "order-no")}`;
    const html = renderToStaticMarkup(
      <GlossaryContext.Provider value={glossary}>
        <ReaderLink href={anchor} resolveLink={defaultResources.linkTarget}>
          受注番号
        </ReaderLink>
      </GlossaryContext.Provider>,
    );

    expect(html).toContain('class="glossary-term"');
    expect(html).toContain('data-reader-hint="');
    expect(html).toContain("受注を一意に識別する番号");
    expect(html).not.toContain("後続の重複定義");
  });

  test("DocumentView and split_view render without duplicating invalid fallbacks and preserve block scoping", () => {
    const doc: SpecDocument = parseSpecJiku(`[spec SPLIT-1] "分割ビュー検証"
version = 1

[[field_definitions #fields]] "項目定義"
fields = [
  { id = "email", name = "メール", type = "email", required = true },
]

[[markdown #guide]] "入力ガイド"
body = "メールアドレスを入力してください。"

[[split_view #pair]] "ガイドと項目"
left = "guide"
right = "fields"
`);

    const html = renderToStaticMarkup(
      <DocumentView spec={doc} resources={defaultResources} />,
    );
    expect(html).toContain("分割ビュー検証");
    expect(html).toContain("メール");
    expect(html).not.toContain("legacy-block-fallback");

    // Direct BlockContent rendering still catches structurally invalid legacy blocks
    const invalidBlock = { id: "bad", type: "markdown" } as unknown as SpecDocument["blocks"][number];
    const fallbackHtml = renderToStaticMarkup(
      <BlockContent block={invalidBlock} resources={defaultResources} />,
    );
    expect(fallbackHtml).toContain("legacy-block-fallback");
  });

  test("Wave 3 runtime scripts enforce shared observers, single-parse SVG templates, scoped redraws, rAF throttling, and reduced-motion CSS", () => {
    const diagramsSrc = readFileSync(
      resolve(root, "src/renderer/diagrams.js"),
      "utf8",
    );
    const specInspectorSrc = readFileSync(
      resolve(root, "src/renderer/spec-inspector.js"),
      "utf8",
    );
    const readerHintsSrc = readFileSync(
      resolve(root, "src/renderer/reader-hints.js"),
      "utf8",
    );
    const screenFlowSrc = readFileSync(
      resolve(root, "src/renderer/screen-flow.js"),
      "utf8",
    );
    const lensesSrc = readFileSync(
      resolve(root, "src/renderer/document-lenses.js"),
      "utf8",
    );
    const interactiveSrc = readFileSync(
      resolve(root, "src/renderer/interactive-blocks.js"),
      "utf8",
    );
    const docViewSrc = readFileSync(
      resolve(root, "src/renderer/components/document-view.tsx"),
      "utf8",
    );
    const docCss = readFileSync(
      resolve(root, "src/renderer/document.css"),
      "utf8",
    );

    // diagrams.js: single shared ResizeObserver, cached SVG tokens, single-parse template, scoped MutationObserver, detached lazy prune
    expect(diagramsSrc).toContain("let sharedSizeObserver = null;");
    expect(diagramsSrc).toContain("resolveSvgTemplateTokens(styles, palette)");
    expect(diagramsSrc).toContain("sanitizeParsedSvgRoot");
    expect(diagramsSrc).toContain("pruneDetachedLazyDiagrams");
    expect(diagramsSrc).toContain(
      "void queueDiagrams({ elements: [...mutatedDiagrams] });",
    );
    expect(diagramsSrc).toContain("globalThis.__jikuDeferInitialDiagramDraw");
    // No unused Data URI encoding in renderSvgTemplateEntry
    expect(diagramsSrc).not.toContain(
      "const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;",
    );

    // document-view.tsx: reference-preserving withScopedBlockId & validation WeakSet
    expect(docViewSrc).toContain(
      "return itemBlockId === block.id ? block : { ...block, id: itemBlockId };",
    );
    expect(docViewSrc).toContain("const validatedBlocksCache = new WeakSet");

    // spec-inspector.js: WeakMap peek cache, ref:// fail-closed drawer, same-element hover guard, rAF scroll
    expect(specInspectorSrc).toContain("const scopePeekIndexCache = new WeakMap();");
    expect(specInspectorSrc).toContain('else if (link.actionType === "ref")');
    expect(specInspectorSrc).toContain("spec-inspector-chip-plain");
    expect(specInspectorSrc).toContain(
      "if (node === activeHoverEl && hoverCard && !hoverCard.hidden)",
    );
    expect(specInspectorSrc).toContain("function scheduleReposition()");

    // reader-hints.js: cached bubble dims, single-line pointermove guard, rAF scroll/resize
    expect(readerHintsSrc).toContain("anchorMultiLine");
    expect(readerHintsSrc).toContain("function schedulePosition(");

    // screen-flow.js: read bounding rects before writing SVG attributes
    const readsIdx = screenFlowSrc.indexOf("getBoundingClientRect()");
    const widthWriteIdx = screenFlowSrc.indexOf('svg.setAttribute("width"');
    expect(readsIdx).toBeGreaterThan(-1);
    expect(widthWriteIdx).toBeGreaterThan(readsIdx);

    // document-lenses.js: WeakMap meta cache + detached docRoot/bar cleanup
    expect(lensesSrc).toContain("const barMetaCache = new WeakMap();");
    expect(lensesSrc).toContain(
      "upgradeScheduled = false;\n        if (\n          activePresent &&\n          (!activePresent.docRoot.isConnected || !activePresent.bar.isConnected)\n        ) {",
    );

    // interactive-blocks.js: activeSelector guard, scoped redraw on template swap, rAF resize
    expect(interactiveSrc).toContain(
      "if (activeScope === scope && activeSelector === selector) return;",
    );
    expect(interactiveSrc).toContain(
      "diagram ? { elements: [diagram] } : undefined",
    );
    expect(interactiveSrc).toContain("cancelAnimationFrame(this.resizeRaf);");

    // document.css: reduced motion disables infinite flow dash animation
    expect(docCss).toContain("prefers-reduced-motion: reduce");
    expect(docCss).toContain(".flow-graph polyline.flow-journey-active");
  });
});

describe("jiku wave 3 PR-J2: lightweight imports, memoization, diagram engine, and render caching", () => {
  test("lightweight spec and renderer modules have zero runtime imports of document.ts and split helpers are Valibot-free", () => {
    for (const rel of [
      "src/specs/html-mock-policy.ts",
      "src/specs/diagram-tones.ts",
      "src/specs/screen-layout-areas.ts",
      "src/specs/data-model-keys.ts",
      "src/specs/catalog-helpers.ts",
    ]) {
      const src = readFileSync(resolve(root, rel), "utf8");
      expect(src).not.toContain('"valibot"');
    }

    const filesWithoutDocumentRuntimeImport = [
      "src/specs/references.ts",
      "src/specs/spec-link.ts",
      "src/specs/asset.ts",
      "src/specs/missing-fields.ts",
      "src/specs/field-numbering.ts",
      "src/renderer/inspector-model.ts",
      "src/renderer/components/reader-links.tsx",
      "src/renderer/components/blocks/content.tsx",
      "src/renderer/html-mock.ts",
      "src/renderer/diagram-renderer/structured-renderers.ts",
      "src/renderer/components/blocks/media.tsx",
      "src/renderer/components/blocks/contracts.tsx",
      "src/renderer/components/blocks/screen-layout.tsx",
    ];
    for (const rel of filesWithoutDocumentRuntimeImport) {
      const src = readFileSync(resolve(root, rel), "utf8");
      const withoutTypeImports = src.replace(/^import\s+type\b[\s\S]*?;$/gm, "");
      expect(withoutTypeImports).not.toMatch(
        /from\s+["'](?:\.\/document|@jiku-lang\/jiku\/document)["']/,
      );
    }
  });

  test("RichText plain single-paragraph fast path skips react-markdown while preserving glossary annotations and Markdown fallback", async () => {
    const { RichText, InlineRichText } = await import(
      "../src/renderer/components/blocks/content"
    );
    const { DocumentMenu } = await import(
      "../src/renderer/components/document-menu"
    );
    const memoSymbol = Symbol.for("react.memo");
    expect((InlineRichText as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      memoSymbol,
    );
    expect((DocumentMenu as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      memoSymbol,
    );

    const richTextRender = RichText as unknown as {
      type: (props: {
        body: string;
        resolveLink: (href: string) => string;
      }) => { type: unknown };
    };
    let capturedPlainType: unknown;
    let capturedMdType: unknown;
    function PlainProbe() {
      const el = richTextRender.type({
        body: "受注番号を確認して確定します。",
        resolveLink: defaultResources.linkTarget,
      });
      capturedPlainType = el.type;
      return el as unknown as React.ReactElement;
    }
    function MdProbe() {
      const el = richTextRender.type({
        body: "**重要** `order_id` と example.com",
        resolveLink: defaultResources.linkTarget,
      });
      capturedMdType = el.type;
      return el as unknown as React.ReactElement;
    }

    const glossary = [
      {
        term: "受注番号",
        termId: "order-no",
        definition: "受注を一意に識別する番号",
        specKey: "GLOSSARY",
        blockId: "terms",
      },
    ] as const;

    const plainHtml = renderToStaticMarkup(
      <GlossaryContext.Provider value={glossary}>
        <PlainProbe />
      </GlossaryContext.Provider>,
    );
    expect(capturedPlainType).toBe("p");
    expect(plainHtml).toContain("<p>");
    expect(plainHtml).toContain("glossary-term");
    expect(plainHtml).toContain("受注を一意に識別する番号");

    const mdHtml = renderToStaticMarkup(<MdProbe />);
    expect(capturedMdType).not.toBe("p");
    expect(mdHtml).toContain("<strong>重要</strong>");
    expect(mdHtml).toContain("<code>order_id</code>");
    expect(mdHtml).toContain("example.com");

    // HTML entity, numbered list, bare EOF list marker, and NUL must bypass plain fast path
    const entityHtml = renderToStaticMarkup(
      <RichText body="A &amp; B" resolveLink={defaultResources.linkTarget} />,
    );
    expect(entityHtml).toBe("<p>A &amp; B</p>");
    const listHtml = renderToStaticMarkup(
      <RichText body="1. 手順一" resolveLink={defaultResources.linkTarget} />,
    );
    expect(listHtml).toContain("<ol>");
    const bareListHtml = renderToStaticMarkup(
      <RichText body="1." resolveLink={defaultResources.linkTarget} />,
    );
    expect(bareListHtml).toContain("<ol>");
    const nulHtml = renderToStaticMarkup(
      <RichText body={"a\0b"} resolveLink={defaultResources.linkTarget} />,
    );
    expect(nulHtml).toContain("\uFFFD");
  });

  test("buildDiagramInspectorPayload WeakMap memoizes per (block, resolveLink, resolveImage)", () => {
    const diagram: BlockOf<"diagram"> = {
      id: "memo-flow",
      type: "diagram",
      title: "キャッシュ検証フロー",
      source: "flowchart TD\n  A --> B",
      nodes: { A: { summary: "ノードA", ref: "ref://ok/guide" } },
    };
    const resolverA = (href: string) => `/a/${href}`;
    const resolverB = (href: string) => `/b/${href}`;

    const p1 = buildDiagramInspectorPayload(diagram, resolverA);
    const p2 = buildDiagramInspectorPayload(diagram, resolverA);
    const p3 = buildDiagramInspectorPayload(diagram, resolverB);

    expect(p1).toBe(p2);
    expect(p3).not.toBe(p1);
  });

  test("measurePillLabel agrees with renderPillLabel and flowchart-renderer avoids double pill rendering", async () => {
    const { STYLE_SPECS } = await import(
      "../src/renderer/diagram-renderer/tokens"
    );
    const { measurePillLabel, renderPillLabel } = await import(
      "../src/renderer/diagram-renderer/svg-primitives"
    );
    const flowchartSrc = readFileSync(
      resolve(root, "src/renderer/diagram-renderer/flowchart-renderer.ts"),
      "utf8",
    );
    expect(flowchartSrc).toContain("measurePillLabel({");
    expect(flowchartSrc).toContain("const nodesByGroup = new Map");

    for (const style of ["editorial", "blueprint", "soft", "warm_note"] as const) {
      const spec = STYLE_SPECS[style];
      for (const label of ["承認", "在庫引当に失敗した場合のリトライ処理"]) {
        const measured = measurePillLabel({ label, spec, tone: "warn", dashed: true });
        const rendered = renderPillLabel({
          cx: 100,
          cy: 100,
          label,
          spec,
          tone: "warn",
          dashed: true,
        });
        expect(measured).toEqual({
          width: rendered.width,
          height: rendered.height,
        });
      }
    }
  });

  test("renderFile minifies and caches runtime scripts and omits document-lenses.js when lens bar is absent", async () => {
    const { mkdtemp, readFile, rm, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { renderFile } = await import("../src/render");

    const dir = await mkdtemp(join(tmpdir(), "jiku-wave3-render-"));
    try {
      const simpleInput = join(dir, "simple.jiku");
      const simpleOut = join(dir, "simple.html");
      await writeFile(
        simpleInput,
        `[spec SIMPLE-1] "単一ブロック仕様"
version = 1

[[markdown #ov]] "概要"
body = "最小構成の仕様書です。属性名 data-doc-lenses の説明文のみを含みます。"
`,
        "utf8",
      );
      await renderFile(simpleInput, simpleOut);
      const simpleHtml = await readFile(simpleOut, "utf8");
      expect(simpleHtml).not.toContain('data-doc-lenses=""');
      expect(simpleHtml).not.toContain("__jikuDocumentLensesBound");

      const multiInput = join(dir, "multi.jiku");
      const multiOut = join(dir, "multi.html");
      await writeFile(
        multiInput,
        `[spec MULTI-1] "複数ブロック仕様"
version = 1

[[markdown #ov]] "概要"
body = "第1ブロック"

[[markdown #detail]] "詳細"
body = "第2ブロック"
`,
        "utf8",
      );
      await renderFile(multiInput, multiOut);
      const multiHtml = await readFile(multiOut, "utf8");
      expect(multiHtml).toContain('data-doc-lenses=""');
      expect(multiHtml).toContain("__jikuDocumentLensesBound");
      // DocumentLensBar still emits hidden in SSR HTML for No-JS safety
      expect(multiHtml).toMatch(/data-doc-lenses=""[^>]*hidden/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("DocumentLensBar preserves unconditional hidden attribute for No-JS exports while CSS unhides under data-jiku-js", () => {
    const lensBarSrc = readFileSync(
      resolve(root, "src/renderer/components/document-lens-bar.tsx"),
      "utf8",
    );
    const lensesSrc = readFileSync(
      resolve(root, "src/renderer/document-lenses.js"),
      "utf8",
    );
    const docCss = readFileSync(
      resolve(root, "src/renderer/document.css"),
      "utf8",
    );
    expect(lensBarSrc).toContain('<div className="doc-lens-bar" data-doc-lenses="" hidden>');
    expect(docCss).toContain(
      'html[data-jiku-js="1"] .spec-document .doc-lens-bar[hidden] {\n  display: grid;\n}',
    );
    expect(lensesSrc).toContain('setAttribute("data-jiku-js", "1")');
  });
});

describe("jiku wave 3 PR-J3: core, specs, merge, patch, lint, and LSP performance", () => {
  test("attachJikuComments matches exact semantics on overlapping/nested spans and unsorted inputs, and transferJikuComments guards commentless ASTs", async () => {
    const { attachJikuComments, transferJikuComments } = await import("../src/core/comments");
    const { parseJikuCore } = await import("../src/core/parser");
    type DocAst = ReturnType<typeof parseJikuCore>["ast"];
    const span = (startLine: number, endLine = startLine) => ({
      start: { line: startLine, col: 1, offset: 0 },
      end: { line: endLine, col: 10, offset: 10 },
    });

    const makeAst = (): DocAst => ({
      header: { specKey: "OV-1", title: "重複スパン", span: span(1, 1) },
      properties: [
        {
          kind: "property" as const,
          key: ["version"],
          value: { kind: "number" as const, value: 1 },
          span: span(2, 2),
        },
      ],
      blocks: [
        {
          type: "markdown",
          id: "outer",
          title: "外側",
          span: span(4, 12),
          statements: [
            {
              kind: "property" as const,
              key: ["a"],
              value: { kind: "string" as const, value: "1" },
              span: span(5, 5),
            },
            {
              kind: "property" as const,
              key: ["b"],
              value: { kind: "string" as const, value: "2" },
              span: span(7, 9),
            },
          ],
          sections: [],
        },
        {
          type: "markdown",
          id: "after",
          title: "後続",
          span: span(15, 15),
          statements: [],
          sections: [],
        },
      ],
    });

    const comments = [
      { text: "same-line-header", span: span(1), ownLine: false },
      { text: "same-line-inner", span: span(5), ownLine: false },
      { text: "own-inside-outer", span: span(6), ownLine: true },
      { text: "own-inside-multiline-stmt", span: span(8), ownLine: true },
      { text: "own-before-after", span: span(13), ownLine: true },
      { text: "eof-comment", span: span(20), ownLine: true },
    ];

    const sortedAst = makeAst();
    attachJikuComments(sortedAst, comments);
    expect(sortedAst.header?.comments?.trailing).toBe("same-line-header");
    expect(sortedAst.blocks[0]!.statements[0]!.comments?.trailing).toBe("same-line-inner");
    expect(sortedAst.blocks[0]!.comments?.leading).toEqual(["own-inside-outer"]);
    expect(sortedAst.blocks[0]!.statements[1]!.comments?.leading).toEqual([
      "own-inside-multiline-stmt",
    ]);
    expect(sortedAst.blocks[1]!.comments?.leading).toEqual(["own-before-after"]);
    expect(sortedAst.trailingComments).toEqual(["eof-comment"]);

    // Unsorted comments hit the fallback path and must yield the exact same attachment
    const unsortedAst = makeAst();
    attachJikuComments(unsortedAst, [...comments].reverse());
    expect(unsortedAst.header?.comments?.trailing).toBe("same-line-header");
    expect(unsortedAst.blocks[0]!.statements[0]!.comments?.trailing).toBe("same-line-inner");
    expect(unsortedAst.blocks[0]!.comments?.leading).toEqual(["own-inside-outer"]);
    expect(unsortedAst.blocks[0]!.statements[1]!.comments?.leading).toEqual([
      "own-inside-multiline-stmt",
    ]);
    expect(unsortedAst.blocks[1]!.comments?.leading).toEqual(["own-before-after"]);
    expect(unsortedAst.trailingComments).toEqual(["eof-comment"]);

    // Commentless source triggers the fast-path return without modifying target
    const plain = parseJikuCore(`[spec PLAIN-1] "コメントなし"
version = 1

[[markdown #m]] "本文"
body = "hello"
`).ast;
    const target = structuredClone(plain);
    transferJikuComments(plain, target);
    expect(target.header?.comments).toBeUndefined();
    expect(target.blocks[0]?.comments).toBeUndefined();

    // Source comments are preserved across transferJikuComments
    const commented = parseJikuCore(`// doc lead
[spec COMM-1] "コメントあり"
version = 1

// block lead
[[markdown #m]] "本文"
// stmt lead
body = "hello"
`).ast;
    const rebuilt = parseJikuCore(`[spec COMM-1] "コメントあり"
version = 1

[[markdown #m]] "本文"
body = "hello"
`).ast;
    transferJikuComments(commented, rebuilt);
    expect(rebuilt.header?.comments?.leading).toEqual([" doc lead"]);
    expect(rebuilt.blocks[0]?.comments?.leading).toEqual([" block lead"]);
    expect(rebuilt.blocks[0]?.statements[0]?.comments?.leading).toEqual([" stmt lead"]);

    const commentsSrc = readFileSync(resolve(root, "src/core/comments.ts"), "utf8");
    expect(commentsSrc).toContain("if (!hasAnyComments(source)) return;");
    expect(commentsSrc).toContain("isSortedByStart(anchors) && isSortedByLine(comments)");
  });

  test("diffJikuAst resolves TBDs across dotted keys, lists, pipe rows, and detects new TBDs in other blocks", async () => {
    const { parseJikuCore } = await import("../src/core/parser");
    const { diffJikuAst } = await import("../src/core/diff");

    const before = parseJikuCore(`[spec DIFF-1] "差分検証"
version = 1
owner = ? "未定"

[[markdown #b1]] "ブロック1"
meta.limit = ? "上限"
items = [? "初回"]

[[table #t1]] "表"
| ? "セル" | "固定" |

[[markdown #b2]] "ブロック2"
body = "変更なし"
`).ast;

    const after = parseJikuCore(`[spec DIFF-1] "差分検証"
version = 1
owner = "team-a"

[[markdown #b1]] "ブロック1"
meta = { limit = 100 }
items = ["done"]

[[table #t1]] "表"
| "決定" | "固定" |

[[markdown #b2]] "ブロック2"
body = ? "新規未決"
`).ast;

    const diff = diffJikuAst(before, after);
    expect(diff.tbdChanges).toEqual([
      {
        path: "document.owner",
        action: "resolved",
        fromNote: "未定",
        resolvedValue: '"team-a"',
      },
      {
        path: "#b1.meta.limit",
        action: "resolved",
        fromNote: "上限",
        resolvedValue: "100",
      },
      {
        path: "#b1.items[0]",
        action: "resolved",
        fromNote: "初回",
        resolvedValue: '"done"',
      },
      {
        path: "#t1.pipe_row[0][0]",
        action: "resolved",
        fromNote: "セル",
        resolvedValue: '"決定"',
      },
      {
        path: "#b2.body",
        action: "added",
        toNote: "新規未決",
      },
    ]);

    const diffSrc = readFileSync(resolve(root, "src/core/diff.ts"), "utf8");
    expect(diffSrc).toContain(
      "targetScopes: prevMeta.tbds.size > 0 ? prevMeta.scopes : undefined",
    );
  });

  test("lexJiku normalizes BOM, CRLF, CR, and LF identically with CR guard", async () => {
    const { lexJiku } = await import("../src/core/lexer");
    const lf = '[spec LEX-1] "改行"\nversion = 1\n';
    const crlf = `\ufeff${lf.replaceAll("\n", "\r\n")}`;
    const cr = lf.replaceAll("\n", "\r");

    expect(lexJiku(crlf)).toEqual(lexJiku(lf));
    expect(lexJiku(cr)).toEqual(lexJiku(lf));

    const lexerSrc = readFileSync(resolve(root, "src/core/lexer.ts"), "utf8");
    expect(lexerSrc).toContain('if (!withoutBom.includes("\\r")) return withoutBom;');
  });

  test("importMarkdownToSpec skips top-level heading links and rewrites body links/anchors/images across sections in one pass", async () => {
    const { importMarkdownToSpec } = await import("../src/specs/importers/markdown");
    const md = [
      "# タイトル [見出しリンク](./ignored.md)",
      "",
      "冒頭から [次章](#詳細) と [外部仕様](./other.md) と [参照リンク][ref1] を参照。",
      "",
      "## 詳細",
      "",
      "### サブ見出し",
      "",
      "サブ見出しへの [アンカー](#サブ見出し) と ![画面](imgs/screen.png)。",
      "",
      "## 補足 [H2リンク](./ignored2.md)",
      "",
      "重複する [詳細へ](#詳細) と [サブ見出しへ](#サブ見出し)。",
      "",
      "[ref1]: ./other.md",
      "",
    ].join("\n");

    const imported = importMarkdownToSpec(md, {
      specKey: "MD-IMP",
      linkMap: { "other.md": "OTHER" },
    });

    expect(imported.document.title).toBe("タイトル 見出しリンク");
    expect(imported.document.blocks).toHaveLength(3);
    const [intro, detail, extra] = imported.document.blocks as BlockOf<"markdown">[];
    expect(intro?.body).toContain("spec://MD-IMP#sec-1");
    expect(intro?.body).toContain("spec://OTHER");
    expect(detail?.body).toContain("spec://MD-IMP#sec-1");
    expect(detail?.body).toContain("asset:screen.png");
    expect(extra?.body).toContain("spec://MD-IMP#sec-1");
    expect(extra?.body).not.toContain("[ref1]:");
    // Links inside # and ## headings must not produce unresolved-link warnings
    expect(imported.warnings.some((w) => w.includes("ignored.md"))).toBe(false);
    expect(imported.warnings.some((w) => w.includes("ignored2.md"))).toBe(false);

    const mdImporterSrc = readFileSync(
      resolve(root, "src/specs/importers/markdown.ts"),
      "utf8",
    );
    expect(mdImporterSrc).not.toContain("headingRanges.some(");
  });

  test("hasOutsideConflictEdits and availableMergeActions preserve independent-block locking on broken split_view/screen_layout repairs", async () => {
    const { availableMergeActions, hasOutsideConflictEdits } = await import(
      "../src/specs/merge/document-merge"
    );
    const mdSafe: BlockOf<"markdown"> = {
      id: "safe",
      type: "markdown",
      title: "安全",
      body: "そのまま",
    };
    const brokenSplit: BlockOf<"split_view"> = {
      id: "pair",
      type: "split_view",
      title: "壊れた分割",
      left: "safe",
      right: "deleted_block",
    };
    const brokenResult: SpecDocument = {
      version: 1,
      spec_key: "REP-1",
      title: "修復対象",
      blocks: [mdSafe, brokenSplit],
    };
    const repairedDoc: SpecDocument = {
      version: 1,
      spec_key: "REP-1",
      title: "修復対象",
      blocks: [mdSafe],
    };
    const tamperedDoc: SpecDocument = {
      version: 1,
      spec_key: "REP-1",
      title: "修復対象",
      blocks: [{ ...mdSafe, body: "無断編集" }],
    };

    // Removing the broken split_view is allowed while keeping sibling valid markdown block locked
    expect(
      hasOutsideConflictEdits(
        {
          result: brokenResult,
          conflicts: [],
          validation_error: "invalid split_view",
        },
        repairedDoc,
      ),
    ).toBe(false);
    expect(
      hasOutsideConflictEdits(
        {
          result: brokenResult,
          conflicts: [],
          validation_error: "invalid split_view",
        },
        tamperedDoc,
      ),
    ).toBe(true);

    // availableMergeActions handles identical proposal/current references and broken results accurately
    expect(
      availableMergeActions({
        key: "REP-1",
        proposal: repairedDoc,
        current: repairedDoc,
        result: brokenResult,
        conflicts: [],
      }),
    ).toEqual(["keep_proposal", "keep_current"]);

    const cleanActions = availableMergeActions({
      key: "REP-1",
      proposal: repairedDoc,
      current: repairedDoc,
      result: repairedDoc,
      conflicts: [],
    });
    expect(cleanActions).toEqual(["use_result", "keep_proposal", "keep_current"]);
  });

  test("countBlockTextOccurrences and replace_text count occurrences read-only without cloning frozen blocks", async () => {
    const { applySpecPatchWithChanges, countBlockTextOccurrences } = await import(
      "../src/specs/patch"
    );
    const frozenBlock: BlockOf<"markdown"> = Object.freeze({
      id: "needle",
      type: "markdown",
      title: "needle タイトル",
      body: "本文の needle を 1 回だけ含む",
    });

    // Excludes id and block type, counts only editable string fields
    expect(countBlockTextOccurrences(frozenBlock, "needle")).toBe(2);
    expect(countBlockTextOccurrences(frozenBlock, "markdown")).toBe(0);

    const doc: SpecDocument = {
      version: 1,
      spec_key: "PATCH-1",
      title: "パッチ検証",
      blocks: [
        {
          id: "b1",
          type: "markdown",
          title: "タイトル",
          body: "置換前のテキスト",
        },
      ],
    };
    const { document: patched } = applySpecPatchWithChanges(doc, {
      block_ops: [
        { op: "replace_text", block_id: "b1", old: "置換前", new: "置換後" },
      ],
    });
    expect((patched.blocks[0] as BlockOf<"markdown">).body).toBe(
      "置換後のテキスト",
    );

    const patchSrc = readFileSync(resolve(root, "src/specs/patch.ts"), "utf8");
    expect(patchSrc).toContain("visitBlockStrings(block,");
    expect(patchSrc).toContain("const matches = countBlockTextOccurrences(blocks[idx], op.old);");
  });

  test("lintSources targetFiles and anchorSet scope diagnostics while preserving cross-file resolution and duplicate-key order", async () => {
    const { lintSources } = await import("../src/tools/lint");
    const { inspectLintPageDiagnostics } = await import("../src/tools/lint-page");

    const pageA = `[spec PAGE-A] "A"
version = 1

[[markdown #ok]] "正常"
body = "[valid](spec://PAGE-B#sec) [broken](spec://PAGE-B#missing)"
`;
    const pageB = `[spec PAGE-B] "B"
version = 1

[[markdown #sec]] "B本文"
body = "[other-broken](spec://NOWHERE#x)"
`;
    const pageDup = `[spec PAGE-A] "重複A"
version = 1

[[markdown #dup]] "重複"
body = "dup"
`;

    const inspectedB = inspectLintPageDiagnostics(pageB);
    expect(inspectedB.ok).toBe(true);
    if (inspectedB.ok) {
      expect(inspectedB.anchorSet?.has("sec")).toBe(true);
    }

    // Only diagnostics for A.jiku are returned, even though B.jiku has a broken ref and DUP.jiku has a duplicate key
    const onlyA = lintSources(
      [
        { file: "A.jiku", source: pageA },
        { file: "B.jiku", source: pageB },
        { file: "DUP.jiku", source: pageDup },
      ],
      { targetFiles: new Set(["A.jiku"]) },
    );
    expect(onlyA.diagnostics).toHaveLength(1);
    expect(onlyA.diagnostics[0]).toMatchObject({
      file: "A.jiku",
      code: "JIKU_REF_NOT_FOUND",
    });

    // When DUP.jiku is targeted, PAGE-A from A.jiku is still indexed so DUP.jiku gets JIKU_DUPLICATE_SPEC_KEY
    const onlyDup = lintSources(
      [
        { file: "A.jiku", source: pageA },
        { file: "B.jiku", source: pageB },
        { file: "DUP.jiku", source: pageDup },
      ],
      { targetFiles: new Set(["DUP.jiku"]) },
    );
    expect(onlyDup.diagnostics.map((d) => [d.file, d.code])).toEqual([
      ["DUP.jiku", "JIKU_DUPLICATE_SPEC_KEY"],
    ]);

    const lintSrc = readFileSync(resolve(root, "src/tools/lint.ts"), "utf8");
    expect(lintSrc).toContain("!target.anchorSet.has(ref.anchor)");
  });

  test("JikuLanguageServer caches saved neighbour parses across >512 open edits and coalesces didSave across multiple open files", async () => {
    const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const { JikuLanguageServer } = await import("../src/tools/lsp");
    const typeOfPage = (key: string, blockId: string, body: string) =>
      `[spec ${key}] "頁"\nversion = 1\n\n[[markdown #${blockId}]] "本文"\nbody = "${body}"\n`;

    const dir = await mkdtemp(join(tmpdir(), "jiku-wave3-lsp-"));
    try {
      const fileA = join(dir, "A.jiku");
      const fileB = join(dir, "B.jiku");
      const fileC = join(dir, "C.jiku");
      await writeFile(fileB, typeOfPage("B", "sec", "B側"));
      await writeFile(fileC, typeOfPage("C", "sec", "[欠](spec://B#gone)"));
      const uriA = pathToFileURL(fileA).href;
      const uriC = pathToFileURL(fileC).href;
      const sent: Array<{ method?: string; params?: any }> = [];
      const lsp = new JikuLanguageServer((m) => sent.push(m), { debounceMs: 0 });
      const latestFor = (uri: string) =>
        sent
          .filter((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri)
          .at(-1)?.params.diagnostics;

      lsp.handle({
        jsonrpc: "2.0",
        method: "textDocument/didOpen",
        params: {
          textDocument: {
            uri: uriA,
            text: typeOfPage("A", "a1", "[有](spec://B#sec) [欠](spec://B#gone)"),
          },
        },
      });
      lsp.handle({
        jsonrpc: "2.0",
        method: "textDocument/didOpen",
        params: {
          textDocument: {
            uri: uriC,
            text: typeOfPage("C", "sec", "[欠](spec://B#gone)"),
          },
        },
      });
      expect(latestFor(uriA)).toHaveLength(1);
      expect(latestFor(uriC)).toHaveLength(1);

      // 600 rapid edits in uriA must keep only 1 entry in openInspected and never break neighbour cache
      for (let i = 0; i < 600; i += 1) {
        lsp.handle({
          jsonrpc: "2.0",
          method: "textDocument/didChange",
          params: {
            textDocument: { uri: uriA },
            contentChanges: [
              { text: typeOfPage("A", "a1", `edit-${i} [有](spec://B#sec) [欠](spec://B#gone)`) },
            ],
          },
        });
      }
      expect(latestFor(uriA)).toHaveLength(1);

      // Saving B.jiku with #gone updates BOTH open files A.jiku and C.jiku
      await writeFile(fileB, typeOfPage("B", "gone", "更新後"));
      lsp.handle({
        jsonrpc: "2.0",
        method: "textDocument/didSave",
        params: { textDocument: { uri: pathToFileURL(fileB).href } },
      });
      // A still misses #sec (now renamed to #gone), C now resolves #gone cleanly
      expect(latestFor(uriA).map((d: any) => d.message)).toEqual([
        "入力内に参照先が見つかりません（spec://B#sec）。",
      ]);
      expect(latestFor(uriC)).toEqual([]);

      const lspSrc = readFileSync(resolve(root, "src/tools/lsp.ts"), "utf8");
      expect(lspSrc).toContain("targetFiles: new Set([self])");
      expect(lspSrc).toContain("this.preloadDirectory(dir)");
      expect(lspSrc).not.toContain("results.size >= 512");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
