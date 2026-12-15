import { expect, test } from "bun:test";
import { diffJikuAst, formatJikuCore, parseJikuCore } from "@jiku-lang/jiku/core";
import {
  formatSpecJikuSource,
  parseSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";

test("lexer comments attach to the next node or the same line", () => {
  const source = [
    "// about the page",
    '[spec C-1] "コメント"',
    "version = 1 // trailing",
    "",
    "// before block",
    '[[custom #a]] "A"',
    "x = [ // inside a list",
    "  1,",
    "]",
    "",
    "// at the end",
    "",
  ].join("\n");
  const { ast, diagnostics } = parseJikuCore(source);
  expect(diagnostics).toEqual([]);
  expect(ast.header?.comments).toEqual({ leading: [" about the page"] });
  expect(ast.properties[0]?.comments).toEqual({ trailing: " trailing" });
  expect(ast.blocks[0]?.comments).toEqual({ leading: [" before block"] });
  expect(ast.blocks[0]?.statements[0]?.comments).toEqual({
    leading: [" inside a list"],
  });
  expect(ast.trailingComments).toEqual([" at the end"]);
  expect(formatJikuCore(ast)).toBe(
    [
      "// about the page",
      '[spec C-1] "コメント"',
      "version = 1 // trailing",
      "",
      "// before block",
      '[[custom #a]] "A"',
      "// inside a list",
      "x = [1]",
      "",
      "// at the end",
      "",
    ].join("\n"),
  );
});

test("canonical output with comments is a fixed point and diff ignores comments", () => {
  const source = '// c\n[spec C-2] "T"\nversion = 1\n\n[[custom #a]] "A" // t\ny = 2\n';
  const once = formatJikuCore(parseJikuCore(source).ast);
  expect(formatJikuCore(parseJikuCore(once).ast)).toBe(once);
  const plain = '[spec C-2] "T"\nversion = 1\n\n[[custom #a]] "A"\ny = 2\n';
  const diff = diffJikuAst(parseJikuCore(plain).ast, parseJikuCore(source).ast);
  expect(diff.headerChanged).toBe(false);
  expect(diff.blockChanges).toEqual([]);
});

test("formatSpecJikuSource keeps comments through Layer 2 canonical output", () => {
  const source = [
    "// header note",
    '[spec C-3] "整形"',
    'doc_status = active // status note',
    "version = 1",
    "",
    "// plan note",
    '[[x-acme.gantt #plan]] "計画"',
    "// scale note",
    'scale = "week"',
    "",
    '[task #design] "設計"',
    "// days note",
    "days = 5",
    "",
  ].join("\n");
  const formatted = formatSpecJikuSource(source);
  expect(formatted).toBe(
    [
      "// header note",
      '[spec C-3] "整形"',
      "version = 1",
      "doc_status = active // status note",
      "",
      "// plan note",
      '[[x-acme.gantt #plan]] "計画"',
      "// scale note",
      'scale = "week"',
      "",
      '[task #design] "設計"',
      "// days note",
      "days = 5",
      "",
    ].join("\n"),
  );
  expect(formatSpecJikuSource(formatted)).toBe(formatted);
  expect(parseSpecJiku(formatted)).toEqual(parseSpecJiku(source));
});

test("comments whose node disappears move to the nearest container", () => {
  const source = [
    '[spec C-4] "移動"',
    "version = 1",
    "",
    '[[decision_table #t]] "表"',
    '| "A" => "B" |',
    "| --- => --- |",
    "// row note",
    '| "1" => "2" |',
    "",
  ].join("\n");
  const formatted = formatSpecJikuSource(source);
  expect(formatted).toContain("// row note");
  expect(formatSpecJikuSource(formatted)).toBe(formatted);
});
