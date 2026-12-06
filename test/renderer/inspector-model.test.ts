import { describe, expect, test } from "bun:test";
import type { BlockOf, SpecDocument } from "@jiku-lang/jiku/document";
import {
  buildDeploymentEnvPayload,
  buildDiagramInspectorPayload,
  buildDocumentPeekIndex,
  buildStateGraphInspectorPayload,
  serializeJsonForScript,
} from "../../src/renderer/inspector-model";

const identityLink = (href: string) =>
  href.startsWith("spec://") ? `/specs/${href.slice("spec://".length)}` : href;

describe("inspector-model", () => {
  test("serializeJsonForScript escapes HTML/script closing tags and line separators", () => {
    const raw = serializeJsonForScript({
      text: "</script><img src=x onerror=1>\u2028\u2029",
    });
    expect(raw).not.toContain("</script>");
    expect(raw).toContain("\\u003c/script\\u003e");
    expect(raw).toContain("\\u2028");
    expect(raw).toContain("\\u2029");
    expect(JSON.parse(raw)).toEqual({
      text: "</script><img src=x onerror=1>\u2028\u2029",
    });
  });

  test("builds free diagram inspector payload from nodes and edges metadata", () => {
    const block: BlockOf<"diagram"> = {
      id: "checkout-flow",
      title: "決済フロー",
      type: "diagram",
      source: "flowchart LR\n  A[カート] --> B[決済API]",
      nodes: {
        A: {
          summary: "カートの金額確認",
          details: "在庫確保を 15 分間保持する",
          ref: "spec://CART#summary",
          badge: "同期",
          status: "current",
        },
      },
      edges: {
        "A->B": {
          summary: "決済リクエスト送信",
          ref: "spec://PAY-API#charge",
        },
      },
    };
    const payload = buildDiagramInspectorPayload(block, identityLink);
    expect(payload.nodes.A?.summary).toBe("カートの金額確認");
    expect(payload.nodes.A?.details).toBe("在庫確保を 15 分間保持する");
    expect(payload.nodes.A?.badge).toBe("同期");
    expect(payload.nodes.A?.links?.[0]?.specRef).toBe("spec://CART#summary");
    expect(payload.edges["A->B"]?.links?.[0]?.href).toBe(
      "/specs/PAY-API#charge",
    );
  });

  test("builds data_model inspector payload with columns, PK/FK, indexes, and ON DELETE edges", () => {
    const block: BlockOf<"data_model"> = {
      id: "db",
      title: "データモデル",
      type: "data_model",
      mode: "physical",
      tables: [
        {
          name: "users",
          description: "利用者マスタ",
          primary_key: ["id"],
          columns: [
            { name: "id", type: "uuid", nullable: false, description: "ID" },
          ],
        },
        {
          name: "orders",
          primary_key: ["id"],
          columns: [
            {
              name: "id",
              type: "uuid",
              nullable: false,
              description: "注文ID",
            },
            {
              name: "user_id",
              type: "uuid",
              nullable: false,
              description: "利用者ID",
            },
          ],
          foreign_keys: [
            {
              columns: ["user_id"],
              table: "users",
              references: ["id"],
              on_delete: "CASCADE",
            },
          ],
          indexes: [
            { name: "idx_orders_user", columns: ["user_id"], unique: false },
          ],
        },
      ],
    };
    const payload = buildDiagramInspectorPayload(block, identityLink);
    expect(payload.nodes.users?.summary).toBe("利用者マスタ");
    expect(
      payload.nodes.users?.fields?.some(
        (f) => f.label === "被参照元" && f.value.includes("ON DELETE CASCADE"),
      ),
    ).toBe(true);
    expect(payload.nodes.orders?.tables?.length).toBe(2);
    expect(payload.edges["0"]?.badge).toBe("ON DELETE CASCADE");
    expect(payload.edges["0"]?.links?.map((l) => l.nodeKey)).toEqual([
      "users",
      "orders",
    ]);
  });

  test("builds payloads for architecture, data_model[logical], swimlane, job_flow, deployment env, and state graph", () => {
    const sys = buildDiagramInspectorPayload(
      {
        id: "sys",
        title: "構成",
        type: "architecture",
        mode: "logical",
        nodes: [
          {
            id: "web",
            title: "Web",
            zone: "内部",
            responsibility: "UI表示",
            ref: "spec://WEB",
          },
          { id: "api", title: "API", zone: "内部", status: "planned" },
        ],
        connections: [
          {
            from: "web",
            to: "api",
            title: "注文送信",
            order: 1,
            ref: "spec://API#post",
          },
        ],
      },
      identityLink,
    );
    expect(sys.nodes.web?.links?.[0]?.specRef).toBe("spec://WEB");
    expect(sys.edges["0"]?.badge).toBe("順序 1");

    const er = buildDiagramInspectorPayload(
      {
        id: "ler",
        title: "論理ER",
        type: "data_model",
        mode: "logical",
        entities: [
          {
            id: "customer",
            title: "顧客",
            attributes: ["氏名"],
            ref: "spec://DB#db.users",
          },
          { id: "order", title: "注文" },
        ],
        relations: [
          {
            from: "customer",
            to: "order",
            from_count: "1",
            to_count: "0..*",
            title: "発注する",
          },
        ],
      },
      identityLink,
    );
    expect(er.nodes.customer?.links?.[0]?.specRef).toBe("spec://DB#db.users");
    expect(er.edges["0"]?.badge).toBe("1 : 0..*");

    const swim = buildDiagramInspectorPayload(
      {
        id: "swim",
        title: "業務フロー",
        type: "swimlane",
        steps: [
          { id: "s1", actor: "営業", title: "申請" },
          { id: "s2", actor: "経理", title: "承認" },
        ],
        handoffs: [{ from: "s1", to: "s2", deliverable: "申請書" }],
      },
      identityLink,
    );
    expect(swim.nodes.s1?.badge).toBe("営業");
    expect(swim.edges["0"]?.summary).toContain("申請書");

    const job = buildDiagramInspectorPayload(
      {
        id: "jobs",
        title: "夜間バッチ",
        type: "job_flow",
        jobs: [
          { id: "j1", title: "抽出" },
          { id: "j2", title: "集計", ref: "spec://BATCH#j2" },
        ],
        triggers: [
          {
            target: "j2",
            match: "all",
            after: [{ job: "j1", exit: "success" }],
          },
        ],
      },
      identityLink,
    );
    expect(job.nodes.j2?.badge).toBe("合流: ALL");
    expect(job.nodes.gate_0?.kind).toBe("合流ゲート");

    const dep = buildDeploymentEnvPayload(
      "dep",
      "配置",
      {
        title: "本番",
        nodes: [{ id: "app", title: "App", instances: 2 }],
        connections: [],
      },
      identityLink,
    );
    expect(dep.nodes.app?.badge).toBe("×2");

    const st = buildStateGraphInspectorPayload(
      "st",
      "注文状態",
      {
        initial: "下書き",
        terminal: ["完了"],
        states: [{ name: "下書き", description: "作成直後" }],
        transitions: [
          { from: "下書き", event: "確定", to: "完了", guard: "在庫あり" },
        ],
      },
      identityLink,
    );
    expect(st.nodes.S0?.title).toBe("下書き");
    expect(st.nodes.S0?.badge).toBe("開始状態");
    expect(st.edges["0"]?.summary).toBe("確定 [在庫あり]");
  });

  test("builds document peek index covering document, blocks, columns, fields, requirements, and screens", () => {
    const doc: SpecDocument = {
      version: 1,
      spec_key: "ORDER-SPEC",
      title: "注文仕様書",
      description: "注文処理の設計",
      blocks: [
        {
          id: "err-stock",
          title: "在庫不足エラー",
          type: "error_definition",
          cause: "在庫数が 0",
          message: "在庫が不足しています",
          retry: "after_correction",
        },
        {
          id: "dm",
          title: "DB設計",
          type: "data_model",
          mode: "physical",
          tables: [
            {
              name: "orders",
              primary_key: ["id"],
              columns: [
                {
                  name: "id",
                  type: "uuid",
                  nullable: false,
                  description: "注文識別子",
                },
              ],
            },
          ],
        },
        {
          id: "flow",
          title: "画面遷移",
          type: "screen_flow",
          screens: [
            {
              id: "list",
              title: "注文一覧",
              path: "/orders",
              roles: ["管理者"],
            },
          ],
          transitions: [],
        },
      ],
    };

    const index = buildDocumentPeekIndex(doc, identityLink);
    expect(index["spec://ORDER-SPEC"]?.title).toBe("注文仕様書");
    expect(index["spec://ORDER-SPEC#err-stock"]?.title).toBe("在庫不足エラー");
    expect(index["#err-stock"]?.summary).toContain("在庫が不足しています");
    expect(index["spec://ORDER-SPEC#dm.orders"]?.kind).toBe(
      "テーブル (data_model)",
    );
    expect(index["spec://ORDER-SPEC#dm.orders.id"]?.kind).toBe("カラム");
    expect(index["spec://ORDER-SPEC#flow.list"]?.subtitle).toBe("/orders");
  });
});
