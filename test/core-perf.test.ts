import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { attachJikuComments, transferJikuComments } from "../src/core/comments";
import { parseJikuCore } from "../src/core/parser";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { collectExternalReferences } from "../src/specs/references";
import { lintSources } from "../src/tools/lint";
import { inspectLintPageDiagnostics } from "../src/tools/lint-page";

const root = resolve(import.meta.dir, "..");

describe("core, references, and lint performance guards", () => {
  test("collectExternalReferences caches results per document and invalidates when blocks change", () => {
    const doc = parseSpecJiku(`[spec REF-1] "外部参照キャッシュ"
version = 1

[[acceptance_criteria #ac]] "受入"
[scenario] "確認"
given = "前提"
when = "操作"
then = "結果"
ref = "ref://ok/guide"
`);
    const first = collectExternalReferences(doc);
    const second = collectExternalReferences(doc);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first[0]?.href).toBe("ref://ok/guide");
    expect(first[0]).toBe(second[0]);

    const mutatedDoc = doc as { blocks: typeof doc.blocks };
    mutatedDoc.blocks = [...doc.blocks];
    const third = collectExternalReferences(doc);
    expect(third).toEqual(first);
    expect(third[0]).not.toBe(first[0]);
  });

  test("attachJikuComments handles nested spans and transferJikuComments keeps fast-path and two-pointer scan", () => {
    type DocAst = ReturnType<typeof parseJikuCore>["ast"];
    const span = (startLine: number, endLine = startLine) => ({
      start: { line: startLine, col: 1, offset: 0 },
      end: { line: endLine, col: 10, offset: 10 },
    });

    const makeAst = (): DocAst => ({
      header: { specKey: "OV-1", title: "重複スパン", span: span(1, 1) },
      properties: [
        {
          kind: "property" as const,
          key: ["version"],
          value: { kind: "number" as const, value: 1 },
          span: span(2, 2),
        },
      ],
      blocks: [
        {
          type: "state_transitions",
          id: "outer",
          title: "外側",
          span: span(4, 12),
          statements: [
            {
              kind: "property" as const,
              key: ["a"],
              value: { kind: "string" as const, value: "1" },
              span: span(5, 5),
            },
            {
              kind: "property" as const,
              key: ["b"],
              value: { kind: "string" as const, value: "2" },
              span: span(7, 9),
            },
          ],
          sections: [],
        },
        {
          type: "state_transitions",
          id: "after",
          title: "後続",
          span: span(15, 15),
          statements: [],
          sections: [],
        },
      ],
    });

    const comments = [
      { text: "same-line-header", span: span(1), ownLine: false },
      { text: "same-line-inner", span: span(5), ownLine: false },
      { text: "own-inside-outer", span: span(6), ownLine: true },
      { text: "own-inside-multiline-stmt", span: span(8), ownLine: true },
      { text: "own-before-after", span: span(13), ownLine: true },
      { text: "eof-comment", span: span(20), ownLine: true },
    ];

    const sortedAst = makeAst();
    attachJikuComments(sortedAst, comments);
    expect(sortedAst.header?.comments?.trailing).toBe("same-line-header");
    expect(sortedAst.blocks[0]!.statements[0]!.comments?.trailing).toBe("same-line-inner");
    expect(sortedAst.blocks[0]!.comments?.leading).toEqual(["own-inside-outer"]);
    expect(sortedAst.blocks[0]!.statements[1]!.comments?.leading).toEqual([
      "own-inside-multiline-stmt",
    ]);
    expect(sortedAst.blocks[1]!.comments?.leading).toEqual(["own-before-after"]);
    expect(sortedAst.trailingComments).toEqual(["eof-comment"]);

    const unsortedAst = makeAst();
    attachJikuComments(unsortedAst, [...comments].reverse());
    expect(unsortedAst.header?.comments?.trailing).toBe("same-line-header");
    expect(unsortedAst.trailingComments).toEqual(["eof-comment"]);

    const plain = parseJikuCore(`[spec PLAIN-1] "コメントなし"
version = 1

[[decision_table #m]] "ルール"
| "k" => "v" |
| --- => --- |
| "a" => "b" |
`).ast;
    const target = structuredClone(plain);
    transferJikuComments(plain, target);
    expect(target.header?.comments).toBeUndefined();

    const commentsSrc = readFileSync(
      resolve(root, "native/jiku-core/src/comments.rs"),
      "utf8",
    );
    expect(commentsSrc).toContain("if !has_any_comments(source) {");
    expect(commentsSrc).toContain(
      "if is_sorted_by_start(&anchors) && is_sorted_by_line(comments) {",
    );
  });

  test("lintSources targetFiles scopes diagnostics while keeping cross-file anchors and duplicate-key checks", () => {
    const pageA = `[spec PAGE-A] "A"
version = 1

[[acceptance_criteria #ok]] "正常"
[scenario] "参照1"
given = "g"
when = "w"
then = "t"
ref = &PAGE-B#sec

[scenario] "参照2"
given = "g"
when = "w"
then = "t"
ref = &PAGE-B#missing
`;
    const pageB = `[spec PAGE-B] "B"
version = 1

[[acceptance_criteria #sec]] "B本文"
[scenario] "外部欠損"
given = "g"
when = "w"
then = "t"
ref = &NOWHERE#x
`;
    const pageDup = `[spec PAGE-A] "重複A"
version = 1

[[decision_table #dup]] "重複"
| "k" => "v" |
| --- => --- |
| "a" => "b" |
`;

    const inspectedB = inspectLintPageDiagnostics(pageB);
    expect(inspectedB.ok).toBe(true);
    if (inspectedB.ok) {
      expect(inspectedB.anchorSet?.has("sec")).toBe(true);
    }

    const onlyA = lintSources(
      [
        { file: "A.jiku", source: pageA },
        { file: "B.jiku", source: pageB },
        { file: "DUP.jiku", source: pageDup },
      ],
      { targetFiles: new Set(["A.jiku"]) },
    );
    expect(onlyA.diagnostics).toHaveLength(1);
    expect(onlyA.diagnostics[0]).toMatchObject({
      file: "A.jiku",
      code: "JIKU_REF_NOT_FOUND",
    });

    const onlyDup = lintSources(
      [
        { file: "A.jiku", source: pageA },
        { file: "B.jiku", source: pageB },
        { file: "DUP.jiku", source: pageDup },
      ],
      { targetFiles: new Set(["DUP.jiku"]) },
    );
    expect(onlyDup.diagnostics.map((d) => [d.file, d.code])).toEqual([
      ["DUP.jiku", "JIKU_DUPLICATE_SPEC_KEY"],
    ]);
  });
});
