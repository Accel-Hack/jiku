import { expect, test } from "bun:test";
import { availableBlocksHint, blockOutline } from "../src/specs/block-outline";
import { parseSpecDocument } from "../src/specs/document";
import { applySpecPatchWithChanges } from "../src/specs/patch";

const block = (id: string, title: string) => ({
  id,
  type: "markdown",
  title,
  body: "本文",
});

test("blockOutline は並び順どおりに id・title・type・chars を返す", () => {
  const blocks = [block("intro", "はじめに"), block("steps", "手順")];
  expect(blockOutline({ blocks })).toEqual([
    {
      id: "intro",
      title: "はじめに",
      type: "markdown",
      chars: JSON.stringify(blocks[0]).length,
    },
    {
      id: "steps",
      title: "手順",
      type: "markdown",
      chars: JSON.stringify(blocks[1]).length,
    },
  ]);
  expect(blockOutline({})).toEqual([]);
});

test("availableBlocksHint は 50 個まで示し、タイトルを 30 文字（絵文字を割らない）で切る", () => {
  expect(availableBlocksHint([])).toBe("");
  expect(
    availableBlocksHint([block("a1", "A"), block("b1", "改行\nあり")]),
  ).toBe(" ページ内のブロック: a1（A）、b1（改行 あり）");

  const emoji = String.fromCodePoint(0x1f600);
  const long = availableBlocksHint([block("e1", `a${emoji.repeat(40)}`)]);
  expect(long).toBe(` ページ内のブロック: e1（a${emoji.repeat(29)}…）`);

  const many = availableBlocksHint(
    Array.from({ length: 53 }, (_, i) => block(`b${i}`, `題 ${i}`)),
  );
  expect(many).toContain("b49（題 49）");
  expect(many).not.toContain("b50（");
  expect(many.endsWith(" ほか 3 個")).toBe(true);
});

test("move で位置のブロックが見つからないとき、候補には移動するブロック自身も含まれる", () => {
  const doc = parseSpecDocument({
    version: 1,
    spec_key: "DOC",
    title: "文書",
    blocks: [block("a1", "A"), block("b1", "B"), block("c1", "C")],
  });
  for (const op of [
    { op: "move", block_id: "a1", after_block_id: "gone" },
    { op: "move", block_id: "a1", before_block_id: "gone" },
    { op: "upsert", block: block("a1", "A"), after_block_id: "gone" },
  ] as const) {
    expect(() => applySpecPatchWithChanges(doc, { block_ops: [op] })).toThrow(
      "ページ内のブロック: a1（A）、b1（B）、c1（C）",
    );
  }
});
