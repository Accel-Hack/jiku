import { describe, expect, test } from "bun:test";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import {
  arrangeFlatScreenFlow,
  buildMultiAreaScreenFlowLayouts,
} from "../../src/renderer/screen-flow-layout";
import {
  buildScreenFlowAreaEdgeInspectors,
  buildScreenFlowClientRecords,
  buildScreenFlowInspectorPayload,
  extractHtmlMockActions,
  resolveDefaultScreenFlowView,
  resolveJourneySteps,
  resolveScreenFlowAreas,
  UNGROUPED_AREA_ID,
} from "../../src/renderer/screen-flow-model";

const flowBlock: BlockOf<"screen_flow"> = {
  id: "checkout",
  title: "注文画面遷移",
  type: "screen_flow",
  display: { view: "interactive" },
  initial: "cart",
  screens: [
    {
      id: "cart",
      title: "カート確認",
      path: "/cart",
      kind: "page",
      summary: "商品と金額を確認する",
      roles: ["購入者"],
      progress: "done",
      ref: "spec://CART-01#fields",
      mock_actions: [{ title: "決済へ進む", goto: "confirm", tone: "primary" }],
    },
    {
      id: "confirm",
      title: "決済確認モーダル",
      kind: "modal",
      progress: "in_progress",
    },
    {
      id: "done",
      title: "注文完了",
      path: "/done",
      progress: "done",
    },
  ],
  transitions: [
    {
      from: "cart",
      to: "confirm",
      condition: "購入ボタンを押す",
      action: "決済へ進む",
    },
    { from: "confirm", to: "done", condition: "決済成功", tone: "normal" },
    { from: "confirm", to: "cart", condition: "カードエラー", tone: "error" },
  ],
  journeys: [
    {
      id: "happy",
      title: "正常購入フロー",
      steps: ["cart", "confirm", "done"],
    },
  ],
};

describe("screen-flow-model", () => {
  test("builds inspector payload with roles, progress, declarative mock_actions, and spec ref", () => {
    const payload = buildScreenFlowInspectorPayload(
      flowBlock,
      (href) => href,
      (id) => `#screen:checkout:${id}`,
    );
    const cart = payload.nodes.cart;
    expect(cart?.title).toBe("カート確認");
    expect(cart?.subtitle).toBe("/cart");
    expect(cart?.badge).toBe("ページ · 実装済");
    expect(cart?.summary).toBe("商品と金額を確認する");
    expect(
      cart?.links?.some(
        (l) => l.actionType === "screen" && l.nodeKey === "confirm",
      ),
    ).toBe(true);
    expect(
      cart?.links?.some(
        (l) => l.actionType === "spec" && l.specRef === "spec://CART-01#fields",
      ),
    ).toBe(true);
    expect(payload.edges["2"]?.badge).toBe("エラー・異常系");
  });

  test("resolves journey steps and connecting transition indices", () => {
    const steps = resolveJourneySteps(flowBlock, "happy");
    expect(steps).toEqual([
      {
        screenId: "cart",
        screenTitle: "カート確認",
        edgeIndex: null,
        condition: undefined,
      },
      {
        screenId: "confirm",
        screenTitle: "決済確認モーダル",
        edgeIndex: 0,
        condition: "購入ボタンを押す",
      },
      {
        screenId: "done",
        screenTitle: "注文完了",
        edgeIndex: 1,
        condition: "決済成功",
      },
    ]);
    expect(resolveJourneySteps(flowBlock, "missing")).toEqual([]);
  });

  test("extractHtmlMockActions extracts safe data-goto and data-spec-ref while ignoring unsafe values", () => {
    const actions = extractHtmlMockActions(`
      <button data-goto="confirm">決済へ <b>進む</b></button>
      <a data-spec-ref="spec://PAY-01#err-card">エラー仕様を見る</a>
      <button data-goto="bad id with spaces">無視</button>
      <a data-spec-ref="javascript:alert(1)">XSS無視</a>
    `);
    expect(actions).toEqual([
      { label: "決済へ 進む", goto: "confirm" },
      { label: "エラー仕様を見る", specRef: "spec://PAY-01#err-card" },
    ]);
  });

  test("resolves groups, cross-group edges, hub counts, external to_ref links, and auto default view", () => {
    const multiAreaBlock: BlockOf<"screen_flow"> = {
      id: "app",
      title: "領域分割フロー",
      type: "screen_flow",
      groups: [
        { id: "auth", title: "認証", description: "ログイン関連" },
        { id: "order", title: "注文" },
      ],
      screens: [
        {
          id: "login",
          title: "ログイン",
          group: "auth",
          scope: "shared",
          progress: "done",
        },
        { id: "cart", title: "カート", group: "order", progress: "done" },
        { id: "loose", title: "未分類画面" },
      ],
      transitions: [
        {
          from: "login",
          to: "cart",
          condition: "認証成功",
          action: "ログイン",
        },
        {
          from: "cart",
          to_ref: "spec://PAY-01#checkout",
          to_title: "決済仕様",
          condition: "外部決済へ",
        },
      ],
    };

    const model = resolveScreenFlowAreas(multiAreaBlock);
    expect(model.areas.map((a) => a.id)).toEqual([
      "auth",
      "order",
      UNGROUPED_AREA_ID,
    ]);
    expect(model.areas[0]?.hubCount).toBe(1);
    expect(model.areas[1]?.externalRefCount).toBe(1);
    expect(model.areaEdges).toHaveLength(1);
    expect(model.areaEdges[0]?.hubCount).toBe(1);

    const edgeInspectors = buildScreenFlowAreaEdgeInspectors(
      multiAreaBlock,
      model,
      (id) => `#screen:app:${id}`,
    );
    expect(edgeInspectors["auth->order"]?.title).toBe("認証 → 注文");

    const inspector = buildScreenFlowInspectorPayload(
      multiAreaBlock,
      (href) => href,
      (id) => `#screen:app:${id}`,
    );
    expect(inspector.nodes.login?.badge).toContain("共通ハブ");
    expect(
      inspector.nodes.cart?.links?.some(
        (l) =>
          l.actionType === "spec" && l.specRef === "spec://PAY-01#checkout",
      ),
    ).toBe(true);

    const records = buildScreenFlowClientRecords(
      multiAreaBlock,
      model,
      (href) => href,
      (id) => `#screen:app:${id}`,
    );
    expect(records.transitions[1]?.isExternal).toBe(true);
    expect(records.transitions[1]?.toLabel).toBe("決済仕様");

    // Small block (< 16 screens) defaults to interactive even with groups
    expect(resolveDefaultScreenFlowView(multiAreaBlock, 3)).toBe("interactive");
    // Explicit overview without groups safely falls back to interactive
    expect(
      resolveDefaultScreenFlowView(
        { ...flowBlock, display: { view: "overview" } },
        0,
      ),
    ).toBe("interactive");
    // Explicit focus is respected
    expect(
      resolveDefaultScreenFlowView(
        { ...flowBlock, display: { view: "focus" } },
        0,
      ),
    ).toBe("focus");
  });

  test("parallel transitions stay inside flat and group maps and meet their screen cards", () => {
    const block: BlockOf<"screen_flow"> = {
      id: "parallel",
      type: "screen_flow",
      title: "並行する遷移",
      groups: [{ id: "area", title: "領域" }],
      screens: [
        { id: "start", title: "開始", group: "area" },
        { id: "end", title: "完了", group: "area" },
      ],
      transitions: Array.from({ length: 16 }, (_, index) => ({
        from: "start",
        to: "end",
        condition: `条件${index}`,
      })),
    };
    const flat = arrangeFlatScreenFlow(block, (href) => href);
    const area = buildMultiAreaScreenFlowLayouts(
      block,
      resolveScreenFlowAreas(block),
      (href) => href,
    ).byArea.area!;
    for (const map of [flat, area]) {
      const nodes = Object.values(map.nodes);
      for (const edge of map.edges) {
        for (const point of edge.points) {
          expect(point.y).toBeGreaterThan(0);
          expect(point.y).toBeLessThan(map.height);
        }
        for (const [id, point] of [
          [edge.from, edge.points[0]!],
          [edge.to, edge.points.at(-1)!],
        ] as const) {
          const node = nodes.find((n) => n.id === id)!;
          const dx = Math.abs(point.x - node.x) - node.width / 2;
          const dy = Math.abs(point.y - node.y) - node.height / 2;
          expect(Math.max(dx, dy)).toBeCloseTo(0, 1);
        }
      }
    }
  });

  test("computes L1 overview, L2 group subgraphs with portals, and clustered 200-screen layout cleanly", async () => {
    const jiku = await Bun.file(
      new URL("../../examples/screen-flow-large.jiku", import.meta.url),
    ).text();
    const doc = parseSpecJiku(jiku);
    const block = doc.blocks.find((b) => b.type === "screen_flow");
    expect(block?.type).toBe("screen_flow");
    if (!block || block.type !== "screen_flow") return;

    const areaModel = resolveScreenFlowAreas(block);
    expect(areaModel.areas).toHaveLength(10);
    expect(resolveDefaultScreenFlowView(block, areaModel.areas.length)).toBe(
      "overview",
    );

    const layouts = buildMultiAreaScreenFlowLayouts(
      block,
      areaModel,
      (href) => href,
    );
    expect(Object.keys(layouts.overview.nodes)).toHaveLength(10);
    expect(layouts.overview.edges.length).toBeGreaterThan(15);
    for (const edge of layouts.overview.edges) {
      for (const point of edge.points) {
        expect(point.x).toBeGreaterThan(0);
        expect(point.x).toBeLessThan(layouts.overview.width);
        expect(point.y).toBeGreaterThan(0);
        expect(point.y).toBeLessThan(layouts.overview.height);
      }
    }
    expect(Object.keys(layouts.byArea)).toHaveLength(10);
    expect(layouts.byArea.order?.nodes).toHaveLength(24);
    expect(layouts.byArea.order?.portals.length).toBeGreaterThan(2);
    expect(
      layouts.byArea.billing?.portals.some((p) => p.kind === "external"),
    ).toBe(true);
    expect(layouts.clusteredFull.clusters).toHaveLength(10);
    expect(layouts.clusteredFull.nodes).toHaveLength(200);
    expect(layouts.clusteredFull.portals.length).toBeGreaterThanOrEqual(2);
    expect(layouts.clusteredFull.crossEdges.length).toBeGreaterThan(20);
    const fullNodesById = new Map(
      layouts.clusteredFull.nodes.map((n) => [n.id, n]),
    );
    for (const ce of layouts.clusteredFull.crossEdges) {
      const src = fullNodesById.get(ce.from);
      expect(src).toBeDefined();
      if (src) {
        // Clipped to node boundary rather than node center
        expect(Math.abs(ce.x1 - src.x) > 1 || Math.abs(ce.y1 - src.y) > 1).toBe(
          true,
        );
      }
    }
    expect(
      layouts.clusteredFull.nodes.every(
        (n) => Number.isFinite(n.x) && Number.isFinite(n.y),
      ),
    ).toBe(true);

    // Overview badges never overlap area cards or each other
    const ovNodes = Object.values(layouts.overview.nodes);
    const ovEdges = layouts.overview.edges;
    for (let i = 0; i < ovEdges.length; i++) {
      const e = ovEdges[i]!;
      for (const n of ovNodes) {
        const hitCard =
          e.labelX + 22 > n.x - n.width / 2 &&
          e.labelX - 22 < n.x + n.width / 2 &&
          e.labelY + 12 > n.y - n.height / 2 &&
          e.labelY - 12 < n.y + n.height / 2;
        expect(hitCard).toBe(false);
      }
      for (let j = i + 1; j < ovEdges.length; j++) {
        const other = ovEdges[j]!;
        const hitSibling =
          Math.abs(e.labelX - other.labelX) < 42 &&
          Math.abs(e.labelY - other.labelY) < 22;
        expect(hitSibling).toBe(false);
      }
    }

    const client = buildScreenFlowClientRecords(
      block,
      areaModel,
      (href) => href,
      (id) => `#screen:${id}`,
    );
    expect(
      client.transitions.some(
        (t) =>
          t.from === "home_dashboard" &&
          t.trigger === "timer" &&
          t.triggerLabel === "タイマー・失効",
      ),
    ).toBe(true);
    expect(
      client.transitions.some(
        (t) => t.from === "auth_login" && t.hotspot?.x === 82,
      ),
    ).toBe(true);
  });

  test("handles code:// and https:// refs, ungrouped fallback, and single-group overview fallback safely", () => {
    const groupedBlock: BlockOf<"screen_flow"> = {
      id: "edge-cases",
      title: "グループと外部参照",
      type: "screen_flow",
      groups: [
        { id: "alpha", title: "Alpha" },
        { id: "beta", title: "Beta" },
        { id: "gamma", title: "Gamma" },
      ],
      screens: [
        {
          id: "s1",
          title: "画面1",
          group: "alpha",
          ref: "code://src/pages/s1.tsx#L10-L25",
        },
        {
          id: "s2",
          title: "画面2",
          group: "beta",
          ref: "https://example.test/spec/s2",
        },
        {
          id: "s3",
          title: "画面3",
          group: "gamma",
        },
        {
          id: "s4",
          title: "未分類画面",
        },
      ],
      transitions: [
        { from: "s1", to: "s2", condition: "次へ" },
        { from: "s2", to: "s3", condition: "別領域へ" },
        { from: "s3", to: "s4", condition: "未分類へ" },
        {
          from: "s1",
          to_ref: "code://src/checkout.ts#L42",
          condition: "実装コード参照",
        },
        {
          from: "s2",
          to_ref: "https://example.test/external",
          to_title: "外部ドキュメント",
          condition: "外部サイトへ",
        },
      ],
    };

    const model = resolveScreenFlowAreas(groupedBlock);
    expect(model.areas).toHaveLength(4);
    expect(
      model.areas.find((a) => a.id === UNGROUPED_AREA_ID)?.screenIds,
    ).toEqual(["s4"]);
    expect(model.areaEdges).toHaveLength(3);

    const records = buildScreenFlowClientRecords(
      groupedBlock,
      model,
      (href) => href,
      (id) => `#screen:edge-cases:${id}`,
    );
    expect(records.screens.s1?.refHref).toBeUndefined();
    expect(records.screens.s1?.refLabel).toBe("src/pages/s1.tsx#L10-L25");
    expect(records.screens.s2?.refHref).toBe("https://example.test/spec/s2");
    expect(records.transitions[3]?.toHref).toBeUndefined();
    expect(records.transitions[3]?.toLabel).toBe("src/checkout.ts#L42");
    expect(records.transitions[4]?.toHref).toBe(
      "https://example.test/external",
    );
    expect(records.transitions[4]?.toLabel).toBe("外部ドキュメント");

    const inspector = buildScreenFlowInspectorPayload(
      groupedBlock,
      (href) => href,
      (id) => `#screen:edge-cases:${id}`,
    );
    expect(
      inspector.nodes.s1?.fields?.some(
        (f) => f.label === "実装参照" && f.value === "src/pages/s1.tsx#L10-L25",
      ),
    ).toBe(true);
    expect(
      inspector.nodes.s2?.links?.some(
        (l) =>
          l.actionType === "external" &&
          l.href === "https://example.test/external",
      ),
    ).toBe(true);

    // Single-group block falls back from overview to interactive
    expect(
      resolveDefaultScreenFlowView(
        { ...groupedBlock, display: { view: "overview" } },
        1,
      ),
    ).toBe("interactive");
  });
});
