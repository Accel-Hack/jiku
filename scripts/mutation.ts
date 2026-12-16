/**
 * Mutation check for the decisions the specification depends on.
 *
 * Each mutant breaks one rule in a scratch copy of the repository and runs the
 * test suite there. A mutant that the suite does not catch ("survived") means
 * the rule is untested, and the script fails.
 *
 *   bun scripts/mutation.ts            # every mutant
 *   bun scripts/mutation.ts lint-      # mutants whose id starts with "lint-"
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

export type Mutant = {
  id: string;
  /** The rule the mutant breaks, with the specification section that states it. */
  rule: string;
  file: string;
  from: string;
  to: string;
};

export const mutants: readonly Mutant[] = [
  {
    id: "lint-same-page-ref-severity",
    rule: "A missing anchor on the same page is an error (references.md 7 rule 2)",
    file: "src/tools/lint.ts",
    from: 'const severity = ref.key === page.key ? "error" : "warning";',
    to: 'const severity = ref.key !== page.key ? "error" : "warning";',
  },
  {
    id: "lint-partial-keeps-present-pages",
    rule: "With partial input, missing anchors on present pages are still reported (references.md 7 rule 4)",
    file: "src/tools/lint.ts",
    from: "if (!target && options.partial) continue;",
    to: "if (options.partial) continue;",
  },
  {
    id: "lint-duplicate-spec-key",
    rule: "spec_key is unique in the input set (references.md 7 rule 1)",
    file: "src/tools/lint.ts",
    from: "const existing = documents.get(page.key);",
    to: "const existing = undefined as LintedPage | undefined;",
  },
  {
    id: "merge-divergence",
    rule: "Values diverge only when all three pairwise comparisons differ (governance.md 4)",
    file: "src/specs/merge/block-merge.ts",
    from: "    !equalValue(current, proposal)\n",
    to: "    true\n",
  },
  {
    id: "lex-leading-zero",
    rule: "Numbers have no leading zero (grammar.md 3.2)",
    file: "src/core/lexer.ts",
    from: 'if (intPart.length > 1 && intPart.startsWith("0")) {',
    to: "if (false) {",
  },
  {
    id: "code-uri-parent-segment",
    rule: "code:// paths have no .. segment (references.md 4)",
    file: "src/specs/spec-uri.ts",
    from: 'seg === "." || seg === ".."',
    to: 'seg === "."',
  },
  {
    id: "code-uri-length",
    rule: "code:// URIs are at most 500 characters (references.md 4)",
    file: "src/specs/spec-uri.ts",
    from: "const maxCodeReferenceLength = 500;",
    to: "const maxCodeReferenceLength = 5000;",
  },
  {
    id: "input-strict-utf8",
    rule: "Input is strict UTF-8 (tooling.md T-7)",
    file: "src/tools/inputs.ts",
    from: "fatal: true",
    to: "fatal: false",
  },
  {
    id: "tbd-strict-by-default",
    rule: "Unresolved ? is rejected unless allowTbd is set (lowering.md 2.1)",
    file: "src/specs/jiku/document.ts",
    from: "options?.allowTbd ?? false",
    to: "options?.allowTbd ?? true",
  },
  {
    id: "diff-table-rows-in-order",
    rule: "Table rows are compared in order (governance.md 3)",
    file: "src/core/diff.ts",
    from: 'return "rows";',
    to: "return undefined;",
  },
  {
    id: "diff-edges-in-order",
    rule: "Edge statements are compared in source order (governance.md 3)",
    file: "src/core/diff.ts",
    from: 'return stmt.from.kind === "wildcard" ? "wildcard_edge" : "edge";',
    to: "return undefined;",
  },
  {
    id: "diff-spec-ordered-properties",
    rule: "Manifest-declared ordered properties are compared in source order by diffSpecJiku (governance.md 3)",
    file: "src/specs/jiku/document.ts",
    from: "orderedPropertyGroup: orderedSpecPropertyGroup,",
    to: "orderedPropertyGroup: undefined,",
  },
  {
    id: "extension-block-warning",
    rule: "Each extension block reports JIKU_EXTENSION_BLOCK (governance.md 2.3)",
    file: "src/specs/jiku/blocks/extension.ts",
    from: 'code: "JIKU_EXTENSION_BLOCK",',
    to: 'code: "JIKU_EXTENSION",',
  },
  {
    id: "canonical-trailing-comment",
    rule: "Canonical form keeps trailing comments (grammar.md 3.5 rule 8)",
    file: "src/core/formatter.ts",
    from: "if (trailing === undefined) return [...lines, text];",
    to: "return [...lines, text];",
  },
  {
    id: "report-well-formed-unicode",
    rule: "The JSON report writes unpaired surrogates as U+FFFD (tooling.md T-11)",
    file: "src/tools/diagnostics.ts",
    from: 'value.replace(loneSurrogate, "\\uFFFD")',
    to: "value",
  },
  {
    id: "edge-undirected-lookahead",
    rule: "Layer 1 recognizes -- as an undirected edge operator (grammar.md 3.3)",
    file: "src/core/parser.ts",
    from: 'if (tok.kind === "arrow" || tok.kind === "dash2") return true;',
    to: 'if (tok.kind === "arrow") return true;',
  },
  {
    id: "require-directed-edge",
    rule: "Directed-edge blocks reject undirected -- edges (lowering.md 4.4)",
    file: "src/specs/jiku/blocks/shared.ts",
    from: 'if (stmt.op === "->") return true;',
    to: "return true;",
  },
  {
    id: "data-model-columns-property",
    rule: "Physical data_model rejects columns = [...] property syntax (lowering.md 4.4)",
    file: "src/specs/jiku/blocks/data-model.ts",
    from: "if (tbl.columns !== undefined) {",
    to: "if (false) {",
  },
  {
    id: "ref-max-length-500",
    rule: "ref:// URIs are at most 500 characters (references.md 5.1).",
    file: "src/specs/spec-uri.ts",
    from: "href.length > maxExternalReferenceLength ||",
    to: "href.length > maxExternalReferenceLength + 1 ||",
  },
  {
    id: "ref-extended-check",
    rule: "General reference fields accept ref:// URIs via isExtendedReference (references.md 6).",
    file: "src/specs/spec-uri.ts",
    from: "parseExternalReference(href) !== undefined ||",
    to: "false ||",
  },
  {
    id: "wave3-references-external-cache",
    rule: "collectExternalReferences reuses WeakMap-cached parsed references for the same document.",
    file: "src/specs/references.ts",
    from: "  const cached = externalReferencesCache.get(document);\n  if (cached && cached.blocksRef === document.blocks) return [...cached.result];",
    to: "  const cached = externalReferencesCache.get(document);\n  if (false && cached && cached.blocksRef === document.blocks) return [...cached.result];",
  },
  {
    id: "wave3-comments-fast-path",
    rule: "transferJikuComments skips AST matching and formatting when source has no comments.",
    file: "src/core/comments.ts",
    from: "  if (!hasAnyComments(source)) return;",
    to: "  if (false) return;",
  },
  {
    id: "wave3-comments-two-pointer",
    rule: "attachJikuComments uses the O(C + A) active-stack scan on sorted anchors and comments.",
    file: "src/core/comments.ts",
    from: "  if (isSortedByStart(anchors) && isSortedByLine(comments)) {",
    to: "  if (false) {",
  },
  {
    id: "wave3-diff-tbd-scope",
    rule: "diffJikuAst passes scoped TBD targets to collectAstTbdsAndValues instead of formatting unrelated values.",
    file: "src/core/diff.ts",
    from: "    targetScopes: prevMeta.tbds.size > 0 ? prevMeta.scopes : undefined,",
    to: "    targetScopes: undefined,",
  },
  {
    id: "wave3-lint-target-files",
    rule: "lintSources restricts diagnostics and reference checks to options.targetFiles when provided.",
    file: "src/tools/lint.ts",
    from: "    if (targetFiles && !targetFiles.has(file)) continue;",
    to: "    if (false && targetFiles && !targetFiles.has(file)) continue;",
  },
  {
    id: "wave3-lsp-target-files",
    rule: "JikuLanguageServer passes targetFiles to lintSources so only the active file is checked.",
    file: "src/tools/lsp.ts",
    from: "    return lintSources(sources, { partial, targetFiles: new Set([self]) }, this.inspectFor(self, uri, text))",
    to: "    return lintSources(sources, { partial }, this.inspectFor(self, uri, text))",
  },
  {
    id: "logic-decision-conflict-unique",
    rule: "Under hit_policy = unique, overlapping rows trigger decision_table_conflict (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: '  if (policy !== "unique" && policy !== "any") return [];',
    to: '  if (policy !== "any") return [];',
  },
  {
    id: "logic-decision-conflict-any-outcomes",
    rule: "Under hit_policy = any, overlapping rows with identical outcomes do not trigger decision_table_conflict (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: '        policy === "any" &&\n        JSON.stringify(ruleA.outcomes) === JSON.stringify(ruleB.outcomes)',
    to: '        policy === "any" &&\n        false',
  },
  {
    id: "logic-decision-wildcard-intersect",
    rule: "Decision-table conflict intersection treats wildcard '*' as matching any concrete cell value (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: '    if (a === "*") {\n      witness[i] = b === "*" ? "*" : (b[0] ?? "");',
    to: '    if (false) {\n      witness[i] = b === "*" ? "*" : (b[0] ?? "");',
  },
  {
    id: "logic-decision-multivalue-match",
    rule: "Multi-value decision table list cells match any member value (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "    if (!normalized.includes(selected)) return false;",
    to: "    if (normalized[0] !== selected) return false;",
  },
  {
    id: "logic-decision-domain-gap-lint",
    rule: "decision_table with full condition_domains reports uncovered combinations as decision_table_gap (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "          if (gaps.checked && gaps.uncoveredCount > 0) {",
    to: "          if (false && gaps.checked && gaps.uncoveredCount > 0) {",
  },
  {
    id: "logic-state-declared-invariant-lint",
    rule: "Declared state_transitions [invariant #id] violations are reported as state_invariant_violation (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: "  const invariants = mergeInvariants(\n    declaredStateMachineInvariants(block),\n    options.invariants,\n  );",
    to: "  const invariants = mergeInvariants(\n    [],\n    options.invariants,\n  );",
  },
  {
    id: "logic-api-example-schema-lint",
    rule: "api_operation / event_contract example payloads are validated against their paired JSON Schema (lowering.md 6).",
    file: "src/specs/json-schema-check.ts",
    from: '    if (\n      allowed.length > 0 &&\n      !allowed.some((expected) => matchesJsonSchemaType(value, expected))\n    ) {',
    to: "    if (false) {",
  },
  {
    id: "logic-cross-page-lint-wired",
    rule: "lintSources executes cross-page acceptance_case_mismatch and glossary_avoid_term checks across the project (lowering.md 6).",
    file: "src/tools/lint.ts",
    from: "      ? inspectCrossPageLintDiagnostics(pageList.map((p) => p.crossPage))",
    to: "      ? {}",
  },
  {
    id: "logic-state-creation-null-start",
    rule: "Axes declaring creation_transitions start BFS exploration from pre-creation null (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "    initialAxes[axis.id] = axis.creations.length > 0 ? null : axis.initial;",
    to: "    initialAxes[axis.id] = axis.initial;",
  },
  {
    id: "logic-state-requires-axes-enforced",
    rule: "State-machine BFS exploration enforces requires.axes cross-axis constraints (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {\n    const actual = currentByAxis[axisId] ?? null;\n    if (!actual || !expectedStates.includes(actual)) return false;\n  }",
    to: "  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {\n    const actual = currentByAxis[axisId] ?? null;\n    if (false && (!actual || !expectedStates.includes(actual))) return false;\n  }",
  },
  {
    id: "logic-state-invariant-counterexample",
    rule: "analyzeStateMachine reports shortest counterexample traces for forbidden-state invariants (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "      if (matchesForbiddenInvariant(inv, current.axes, fixedFlags, currentDynamicFlags)) {",
    to: "      if (false && matchesForbiddenInvariant(inv, current.axes, fixedFlags, currentDynamicFlags)) {",
  },
  {
    id: "logic-state-unreachable-lint",
    rule: "Multi-axis state_transitions unreachable transitions are reported as state_unreachable_transition (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "          const analysis = analyzeStateMachine(block);\n          if (!analysis.truncated) {",
    to: "          const analysis = analyzeStateMachine(block);\n          if (false && !analysis.truncated) {",
  },
  {
    id: "logic-acceptance-case-mismatch",
    rule: "Same-page acceptance_criteria cases inconsistent with referenced decision_table trigger acceptance_case_mismatch (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: '        result.targetSpecKey !== doc.spec_key ||\n        result.status === "pass" ||\n        result.status === "skipped"',
    to: "        true",
  },
  {
    id: "logic-acceptance-ref-fallback",
    rule: "verifyAcceptanceAgainstDecisionTables falls back to scenario.ref when case.requirement_ref does not point to a decision_table.",
    file: "src/specs/logic.ts",
    from: "        const candidateRefs = [\n          testCase.requirement_ref,\n          scenario.ref,\n        ].filter((href): href is string => Boolean(href));",
    to: "        const candidateRefs = [\n          testCase.requirement_ref,\n        ].filter((href): href is string => Boolean(href));",
  },
  {
    id: "logic-behavior-diff-changed-outcomes",
    rule: "diffDecisionTableBehavior reports input combinations whose evaluated outcomes changed (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "        JSON.stringify(prev.outcomes) !== JSON.stringify(next.outcomes)",
    to: "        false",
  },
  {
    id: "logic-export-well-formed-unicode",
    rule: "formatTestOracleJson replaces unpaired UTF-16 surrogates with U+FFFD (tooling.md T-11).",
    file: "src/tools/export-cases.ts",
    from: '        ? value.replace(loneSurrogate, "\\uFFFD")',
    to: "        ? value",
  },
  {
    id: "lsp-span-ref-not-found",
    rule: "lintSources attaches source spans to JIKU_REF_NOT_FOUND diagnostics.",
    file: "src/tools/lint.ts",
    from: "          ...(ref.span ? { span: ref.span } : {}),",
    to: "          ...(false && ref.span ? { span: ref.span } : {}),",
  },
  {
    id: "lsp-span-duplicate-key",
    rule: "lintSources attaches header spans to JIKU_DUPLICATE_SPEC_KEY diagnostics.",
    file: "src/tools/lint.ts",
    from: "          ...(page.headerSpan ? { span: page.headerSpan } : {}),",
    to: "          ...(false && page.headerSpan ? { span: page.headerSpan } : {}),",
  },
  {
    id: "lsp-config-reject-glob",
    rule: "jiku.json rejects glob patterns in inputs to preserve explicit non-recursive input lists (rationale.md §2.7).",
    file: "src/tools/config.ts",
    from: '    if (item.includes("*") || item.includes("?")) {',
    to: "    if (false) {",
  },
  {
    id: "lsp-rename-validate-id",
    rule: "LSP rename rejects invalid Jiku identifiers before producing workspace edits.",
    file: "src/tools/lsp-intelligence.ts",
    from: "  if (isSpecKey ? !VALID_SPEC_KEY_RE.test(newName) : !VALID_ID_RE.test(newName)) {",
    to: "  if (false) {",
  },
  {
    id: "lsp-definition-resolve",
    rule: "LSP definition resolves cross-page references to their declared anchor location.",
    file: "src/tools/lsp-intelligence.ts",
    from: "  return { uri: def.uri, range: def.nameRange };",
    to: "  return null;",
  },
  {
    id: "editor-preview-renderer-find",
    rule: "VS Code client resolves src/visual/preview.ts adjacent to the discovered language server.",
    file: "editors/vscode/client.js",
    from: '  const candidate = resolve(dirname(serverPath), "..", "visual", "preview.ts");',
    to: '  const candidate = resolve(dirname(serverPath), "..", "visual", "nonexistent.ts");',
  },
  {
    id: "editor-preview-error-fallback",
    rule: "VS Code live preview renders a safe error message panel when Jiku validation fails.",
    file: "editors/vscode/extension.js",
    from: "        entry.panel.webview.html = previewErrorHtml(error instanceof Error ? error.message : String(error));",
    to: '        entry.panel.webview.html = "";',
  },
  {
    id: "cli-usage-exit-2",
    rule: "Unknown CLI subcommands exit with status 2 and write nothing to stdout (tooling.md T-2, T-3).",
    file: "src/cli.ts",
    from: '      default:\n        io.stderr(`${formatCliMessage("unknown_command", locale, { command })}\\n`);\n        return 2;',
    to: '      default:\n        io.stderr(`${formatCliMessage("unknown_command", locale, { command })}\\n`);\n        return 1;',
  },
  {
    id: "cli-tbd-strict-exit-1",
    rule: "jiku tbd --strict fails with exit code 1 when unresolved TBDs or open questions exist.",
    file: "src/cli.ts",
    from: "        return strict && report.totalCount > 0 ? 1 : 0;",
    to: "        return 0;",
  },
  {
    id: "cli-diff-has-changes",
    rule: "diffSpecSources omits pages with formatting/comment-only differences.",
    file: "src/tools/diff.ts",
    from: "    if (hasSemanticChanges(semantic) || behavior) {",
    to: "    if (true) {",
  },
  {
    id: "bridge-openapi-drift-missing",
    rule: "detectOpenApiDrift reports response_mismatch when a spec response status is missing from OpenAPI.",
    file: "src/tools/drift.ts",
    from: "      if (!actualStatuses.has(status)) {",
    to: "      if (false) {",
  },
  {
    id: "bridge-sql-drift-nullable",
    rule: "detectSqlDdlDrift reports column_mismatch when SQL DDL column nullability diverges from the spec.",
    file: "src/tools/drift.ts",
    from: "      if (sc.nullable !== ac.nullable) {",
    to: "      if (false) {",
  },
  {
    id: "bridge-oracle-negative-reject",
    rule: "verifyStateMachineImplementation fails when an implementation allows a negative blocked transition.",
    file: "src/tools/oracle-runner.ts",
    from: "    if (res.ok) {",
    to: "    if (false) {",
  },
  {
    id: "bridge-code-ref-line-bounds",
    rule: "checkCodeReferences reports JIKU_CODE_REF_OUT_OF_RANGE when a code:// line reference exceeds the target file length.",
    file: "src/tools/code-refs.ts",
    from: "        (maxLine !== undefined && maxLine > lines)",
    to: "        false",
  },
  {
    id: "plugin-validator-emit",
    rule: "lintSources runs registered Layer 4 extensionValidators and reports JIKU_EXTENSION_INVALID diagnostics.",
    file: "src/tools/lint.ts",
    from: "    if (options.extensionValidators && page.extensionBlocks) {",
    to: "    if (false && options.extensionValidators && page.extensionBlocks) {",
  },
];

const root = resolve(import.meta.dir, "..");

function trackedFiles(): string[] {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  if (listed.status !== 0) throw new Error(listed.stderr);
  return listed.stdout.split("\0").filter(Boolean);
}

/** A copy of the tracked files that shares node_modules with the repository. */
function scratchCopy(): string {
  const work = join(root, ".work");
  mkdirSync(work, { recursive: true });
  const dir = mkdtempSync(join(work, "mutation-"));
  for (const file of trackedFiles()) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
  return dir;
}

function main() {
  const prefix = process.argv[2] ?? "";
  const selected = mutants.filter((m) => m.id.startsWith(prefix));
  if (selected.length === 0) throw new Error(`no mutant matches ${prefix}`);
  const dir = scratchCopy();
  const survived: Mutant[] = [];
  try {
    // A broken scratch environment must not count as detection.
    const testArgs = ["test", "--path-ignore-patterns", "**/mutation.test.ts", "./test"];
    const baseline = spawnSync("bun", testArgs, { cwd: dir, encoding: "utf8" });
    if (baseline.status !== 0) throw new Error("Mutation baseline failed:\n" + baseline.stderr);
    for (const mutant of selected) {
      const path = join(dir, mutant.file);
      const original = readFileSync(path, "utf8");
      const count = original.split(mutant.from).length - 1;
      if (count !== 1) throw new Error(`${mutant.id}: expected one match in ${mutant.file}, found ${count}`);
      writeFileSync(path, original.replace(mutant.from, mutant.to));
      try {
        // The fixture-integrity test checks the unmodified source and would kill every mutant.
        // Expected failures can print entire rendered documents. Only the exit status is used.
        const run = spawnSync("bun", testArgs, { cwd: dir, stdio: "ignore" });
        if (run.error || run.status === null) throw run.error ?? new Error("Mutation test process interrupted");
        const caught = run.status !== 0;
        console.log(`${caught ? "caught  " : "SURVIVED"} ${mutant.id}: ${mutant.rule}`);
        if (!caught) survived.push(mutant);
      } finally {
        writeFileSync(path, original);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`${selected.length - survived.length}/${selected.length} mutants caught`);
  if (survived.length > 0) process.exit(1);
}

if (import.meta.main) main();
