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
