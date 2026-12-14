import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { DocumentSections } from "@jiku-lang/jiku/renderer";
import { renderToStaticMarkup } from "react-dom/server";

const documentCss = readFileSync(
  resolve(import.meta.dir, "../../src/renderer/document.css"),
  "utf8",
);

function renderDoc(doc: SpecDocument): string {
  return renderToStaticMarkup(
    <DocumentSections
      spec={doc}
      resources={{
        imageSource: (asset) => asset,
        linkTarget: (href) => href,
      }}
    />,
  );
}

describe("print static expansions and print CSS", () => {
  test("screen_flow emits print-only journey storyboard and compact flow flag at <= 12 screens", () => {
    const smallDoc: SpecDocument = {
      version: 1,
      spec_key: "sf-small",
      type: "spec",
      title: "画面遷移テスト",
      blocks: [
        {
          id: "sf",
          type: "screen_flow",
          title: "購入導線",
          initial: "top",
          screens: [
            { id: "top", title: "トップ", path: "/", group: "public" },
            { id: "cart", title: "カート", path: "/cart", group: "checkout" },
            { id: "done", title: "完了", path: "/done", group: "checkout" },
          ],
          transitions: [
            { from: "top", to: "cart", condition: "購入へ", action: "カートに追加" },
            { from: "cart", to: "done", condition: "決済確定", tone: "normal" },
          ],
          journeys: [
            {
              id: "happy-path",
              title: "通常購入フロー",
              description: "トップから決済完了まで",
              steps: ["top", "cart", "done"],
            },
          ],
        },
      ],
    };

    const html = renderDoc(smallDoc);
    expect(html).toContain('data-print-compact-flow="true"');
    expect(html).toContain('data-print-expansion="screen-flow-journeys"');
    expect(html).toContain('data-print-journey-id="happy-path"');
    expect(html).toContain("通常購入フロー");
    expect(html).toContain("トップから決済完了まで");
    expect(html).toContain("カートに追加");
    expect(html).toContain("/cart");

    // 13 screens exceeds compact threshold (12)
    const largeScreens = Array.from({ length: 13 }, (_, i) => ({
      id: `s${i + 1}`,
      title: `画面${i + 1}`,
      group: i < 6 ? "g1" : "g2",
    }));
    const largeDoc: SpecDocument = {
      version: 1,
      spec_key: "sf-large",
      type: "spec",
      title: "大規模画面遷移",
      blocks: [
        {
          id: "sf-lg",
          type: "screen_flow",
          title: "大規模導線",
          initial: "s1",
          screens: largeScreens,
          transitions: [{ from: "s1", to: "s2", condition: "次へ" }],
        },
      ],
    };
    const largeHtml = renderDoc(largeDoc);
    expect(largeHtml).toContain('data-print-compact-flow="false"');
    expect(largeHtml).not.toContain('data-print-expansion="screen-flow-journeys"');
  });

  test("architecture logical emits transport badges and print-only ordered sequence expansion", () => {
    const allOrderedDoc: SpecDocument = {
      version: 1,
      spec_key: "arch-ordered",
      type: "spec",
      title: "構成図順序テスト",
      blocks: [
        {
          id: "arch",
          type: "architecture",
          mode: "logical",
          title: "非同期キュー構成",
          nodes: [
            { id: "api", title: "API Server", responsibility: "受付" },
            { id: "q", title: "Job Queue", responsibility: "バッファ" },
            { id: "w", title: "Worker", responsibility: "処理" },
          ],
          connections: [
            {
              from: "q",
              to: "w",
              order: 2,
              transport: "async",
              title: "非同期ジョブ配信",
              ref: "ref://worker-spec#process",
            },
            {
              from: "api",
              to: "q",
              order: 1,
              transport: "sync",
              title: "ジョブ投入",
            },
            {
              from: "api",
              to: "q",
              order: 3,
              transport: "dlq",
              title: "失敗時リトライ投入",
            },
          ],
        },
      ],
    };
    const html = renderDoc(allOrderedDoc);
    expect(html).toContain('data-all-connections-ordered="true"');
    expect(html).toContain('data-arch-connections-table="true"');
    expect(html).toContain('data-print-expansion="architecture-sequence"');
    expect(html).toContain('class="delivery-badge" data-delivery="async"');
    expect(html).toContain('class="delivery-badge" data-delivery="dlq"');
    const expSlice = html.slice(
      html.indexOf('data-print-expansion="architecture-sequence"'),
    );
    expect(expSlice.indexOf("ジョブ投入")).toBeLessThan(
      expSlice.indexOf("非同期ジョブ配信"),
    );
    expect(expSlice.indexOf("非同期ジョブ配信")).toBeLessThan(
      expSlice.indexOf("失敗時リトライ投入"),
    );
    // Preserves 関連仕様 (ref) links so hiding the raw connections table in print loses no data
    expect(expSlice).toContain("<th>関連仕様</th>");
    expect(expSlice).toContain('data-external-ref="ref://worker-spec#process"');
    expect(expSlice).toContain(">worker-spec#process<");

    // Mixed ordered + unordered connections must NOT hide the full connections table in print
    const mixedDoc: SpecDocument = {
      ...allOrderedDoc,
      spec_key: "arch-mixed",
      blocks: [
        {
          ...(allOrderedDoc.blocks[0] as Extract<
            SpecDocument["blocks"][number],
            { type: "architecture"; mode: "logical" }
          >),
          connections: [
            { from: "api", to: "q", order: 1, title: "ジョブ投入" },
            { from: "q", to: "w", title: "監視ヘルスチェック" },
          ],
        },
      ],
    };
    const mixedHtml = renderDoc(mixedDoc);
    expect(mixedHtml).not.toContain('data-all-connections-ordered="true"');
    expect(mixedHtml).toContain('data-print-expansion="architecture-sequence"');
    const mixedExpSlice = mixedHtml.slice(
      mixedHtml.indexOf('data-print-expansion="architecture-sequence"'),
    );
    expect(mixedExpSlice).not.toContain("<th>関連仕様</th>");
  });

  test("data_flow pipeline emits print-only all-stage expansion with transforms and diffs", () => {
    const doc: SpecDocument = {
      version: 1,
      spec_key: "df-print",
      type: "spec",
      title: "データ遷移印刷テスト",
      blocks: [
        {
          id: "df",
          type: "data_flow",
          mode: "pipeline",
          title: "申込データ加工",
          stages: [
            {
              id: "raw",
              title: "受付入力",
              kind: "input",
              format: "JSON",
              pii: true,
              sample: { email: "a@example.com", status: "draft" },
            },
            {
              id: "norm",
              title: "正規化・マスク",
              kind: "transform",
              format: "JSON",
              encrypted: true,
              transforms: ["メールをハッシュ化"],
              sample: { email_hash: "sha256:xxx", status: "ready" },
            },
          ],
          flows: [{ from: "raw", to: "norm", title: "正規化パイプライン" }],
        },
      ],
    };
    const html = renderDoc(doc);
    expect(html).toContain('data-print-expansion="data-flow-stages"');
    expect(html).toContain('data-print-stage-id="raw"');
    expect(html).toContain('data-print-stage-id="norm"');
    expect(html).toContain("メールをハッシュ化");
    expect(html).toContain("email_hash");
    expect(html).toContain("&quot;draft&quot; → &quot;ready&quot;");
  });

  test("document.css keeps delivery-badge and print expansions inside @scope (.spec-document) without host-leaking print overrides", () => {
    const scopeEnd = documentCss.indexOf("\n.doc-present-bar {");
    expect(scopeEnd).toBeGreaterThan(0);
    const scopedCss = documentCss.slice(0, scopeEnd);
    const unscopedTail = documentCss.slice(scopeEnd);

    // Scoped containment: no delivery-badge or jiku-print-* rules leak outside @scope (.spec-document)
    expect(scopedCss).toContain("  .delivery-badge {");
    expect(scopedCss).toContain("  .jiku-print-expansion {\n    display: none;\n  }");
    expect(unscopedTail).not.toContain(".delivery-badge");
    expect(unscopedTail).not.toContain(".jiku-print-");

    // Avoid CJK heading overflow and opinionated forced page breaks in Jiku base print CSS
    expect(documentCss).not.toContain("word-break: keep-all;");
    expect(documentCss).not.toContain(
      'section[data-block-type="architecture"]\n    + section[data-block-type="architecture"]',
    );

    expect(scopedCss).toContain("    .delivery-legend {\n      break-after: avoid;");
    expect(scopedCss).toContain(
      "jiku-data-flow .df-diagram-panel .df-detail-card",
    );
    expect(scopedCss).toContain(
      'jiku-system-structure[data-all-connections-ordered="true"]',
    );
    // Compact multi-area screen flows show viewport without duplicating the overview
    expect(scopedCss).toContain(
      'jiku-screen-flow[data-has-areas="true"][data-print-compact-flow="true"]\n      .flow-viewport:not([hidden])',
    );
    expect(scopedCss).toContain(
      'jiku-screen-flow[data-has-areas="true"][data-print-compact-flow="true"]:has(\n        .flow-viewport:not([hidden])\n      )\n      .flow-overview-view',
    );
  });
});
