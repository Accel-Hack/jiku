import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  diffJikuAst,
  formatJikuCore,
  parseJikuCore,
} from "@jiku-lang/jiku/core";

const FIXTURES_DIR = resolve(import.meta.dir, "../spec/conformance");

type ValidSectionExpectation = {
  kind?: string;
  id?: string;
  key?: string;
  title?: string;
  statementKinds: string[];
};

type ValidBlockExpectation = {
  type: string;
  id: string;
  title: string;
  statementKinds: string[];
  sections: ValidSectionExpectation[];
};

type ValidFixtureCase = {
  id: string;
  description: string;
  input: string;
  canonical: string;
  expected: {
    header: { specKey: string; title: string } | null;
    propertyKeys: string[];
    blocks: ValidBlockExpectation[];
  };
};

type InvalidFixtureCase = {
  id: string;
  description: string;
  input: string;
  expectedDiagnostics: Array<{ code: string; line: number; col: number }>;
};

type DiffFixtureCase = {
  id: string;
  description: string;
  before: string;
  after: string;
  expected: {
    headerChanged: boolean;
    blockOrderChanged: boolean;
    renamedBlocks: Array<{ id: string; from: string; to: string }>;
    movedBlocks: Array<{ id: string; fromIndex: number; toIndex: number }>;
    statementChangesByBlock?: Record<string, string[]>;
    tbdChanges: Array<{
      path: string;
      action: "added" | "resolved" | "updated";
      fromNote?: string;
      toNote?: string;
      resolvedValue?: string;
    }>;
    impactedRefs: string[];
  };
};

function loadJson<T>(filename: string): T {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, filename), "utf8")) as T;
}

describe("Jiku v1.0 language-agnostic conformance suite: valid", () => {
  const suite = loadJson<{
    specVersion: string;
    cases: ValidFixtureCase[];
  }>("valid.json");

  test("declares specVersion 1.0 and non-empty valid cases", () => {
    expect(suite.specVersion).toBe("1.0");
    expect(suite.cases.length).toBeGreaterThanOrEqual(10);
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const parsed = parseJikuCore(c.input);
      expect(parsed.diagnostics).toEqual([]);

      if (c.expected.header === null) {
        expect(parsed.ast.header).toBeUndefined();
      } else {
        expect(parsed.ast.header?.specKey).toBe(c.expected.header.specKey);
        expect(parsed.ast.header?.title).toBe(c.expected.header.title);
      }

      expect(parsed.ast.properties.map((p) => p.key.join("."))).toEqual(
        c.expected.propertyKeys,
      );

      const actualBlocks: ValidBlockExpectation[] = parsed.ast.blocks.map(
        (b) => ({
          type: b.type,
          id: b.id,
          title: b.title,
          statementKinds: b.statements.map((s) => s.kind),
          sections: b.sections.map((sec) => ({
            ...(sec.kind !== undefined ? { kind: sec.kind } : {}),
            ...(sec.id !== undefined ? { id: sec.id } : {}),
            ...(sec.key !== undefined ? { key: sec.key } : {}),
            ...(sec.title !== undefined ? { title: sec.title } : {}),
            statementKinds: sec.statements.map((s) => s.kind),
          })),
        }),
      );
      expect(actualBlocks).toEqual(c.expected.blocks);

      // Canonical formatting matches exact golden string and is strictly idempotent
      const formatted = formatJikuCore(parsed.ast);
      expect(formatted).toBe(c.canonical);

      const reparsed = parseJikuCore(formatted);
      expect(reparsed.diagnostics).toEqual([]);
      expect(formatJikuCore(reparsed.ast)).toBe(c.canonical);
    });
  }
});

describe("Jiku v1.0 language-agnostic conformance suite: invalid", () => {
  const suite = loadJson<{
    specVersion: string;
    cases: InvalidFixtureCase[];
  }>("invalid.json");

  test("declares specVersion 1.0 and covers lexical + parser diagnostics", () => {
    expect(suite.specVersion).toBe("1.0");
    expect(suite.cases.length).toBeGreaterThanOrEqual(18);
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const { diagnostics } = parseJikuCore(c.input);
      expect(diagnostics.length).toBeGreaterThanOrEqual(
        c.expectedDiagnostics.length,
      );
      for (const expected of c.expectedDiagnostics) {
        const matched = diagnostics.some(
          (d) =>
            d.code === expected.code &&
            d.span?.start.line === expected.line &&
            d.span?.start.col === expected.col,
        );
        expect(
          matched,
          `expected ${JSON.stringify(expected)}, got ${JSON.stringify(
            diagnostics.map((d) => ({
              code: d.code,
              line: d.span?.start.line,
              col: d.span?.start.col,
            })),
          )}`,
        ).toBe(true);
      }
    });
  }
});

describe("Jiku v1.0 language-agnostic conformance suite: diff", () => {
  const suite = loadJson<{
    specVersion: string;
    cases: DiffFixtureCase[];
  }>("diff.json");

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const before = parseJikuCore(c.before);
      const after = parseJikuCore(c.after);
      expect(before.diagnostics).toEqual([]);
      expect(after.diagnostics).toEqual([]);

      const diff = diffJikuAst(before.ast, after.ast);
      expect(diff.headerChanged).toBe(c.expected.headerChanged);
      expect(diff.blockOrderChanged).toBe(c.expected.blockOrderChanged);

      const renamedBlocks = diff.blockChanges.flatMap((b) =>
        b.renamed ? [{ id: b.id, from: b.renamed.from, to: b.renamed.to }] : [],
      );
      expect(renamedBlocks).toEqual(c.expected.renamedBlocks);

      const movedBlocks = diff.blockChanges.flatMap((b) =>
        b.moved
          ? [
              {
                id: b.id,
                fromIndex: b.moved.fromIndex,
                toIndex: b.moved.toIndex,
              },
            ]
          : [],
      );
      expect(movedBlocks).toEqual(c.expected.movedBlocks);

      if (c.expected.statementChangesByBlock) {
        for (const [blockId, expectedLines] of Object.entries(
          c.expected.statementChangesByBlock,
        )) {
          const blk = diff.blockChanges.find((b) => b.id === blockId);
          expect(blk?.statementChanges).toEqual(expectedLines);
        }
      }

      const sortTbds = <T extends { path: string }>(arr: T[]) =>
        [...arr].sort((a, b) => a.path.localeCompare(b.path));
      expect(sortTbds(diff.tbdChanges)).toEqual(
        sortTbds(c.expected.tbdChanges),
      );
      expect([...diff.impactedRefs].sort()).toEqual(
        [...c.expected.impactedRefs].sort(),
      );
    });
  }
});
