import { expect, test } from "bun:test";
import { parseSpecJiku } from "../src/specs/jiku";
import { parseSpecDocument, type Block } from "../src/specs/document";
import { collectSpecReferences } from "../src/specs/references";
import { hasReferenceTarget, parseSpecReference } from "../src/specs/spec-link";
import { renderSpecMarkdown } from "../src/specs/markdown";

const page = parseSpecJiku(
  await Bun.file(
    new URL("../examples/authoring-catalog.jiku", import.meta.url),
  ).text(),
);
function example<T extends Block["type"]>(
  type: T,
): Extract<Block, { type: T }> {
  return page.blocks.find(
    (b): b is Extract<Block, { type: T }> => b.type === type,
  )!;
}
function validate(block: unknown) {
  return parseSpecDocument({ ...page, blocks: [block] });
}

test("設計書の作例は項目参照を解決し、Markdown に変更内容を残す", () => {
  for (const ref of collectSpecReferences(page))
    expect(hasReferenceTarget(ref, page)).toBe(true);
  for (const anchor of [
    "data.invitation.missing",
    "invite-fields.unknown",
    "invite-criteria.unknown",
    "accept-api.not-a-field",
  ]) {
    expect(
      hasReferenceTarget(
        parseSpecReference("spec://INV-CATALOG#" + anchor)!,
        page,
      ),
    ).toBe(false);
  }
  const refs = collectSpecReferences({
    blocks: [example("impact_analysis")],
  }).map((r) => r.href);
  expect(refs).toContain("spec://INV-CATALOG#invite-fields.email");
  const md = renderSpecMarkdown(page);
  for (const value of [
    "at-limit",
    "expires_at > created_at",
    "api_latency_p95",
    "If-Match",
    "text/plain",
    "on_delete",
    "commit_unit",
    "count & check -> deliver",
  ])
    expect(md).toContain(value);
});
test("未定義の接続先、合流先の重複、配置の循環を拒否する", () => {
  const b = page.blocks.find(
    (blk): blk is Extract<Block, { type: "job_flow" }> =>
      blk.type === "job_flow" && (blk.triggers?.length ?? 0) > 0,
  )!;
  expect(() =>
    validate({
      ...b,
      triggers: [
        {
          target: "deliver",
          match: "any",
          after: [{ job: "missing", exit: "success" }],
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    validate({ ...b, triggers: [...(b.triggers ?? []), b.triggers![0]] }),
  ).toThrow();
  const d = page.blocks.find(
    (
      blk,
    ): blk is Extract<Block, { type: "architecture"; mode: "environments" }> =>
      blk.type === "architecture" && blk.mode === "environments",
  )!;
  const env = d.environments[0]!;
  expect(() =>
    validate({
      ...d,
      environments: [
        {
          ...env,
          nodes: env.nodes.map((n) =>
            n.id === "prod" ? { ...n, parent: "app" } : n,
          ),
        },
      ],
    }),
  ).toThrow();
  const matrix = example("crud_matrix");
  expect(() =>
    validate({
      ...matrix,
      functions: [
        {
          id: "read",
          title: "参照",
          access: [{ resource: "missing", operations: ["R"] }],
        },
      ],
    }),
  ).toThrow();
});
test("固定長の境界と区切り形式、項目 ID を検査する", () => {
  const b = page.blocks.find(
    (blk): blk is Extract<Block, { type: "record_layout"; format: "fixed" }> =>
      blk.type === "record_layout" && blk.format === "fixed",
  )!;
  expect(() =>
    validate({ ...b, fields: b.fields.map((f) => ({ ...f, start: 1 })) }),
  ).toThrow();
  expect(() =>
    validate({ ...b, format: "delimited", delimiter: "," }),
  ).toThrow();
  const form = example("field_definitions");
  expect(() =>
    validate({
      ...form,
      fields: form.fields.map((f) => ({ ...f, id: "email" })),
    }),
  ).toThrow();
  const req = example("requirements");
  expect(() =>
    validate({ ...req, items: req.items.map((r) => ({ ...r, id: "dup" })) }),
  ).toThrow();
});

test("タブ区切り、予約語と同名の資源、複数終了状態とテストの空値を保持する", () => {
  const csv = page.blocks.find(
    (b) => b.type === "record_layout" && b.format === "delimited",
  )!;
  expect(validate({ ...csv, delimiter: "\t" }).blocks[0]).toMatchObject({
    delimiter: "\t",
  });
  const matrix: Extract<Block, { type: "crud_matrix" }> = {
    ...example("crud_matrix"),
    resources: [{ id: "constructor", title: "対象" }],
    functions: [
      {
        id: "read",
        title: "参照",
        access: [{ resource: "constructor", operations: ["R"] }],
      },
    ],
  };
  expect(validate(matrix).blocks[0]).toEqual(matrix);
  const jobNet = page.blocks.find(
    (blk): blk is Extract<Block, { type: "job_flow" }> =>
      blk.type === "job_flow" && (blk.triggers?.length ?? 0) > 0,
  )!;
  const cond = {
    target: "alert",
    match: "any",
    after: [
      { job: "count", exit: "failed" },
      { job: "count", exit: "warning" },
    ],
  };
  expect(validate({ ...jobNet, triggers: [cond] }).blocks[0]).toMatchObject({
    triggers: [cond],
  });
  expect(() =>
    validate({ ...jobNet, triggers: [{ ...cond, match: "all" }] }),
  ).toThrow();
  const scenario = example("acceptance_criteria").scenarios[0]!;
  const withInputs = (inputs: unknown) => ({
    ...example("acceptance_criteria"),
    scenarios: [
      { ...scenario, cases: [{ id: "boundary", inputs, expected: "確認" }] },
    ],
  });
  const inputs = ["", 0, false, null].map((value, i) => ({
    name: "p" + i,
    value,
  }));
  expect(validate(withInputs(inputs)).blocks[0]).toMatchObject({
    scenarios: [{ cases: [{ inputs }] }],
  });
  expect(() => validate(withInputs([{ name: "missing" }]))).toThrow();
});

test("画面画像の注釈は画像内の一意な番号と項目参照を使う", () => {
  const image = example("image");
  const mark = image.annotations![0]!;
  expect(collectSpecReferences({ blocks: [image] })[0]?.anchor).toBe(
    "invite-fields.email",
  );
  expect(() =>
    validate({ ...image, annotations: [{ ...mark, x: 101 }] }),
  ).toThrow();
  expect(() => validate({ ...image, annotations: [mark, mark] })).toThrow();
});

test("PR 4b: architecture(logical) の親子入れ子・状態・接続順序と data_model(logical) の説明・主要属性を検証する", () => {
  const validStructure: Extract<
    Block,
    { type: "architecture"; mode: "logical" }
  > = {
    id: "arch",
    type: "architecture",
    mode: "logical",
    title: "構成",
    nodes: [
      {
        id: "api",
        title: "API 基盤",
        zone: "アプリ",
        responsibility: "HTTP 受付",
        status: "current",
      },
      {
        id: "auth",
        title: "認証機能",
        parent: "api",
        zone: "アプリ",
        responsibility: "セッション検証",
        status: "planned",
      },
      {
        id: "legacy",
        title: "旧バッチ",
        zone: "バッチ",
        responsibility: "旧データ連携",
        status: "deprecated",
      },
    ],
    connections: [
      { from: "api", to: "auth", title: "トークン検証", order: 1 },
      { from: "auth", to: "legacy", title: "移行同期", order: 2 },
    ],
  };
  expect(validate(validStructure).blocks[0]).toEqual(validStructure);

  // Reject missing parent, self-parent, cycle (with valid sibling root to kill every->some), invalid status, non-positive order
  const validSibling = {
    id: "root_ok",
    title: "正常ルート",
    zone: "アプリ",
    responsibility: "正常",
  };
  for (const bad of [
    {
      ...validStructure,
      nodes: [validSibling, { ...validStructure.nodes[0]!, parent: "missing" }],
      connections: [],
    },
    {
      ...validStructure,
      nodes: [validSibling, { ...validStructure.nodes[0]!, parent: "api" }],
      connections: [],
    },
    {
      ...validStructure,
      nodes: [
        validSibling,
        { ...validStructure.nodes[0]!, parent: "auth" },
        { ...validStructure.nodes[1]!, parent: "api" },
      ],
      connections: [],
    },
  ]) {
    expect(() => validate(bad)).toThrow("構成要素 ID・親子関係の循環");
  }
  for (const bad of [
    {
      ...validStructure,
      nodes: [{ ...validStructure.nodes[0]!, status: "unknown" }],
      connections: [],
    },
    {
      ...validStructure,
      connections: [{ from: "api", to: "auth", title: "不正順序", order: 0 }],
    },
    {
      ...validStructure,
      connections: [{ from: "api", to: "auth", title: "小数順序", order: 1.5 }],
    },
  ]) {
    expect(() => validate(bad)).toThrow();
  }

  const validEr: Extract<Block, { type: "data_model"; mode: "logical" }> = {
    id: "er",
    type: "data_model",
    mode: "logical",
    title: "論理 ER",
    entities: [
      {
        id: "order",
        title: "注文",
        description: "顧客からの発注単位",
        attributes: ["注文番号", "合計金額", "状態"],
      },
      {
        id: "item",
        title: "注文明細",
      },
    ],
    relations: [
      {
        from: "order",
        to: "item",
        title: "含む",
        from_count: "1",
        to_count: "1..*",
      },
    ],
  };
  expect(validate(validEr).blocks[0]).toEqual(validEr);
  expect(() =>
    validate({
      ...validEr,
      entities: [{ id: "order", title: "注文", attributes: [] }],
      relations: [],
    }),
  ).toThrow();
});
