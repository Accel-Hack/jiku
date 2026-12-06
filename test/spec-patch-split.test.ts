import { expect, test } from "bun:test";
import { parseSpecDocument } from "../src/specs/document";
import { applySpecPatchWithChanges, SpecPatchError } from "../src/specs/patch";

const fence = "```";
const body = [
  "概要の文。",
  "",
  "| 表 | 値 |",
  "| --- | --- |",
  "| a | 1 |",
  "",
  "### API Reference",
  "",
  "参照の本文。",
  "",
  "#### 細目",
  "",
  `${fence}md`,
  "### フェンス内の見出し",
  fence,
  "",
  "### 正式版との競合",
  "競合の本文。  ",
  "",
  "### API Reference",
  "",
  "2 つ目。",
  "",
].join("\n");

const page = (blocks: unknown[]) =>
  parseSpecDocument({ version: 1, spec_key: "DOC", title: "文書", blocks });
const base = () =>
  page([
    { id: "intro", type: "markdown", title: "はじめに", body: "前書き" },
    { id: "sec-03", type: "markdown", title: "仕様一覧", body },
    { id: "tail", type: "markdown", title: "末尾", body: "末尾の本文" },
  ]);

test("split は見出しごとに markdown ブロックを作り、元のブロックと本文の文字を保つ", () => {
  const { document, changes } = applySpecPatchWithChanges(base(), {
    block_ops: [
      {
        op: "split",
        block_id: "sec-03",
        ids: { 正式版との競合: "official-conflicts" },
      },
    ],
  });
  expect(document.blocks.map((b) => [b.id, b.title])).toEqual([
    ["intro", "はじめに"],
    ["sec-03", "仕様一覧"],
    ["api-reference", "API Reference"],
    ["official-conflicts", "正式版との競合"],
    ["api-reference-2", "API Reference"],
    ["tail", "末尾"],
  ]);
  const bodies = Object.fromEntries(
    document.blocks.map((b) => [b.id, "body" in b ? b.body : null]),
  );
  expect(bodies["sec-03"]).toBe(
    "概要の文。\n\n| 表 | 値 |\n| --- | --- |\n| a | 1 |",
  );
  // Deeper headings and fenced "headings" stay inside the section.
  expect(bodies["api-reference"]).toBe(
    `参照の本文。\n\n#### 細目\n\n${fence}md\n### フェンス内の見出し\n${fence}`,
  );
  // Trailing spaces on a content line are part of the text and stay.
  expect(bodies["official-conflicts"]).toBe("競合の本文。  ");
  expect(bodies["api-reference-2"]).toBe("2 つ目。");
  expect(changes.blocks).toEqual([
    {
      op: "split",
      block_id: "sec-03",
      created: [
        { block_id: "api-reference", title: "API Reference" },
        { block_id: "official-conflicts", title: "正式版との競合" },
        { block_id: "api-reference-2", title: "API Reference" },
      ],
    },
  ]);

  // Apart from the heading lines and blank lines, no character changed.
  const contentLines = (text: string) =>
    text.split("\n").filter((line) => line.trim() !== "");
  const isCut = (line: string) =>
    line === "### API Reference" || line === "### 正式版との競合";
  expect(
    [
      bodies["sec-03"],
      bodies["api-reference"],
      bodies["official-conflicts"],
      bodies["api-reference-2"],
    ].flatMap((text) => contentLines(text ?? "")),
  ).toEqual(contentLines(body).filter((line) => !isCut(line)));
});

test("split は ID を作れない見出しに <元の ID>-N を付け、既存の ID と重ならないようにする", () => {
  const doc = page([
    {
      id: "guide",
      type: "markdown",
      title: "案内",
      body: "前文\n\n## 概要\n\na\n\n## Tail\n\nb\n\n### 深い見出し\n\nc\n\n## 手順\n\nd",
    },
    { id: "tail", type: "markdown", title: "既存", body: "x" },
  ]);
  const { document } = applySpecPatchWithChanges(doc, {
    block_ops: [{ op: "split", block_id: "guide" }],
  });
  // level defaults to the shallowest heading (##); ### stays in the body.
  expect(document.blocks.map((b) => b.id)).toEqual([
    "guide",
    "guide-1",
    "tail-2",
    "guide-2",
    "tail",
  ]);
  const deeper = applySpecPatchWithChanges(doc, {
    block_ops: [{ op: "split", block_id: "guide", level: 3 }],
  }).document;
  expect(deeper.blocks.map((b) => b.id)).toEqual(["guide", "guide-1", "tail"]);
  expect(deeper.blocks[1]).toMatchObject({
    title: "深い見出し",
    body: "c\n\n## 手順\n\nd",
  });
});

test("split は分割できない指定をエラーにし、文書を変更しない", () => {
  const cases: [unknown[], Record<string, unknown>, string][] = [
    [base().blocks, { block_id: "missing" }, "見つかりません"],
    [
      [{ id: "t", type: "table", title: "表", columns: ["a"], rows: [["1"]] }],
      { block_id: "t" },
      "markdown ブロックにだけ",
    ],
    [
      [{ id: "m", type: "markdown", title: "m", body: "見出しなし" }],
      { block_id: "m" },
      "見出しが本文にありません",
    ],
    [base().blocks, { block_id: "sec-03", level: 2 }, "深さ 2 の見出し"],
    [base().blocks, { block_id: "sec-03", level: 7 }, "2〜6"],
    [
      [{ id: "m", type: "markdown", title: "m", body: "## A\n\n本文" }],
      { block_id: "m" },
      "最初の見出しより前に本文がない",
    ],
    [
      [
        {
          id: "m",
          type: "markdown",
          title: "m",
          body: "前文\n\n## A\n\n## B\n\n本文",
        },
      ],
      { block_id: "m" },
      "見出し「A」の本文が空",
    ],
    [
      base().blocks,
      { block_id: "sec-03", ids: { 存在しない見出し: "x" } },
      "ids に本文にない見出し",
    ],
    [
      base().blocks,
      { block_id: "sec-03", ids: { 正式版との競合: "tail" } },
      "すでに使われています",
    ],
    [
      base().blocks,
      { block_id: "sec-03", ids: { 正式版との競合: "1bad" } },
      "ブロック ID として使えません",
    ],
  ];
  for (const [blocks, op, message] of cases) {
    const doc = page(blocks);
    const before = JSON.stringify(doc);
    expect(() =>
      applySpecPatchWithChanges(doc, {
        // biome-ignore lint/suspicious/noExplicitAny: invalid input on purpose
        block_ops: [{ op: "split", ...op } as any],
      }),
    ).toThrow(message);
    expect(() =>
      applySpecPatchWithChanges(doc, {
        // biome-ignore lint/suspicious/noExplicitAny: invalid input on purpose
        block_ops: [{ op: "split", ...op } as any],
      }),
    ).toThrow(SpecPatchError);
    expect(JSON.stringify(doc)).toBe(before);
  }
});

test("split は CRLF の本文と Object.prototype と同名の見出しを正しく扱い、参照式の定義があれば分割しない", () => {
  const crlf = page([
    {
      id: "m",
      type: "markdown",
      title: "m",
      body: "intro\r\n\r\n## constructor\r\n\r\nbody a\r\n\r\n## toString\r\n\r\nbody b\r\n",
    },
  ]);
  const { document } = applySpecPatchWithChanges(crlf, {
    block_ops: [{ op: "split", block_id: "m" }],
  });
  expect(
    document.blocks.map((b) => [b.id, "body" in b ? b.body : null]),
  ).toEqual([
    ["m", "intro"],
    ["constructor", "body a"],
    ["tostring", "body b"],
  ]);

  const withDefinition = page([
    {
      id: "m",
      type: "markdown",
      title: "m",
      body: "intro [x][r]\n\n## A\n\nuse [y][r]\n\n[r]: https://example.com",
    },
  ]);
  expect(() =>
    applySpecPatchWithChanges(withDefinition, {
      block_ops: [{ op: "split", block_id: "m" }],
    }),
  ).toThrow("参照式リンクや脚注の定義");

  const long = page([
    {
      id: "m",
      type: "markdown",
      title: "m",
      body: `intro\n\n## ${"あ".repeat(300)}\n\nx`,
    },
  ]);
  expect(
    applySpecPatchWithChanges(long, {
      block_ops: [{ op: "split", block_id: "m" }],
    }).document.blocks[1]?.title,
  ).toHaveLength(200);
});

const plain = [
  "| type | 表示 |",
  "| --- | --- |",
  "| `api_operation` | HTTP 操作 |",
  "",
  "- `api_operation` の `method` は GET など。",
  "- `data_model` のテーブルは任意の説明を持つ。",
  `${fence}sh`,
  "- コード内の行",
  fence,
  "- エラーの `retry` は none など。  ",
].join("\n");
const plainPage = () =>
  page([
    { id: "sec-06", type: "markdown", title: "API・DB・エラー", body: plain },
    { id: "tail", type: "markdown", title: "末尾", body: "末尾の本文" },
  ]);

test("split の at は見出しのない本文を指定した行で分け、本文の文字を変えない", () => {
  const { document, changes } = applySpecPatchWithChanges(plainPage(), {
    block_ops: [
      {
        op: "split",
        block_id: "sec-06",
        at: [
          {
            before: "- `api_operation` の",
            id: "api-operation",
            title: "api_operation の入力",
          },
          {
            before: "- エラーの `retry`",
            id: "error-definition",
            title: " error_definition  の入力 ",
          },
        ],
      },
    ],
  });
  expect(document.blocks.map((b) => [b.id, b.title])).toEqual([
    ["sec-06", "API・DB・エラー"],
    ["api-operation", "api_operation の入力"],
    ["error-definition", "error_definition の入力"],
    ["tail", "末尾"],
  ]);
  const bodies = document.blocks.map((b) => ("body" in b ? b.body : ""));
  expect(bodies[0]).toBe(plain.slice(0, plain.indexOf("\n\n- `api")));
  expect(bodies[1]).toBe(
    plain.slice(plain.indexOf("- `api"), plain.indexOf("\n- エラー")),
  );
  // Trailing spaces inside a line stay; only blank lines at the cut go.
  expect(bodies[2]).toBe("- エラーの `retry` は none など。  ");
  expect(changes.blocks).toEqual([
    {
      op: "split",
      block_id: "sec-06",
      created: [
        { block_id: "api-operation", title: "api_operation の入力" },
        { block_id: "error-definition", title: "error_definition の入力" },
      ],
    },
  ]);
});

test("split の at は、位置があいまい・行の途中・コード内・順序違い・ID の重複を拒否する", () => {
  const attempt = (
    at: { before: string; id: string; title: string }[],
    extra: object = {},
  ) =>
    applySpecPatchWithChanges(plainPage(), {
      block_ops: [{ op: "split", block_id: "sec-06", at, ...extra }],
    });
  const one = (before: string, id = "new-block") => [
    { before, id, title: "新しいブロック" },
  ];
  expect(() => attempt(one("存在しない行"))).toThrow("見つかりません");
  expect(() => attempt(one("`api_operation`"))).toThrow("複数箇所");
  expect(() => attempt(one("の `method` は"))).toThrow("行の先頭");
  expect(() => attempt(one("- コード内の行"))).toThrow("コードブロックの中");
  expect(() => attempt(one("| type |"))).toThrow("元のブロックが空");
  expect(() => attempt(one("- エラーの", "tail"))).toThrow("すでに使われて");
  expect(() => attempt(one("- エラーの", "1bad"))).toThrow("使えません");
  expect(() =>
    attempt([
      { before: "- エラーの", id: "b", title: "後" },
      { before: "- `api_operation` の", id: "a", title: "前" },
    ]),
  ).toThrow("現れる順");
  // The same line twice would create an empty block.
  expect(() =>
    attempt([
      { before: "- エラーの", id: "a", title: "1 つ目" },
      { before: "- エラーの `retry`", id: "b", title: "2 つ目" },
    ]),
  ).toThrow("現れる順");
  expect(() => attempt(one("- エラーの"), { level: 3 })).toThrow(
    "同時に指定できません",
  );
  expect(() => attempt([])).toThrow(SpecPatchError);
});

test("split の at は、箇条書きや引用の中のコードブロックの途中でも分けない", () => {
  const nested = (body: string, before: string) => () =>
    applySpecPatchWithChanges(
      page([{ id: "sec", type: "markdown", title: "節", body }]),
      {
        block_ops: [
          {
            op: "split",
            block_id: "sec",
            at: [{ before, id: "rest", title: "残り" }],
          },
        ],
      },
    );
  const inList = [
    "前書き",
    "",
    "- 項目",
    `  ${fence}js`,
    "  const a = 1;",
    "  const b = 2;",
    `  ${fence}`,
    "- 次の項目",
  ].join("\n");
  expect(nested(inList, "  const b")).toThrow("コードブロックの中");
  const inQuote = [
    "前書き",
    "",
    `> ${fence}`,
    "> code1",
    "> code2",
    `> ${fence}`,
  ].join("\n");
  expect(nested(inQuote, "> code2")).toThrow("コードブロックの中");
  // The line after the nested block is still a valid place.
  expect(nested(inList, "- 次の項目")).not.toThrow();
  // A position that only matches a blank line would leave an empty block.
  expect(() =>
    applySpecPatchWithChanges(
      page([{ id: "sec", type: "markdown", title: "節", body: "a\n \nb" }]),
      {
        block_ops: [
          {
            op: "split",
            block_id: "sec",
            at: [
              { before: " ", id: "blank", title: "空" },
              { before: "b", id: "rest", title: "残り" },
            ],
          },
        ],
      },
    ),
  ).toThrow("at[0] から始まる部分の本文が空です");
});
