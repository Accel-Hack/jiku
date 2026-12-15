import { expect, test } from "bun:test";
import { parseSpecJiku } from "../src/specs/jiku/document";
import { importMarkdownToSpec } from "../src/specs/importers";
import { parseSpecMarkdown } from "../src/specs/markdown-parser";

const fence = "```";
const bodyOf = (
  result: ReturnType<typeof importMarkdownToSpec>,
  id: string,
) => {
  const block = result.document.blocks.find((b) => b.id === id);
  if (!block || block.type !== "markdown") throw new Error(`no block ${id}`);
  return block.body;
};

test("表の画像と参照式リンクのパイプを取り込み後もセル内の文字として扱う", () => {
  const result = importMarkdownToSpec(
    [
      "# 設定",
      "",
      "| 操作 | 説明 |",
      "| --- | --- |",
      '| ![ON \\| OFF](ui.png "図 \\| 凡例") | 表示 |',
      "| [手順][guide] | 確認 |",
      "| [補足][multiline] | 詳細 |",
      "",
      '[guide]: https://example.test/a|b "A | B"',
      '[multiline]: https://example.test/m "1行目\n2行目"',
    ].join("\n"),
    { specKey: "SETTINGS" },
  );
  const [table] = parseSpecMarkdown(bodyOf(result, "intro")).children;
  if (table?.type !== "table") throw new Error("表が必要");
  expect(
    table.children
      .slice(1)
      .map((row) => row.children.map((cell) => cell.children)),
  ).toMatchObject([
    [
      [
        {
          type: "image",
          alt: "ON | OFF",
          url: "asset:ui.png",
          title: "図 | 凡例",
        },
      ],
      [{ type: "text", value: "表示" }],
    ],
    [
      [{ type: "link", url: "https://example.test/a|b", title: "A | B" }],
      [{ type: "text", value: "確認" }],
    ],
    [
      [
        {
          type: "link",
          url: "https://example.test/m",
          title: "1行目\n2行目",
        },
      ],
      [{ type: "text", value: "詳細" }],
    ],
  ]);
});

test("先頭の # 見出しをタイトルにし、## 見出しごとに markdown ブロックへ分ける（### とコードフェンス内では分けない）", () => {
  const result = importMarkdownToSpec(
    [
      "# Web ログイン",
      "",
      "前書きです。",
      "",
      "## 概要",
      "",
      "概要の本文。",
      "",
      "### 細目",
      "",
      "細目の本文。",
      "",
      `${fence}md`,
      "## フェンス内の見出し",
      fence,
      "",
      "## 手順",
      "",
      "1. 入力する",
    ].join("\n"),
    { specKey: "login" },
  );
  expect(result.document.title).toBe("Web ログイン");
  expect(result.document.type).toBe("spec");
  expect(result.document.blocks.map((b) => [b.id, b.type, b.title])).toEqual([
    ["intro", "markdown", "概要"],
    ["sec-1", "markdown", "概要"],
    ["sec-2", "markdown", "手順"],
  ]);
  expect(bodyOf(result, "intro")).toBe("前書きです。");
  expect(bodyOf(result, "sec-1")).toContain("### 細目");
  expect(bodyOf(result, "sec-1")).toContain("## フェンス内の見出し");
  expect(bodyOf(result, "sec-2")).toBe("1. 入力する");
  expect(result.warnings).toEqual([]);
  // The generated Jiku is valid and round-trips to the same document.
  expect(parseSpecJiku(result.jiku)).toEqual(result.document);
});

test("title 引数は # 見出しより優先し、# 見出しも title もなければ spec_key を使って警告する", () => {
  const overridden = importMarkdownToSpec("# 元の題\n\n## A\n\n本文", {
    specKey: "doc",
    title: "上書きした題",
  });
  expect(overridden.document.title).toBe("上書きした題");
  expect(overridden.document.blocks.map((b) => b.id)).toEqual(["sec-1"]);

  const untitled = importMarkdownToSpec("## A\n\n本文", { specKey: "doc" });
  expect(untitled.document.title).toBe("doc");
  expect(untitled.warnings.join("\n")).toContain("ページタイトル");
});

test("ブロック ID は英数字の見出しから作り、作れない見出しは sec-N、重複は -2 を付ける", () => {
  const result = importMarkdownToSpec(
    [
      "## API Reference",
      "a",
      "## 概要",
      "b",
      "## API Reference",
      "c",
      "## 2024 年の計画",
      "d",
      "## intro",
      "e",
      "## Error-Codes (v2)",
      "f",
    ].join("\n\n"),
    { specKey: "doc" },
  );
  expect(result.document.blocks.map((b) => b.id)).toEqual([
    "api-reference",
    "sec-1",
    "api-reference-2",
    "sec-2",
    "intro",
    "error-codes-v2",
  ]);

  // `intro` is taken by the preface block, so a heading named intro gets -2.
  const withPreface = importMarkdownToSpec("前書き\n\n## Intro\n\n本文", {
    specKey: "doc",
  });
  expect(withPreface.document.blocks.map((b) => b.id)).toEqual([
    "intro",
    "intro-2",
  ]);
});

test("文書内アンカーは spec://<spec_key>#<block_id> に、link_map にある相対リンクは spec://<spec_key> に書き換える", () => {
  const result = importMarkdownToSpec(
    [
      "# 題",
      "",
      "## Usage",
      "",
      "[概要へ](#概要) [細目へ](#細目-a) [先頭へ](#題) [不明](#nowhere)",
      "[別ページ](./projects.md) [節つき](projects.md#members) [未登録](../other.md)",
      "[外部](https://example.com/a.md) <https://example.com> [参照式][ref]",
      "`[コード内](#概要)`",
      "",
      "## 概要",
      "",
      "### 細目 A",
      "",
      "本文",
      "",
      "[ref]: ./projects.md",
    ].join("\n"),
    { specKey: "guide", linkMap: { "./projects.md": "projects" } },
  );
  const usage = bodyOf(result, "usage");
  expect(usage).toContain("[概要へ](spec://guide#sec-1)");
  expect(usage).toContain("[細目へ](spec://guide#sec-1)");
  expect(usage).toContain("[先頭へ](spec://guide)");
  expect(usage).toContain("[不明](#nowhere)");
  expect(usage).toContain("[別ページ](spec://projects)");
  expect(usage).toContain("[節つき](spec://projects)");
  expect(usage).toContain("[未登録](../other.md)");
  expect(usage).toContain("[外部](https://example.com/a.md)");
  expect(usage).toContain("<https://example.com>");
  // Reference-style links are inlined because definitions may land elsewhere.
  expect(usage).toContain("[参照式](spec://projects)");
  expect(usage).toContain("`[コード内](#概要)`");
  expect(bodyOf(result, "sec-1")).not.toContain("[ref]:");

  const warnings = result.warnings.join("\n");
  expect(warnings).toContain("#nowhere");
  expect(warnings).toContain("アンカー「#members」");
  expect(warnings).toContain("../other.md");
  expect(result.warnings).toHaveLength(3);
});

test("外部 URL の画像は通常のリンクに変え、相対パスの画像は参照を残して未アップロードとして警告する", () => {
  const result = importMarkdownToSpec(
    [
      "## 図",
      "",
      "![構成図](./img/arch.png) ![外部](https://example.com/x.png) ![](docs/flow.webp)",
      "![登録済み](asset:done.png) ![非対応](./movie.gif)",
    ].join("\n"),
    { specKey: "doc" },
  );
  const body = bodyOf(result, "sec-1");
  expect(body).toContain("![構成図](asset:arch.png)");
  expect(body).toContain("[外部](https://example.com/x.png)");
  expect(body).not.toContain("![外部]");
  expect(body).toContain("![flow.webp](asset:flow.webp)");
  expect(body).toContain("![登録済み](asset:done.png)");
  expect(body).toContain("[非対応](./movie.gif)");
  const warnings = result.warnings.join("\n");
  expect(warnings).toContain("「./img/arch.png」は未アップロード");
  expect(warnings).toContain("外部 URL の画像「https://example.com/x.png」");
  expect(warnings).toContain("「docs/flow.webp」は未アップロード");
  expect(warnings).toContain("「./movie.gif」は対応していない");
  expect(warnings).not.toContain("done.png");
});

test("空の入力・本文のない入力・不正な link_map はエラーにし、本文が空の節は警告する", () => {
  expect(() => importMarkdownToSpec("  \n", { specKey: "doc" })).toThrow(
    "空です",
  );
  expect(() => importMarkdownToSpec("# 題だけ", { specKey: "doc" })).toThrow(
    "取り込める本文がありません",
  );
  expect(() =>
    importMarkdownToSpec("## A\n\n本文", {
      specKey: "doc",
      linkMap: { "./a.md": "1bad" },
    }),
  ).toThrow("link_map");

  const empty = importMarkdownToSpec("## A\n\n## B\n\n本文", {
    specKey: "doc",
  });
  expect(bodyOf(empty, "sec-1")).toBe("（本文なし）");
  expect(empty.warnings.join("\n")).toContain("見出し「A」の本文が空");
});

test("リンク内の画像・脚注・定義だけの前書き・見出し内のリンクを壊さずに取り込む", () => {
  const result = importMarkdownToSpec(
    [
      "# 題 [x](./gone.md)",
      "",
      "[r]: ./b.md",
      "",
      "## Badges [y](./gone2.md)",
      "",
      "[![CI](https://img.example.com/b.svg)](https://ci.example.com) 本文[^1] [参照][r]",
      "![壊れ](asset:x.gif) [題つき](#badges-y 'a\\\\')",
      "",
      "[^1]: note",
    ].join("\n"),
    { specKey: "doc", linkMap: { "b.md": "other" } },
  );
  expect(result.document.title).toBe("題 x");
  // A preface holding only reference definitions does not become a block.
  expect(result.document.blocks.map((b) => [b.id, b.title])).toEqual([
    ["badges-y", "Badges y"],
  ]);
  const body = bodyOf(result, "badges-y");
  expect(body).toContain("[CI](https://ci.example.com)");
  expect(body).not.toContain("[[CI]");
  expect(body).toContain("本文[^1]");
  expect(body).toContain("[^1]: note");
  expect(body).toContain("[参照](spec://other)");
  expect(body).toContain("[壊れ](asset:x.gif)");
  expect(body).not.toContain("![壊れ]");
  // The rewritten link with a title ending in a backslash still parses.
  expect(parseSpecJiku(result.jiku)).toEqual(result.document);
  const reparsed = importMarkdownToSpec(`## A\n\n${body}`, { specKey: "doc" });
  expect(bodyOf(reparsed, "sec-1")).toContain("[題つき](spec://doc#badges-y");
  const warnings = result.warnings.join("\n");
  expect(warnings).not.toContain("gone");
  expect(warnings).not.toContain("note");
  expect(warnings).toContain("「asset:x.gif」はアセットとして使えない");
});

test("長い見出しの ID は 100 文字、タイトルは 200 文字で切り、同じ警告は 1 件にまとめる", () => {
  const long = "a".repeat(300);
  const result = importMarkdownToSpec(
    `## ${long}\n\n![図](./a.png) ![図](./a.png)`,
    { specKey: "doc", title: "題" },
  );
  expect(result.document.blocks[0]?.id).toBe("a".repeat(100));
  expect(result.document.blocks[0]?.title).toHaveLength(200);
  expect(result.warnings).toHaveLength(1);
});

test("extractJikuBlocks: true で Markdown 内の埋め込み jiku ブロックを検証済みブロックへ昇格し、不正ブロックは警告して本文に残す", () => {
  const md = [
    "# 注文キャンセル仕様",
    "",
    "自然言語で背景を残しつつ、重要な業務ルールだけ埋め込む。",
    "",
    "## 状態遷移",
    "",
    `${fence}jiku`,
    '[[state_transitions #order_states]] "注文ステータス"',
    "mode = single",
    'initial = "受付済"',
    'terminal = ["出荷完了", "キャンセル済"]',
    '"受付済" -> "出荷完了" : "出荷"',
    '"受付済" -> "キャンセル済" : "キャンセル"',
    fence,
    "",
    "## 送料ルール",
    "",
    "補足の散文。",
    "",
    `${fence}jiku`,
    '[[decision_table #fee]] "送料"',
    "hit_policy = unique",
    '| "会員" => "送料" |',
    "| --- => --- |",
    '| "無料" => "550円" |',
    fence,
    "",
    "## 不正な埋め込み",
    "",
    `${fence}jiku`,
    '[[unknown_block #bad]] "壊れた例"',
    "x = 1",
    fence,
  ].join("\n");

  // Default (extractJikuBlocks omitted) keeps everything as markdown blocks
  const plain = importMarkdownToSpec(md, { specKey: "ORDER-MD" });
  expect(plain.document.blocks.every((b) => b.type === "markdown")).toBe(true);

  // With extractJikuBlocks: true, valid embedded blocks become first-class blocks
  const lifted = importMarkdownToSpec(md, {
    specKey: "ORDER-MD",
    extractJikuBlocks: true,
  });
  expect(lifted.document.blocks.map((b) => [b.id, b.type])).toEqual([
    ["intro", "markdown"],
    ["order_states", "state_transitions"],
    ["sec-2", "markdown"],
    ["fee", "decision_table"],
    ["sec-3", "markdown"],
  ]);
  expect(lifted.warnings.some((w) => w.includes("埋め込み jiku ブロック"))).toBe(true);
  expect(parseSpecJiku(lifted.jiku)).toEqual(lifted.document);
});

test("extractJikuBlocks: true でも見出しアンカーが昇格ブロック ID またはリネーム後 ID を正しく指す", () => {
  const md = [
    "# 注文仕様",
    "",
    "詳細は [Lifecycle](#lifecycle) と [Order States](#order-states) を参照。",
    "",
    "## Lifecycle",
    "",
    `${fence}jiku`,
    '[[state_transitions #order-states]] "注文ステータス"',
    "mode = single",
    'initial = "draft"',
    'terminal = ["done"]',
    '"draft" -> "done" : "完了"',
    fence,
    "",
    "## Order States",
    "",
    "この見出しは lifted ブロックの #order-states と ID が衝突するため -notes へ退避される。",
  ].join("\n");

  const result = importMarkdownToSpec(md, {
    specKey: "ORD-ANCHOR",
    extractJikuBlocks: true,
  });
  const blockIds = result.document.blocks.map((b) => b.id);
  expect(blockIds).toEqual(["intro", "order-states", "order-states-notes"]);
  const intro = bodyOf(result, "intro");
  expect(intro).toContain("[Lifecycle](spec://ORD-ANCHOR#order-states)");
  expect(intro).toContain("[Order States](spec://ORD-ANCHOR#order-states-notes)");
  expect(parseSpecJiku(result.jiku)).toEqual(result.document);
});


