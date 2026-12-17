/**
 * Mutation check for the decisions the specification depends on.
 *
 * - `bun scripts/mutation.ts [prefix]`        # TS host/protocol/tooling mutants (runs `bun test`)
 * - `bun scripts/mutation.ts --rust [prefix]` # Rust SSOT mutants in native/jiku-core & native/jiku-engine (runs `cargo test`)
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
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

/** TypeScript host/protocol/adapter/tooling mutants executed against `bun test`. */
export const mutants: readonly Mutant[] = [
  {
    id: "regression-partial",
    rule: "Strict generation refuses partial coverage.",
    file: "src/tools/regression.ts",
    from: "if (requireAll && skipped.length)",
    to: "if (false && skipped.length)",
  },
  {
    id: "unmatched-protection",
    rule: "Unmatched state machines still contribute approved guards.",
    file: "src/tools/review.ts",
    from: "contractChanges(block, null)",
    to: "[] as ReturnType<typeof contractChanges>",
  },
  {
    id: "regression-baseline",
    rule: "Generated tests preserve approved outcomes.",
    file: "src/tools/regression.ts",
    from: '"beforeOutcomes" in row ? row.beforeOutcomes : []',
    to: '"afterOutcomes" in row ? row.afterOutcomes : []',
  },
  {
    id: "regression-incomplete",
    rule: "Incomplete comparisons cannot yield a passing suite.",
    file: "src/tools/regression.ts",
    from: "!diff.review.complete || cases.length === 0",
    to: "cases.length === 0",
  },
  {
    id: "approved-guard",
    rule: "Deleting a protection cannot hide an old invariant violation.",
    file: "src/tools/review.ts",
    from: "contractChanges(old, block)",
    to: "[] as ReturnType<typeof contractChanges>",
  },
  {
    id: "approved-grant",
    rule: "New grants require a distinct review reason.",
    file: "src/tools/review.ts",
    from: 'grant ? "permission_escalated"',
    to: 'false ? "permission_escalated"',
  },
  {
    id: "review-action-comparable",
    rule: "A required comparison blocks incomplete reviews (review Action).",
    file: ".github/actions/jiku-diff/summary.mjs",
    from: "process.env.REQUIRE_COMPARABLE === \"true\"",
    to: "false",
  },
  {
    id: "review-warning-exit",
    rule: "Strict lint rejects warnings (CLI).",
    file: "src/cli.ts",
    from: "failOnWarnings && warnings.length > 0",
    to: "false",
  },
  {
    id: "review-oracle-empty",
    rule: "Empty oracle runs cannot establish coverage (oracle runner).",
    file: "src/tools/oracle-runner.ts",
    from: "if (report.total === 0)",
    to: "if (false)",
  },
  {
    id: "review-oracle-partial",
    rule: "Strict oracle suites must cover every target (oracle runner).",
    file: "src/tools/oracle-runner.ts",
    from: "options.requireAll && report.unchecked?.length",
    to: "false",
  },
  {
    id: "review-comparison-limit",
    rule: "An incomparable decision table cannot claim zero changes (diff).",
    file: "src/tools/diff.ts",
    from: "\n        if (!dt.comparable) {",
    to: "\n        if (false) {",
  },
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
    id: "report-well-formed-unicode",
    rule: "The JSON report writes unpaired surrogates as U+FFFD (tooling.md T-11)",
    file: "src/tools/diagnostics.ts",
    from: 'value.replace(loneSurrogate, "\\uFFFD")',
    to: "value",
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
    id: "logic-decision-domain-gap-lint",
    rule: "decision_table with full condition_domains reports uncovered combinations as decision_table_gap (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "          if (gaps.checked && gaps.uncoveredCount > 0) {",
    to: "          if (false && gaps.checked && gaps.uncoveredCount > 0) {",
  },
  {
    id: "logic-cross-page-lint-wired",
    rule: "lintSources executes cross-page acceptance_case_mismatch and glossary_avoid_term checks across the project (lowering.md 6).",
    file: "src/tools/lint.ts",
    from: "      ? inspectCrossPageLintDiagnostics(pageList.map((p) => p.crossPage))",
    to: "      ? {}",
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
    id: "revision-pair-filename",
    rule: "The same Markdown content under different filename hints is one revision pair.",
    file: "src/tools/diff.ts",
    from: "if (before.file !== after.file && hasImplicitKey(before) && hasImplicitKey(after)) {",
    to: "if (before.file === after.file && hasImplicitKey(before) && hasImplicitKey(after)) {",
  },
  {
    id: "revision-pair-directory",
    rule: "Directory keys are independent even with one Markdown file per side.",
    file: "src/tools/diff.ts",
    from: "if (!old.directory && !next.directory) return pairSpecRevisions",
    to: "if (old.entries.length === 1 && next.entries.length === 1) return pairSpecRevisions",
  },
  {
    id: "cli-diff-has-changes",
    rule: "diffSpecSources omits pages with formatting/comment-only differences.",
    file: "src/tools/source-diff.ts",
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

/** Rust single-source-of-truth engine mutants executed via `--rust` against `cargo test`. */
export const rustMutants: readonly Mutant[] = [
  {
    id: "rust-revision-fences",
    rule: "Markdown revisions validate their fenced rules before comparing behavior.",
    file: "native/jiku-engine/src/lib.rs",
    from: "let validation = validate_extracted_markdown(&extracted, filename, true, Locale::En);",
    to: "let validation = validate_jiku(source, true);",
  },
  {
    id: "rust-interval-lower",
    rule: "Numeric partitions distinguish open and closed bounds (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: "x >= iv.low",
    to: "x > iv.low",
  },
  {
    id: "rust-interval-upper",
    rule: "Numeric partitions distinguish open and closed bounds (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: "x <= iv.high",
    to: "x < iv.high",
  },
  {
    id: "rust-interval-touch",
    rule: "Numeric partitions distinguish open and closed bounds (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: "iv.low_closed && iv.high_closed",
    to: "iv.low_closed || iv.high_closed",
  },
  {
    id: "rust-lex-leading-zero",
    rule: "Numbers have no leading zero (grammar.md 3.2)",
    file: "native/jiku-core/src/lexer.rs",
    from: "if int_part.len() > 1 && int_part.starts_with('0') {",
    to: "if false {",
  },
  {
    id: "rust-edge-undirected-lookahead",
    rule: "Layer 1 recognizes -- as an undirected edge operator (grammar.md 3.3)",
    file: "native/jiku-core/src/parser.rs",
    from: "TokenKind::Arrow | TokenKind::Dash2 => return true,",
    to: "TokenKind::Arrow => return true,",
  },
  {
    id: "rust-canonical-trailing-comment",
    rule: "Canonical form keeps trailing comments (grammar.md 3.5 rule 8)",
    file: "native/jiku-core/src/formatter.rs",
    from: '        Some(trailing) => {\n            lines.push(format!("{text} //{trailing}"));\n        }',
    to: "        Some(_trailing) => {\n            lines.push(text);\n        }",
  },
  {
    id: "rust-diff-table-rows-in-order",
    rule: "Table rows are compared in order (governance.md 3)",
    file: "native/jiku-core/src/diff.rs",
    from: 'Statement::PipeRow(_) | Statement::PipeSep(_) => Some("rows".to_owned()),',
    to: "Statement::PipeRow(_) | Statement::PipeSep(_) => None,",
  },
  {
    id: "rust-diff-edges-in-order",
    rule: "Edge statements are compared in source order (governance.md 3)",
    file: "native/jiku-core/src/diff.rs",
    from: '                Some("edge".to_owned())',
    to: "                None",
  },
  {
    id: "rust-comments-transfer-block",
    rule: "transfer_jiku_comments transfers block comments by block identity when rebuilding ASTs.",
    file: "native/jiku-core/src/comments.rs",
    from: "            if let Some(src_block) = queue.take(&key) {\n                transfer_block(src_block, block);\n            }",
    to: "            if let Some(_src_block) = queue.take(&key) {\n            }",
  },
  {
    id: "rust-comments-attach-leading",
    rule: "attach_jiku_comments attaches own-line comments as leading comments on the next anchor.",
    file: "native/jiku-core/src/comments.rs",
    from: "            if let Some(target) = next {\n                add_leading(ast, target.target, comment.text.clone());\n            } else {",
    to: "            if let Some(_target) = next {\n            } else {",
  },
  {
    id: "rust-logic-decision-conflict-unique",
    rule: "Under hit_policy = unique, overlapping rows trigger decision_table_conflict (lowering.md 6).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: '    if policy != "unique" && policy != "any" {',
    to: '    if policy != "any" {',
  },
  {
    id: "rust-logic-decision-conflict-any-outcomes",
    rule: "Under hit_policy = any, overlapping rows with identical outcomes do not trigger decision_table_conflict (lowering.md 6).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: '            if policy == "any" && rule_a.outcomes == rule_b.outcomes {',
    to: '            if policy == "any" && false {',
  },
  {
    id: "rust-logic-decision-wildcard-intersect",
    rule: "Decision-table conflict intersection treats wildcard '*' as matching any concrete cell value (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/decision.rs",
    from: "            (NormalizedCell::Wildcard, NormalizedCell::Atoms(bv)) => {\n                witness.push(bv.first().cloned().unwrap_or_default());\n            }",
    to: "            (NormalizedCell::Wildcard, NormalizedCell::Atoms(_)) => return None,",
  },
  {
    id: "rust-logic-state-creation-null-start",
    rule: "Axes declaring creation_transitions start BFS exploration from pre-creation null (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/state_machine.rs",
    from: "        let init_val = if !axis.creations.is_empty() {\n            None\n        } else {\n            axis.initial.clone()\n        };",
    to: "        let init_val = axis.initial.clone();",
  },
  {
    id: "rust-logic-state-requires-axes-enforced",
    rule: "State-machine BFS exploration enforces requires.axes cross-axis constraints (lowering.md 4.4).",
    file: "native/jiku-engine/src/logic/state_machine.rs",
    from: "            if actual.is_none() || !expected_states.iter().any(|s| Some(s.as_str()) == actual) {\n                return false;\n            }",
    to: "            if false && (actual.is_none() || !expected_states.iter().any(|s| Some(s.as_str()) == actual)) {\n                return false;\n            }",
  },
  {
    id: "rust-approved-invariant",
    rule: "Replay the approved predicates on the new graph.",
    file: "native/jiku-engine/src/logic/contracts.rs",
    from: "after.invariants = before.invariants.clone();",
    to: "after.invariants = None;",
  },
  {
    id: "rust-api-bound",
    rule: "Narrowing an input bound must be detected.",
    file: "native/jiku-engine/src/logic/contracts.rs",
    from: "if let Some(bound) = b[key].as_f64() {",
    to: "if let Some(bound) = a[key].as_f64() {",
  },
  {
    id: "rust-logic-json-schema-type",
    rule: "api_operation / event_contract example payloads are validated against their paired JSON Schema (lowering.md 6).",
    file: "native/jiku-engine/src/json_schema.rs",
    from: "        if !allowed.is_empty()\n            && !allowed\n                .iter()\n                .any(|expected| matches_json_schema_type(value, expected))\n        {",
    to: "        if false {",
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
    const src = join(root, file);
    if (!existsSync(src)) continue;
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(src, join(dir, file));
  }
  const wasmSrc = join(root, "wasm", "jiku_wasm.wasm");
  if (existsSync(wasmSrc)) {
    mkdirSync(join(dir, "wasm"), { recursive: true });
    copyFileSync(wasmSrc, join(dir, "wasm", "jiku_wasm.wasm"));
  }
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
  return dir;
}

type Runner = "rust" | "bun";
type Verdict = "caught" | "survived" | "invalid";

// A compile error, timeout, missing executable or empty suite proves nothing.
export function verdict(runner: Runner, status: number | null, output: string): Verdict {
  if (runner === "rust") {
    if (status === 0 && /test result: ok\. [1-9]\d* passed/.test(output)) return "survived";
    if (status === 101 && /test result: FAILED\. \d+ passed; [1-9]\d* failed/.test(output)) return "caught";
  } else if (!/error: (?:Cannot find module|Cannot resolve)|error between tests|^\s*[1-9]\d* errors?\s*$/im.test(output)) {
    if (status === 0 && /^\s*[1-9]\d* pass\s*$/m.test(output)) return "survived";
    if (status === 1 && /^\s*[1-9]\d* fail\s*$/m.test(output) && output.includes("(fail)")) return "caught";
  }
  return "invalid";
}

function runTests(dir: string, runner: Runner, pkg: string): Verdict {
  const args = runner === "rust"
    ? ["test", "--locked", "--offline", "--manifest-path", "native/Cargo.toml", "-p", pkg]
    : ["test", "--path-ignore-patterns", "**/mutation.test.ts", "./test"];
  const run = spawnSync(runner === "rust" ? "cargo" : "bun", args, {
    cwd: dir, encoding: "utf8", timeout: 300_000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: "1", CARGO_TERM_COLOR: "never" },
  });
  const output = run.stdout + "\n" + run.stderr;
  const result = run.error ? "invalid" : verdict(runner, run.status, output);
  if (result === "invalid") console.error(run.error ?? `exit ${run.status}`, output.slice(-4000));
  return result;
}

function main() {
  const args = process.argv.slice(2);
  const runner = args[0] === "--rust" ? "rust" : "bun";
  const prefix = args[runner === "rust" ? 1 : 0] ?? "";
  const selected = (runner === "rust" ? rustMutants : mutants).filter((m) => m.id.startsWith(prefix));
  if (!selected.length) throw new Error(`no ${runner} mutant matches ${prefix}`);
  const suite = (m: Mutant) => runner === "bun" ? "bun" : m.file.includes("jiku-core") ? "jiku-core" : "jiku-engine";
  const dir = scratchCopy();
  const results: Record<Verdict, string[]> = { caught: [], survived: [], invalid: [] };
  try {
    for (const pkg of new Set(selected.map(suite))) {
      if (runTests(dir, runner, pkg) !== "survived") throw new Error(`Mutation baseline failed for ${pkg}`);
    }
    for (const mutant of selected) {
      const path = join(dir, mutant.file);
      const original = readFileSync(path, "utf8");
      const count = original.split(mutant.from).length - 1;
      if (count !== 1) throw new Error(`${mutant.id}: expected one match in ${mutant.file}, found ${count}`);
      writeFileSync(path, original.replace(mutant.from, () => mutant.to));
      const result = runTests(dir, runner, suite(mutant));
      writeFileSync(path, original);
      results[result].push(mutant.id);
      console.log(`${result.padEnd(8)} ${mutant.id}: ${mutant.rule}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const { caught, survived, invalid } = results;
  const report = [
    `### Mutation tests (${runner})`,
    `${caught.length}/${selected.length} caught (${(100 * caught.length / selected.length).toFixed(1)}%)`,
    `- Survived — ${survived.join(", ") || "none"}`,
    `- Invalid — ${invalid.join(", ") || "none"}`,
  ].join("\n") + "\n";
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (survived.length || invalid.length) process.exitCode = 1;
}

if (import.meta.main) main();
