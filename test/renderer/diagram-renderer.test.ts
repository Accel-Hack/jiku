import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import type { DiagramStyle } from "@jiku-lang/jiku/diagram-style";
import {
  COLOR_TOKENS,
  renderDataModelToSvgTemplate,
  renderDeploymentEnvToSvgTemplate,
  renderJobFlowToSvgTemplate,
  renderLogicalErToSvgTemplate,
  renderMermaidSourceToSvgTemplate,
  renderStateTransitionAxisToSvgTemplate,
  renderStateTransitionsToSvgTemplate,
  renderSwimlaneToSvgTemplate,
  renderSystemStructureToSvgTemplate,
} from "../../src/renderer/diagram-renderer";

const modernStyles: Exclude<DiagramStyle, "classic">[] = [
  "editorial",
  "blueprint",
  "soft",
  "warm_note",
];

type RectBox = { x: number; y: number; w: number; h: number; id: string };

function parseViewBox(svg: string): { w: number; h: number } {
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  expect(m).not.toBeNull();
  return { w: Number(m![1]), h: Number(m![2]) };
}

/**
 * Extracts card & frame geometry from generated SVGs and verifies:
 * 1. Valid viewBox with positive dimensions
 * 2. Every clip-path reference exists in <defs> (rounded corner clip integrity)
 * 3. Every top-level <rect> / <clipPath><rect> lies inside the viewBox bounds
 * 4. Card boxes (excluding container/group/swimlane outer frames) do not overlap
 */
function assertSvgLayoutIntegrity(
  svg: string,
  context: string,
  options: { checkCardNonOverlap?: boolean } = {},
) {
  const { w, h } = parseViewBox(svg);
  expect(w).toBeGreaterThan(0);
  expect(h).toBeGreaterThan(0);

  // Every url(#clipId) must have a matching <clipPath id="clipId">
  const definedClips = new Set(
    [...svg.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]),
  );
  for (const ref of svg.matchAll(/clip-path="url\(#([^)]+)\)"/g)) {
    expect(
      definedClips.has(ref[1]!),
      `${context}: missing clipPath #${ref[1]}`,
    ).toBe(true);
  }

  // Every <rect x=... y=... width=... height=...> must fit inside [0, viewBox]
  const tolerance = 2;
  for (const m of svg.matchAll(
    /<rect\s+[^>]*x="(-?[\d.]+)"[^>]*y="(-?[\d.]+)"[^>]*width="([\d.]+)"[^>]*height="([\d.]+)"/g,
  )) {
    const x = Number(m[1]);
    const y = Number(m[2]);
    const rw = Number(m[3]);
    const rh = Number(m[4]);
    expect(
      x >= -tolerance &&
        y >= -tolerance &&
        x + rw <= w + tolerance &&
        y + rh <= h + tolerance,
      `${context}: rect (${x},${y},${rw}x${rh}) exceeds viewBox ${w}x${h}`,
    ).toBe(true);
  }

  // Every <text x=... y=...> anchor must stay inside the viewBox
  for (const m of svg.matchAll(
    /<text\s+[^>]*x="(-?[\d.]+)"[^>]*y="(-?[\d.]+)"/g,
  )) {
    const x = Number(m[1]);
    const y = Number(m[2]);
    expect(
      x >= -tolerance &&
        y >= -tolerance &&
        x <= w + tolerance &&
        y <= h + tolerance,
      `${context}: text (${x},${y}) exceeds viewBox ${w}x${h}`,
    ).toBe(true);
  }

  if (options.checkCardNonOverlap) {
    // Card clipPaths represent individual node/step/entity/participant cards (exclude outer swimlane/group container frames)
    const cards: RectBox[] = [];
    for (const m of svg.matchAll(
      /<clipPath id="([^"]+)"><rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g,
    )) {
      const id = m[1]!;
      if (
        id.startsWith("swframe-") ||
        id.startsWith("gc-") ||
        id.startsWith("grp-")
      ) {
        continue;
      }
      cards.push({
        id,
        x: Number(m[2]),
        y: Number(m[3]),
        w: Number(m[4]),
        h: Number(m[5]),
      });
    }
    const eps = 1;
    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const a = cards[i]!;
        const b = cards[j]!;
        const overlaps =
          a.x + a.w > b.x + eps &&
          b.x + b.w > a.x + eps &&
          a.y + a.h > b.y + eps &&
          b.y + b.h > a.y + eps;
        expect(
          overlaps,
          `${context}: overlapping cards ${a.id} (${a.x},${a.y},${a.w}x${a.h}) and ${b.id} (${b.x},${b.y},${b.w}x${b.h})`,
        ).toBe(false);
      }
    }
  }
}

describe("built-in modern SVG diagram renderer", () => {
  test("classic style returns undefined so runtime falls back to Mermaid", () => {
    expect(
      renderMermaidSourceToSvgTemplate(
        "flowchart TD\nA[開始] --> B[完了]",
        "classic",
      ),
    ).toBeUndefined();
    expect(
      renderSwimlaneToSvgTemplate(
        {
          id: "sw",
          type: "swimlane",
          title: "引き渡し",
          steps: [
            { id: "a", title: "作成", actor: "担当" },
            { id: "b", title: "承認", actor: "管理者" },
          ],
          handoffs: [{ from: "a", to: "b", deliverable: "申請書" }],
        },
        "classic",
      ),
    ).toBeUndefined();
  });

  test("unsupported advanced Mermaid syntax safely returns undefined for fallback", () => {
    for (const unsupported of [
      'pie title 内訳\n  "A" : 40\n  "B" : 60',
      "flowchart TD\nA --> B\nclassDef hot fill:#f00\nclass A hot",
      "flowchart LR\nA & B --> C",
      "sequenceDiagram\nA->>B: 送信\nalt 成功\nB-->>A: OK\nend",
      "not-a-valid-diagram",
    ]) {
      expect(
        renderMermaidSourceToSvgTemplate(unsupported, "editorial"),
      ).toBeUndefined();
    }
  });

  test("flowchart node labels may contain '&' while escaping XML safely", () => {
    const svg = renderMermaidSourceToSvgTemplate(
      'flowchart LR\n  IN["&raw"] --> OUT["Contracts & Tests"]',
      "editorial",
    );
    expect(svg).toBeDefined();
    expect(svg).toContain("&amp;raw");
    expect(svg).toContain("Contracts &amp; Tests");
  });

  test("renders flowchart, sequence, erDiagram, and gantt cleanly across all 4 modern styles without overlap or clipping", () => {
    const samples: [string, string, string[]][] = [
      [
        "flowchart",
        `flowchart TD
  A[招待メールを開く] --> B{有効期限内か？}
  B -->|期限内| C[参加確認画面を表示]
  B -->|期限切れ| D[再発行を案内]
  C --> E[チームに参加]`,
        [
          "招待メールを開く",
          "有効期限内か？",
          "期限内",
          "期限切れ",
          "チームに参加",
        ],
      ],
      [
        "sequence",
        `sequenceDiagram
  actor U as 招待された人
  participant W as Web 画面
  participant A as API
  U->>W: 招待リンクを開く
  W->>A: 招待を確認
  A-->>W: 有効な招待
  W-->>U: 参加確認画面を表示`,
        ["招待された人", "Web 画面", "API", "招待リンクを開く", "有効な招待"],
      ],
      [
        "er",
        `erDiagram
  PROJECT ||--o{ INVITATION : "has"
  INVITATION {
    string id PK
    string project_id FK
    string email
  }`,
        ["PROJECT", "INVITATION", "project_id", "has"],
      ],
      [
        "gantt",
        `gantt
  title リリース計画
  dateFormat YYYY-MM-DD
  section 設計
  仕様設計 :done, s1, 2026-04-01, 5d
  レビュー :active, s2, after s1, 3d
  section 実装
  画面実装 :s3, after s2, 6d`,
        ["リリース計画", "設計", "仕様設計", "画面実装"],
      ],
    ];

    for (const style of modernStyles) {
      for (const [name, source, expectedLabels] of samples) {
        const svg = renderMermaidSourceToSvgTemplate(source, style);
        expect(svg, `${name}/${style}`).toBeDefined();
        assertSvgLayoutIntegrity(svg!, `${name}/${style}`, {
          checkCardNonOverlap: true,
        });
        for (const label of expectedLabels) {
          expect(svg!).toContain(label);
        }
        // Uses theme placeholder tokens rather than hardcoded green/blue hexes
        expect(svg!).toContain(COLOR_TOKENS.font);
      }
    }
  });

  test("renders all diagrams from real authoring-catalog and invitations examples across all 4 modern styles without card overlap or out-of-bounds elements", async () => {
    const examplePaths = [
      fileURLToPath(
        new URL("../../examples/authoring-catalog.jiku", import.meta.url),
      ),
      fileURLToPath(
        new URL("../../examples/invitations.jiku", import.meta.url),
      ),
    ];

    let checkedCount = 0;
    for (const path of examplePaths) {
      const raw = await readFile(path, "utf8");
      const doc = parseSpecJiku(raw);
      for (const block of doc.blocks) {
        for (const style of modernStyles) {
          const ctx = `${doc.spec_key}#${block.id}[${block.type}]/${style}`;
          let svgs: (string | undefined)[] = [];
          switch (block.type) {
            case "diagram":
              svgs = [renderMermaidSourceToSvgTemplate(block.source, style)];
              break;
            case "swimlane":
              svgs = [renderSwimlaneToSvgTemplate(block, style)];
              break;
            case "state_transitions":
              svgs =
                block.mode === "multi"
                  ? block.axes.map((axis) =>
                      renderStateTransitionAxisToSvgTemplate(axis, style),
                    )
                  : [renderStateTransitionsToSvgTemplate(block, style)];
              break;
            case "architecture":
              svgs =
                block.mode === "logical"
                  ? [renderSystemStructureToSvgTemplate(block, style)]
                  : block.environments.map((env) =>
                      renderDeploymentEnvToSvgTemplate(env, style),
                    );
              break;
            case "job_flow":
              svgs = [renderJobFlowToSvgTemplate(block, style)];
              break;
            case "data_model":
              svgs =
                block.mode === "logical"
                  ? [renderLogicalErToSvgTemplate(block, style)]
                  : [renderDataModelToSvgTemplate(block, style)];
              break;
            default:
              continue;
          }
          for (const svg of svgs) {
            expect(svg, `${ctx}: expected rendered SVG`).toBeDefined();
            assertSvgLayoutIntegrity(svg!, ctx, { checkCardNonOverlap: true });
            checkedCount++;
          }
        }
      }
    }
    // Sanity check that we verified a substantial number of real production diagrams
    expect(checkedCount).toBeGreaterThanOrEqual(40);
  });

  test("preserves authored punctuation and XML special characters verbatim", () => {
    const svg = renderSwimlaneToSvgTemplate(
      {
        id: "punct",
        type: "swimlane",
        title: "引き渡し",
        steps: [
          { id: "a", title: "a#34;b", actor: "担当者" },
          { id: "b", title: "受領 <OK>", actor: "確認者" },
        ],
        handoffs: [
          {
            from: "a",
            to: "b",
            condition: "期限切れ",
            deliverable: '期限・確認 / "A&B" ×2',
          },
        ],
      },
      "editorial",
    );
    expect(svg).toBeDefined();
    assertSvgLayoutIntegrity(svg!, "punctuation", {
      checkCardNonOverlap: true,
    });
    expect(svg!).toContain("a#34;b");
    expect(svg!).toContain("受領 &lt;OK&gt;");
    expect(svg!).toContain("期限切れ・期限・確認 / &quot;A&amp;B&quot; ×2");
  });

  test("classifies expiry/failure transitions as warn rather than ok", async () => {
    const { inferEdgeTone } = await import("../../src/renderer/diagram-renderer/tokens");
    expect(inferEdgeTone("有効期限を経過")).toBe("warn");
    expect(inferEdgeTone("有効期限を超過")).toBe("warn");
    expect(inferEdgeTone("期限切れ")).toBe("warn");
    expect(inferEdgeTone("期限内")).toBe("ok");
    expect(inferEdgeTone("宛先本人が承諾")).toBe("ok");
    expect(inferEdgeTone("有効")).toBe("ok");
    expect(inferEdgeTone("有効期限を確認")).toBe("neutral");
  });

  test("safely falls back to undefined on duplicate/cyclic subgraphs, unsupported flowchart edges, and multi-statement lines", () => {
    const fallbackCases = [
      // Duplicate subgraph IDs (including nested self-parent)
      "flowchart TD\nsubgraph sg1\n  subgraph sg1\n    A --> B\n  end\nend",
      "flowchart TD\nsubgraph sg1\n  A --> B\nend\nsubgraph sg1\n  C --> D\nend",
      // Unsupported Mermaid edge operators
      "flowchart TD\nA -.- B",
      "flowchart TD\nA o--o B",
      "flowchart TD\nA ~~~ B",
      "flowchart TD\nA === B",
      // Mid-line semicolon separating multiple statements
      "flowchart TD\nA[開始] --> B[中間]; B --> C[完了]",
    ];
    for (const source of fallbackCases) {
      expect(
        renderMermaidSourceToSvgTemplate(source, "editorial"),
        source,
      ).toBeUndefined();
    }
  });

  test("handles flowchart apostrophes, <br/> line breaks, and strips XML-illegal control characters", () => {
    const source = `flowchart LR
  A["User's request<br/>受信"] --> B["処理\x00完了#7;#34;OK#34;"]`;
    const svg = renderMermaidSourceToSvgTemplate(source, "editorial");
    expect(svg).toBeDefined();
    assertSvgLayoutIntegrity(svg!, "flowchart-apostrophe-br-ctrl", {
      checkCardNonOverlap: true,
    });
    expect(svg!).toContain("User&#39;s request");
    expect(svg!).toContain("<tspan");
    expect(svg!).toContain("受信");
    expect(svg!).toContain("処理完了#7;&quot;OK&quot;");
    const hasIllegalControlChar = [...svg!].some((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 32 && code !== 9 && code !== 10 && code !== 13;
    });
    expect(hasIllegalControlChar).toBe(false);
  });

  test("falls back to undefined when architecture connections target parent containers", () => {
    const sysWithParentEdge = renderSystemStructureToSvgTemplate(
      {
        id: "sys",
        type: "architecture",
        mode: "logical",
        title: "構成",
        nodes: [
          {
            id: "edge",
            title: "Edge",
            zone: "外部",
            responsibility: "入口",
          },
          {
            id: "cluster",
            title: "API Cluster",
            zone: "内部",
            responsibility: "API 群",
          },
          {
            id: "svc",
            title: "Worker",
            zone: "内部",
            parent: "cluster",
            responsibility: "非同期処理",
          },
        ],
        connections: [{ from: "edge", to: "cluster", title: "HTTPS" }],
      },
      "editorial",
    );
    expect(sysWithParentEdge).toBeUndefined();

    const deployWithParentEdge = renderDeploymentEnvToSvgTemplate(
      {
        title: "本番",
        nodes: [
          { id: "cdn", title: "CDN" },
          { id: "vpc", title: "VPC" },
          { id: "app", title: "App", parent: "vpc" },
        ],
        connections: [{ from: "cdn", to: "vpc", protocol: "HTTPS" }],
      },
      "editorial",
    );
    expect(deployWithParentEdge).toBeUndefined();
  });

  test("renders sequence autonumber conditionally, cross ends (-x/--x), and self-calls on intermediate and last participants without clipping", () => {
    const withoutAuto = renderMermaidSourceToSvgTemplate(
      `sequenceDiagram
  participant A as クライアント
  participant B as API サーバー
  participant C as 非同期ワーカー
  A->>A: とても長いクライアント側の事前入力バリデーション
  A->>B: 登録リクエスト
  B-xC: タイムアウトで配信失敗
  C-->>B: 再試行エラー
  C->>C: 最終参加者のとても長いクリーンアップと監査ログ記録`,
      "editorial",
    );
    expect(withoutAuto).toBeDefined();
    assertSvgLayoutIntegrity(withoutAuto!, "sequence-self-and-cross", {
      checkCardNonOverlap: true,
    });
    expect(withoutAuto!).toContain(">登録リクエスト<");
    expect(withoutAuto!).not.toContain(">2. 登録リクエスト<");
    // Cross arrow omits arrowhead marker-end on the failed message line
    expect(withoutAuto!).toContain("タイムアウトで配信失敗");
    expect(withoutAuto!).toMatch(
      /<line [^>]*stroke-width="[^"]+" \/><path d="M [\d.]+ [\d.]+ L [\d.]+ [\d.]+ M /,
    );

    const withAuto = renderMermaidSourceToSvgTemplate(
      `sequenceDiagram
  autonumber
  participant A as 送信者
  participant B as 受信者
  A->>B: 招待を送る
  B-->>A: 受領`,
      "editorial",
    );
    expect(withAuto).toBeDefined();
    assertSvgLayoutIntegrity(withAuto!, "sequence-autonumber", {
      checkCardNonOverlap: true,
    });
    expect(withAuto!).toContain(">1. 招待を送る<");
    expect(withAuto!).toContain(">2. 受領<");
  });

  test("normalizes ER self-relation bounds and clamps Gantt short end-of-timeline bars within the viewBox", () => {
    const erSelf = renderMermaidSourceToSvgTemplate(
      `erDiagram
  CATEGORY ||--o{ CATEGORY : "親カテゴリから子カテゴリへの階層参照リレーション"
  CATEGORY {
    string id PK
    string parent_id FK
  }`,
      "editorial",
    );
    expect(erSelf).toBeDefined();
    assertSvgLayoutIntegrity(erSelf!, "er-self-relation", {
      checkCardNonOverlap: true,
    });

    const longGantt = renderMermaidSourceToSvgTemplate(
      `gantt
  title 長期リリース計画スケジュール
  dateFormat YYYY-MM-DD
  section フェーズ
  長期開発フェーズ :a1, 2026-01-01, 180d
  本番切替 :crit, a2, after a1, 1d`,
      "blueprint",
    );
    expect(longGantt).toBeDefined();
    assertSvgLayoutIntegrity(longGantt!, "gantt-long-end-clamp", {
      checkCardNonOverlap: true,
    });
  });

  test("renders swimlane self-handoff as a clean loop inside viewBox without overlapping cards", () => {
    const svg = renderSwimlaneToSvgTemplate(
      {
        id: "sw-self",
        type: "swimlane",
        title: "再確認フロー",
        steps: [
          { id: "s1", title: "内容を確認", actor: "担当者" },
          { id: "s2", title: "承認を確定", actor: "承認者" },
        ],
        handoffs: [
          {
            from: "s1",
            to: "s1",
            condition: "差し戻し再確認",
            deliverable: "修正案",
          },
          { from: "s1", to: "s2", deliverable: "確認済み申請" },
        ],
      },
      "warm_note",
    );
    expect(svg).toBeDefined();
    assertSvgLayoutIntegrity(svg!, "swimlane-self-handoff", {
      checkCardNonOverlap: true,
    });
    expect(svg!).toContain("差し戻し再確認");
  });

  test("renders each axis of multi-axis state_transitions cleanly across all styles and returns undefined for classic", () => {
    const multiBlock = {
      id: "member-life",
      type: "state_transitions" as const,
      mode: "multi" as const,
      title: "会員状態",
      axes: [
        {
          id: "account",
          title: "アカウント状態",
          initial: "仮登録",
          terminal: ["退会済"],
          creation_transitions: [{ event: "登録", to: "仮登録" }],
          transitions: [
            { from: "仮登録", event: "確認", to: "有効" },
            { from: "有効", event: "退会", to: "退会済" },
          ],
        },
        {
          id: "billing",
          title: "課金状態",
          initial: "無料",
          transitions: [
            { from: "無料", event: "申込", to: "有料" },
            { from: "有料", event: "解約", to: "無料" },
          ],
        },
      ],
    };

    for (const style of modernStyles) {
      expect(
        renderStateTransitionsToSvgTemplate(multiBlock, style),
      ).toBeUndefined();
      for (const axis of multiBlock.axes) {
        const svg = renderStateTransitionAxisToSvgTemplate(axis, style);
        expect(svg).toBeDefined();
        assertSvgLayoutIntegrity(svg!, `multi-axis:${axis.id}/${style}`, {
          checkCardNonOverlap: true,
        });
      }
    }
    expect(
      renderStateTransitionAxisToSvgTemplate(multiBlock.axes[0]!, "classic"),
    ).toBeUndefined();
  });

  test("emits semantic data-* identifiers on nodes, edges, fields, lanes, states, and gates", () => {
    const flowSvg = renderMermaidSourceToSvgTemplate(
      "flowchart LR\n  A[開始] --> B[終了]",
      "editorial",
    )!;
    expect(flowSvg).toContain('data-diagram-node="A"');
    expect(flowSvg).toContain('data-diagram-node="B"');
    expect(flowSvg).toContain('data-diagram-edge="0"');
    expect(flowSvg).toContain('data-from="A"');
    expect(flowSvg).toContain('data-to="B"');

    const seqSvg = renderMermaidSourceToSvgTemplate(
      "sequenceDiagram\n  User->>API: POST /orders",
      "editorial",
    )!;
    expect(seqSvg).toContain('data-diagram-node="User"');
    expect(seqSvg).toContain('data-diagram-kind="participant"');
    expect(seqSvg).toContain('data-diagram-edge="0"');
    expect(seqSvg).toContain('data-from="User"');
    expect(seqSvg).toContain('data-to="API"');

    const erSvg = renderDataModelToSvgTemplate(
      {
        id: "db",
        type: "data_model",
        mode: "physical",
        title: "DB",
        tables: [
          {
            name: "users",
            primary_key: ["id"],
            columns: [{ name: "id", type: "TEXT", nullable: false }],
          },
          {
            name: "orders",
            primary_key: ["id"],
            columns: [
              { name: "id", type: "TEXT", nullable: false },
              { name: "user_id", type: "TEXT", nullable: false },
            ],
            foreign_keys: [
              {
                columns: ["user_id"],
                table: "users",
                references: ["id"],
                on_delete: "CASCADE",
              },
            ],
          },
        ],
      },
      "editorial",
    )!;
    expect(erSvg).toContain('data-diagram-node="users"');
    expect(erSvg).toContain('data-diagram-field="orders.user_id"');
    expect(erSvg).toContain('data-on-delete="CASCADE"');

    const sysSvg = renderSystemStructureToSvgTemplate(
      {
        id: "sys",
        type: "architecture",
        mode: "logical",
        title: "構成",
        nodes: [
          { id: "web", title: "Web", zone: "Client", status: "current" },
          { id: "api", title: "API", zone: "Server", status: "planned" },
        ],
        connections: [{ from: "web", to: "api", title: "申請", order: 1 }],
      },
      "editorial",
    )!;
    expect(sysSvg).toContain('data-component-status="planned"');
    expect(sysSvg).toContain('data-order="1"');

    const swimSvg = renderSwimlaneToSvgTemplate(
      {
        id: "sw",
        type: "swimlane",
        title: "業務",
        steps: [
          { id: "s1", title: "申請", actor: "申請者" },
          { id: "s2", title: "承認", actor: "上長" },
        ],
        handoffs: [{ from: "s1", to: "s2", deliverable: "申請書" }],
      },
      "editorial",
    )!;
    expect(swimSvg).toContain('data-diagram-lane="申請者"');
    expect(swimSvg).toContain('data-diagram-node="s1"');
    expect(swimSvg).toContain('data-from-lane="申請者"');
    expect(swimSvg).toContain('data-to-lane="上長"');

    const jobSvg = renderJobFlowToSvgTemplate(
      {
        id: "jf",
        type: "job_flow",
        title: "ジョブ",
        jobs: [
          { id: "j1", title: "ジョブ1" },
          { id: "j2", title: "ジョブ2" },
        ],
        triggers: [
          {
            target: "j2",
            match: "all",
            after: [{ job: "j1", exit: "success" }],
          },
        ],
      },
      "editorial",
    )!;
    expect(jobSvg).toContain('data-gate-match="all"');
    expect(jobSvg).toContain('data-gate-target="j2"');
    expect(jobSvg).toContain('data-exit="success"');
  });
});
