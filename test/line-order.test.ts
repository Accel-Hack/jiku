import { expect, test } from "bun:test";
import { diffJikuAst, parseJikuCore } from "@jiku-lang/jiku/core";
import { initialStateMachineSnapshot } from "@jiku-lang/jiku/logic";
import { diffSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const documentHeader = '[spec A] "Order"';

test.each([
  {
    name: "independent page properties",
    prefix: "",
    rows: ["version = 1", 'description = "page"', 'lang = "en"'],
    suffix:
      '[[decision_table #d]] "Rules"\n| "k" => "v" |\n| --- => --- |\n| "a" => "b" |',
    ordered: false,
  },
  {
    name: "wildcard creation and regular transitions in separate arrays",
    prefix: '[[state_transitions #s]] "States"',
    rows: ['* -> a : "create"', 'a -> b : "go"'],
    ordered: false,
  },
  {
    name: "permissions for distinct roles",
    prefix:
      '[[permission_matrix #p]] "Access"\n[role #a] "A"\n[role #b] "B"\n[action] "Read"',
    rows: ["permissions.a = allow", "permissions.b = deny"],
    ordered: false,
  },
  {
    name: "decision table rules",
    prefix:
      '[[decision_table #d]] "Rules"\nhit_policy = first\n| "value" => |\n| --- => --- |',
    rows: ['| "x" => "first" |', '| "x" => "second" |', '| "x" => "third" |'],
    ordered: true,
  },
  {
    name: "logical model relations",
    prefix:
      '[[data_model #m]] "Model"\nmode = logical\n[entity #a] "A"\n[entity #b] "B"\n[relations]',
    rows: [
      'a -- b : "owns" { from_count = "1", to_count = "0..*" }',
      'b -- a : "reviews" { from_count = "1", to_count = "0..*" }',
    ],
    ordered: true,
  },
  {
    name: "physical table columns",
    prefix:
      '[[data_model #m]] "Model"\n[table #users]\nprimary_key = [id]\n| "name" | "type" | "nullable" | "description" |\n| --- | --- | --- | --- |',
    rows: [
      "| id | uuid | false | null |",
      "| email | text | false | null |",
      "| name | text | true | null |",
    ],
    ordered: true,
  },
  {
    name: "physical table index sections",
    prefix:
      '[[data_model #m]] "Model"\n[table #users]\nprimary_key = [id]\n| "name" | "type" | "nullable" | "description" |\n| --- | --- | --- | --- |\n| id | uuid | false | null |\n| email | text | false | null |',
    rows: [
      "[index #idx_id] { columns = [id] }",
      "[index #idx_email] { columns = [email] }",
    ],
    ordered: true,
  },
  {
    name: "acceptance case inputs",
    prefix:
      '[[acceptance_criteria #a]] "Cases"\n[scenario] "S"\ngiven = "g"\nwhen = "w"\nthen = "t"\n[case #one]\nexpected = "ok"',
    rows: ['input.name = "X"', "input.count = 1", "input.active = true"],
    ordered: true,
  },
])("adjacent swaps in $name", ({ prefix, rows, suffix, ordered }) => {
  const source = (lines: readonly string[]) =>
    [documentHeader, prefix, ...lines, suffix].filter(Boolean).join("\n") +
    "\n";
  const before = source(rows);
  const document = parseSpecJiku(before);
  for (let i = 1; i < rows.length; i++) {
    const swapped = [...rows];
    [swapped[i - 1], swapped[i]] = [rows[i]!, rows[i - 1]!];
    const after = source(swapped);
    const parsed = parseSpecJiku(after);
    const diff = diffSpecJiku(before, after);
    if (ordered) {
      expect(parsed).not.toEqual(document);
      expect(diff.blockChanges).toHaveLength(1);
    } else {
      expect(parsed).toEqual(document);
      expect(diff).toEqual(diffSpecJiku(before, before));
    }
  }
});

test("Layer 1 diffJikuAst keeps acceptance_criteria [case] input.* unordered while Layer 3 diffSpecJiku compares in order", () => {
  const before = `${documentHeader}\n[[acceptance_criteria #a]] "Cases"\n[case #one]\ninput.name = "X"\ninput.count = 1\n`;
  const after = `${documentHeader}\n[[acceptance_criteria #a]] "Cases"\n[case #one]\ninput.count = 1\ninput.name = "X"\n`;
  const coreDiff = diffJikuAst(
    parseJikuCore(before).ast,
    parseJikuCore(after).ast,
  );
  expect(coreDiff.blockChanges).toEqual([]);
  const specDiff = diffSpecJiku(before, after);
  expect(specDiff.blockChanges).toHaveLength(1);
  expect(specDiff.blockChanges[0]?.sectionChanges).toHaveLength(1);
});

test("swapping two transitions changes the simulated start and the semantic diff", () => {
  const header = documentHeader + '\n[[state_transitions #s]] "States"\n';
  const a = 'a -> b : "go"\n';
  const b = 'b -> a : "back"\n';
  const start = (source: string) => {
    const block = parseSpecJiku(source).blocks[0]!;
    if (block.type !== "state_transitions")
      throw new Error("expected state transitions");
    return initialStateMachineSnapshot(block).currentByAxis.main;
  };
  expect(start(header + a + b)).toBe("a");
  expect(start(header + b + a)).toBe("b");
  expect(diffSpecJiku(header + a + b, header + b + a).blockChanges).toHaveLength(
    1,
  );
});
