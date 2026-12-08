import { describe, expect, test } from "bun:test";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentLensBar } from "../../src/renderer/components/document-lens-bar";
import {
  buildDocumentLensMetadata,
  collectDocumentRoles,
} from "../../src/renderer/document-lenses-model";

describe("document-lenses", () => {
  const sampleDoc: SpecDocument = {
    version: 1,
    spec_key: "ORD-001",
    title: "注文管理仕様",
    blocks: [
      {
        id: "perm",
        type: "permission_matrix",
        title: "権限表",
        roles: [
          { id: "admin", title: "管理者" },
          { id: "member", title: "一般メンバー" },
        ],
        actions: [
          {
            action: "注文承認",
            permissions: { admin: "allow", member: "deny" },
          },
        ],
      },
      {
        id: "flow",
        type: "screen_flow",
        title: "画面遷移",
        screens: [
          {
            id: "list",
            title: "一覧",
            roles: ["管理者", "経理担当"],
            progress: "done",
          },
          {
            id: "detail",
            title: "詳細",
            roles: ["member"],
            progress: "in_progress",
          },
        ],
        transitions: [{ from: "list", to: "detail", condition: "行を選択" }],
      },
      {
        id: "api",
        type: "api_operation",
        title: "注文作成 API",
        method: "POST",
        path: "/v1/orders",
        // authentication omitted -> missing recommended field
        responses: { "201": { description: "作成完了" } },
      },
      {
        id: "qs",
        type: "open_questions",
        title: "未決事項",
        items: [
          { question: "取消期限は何時間？", status: "open" },
          { question: "通貨単位", status: "resolved" },
        ],
      },
      {
        id: "tasks",
        type: "checklist",
        kind: "todo",
        title: "作業メモ",
        items: [
          { title: "DDL 反映", done: true },
          { title: "E2E 追加", done: false },
        ],
      },
    ],
  };

  test("deduplicates roles across permission_matrix and screen_flow with aliases", () => {
    const roles = collectDocumentRoles(sampleDoc);
    expect(roles.map((r) => r.label)).toEqual([
      "管理者",
      "一般メンバー",
      "経理担当",
    ]);
    expect(roles[0]!.aliases).toEqual(["admin", "管理者"]);
    expect(roles[1]!.aliases).toEqual(["member", "一般メンバー"]);
  });

  test("aggregates missing fields, open comments, questions, todos, and screen progress", () => {
    const meta = buildDocumentLensMetadata(sampleDoc, {
      openCommentsByBlock: { api: 2, flow: 1 },
      pageImplStatus: "in_progress",
    });
    expect(meta.pageImplStatus).toBe("in_progress");
    expect(meta.totals.missingFields).toBeGreaterThanOrEqual(1);
    expect(meta.totals.openComments).toBe(3);
    expect(meta.totals.openQuestions).toBe(1);
    expect(meta.totals.todoOpen).toBe(1);
    expect(meta.totals.todoTotal).toBe(2);
    expect(meta.totals.screensWithProgress).toBe(2);
    expect(meta.byBlock.api?.openComments).toBe(2);
    expect(meta.byBlock.api?.missingFieldsCount).toBe(1);
    expect(meta.byBlock.flow?.screenProgress).toEqual({
      todo: 0,
      inProgress: 1,
      done: 1,
    });
  });

  test("omits the progress overlay button when only pageImplStatus is present without screen progress or TODOs", () => {
    const markdownOnly: SpecDocument = {
      version: 1,
      spec_key: "MD-001",
      title: "言語仕様",
      blocks: [
        { id: "a", type: "markdown", title: "概要", body: "本文A" },
        { id: "b", type: "markdown", title: "詳細", body: "本文B" },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(DocumentLensBar, {
        spec: markdownOnly,
        overlayMetrics: { pageImplStatus: "implemented" },
      }),
    );
    expect(html).not.toContain('data-doc-overlay-btn="progress"');
    expect(html).not.toContain("オーバーレイ");
  });

  test("renders the progress overlay button when TODO checklist or screen progress exists", () => {
    const todoDoc: SpecDocument = {
      version: 1,
      spec_key: "TODO-001",
      title: "作業仕様",
      blocks: [
        {
          id: "tasks",
          type: "checklist",
          kind: "todo",
          title: "残件",
          items: [{ title: "検証", done: false }],
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(DocumentLensBar, { spec: todoDoc }),
    );
    expect(html).toContain('data-doc-overlay-btn="progress"');

    const flowHtml = renderToStaticMarkup(
      createElement(DocumentLensBar, { spec: sampleDoc }),
    );
    expect(flowHtml).toContain('data-doc-overlay-btn="progress"');
  });
});
