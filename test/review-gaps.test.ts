import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { diffSpecSources, formatSpecDiffMarkdown } from "@jiku-lang/jiku/tools/diff";
import { diffSpecBehavior } from "@jiku-lang/jiku/logic";
import { deriveSpecKeyFromPath, validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { validateMarkdownJikuWasm } from "@jiku-lang/jiku/wasm";

const read = (name: string) => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");
const source = read("review/approved/shipping.md");
const first = { file: "プラン.md", source };
const second = { file: "送料.md", source };

test("Japanese stems survive a directory move and never hide the second file", () => {
  const key = deriveSpecKeyFromPath(second.file);
  expect(key).not.toBe(deriveSpecKeyFromPath(first.file));
  expect(key).toBe(deriveSpecKeyFromPath("docs/" + second.file));
  expect(validateMarkdownJikuWasm(source, false, "en", second.file).document?.spec_key).toBe(key);
  const diff = diffSpecSources([first, second], [first, { ...second, source: source.replaceAll("50", "60") }]);
  expect(diff.pages.map(p => p.afterFile)).toEqual(["送料.md"]);
  expect(formatSpecDiffMarkdown(diff)).toContain("55");
});

test("duplicate explicit or derived keys fail on either side with both paths", () => {
  for (const docs of [
    [{ file: "a/policy.md", source }, { file: "b/policy.md", source }],
    [first, second].map(d => ({ ...d, source: "---\nspec_key: SAME\n---\n" + source })),
  ]) {
    expect(() => diffSpecSources(docs, [])).toThrow(docs[1]!.file);
    expect(() => diffSpecSources([], docs)).toThrow(docs[0]!.file);
  }
});

test("partial exploration never hides a changed guard, or invents a change on identical input", () => {
  const text = read("order-spec.md");
  const parse = (s: string) => validateJikuInput(s, { filePath: "order.md" }).document!;
  const before = parse(text);
  const after = parse(text.replace(" { requires.axes.payment = [captured] }", ""));
  const options = { stateMachine: { maxStates: 1 } };
  expect(diffSpecBehavior(before, after, options).stateMachines[0]?.truncated).toBe(true);
  expect(diffSpecBehavior(before, before, options).stateMachines).toEqual([]);
  expect(diffSpecBehavior(before, after).stateMachines[0]?.newlyViolatedInvariants).toHaveLength(1);
});

test("changing or reordering condition names cannot give a zero-impact result", () => {
  for (const edited of [source.replaceAll("total", "weight"), source.replaceAll("total", "temp")
    .replaceAll("tier", "total").replaceAll("temp", "tier")]) {
    const diff = diffSpecSources([first], [{ ...first, source: edited }]);
    expect(diff.pages[0]?.behavior?.decisionTables[0]).toMatchObject({
      comparable: false, reason: "condition_columns_changed",
    });
    expect(formatSpecDiffMarkdown(diff)).toContain("比較不能");
  }
});
