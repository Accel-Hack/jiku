import { expect, test } from "bun:test";
import { parseSpecDocument, type BlockOf } from "../src/specs/document";
import { formatSpecJiku, parseSpecJiku } from "../src/specs/jiku/document";
import {
  collectInvisibleCharacterWarnings,
  collectSpecLintWarnings,
} from "../src/specs/lint";
import {
  findInvisibleCharacters,
  invisibleCharacterWarnings,
} from "../src/text";

const ch = (code: number) => String.fromCodePoint(code);
const targets = [
  0x00ad, 0x200b, 0x2060, 0xfeff, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e,
  0x2066, 0x2067, 0x2068, 0x2069,
];

test("findInvisibleCharacters は対象の文字だけをコードポイントごとに 1 件へまとめ、ZWJ / ZWNJ と前後の文字は対象にしない", () => {
  for (const code of targets) {
    const hits = findInvisibleCharacters(`ab${ch(code)}c${ch(code)}`);
    expect(hits).toEqual([
      {
        codePoint: `U+${code.toString(16).toUpperCase().padStart(4, "0")}`,
        name: expect.any(String),
        index: 2,
        count: 2,
      },
    ]);
  }
  for (const code of [
    0x200c, 0x200d, 0x200a, 0x2029, 0x202f, 0x2065, 0x206a, 0x00ac, 0x00ae,
    0xfefe,
  ]) {
    expect(findInvisibleCharacters(`a${ch(code)}b`)).toEqual([]);
  }
  expect(findInvisibleCharacters("通常の本文\n改行あり\tタブ")).toEqual([]);

  expect(
    invisibleCharacterWarnings({
      body: `x${ch(0x200b)}`,
      title: "ok",
      note: undefined,
    }),
  ).toEqual([expect.stringContaining("body に不可視文字 U+200B")]);
});

test("invisible_character lint はブロック内のすべての文字列を調べ、ブロック ID・コードポイント・位置を返す", () => {
  const doc = parseSpecDocument({
    version: 1,
    spec_key: "INV",
    title: "不可視文字",
    blocks: [
      {
        id: "intro",
        type: "decision_table",
        title: `見出し${ch(0x2060)}`,
        description: `本文${ch(0xfeff)}の途中と${ch(0x202e)}向き`,
        conditions: ["項目", `列${ch(0x00ad)}`],
        rules: [{ values: ["a", `セル${ch(0x200b)}`], outcomes: ["結果"] }],
      },
      {
        id: "clean",
        type: "decision_table",
        title: "問題なし",
        description: `家族${ch(0x200d)}絵文字と ${ch(0x200c)}`,
        conditions: ["項目"],
        rules: [{ values: ["a"], outcomes: ["ok"] }],
      },
    ],
  });
  const warnings = collectInvisibleCharacterWarnings(doc);
  expect(
    warnings.map((w) => `${w.blockId}:${w.path}:${w.codePoint}:${w.index}`),
  ).toEqual([
    "intro:title:U+2060:3",
    "intro:description:U+FEFF:2",
    "intro:description:U+202E:7",
    "intro:conditions[1]:U+00AD:1",
    "intro:rules[0].values[1]:U+200B:2",
  ]);
  expect(warnings.every((w) => w.rule === "invisible_character")).toBe(true);
  expect(warnings[0]?.message).toContain("#intro");
  expect(
    collectSpecLintWarnings(doc).filter(
      (w) => w.rule === "invisible_character",
    ),
  ).toEqual(warnings);
});

test("Jiku はファイル先頭の BOM だけを除去し、文中の不可視文字は値として保持する", () => {
  const jiku = [
    '[spec INV] "不可視文字"',
    "version = 1",
    "",
    '[[decision_table #intro]] "概要"',
    `description = ${JSON.stringify(`本文${ch(0xfeff)}と${ch(0x200b)}`)}`,
    '| "k" => "v" |',
    "| --- => --- |",
    '| "a" => "b" |',
  ].join("\n");
  const page = parseSpecJiku(ch(0xfeff) + jiku);
  const desc = (page.blocks[0] as BlockOf<"decision_table">).description;
  expect(desc).toBe(`本文${ch(0xfeff)}と${ch(0x200b)}`);
  expect(collectInvisibleCharacterWarnings(page)).toHaveLength(2);
  expect(
    (parseSpecJiku(formatSpecJiku(page)).blocks[0] as BlockOf<"decision_table">)
      .description,
  ).toBe(desc);
});
