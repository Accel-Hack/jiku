import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  diffJikuAst,
  formatJikuCore,
  type JikuSemanticDiff,
  parseJikuCore,
} from "@jiku-lang/jiku/core";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { collectSpecLintWarnings, type SpecLintWarning } from "@jiku-lang/jiku/lint";
import {
  type AcceptanceDecisionCheckStatus,
  analyzeStateMachine,
  diffSpecBehavior,
  extractSpecTestOracle,
  type StateMachineInvariant,
  verifyAcceptanceAgainstDecisionTables,
} from "@jiku-lang/jiku/logic";
import { availableMergeActions, mergeSpecDocuments, type SpecMergeConflict } from "@jiku-lang/jiku/merge";
import { blockManifest, blockTypesByPack } from "@jiku-lang/jiku/block-manifest";
import { documentJsonSchema, specBlockTypes } from "@jiku-lang/jiku/document-json-schema";
import { formatSpecJiku, parseSpecJiku, validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const SPEC_DIR = resolve(import.meta.dir, "../spec");
const FIXTURES_DIR = resolve(SPEC_DIR, "conformance");
const CORE_DIR = resolve(import.meta.dir, "../src/core");

// Codes emitted only behind lookahead guards in src/core/parser.ts that always hold via parseStatement().
const DEFENSIVE_LAYER1_CODES = new Set([
  "JIKU_PARSE_LIST_OPEN",
  "JIKU_PARSE_OBJECT_OPEN",
  "JIKU_PARSE_PROP_EQ",
  "JIKU_PARSE_TUPLE_OPEN",
]);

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
  expected: JikuSemanticDiff;
};

type MergeSource = string | Record<string, unknown> | null;

type MergeFixtureCase = {
  id: string;
  description: string;
  base: MergeSource;
  proposal: Exclude<MergeSource, null>;
  current: MergeSource;
  expected: { result: string; conflicts: SpecMergeConflict[] };
};

type LintFixtureCase = {
  id: string;
  description: string;
  input: string;
  expectedWarnings: Array<Omit<SpecLintWarning, "message" | "blockTitle">>;
};

function loadJson<T>(filename: string): T {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, filename), "utf8")) as T;
}

describe("Jiku v1.0 language-agnostic conformance suite: core/valid", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: ValidFixtureCase[];
  }>("core/valid.json");

  test("declares specVersion 1.0 and non-empty valid cases", () => {
    expect(suite.specVersion).toBe("1.0");
    expect(suite.layer).toBe("L1-core");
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

describe("Jiku v1.0 language-agnostic conformance suite: core/invalid", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: InvalidFixtureCase[];
  }>("core/invalid.json");

  test("declares specVersion 1.0 and covers lexical + parser diagnostics", () => {
    expect(suite.specVersion).toBe("1.0");
    expect(suite.layer).toBe("L1-core");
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

describe("Jiku v1.0 language-agnostic conformance suite: core/diff", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: DiffFixtureCase[];
  }>("core/diff.json");

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const before = parseJikuCore(c.before);
      const after = parseJikuCore(c.after);
      expect(before.diagnostics).toEqual([]);
      expect(after.diagnostics).toEqual([]);
      expect(diffJikuAst(before.ast, after.ast)).toEqual(c.expected);
    });
  }
});

describe("Jiku v1.0 language-agnostic conformance suite: protocol/merge", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: MergeFixtureCase[];
  }>("protocol/merge.json");
  const toDocument = (source: MergeSource) =>
    source === null
      ? null
      : typeof source === "string"
        ? parseSpecJiku(source)
        : (source as unknown as SpecDocument);

  test("declares specVersion 1.0 and covers every conflict kind", () => {
    expect(suite.specVersion).toBe("1.0");
    const kinds = new Set(
      suite.cases.flatMap((c) => c.expected.conflicts.map((x) => x.kind)),
    );
    for (const kind of ["page-created", "page-removed", "invalid-source", "invalid-result", "title", "order", "block"]) {
      expect(kinds.has(kind as SpecMergeConflict["kind"])).toBe(true);
    }
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const merged = mergeSpecDocuments(
        toDocument(c.base),
        toDocument(c.proposal)!,
        toDocument(c.current),
      );
      expect(formatSpecJiku(merged.result)).toBe(c.expected.result);
      expect(merged.conflicts).toEqual(c.expected.conflicts);
      if (c.expected.conflicts.some((conflict) => conflict.kind === "invalid-result")) {
        const actions = availableMergeActions({
          key: merged.result.spec_key,
          proposal: toDocument(c.proposal),
          current: toDocument(c.current),
          ...merged,
        });
        expect(actions).toEqual(["keep_proposal", "keep_current"]);
      }
    });
  }
});

describe("Jiku v1.0 language-agnostic conformance suite: catalog/lint", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: LintFixtureCase[];
  }>("catalog/lint.json");
  const sortKey = (w: object) => JSON.stringify(w);
  const normalize = (warnings: object[]) =>
    warnings.map((w) => JSON.parse(sortKey(w))).sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));

  test("declares specVersion 1.0 and covers all 21 rules", () => {
    expect(suite.specVersion).toBe("1.0");
    const rules = new Set(suite.cases.flatMap((c) => c.expectedWarnings.map((w) => w.rule)));
    expect(rules.size).toBe(21);
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const warnings = collectSpecLintWarnings(parseSpecJiku(c.input)).map(
        ({ message: _message, blockTitle: _title, ...rest }) => rest,
      );
      expect(normalize(warnings)).toEqual(normalize(c.expectedWarnings));
    });
  }
});

type LogicStateAnalysisCase = {
  id: string;
  kind: "state_analysis";
  description: string;
  input: string;
  blockId: string;
  invariants?: StateMachineInvariant[];
  expected: {
    reachableStateCount: number;
    truncated: boolean;
    reachableByAxis: Record<string, string[]>;
    unreachableByAxis: Record<string, string[]>;
    unreachableTransitionKeys: string[];
    deadlockSnapshots: Record<string, string | null>[];
    invariantViolations: Array<{
      invariantId: string;
      snapshot: Record<string, string | null>;
      trace: Array<{
        axisId: string;
        kind: "create" | "transition";
        from: string | null;
        to: string;
        event: string;
      }>;
    }>;
  };
};

type LogicAcceptanceCheckCase = {
  id: string;
  kind: "acceptance_check";
  description: string;
  input: string;
  expected: {
    checkedCases: number;
    passedCount: number;
    failedCount: number;
    skippedCount: number;
    statuses: Array<{ caseId: string; status: AcceptanceDecisionCheckStatus }>;
  };
};

type LogicBehaviorDiffCase = {
  id: string;
  kind: "behavior_diff";
  description: string;
  before: string;
  after: string;
  expected: {
    decisionTableChangedInputs: string[][];
    decisionTableNewlyCovered: string[][];
    decisionTableNewlyUncovered: string[][];
    stateMachineResolvedUnreachableKeys: string[];
    stateMachineResolvedDeadlockCount: number;
    permissionChanges: Array<{
      action: string;
      roleId: string;
      kind: string;
      beforeLevel?: string;
      afterLevel?: string;
    }>;
  };
};

type LogicTestOracleCase = {
  id: string;
  kind: "test_oracle";
  description: string;
  input: string;
  expected: {
    decisionTableCount: number;
    coveringTraceTargets: string[];
    negativeCaseEvents: string[];
    acceptanceCaseIds: string[];
    permissionCheckCount: number;
  };
};

type LogicFixtureCase =
  | LogicStateAnalysisCase
  | LogicAcceptanceCheckCase
  | LogicBehaviorDiffCase
  | LogicTestOracleCase;

describe("Jiku v1.0 language-agnostic conformance suite: catalog/logic", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: LogicFixtureCase[];
  }>("catalog/logic.json");

  test("declares specVersion 1.0 and covers all 4 declarative logic kinds", () => {
    expect(suite.specVersion).toBe("1.0");
    expect(suite.layer).toBe("L3-catalog");
    const kinds = new Set(suite.cases.map((c) => c.kind));
    expect([...kinds].sort()).toEqual([
      "acceptance_check",
      "behavior_diff",
      "state_analysis",
      "test_oracle",
    ]);
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      if (c.kind === "state_analysis") {
        const doc = parseSpecJiku(c.input);
        const block = doc.blocks.find((b) => b.id === c.blockId);
        if (!block || block.type !== "state_transitions") {
          throw new Error(`missing state_transitions block #${c.blockId}`);
        }
        const result = analyzeStateMachine(block, { invariants: c.invariants });
        expect(result.reachableStateCount).toBe(c.expected.reachableStateCount);
        expect(result.truncated).toBe(c.expected.truncated);
        expect(result.reachableByAxis).toEqual(c.expected.reachableByAxis);
        expect(result.unreachableByAxis).toEqual(c.expected.unreachableByAxis);
        expect(result.unreachableTransitions.map((t) => t.key)).toEqual(
          c.expected.unreachableTransitionKeys,
        );
        expect(result.deadlockSnapshots).toEqual(c.expected.deadlockSnapshots);
        expect(
          result.invariantViolations.map(({ invariantId, snapshot, trace }) => ({
            invariantId,
            snapshot,
            trace,
          })),
        ).toEqual(c.expected.invariantViolations);
      } else if (c.kind === "acceptance_check") {
        const report = verifyAcceptanceAgainstDecisionTables(
          parseSpecJiku(c.input),
        );
        expect(report.checkedCases).toBe(c.expected.checkedCases);
        expect(report.passedCount).toBe(c.expected.passedCount);
        expect(report.failedCount).toBe(c.expected.failedCount);
        expect(report.skippedCount).toBe(c.expected.skippedCount);
        expect(
          report.results.map(({ caseId, status }) => ({ caseId, status })),
        ).toEqual(c.expected.statuses);
      } else if (c.kind === "behavior_diff") {
        const diff = diffSpecBehavior(
          parseSpecJiku(c.before),
          parseSpecJiku(c.after),
        );
        expect(
          diff.decisionTables[0]?.changedOutcomes.map((x) => x.inputs) ?? [],
        ).toEqual(c.expected.decisionTableChangedInputs);
        expect(
          diff.decisionTables[0]?.newlyCovered.map((x) => x.inputs) ?? [],
        ).toEqual(c.expected.decisionTableNewlyCovered);
        expect(
          diff.decisionTables[0]?.newlyUncovered.map((x) => x.inputs) ?? [],
        ).toEqual(c.expected.decisionTableNewlyUncovered);
        expect(
          diff.stateMachines[0]?.resolvedUnreachableTransitions.map(
            (t) => t.key,
          ) ?? [],
        ).toEqual(c.expected.stateMachineResolvedUnreachableKeys);
        expect(diff.stateMachines[0]?.resolvedDeadlocks.length ?? 0).toBe(
          c.expected.stateMachineResolvedDeadlockCount,
        );
        expect(diff.permissionMatrices[0]?.changes ?? []).toEqual(
          c.expected.permissionChanges as never,
        );
      } else {
        const oracle = extractSpecTestOracle(parseSpecJiku(c.input));
        expect(oracle.decisionTables).toHaveLength(
          c.expected.decisionTableCount,
        );
        expect(
          oracle.stateMachines[0]?.coveringTraces.map((t) => t.target) ?? [],
        ).toEqual(c.expected.coveringTraceTargets);
        expect(
          oracle.stateMachines[0]?.negativeCases.map((n) => n.event) ?? [],
        ).toEqual(c.expected.negativeCaseEvents);
        expect(oracle.acceptanceCases.map((a) => a.caseId)).toEqual(
          c.expected.acceptanceCaseIds,
        );
        expect(oracle.permissionChecks).toHaveLength(
          c.expected.permissionCheckCount,
        );
      }
    });
  }
});

describe("Jiku v1.0 Layer 1 diagnostic coverage and cross-language positions", () => {
  const suite = loadJson<{
    specVersion: string;
    cases: InvalidFixtureCase[];
  }>("core/invalid.json");

  test("covers every reachable JIKU_LEX_* and JIKU_PARSE_* code", () => {
    const coreSource =
      readFileSync(join(CORE_DIR, "lexer.ts"), "utf8") +
      readFileSync(join(CORE_DIR, "parser.ts"), "utf8");
    const allCodes = new Set(
      [...coreSource.matchAll(/"(JIKU_(?:LEX|PARSE)_[A-Z0-9_]+)"/g)].map(
        (m) => m[1]!,
      ),
    );
    const testedCodes = new Set(
      suite.cases.flatMap((c) => c.expectedDiagnostics.map((d) => d.code)),
    );
    const missing = [...allCodes]
      .filter((c) => !testedCodes.has(c) && !DEFENSIVE_LAYER1_CODES.has(c))
      .sort();
    expect(missing).toEqual([]);
    const staleDefensive = [...DEFENSIVE_LAYER1_CODES]
      .filter((c) => !allCodes.has(c) || testedCodes.has(c))
      .sort();
    expect(staleDefensive).toEqual([]);
  });

  test("keeps text before expected error columns strictly ASCII for unit neutrality", () => {
    for (const c of suite.cases) {
      const lines = c.input.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
      for (const expected of c.expectedDiagnostics) {
        const lineText = lines[expected.line - 1] ?? "";
        const prefix = lineText.slice(0, expected.col - 1);
        expect(
          /^[\x00-\x7f]*$/.test(prefix),
          `${c.id} line ${expected.line} col ${expected.col} has non-ASCII prefix: ${JSON.stringify(prefix)}`,
        ).toBe(true);
      }
    }
  });
});

type Layer2ValidFixtureCase = {
  id: string;
  description: string;
  input: string;
  allowTbd: boolean;
  expectedTbdPaths?: string[];
  expectedDocument: Record<string, unknown>;
};

type Layer2InvalidFixtureCase = {
  id: string;
  description: string;
  input: string;
  allowTbd: boolean;
  expectedCodes: string[];
};

describe("Jiku v1.0 language-agnostic conformance suite: catalog/valid", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: Layer2ValidFixtureCase[];
  }>("catalog/valid.json");

  test("declares specVersion 1.0", () => {
    expect(suite.specVersion).toBe("1.0");
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const res = validateSpecJiku(c.input, { allowTbd: c.allowTbd });
      expect(res.valid).toBe(true);
      expect(res.document).toEqual(c.expectedDocument as never);
      if (c.expectedTbdPaths) {
        expect(res.tbdItems.map((t) => t.path)).toEqual(c.expectedTbdPaths);
      }
      if (!c.allowTbd && res.document) {
        const roundTripped = validateSpecJiku(formatSpecJiku(res.document), {
          allowTbd: false,
        });
        expect(roundTripped.valid).toBe(true);
        expect(roundTripped.document).toEqual(res.document);
      }
    });
  }
});

describe("Jiku v1.0 language-agnostic conformance suite: catalog/invalid", () => {
  const suite = loadJson<{
    specVersion: string;
    layer: string;
    cases: Layer2InvalidFixtureCase[];
  }>("catalog/invalid.json");

  test("declares specVersion 1.0", () => {
    expect(suite.specVersion).toBe("1.0");
  });

  for (const c of suite.cases) {
    test(`${c.id}: ${c.description}`, () => {
      const res = validateSpecJiku(c.input, { allowTbd: c.allowTbd });
      expect(res.valid).toBe(false);
      const actualCodes = new Set(res.diagnostics.map((d) => d.code));
      for (const code of c.expectedCodes) {
        expect(
          actualCodes.has(code),
          `expected ${code}, got ${JSON.stringify([...actualCodes])}`,
        ).toBe(true);
      }
    });
  }
});

test("spec/document.schema.json matches generated documentJsonSchema", () => {
  const onDisk = readFileSync(join(SPEC_DIR, "document.schema.json"), "utf8");
  expect(onDisk).toBe(`${JSON.stringify(documentJsonSchema, null, 2)}\n`);
});

test("blockManifest partitions every standard block into base, software, and embedded packs", () => {
  const manifestTypes = blockManifest.map((entry) => entry.type).sort();
  expect(manifestTypes).toEqual([...specBlockTypes].sort());
  expect(blockTypesByPack("base").length).toBe(15);
  expect(blockTypesByPack("software").length).toBe(24);
  expect(blockTypesByPack("embedded").length).toBe(1);
});
