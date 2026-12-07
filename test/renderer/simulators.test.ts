import { describe, expect, test } from "bun:test";
import decisionSuite from "../../spec/conformance/catalog/decision.json";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  applyStateTransition,
  buildJsonSchemaRows,
  collectConditionChoices,
  detectDecisionTableGaps,
  evaluateDecisionTable,
  evaluateStateMachine,
  generateApiCurl,
  initialStateMachineSnapshot,
} from "../../src/renderer/simulators";

describe("state machine simulator", () => {
  const multiAxisBlock: BlockOf<"state_transitions"> = {
    id: "order-lifecycle",
    title: "注文ライフサイクル",
    type: "state_transitions",
    mode: "multi",
    axes: [
      {
        id: "payment",
        title: "決済状態",
        initial: "未決済",
        terminal: ["返金済み"],
        transitions: [
          { from: "未決済", event: "決済確定", to: "決済済み" },
          { from: "決済済み", event: "返金完了", to: "返金済み" },
        ],
      },
      {
        id: "shipping",
        title: "出荷状態",
        initial: "出荷待ち",
        terminal: ["配達完了"],
        transitions: [
          {
            from: "出荷待ち",
            event: "出荷開始",
            to: "出荷中",
            requires: {
              axes: { payment: ["決済済み"] },
              flags: { address_verified: true },
            },
          },
          { from: "出荷中", event: "配達完了通知", to: "配達完了" },
        ],
      },
    ],
    flags: [{ id: "address_verified", title: "住所確認済み", default: false }],
  };

  test("evaluates cross-axis and flag requirements with explicit Japanese reasons", () => {
    const snap0 = initialStateMachineSnapshot(multiAxisBlock);
    expect(snap0.currentByAxis).toEqual({
      payment: "未決済",
      shipping: "出荷待ち",
    });
    expect(snap0.flags).toEqual({ address_verified: false });

    const eval0 = evaluateStateMachine(multiAxisBlock, snap0);
    const shipAxis = eval0.axes.find((a) => a.id === "shipping")!;
    expect(shipAxis.actions).toHaveLength(1);
    expect(shipAxis.actions[0]!.allowed).toBe(false);
    expect(shipAxis.actions[0]!.blockedReasons).toHaveLength(2);
    expect(shipAxis.actions[0]!.blockedReasons[0]).toContain("決済状態");
    expect(shipAxis.actions[0]!.blockedReasons[1]).toContain("住所確認済み");

    // Advance payment and enable flag -> shipping becomes executable
    const step1 = applyStateTransition(
      multiAxisBlock,
      snap0,
      "payment",
      "決済確定",
    );
    expect(step1.applied).toBe(true);
    const snap2 = {
      ...step1.next,
      flags: { ...step1.next.flags, address_verified: true },
    };
    const step2 = applyStateTransition(
      multiAxisBlock,
      snap2,
      "shipping",
      "出荷開始",
    );
    expect(step2.applied).toBe(true);
    expect(step2.next.currentByAxis.shipping).toBe("出荷中");
  });

  test("supports creation_transitions starting from null (未作成)", () => {
    const singleBlock: BlockOf<"state_transitions"> = {
      id: "ticket",
      title: "チケット状態",
      type: "state_transitions",
      mode: "single",
      creation_transitions: [{ event: "起票する", to: "受付中" }],
      terminal: ["完了"],
      transitions: [{ from: "受付中", event: "クローズ", to: "完了" }],
    };
    const snap0 = initialStateMachineSnapshot(singleBlock);
    expect(snap0.currentByAxis.main).toBeNull();
    const res1 = applyStateTransition(singleBlock, snap0, "main", "起票する");
    expect(res1.applied).toBe(true);
    expect(res1.next.currentByAxis.main).toBe("受付中");
  });
});

describe("decision table evaluator", () => {
  test.each(decisionSuite.cases)("$id", (fixture) => {
    const block = parseSpecJiku(fixture.input).blocks[0];
    if (block?.type !== "decision_table") throw new Error(fixture.id);
    const result = evaluateDecisionTable(block, fixture.selection);
    expect(result.matchedIndices).toEqual(fixture.matched);
    expect(result.activeIndices).toEqual(fixture.active);
    expect(result.outcomes).toEqual(fixture.outcomes);
    expect(result.warnings.length > 0).toBe(fixture.warning);
    expect(result.uncovered).toBe(fixture.matched.length === 0);
  });

  const tableBlock: BlockOf<"decision_table"> = {
    id: "shipping-fee",
    title: "送料判定",
    type: "decision_table",
    hit_policy: "unique",
    conditions: ["会員種別", "注文金額"],
    rules: [
      { values: ["有料会員", "*"], outcomes: ["無料"], reason: "会員特典" },
      { values: ["無料会員", "5000円以上"], outcomes: ["無料"] },
      { values: ["無料会員", "5000円未満"], outcomes: ["550円"] },
    ],
  };

  test("collects choices, matches wildcards, and flags uncovered combinations", () => {
    const choices = collectConditionChoices(tableBlock);
    expect(choices[0]!.choices).toEqual(["有料会員", "無料会員"]);
    expect(choices[1]!.choices).toEqual(["5000円以上", "5000円未満"]);

    const evalPaid = evaluateDecisionTable(tableBlock, [
      "有料会員",
      "5000円未満",
    ]);
    expect(evalPaid.activeIndices).toEqual([0]);
    expect(evalPaid.outcomes).toEqual([["無料"]]);
    expect(evalPaid.warnings).toHaveLength(0);

    const gaps = detectDecisionTableGaps(tableBlock);
    expect(gaps.checked).toBe(true);
    expect(gaps.totalCombinations).toBe(4);
    expect(gaps.uncoveredCount).toBe(0);
  });

  test("warns on unique overlap and uncovered gap", () => {
    const overlapping: BlockOf<"decision_table"> = {
      id: "overlap",
      title: "重複テスト",
      type: "decision_table",
      hit_policy: "unique",
      conditions: ["A", "B"],
      rules: [
        { values: ["1", "*"], outcomes: ["X"] },
        { values: ["*", "2"], outcomes: ["Y"] },
      ],
    };
    const both = evaluateDecisionTable(overlapping, ["1", "2"]);
    expect(both.matchedIndices).toEqual([0, 1]);
    expect(both.warnings[0]).toContain("unique 違反");

    const miss = evaluateDecisionTable(overlapping, ["9", "9"]);
    expect(miss.uncovered).toBe(true);
    expect(miss.warnings[0]).toContain("一致するルールがありません");
  });
});

describe("api_operation schema tree & curl generator", () => {
  test("flattens nested JSON schema and generates runnable curl snippet", () => {
    const rows = buildJsonSchemaRows({
      type: "object",
      required: ["user"],
      properties: {
        user: {
          type: "object",
          required: ["email"],
          properties: {
            email: {
              type: "string",
              format: "email",
              description: "連絡先メール",
            },
          },
        },
        tags: {
          type: "array",
          minItems: 1,
          items: { type: "string" },
        },
      },
    });
    expect(rows.map((r) => `${r.depth}:${r.path}:${r.required}`)).toEqual([
      "0:user:true",
      "1:user.email:true",
      "0:tags:false",
    ]);
    expect(rows[1]!.type).toBe("string (email)");
    expect(rows[2]!.type).toBe("array<string>");

    const apiBlock: BlockOf<"api_operation"> = {
      id: "update-order",
      title: "注文更新",
      type: "api_operation",
      method: "PATCH",
      path: "/v1/orders/{order_id}",
      authentication: "Bearer JWT",
      parameters: [
        {
          name: "order_id",
          in: "path",
          type: "string",
          required: true,
          example: "ord_123",
        },
        {
          name: "dry_run",
          in: "query",
          type: "boolean",
          required: false,
          example: "true",
        },
      ],
      request_body: {
        required: true,
        content: {
          "application/json": {
            schema: { type: "object" },
            example: { status: "shipped" },
          },
        },
      },
      responses: {
        "200": { description: "成功" },
      },
    };
    const curl = generateApiCurl(apiBlock);
    expect(curl).toContain(
      "curl -X PATCH 'https://api.example.com/v1/orders/ord_123?dry_run=true'",
    );
    expect(curl).toContain("-H 'Authorization: Bearer <TOKEN>'");
    expect(curl).toContain("-H 'Content-Type: application/json'");
    expect(curl).toContain('"status": "shipped"');
  });
});

test.each([
  { json: false, preferred: "application/xml", body: "<doc/>" },
  { json: true, preferred: "application/json", body: '"json"' },
])(
  "cURL media selection is stable across source order (JSON present: $json)",
  ({ json, preferred, body }) => {
    const media = [
      'content."text/plain" = { schema = { type = "string" }, example = "text" }',
      'content."application/xml" = { schema = { type = "string" }, example = "<doc/>" }',
    ];
    if (json) {
      media.push(
        'content."application/json" = { schema = { type = "string" }, example = "json" }',
      );
    }
    const curl = (rows: readonly string[]) => {
      const document = parseSpecJiku(
        [
          '[spec A] "Example"',
          '[[api_operation #op]] "Submit"',
          "method = POST",
          'path = "/submit"',
          "[request_body]",
          ...rows,
          '[response "200"] "OK"',
        ].join("\n"),
      );
      const block = document.blocks[0]!;
      if (block.type !== "api_operation") {
        throw new Error("expected API operation");
      }
      return generateApiCurl(block);
    };
    const expected = curl(media);
    expect(expected).toContain(`-H 'Content-Type: ${preferred}'`);
    expect(expected).toContain(`-d '${body}'`);
    expect(curl([...media].reverse())).toBe(expected);
  },
);
