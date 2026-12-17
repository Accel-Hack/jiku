import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
import { relative, resolve } from "node:path";
import type { SpecBehaviorDiff } from "@jiku-lang/jiku/logic";
import { parseJikuCore } from "@jiku-lang/jiku/core";
import { deriveSpecKeyFromPath, extractEmbeddedJiku, hasEmbeddedJiku, isMarkdownFilePath } from "@jiku-lang/jiku/spec-blocks";
import type { Review } from "./review";
import { diffSpecSources, type DiffSourceEntry, type SpecProjectDiffResult } from "./source-diff";
export { regressionCases, formatRegressionTests, type RegressionCase } from "./regression";
export { diffSpecSources, type DiffSourceEntry, type PageDiffEntry, type ImpactedReferenceEntry, type SpecProjectDiffResult } from "./source-diff";
import { listJikuInputs, readUtf8File } from "./inputs";

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

type SourcePair = { before: DiffSourceEntry[]; after: DiffSourceEntry[] };

function hasImplicitKey(entry: DiffSourceEntry): boolean {
  if (!isMarkdownFilePath(entry.file)) return false;
  const md = extractEmbeddedJiku(entry.source);
  return !md.frontmatterSpecKey && !parseJikuCore(md.combinedSource).ast.header;
}

/** Only a direct file pair or an MCP request selects two revisions of
 * one document. Project and Git comparisons always index by document key. */
export function pairSpecRevisions(before: DiffSourceEntry, after: DiffSourceEntry): SourcePair {
  if (before.file !== after.file && hasImplicitKey(before) && hasImplicitKey(after)) {
    const implicitSpecKey = deriveSpecKeyFromPath(before.file);
    return { before: [before], after: [{ ...after, implicitSpecKey }] };
  }
  return { before: [before], after: [after] };
}

async function readPathSources(targetPath: string) {
  const directory = (await stat(targetPath)).isDirectory();
  const files = directory ? await listJikuInputs(targetPath) : [targetPath];
  const entries = await Promise.all(files.map(async file => ({ file, source: await readUtf8File(file) })));
  return { directory, entries };
}

/** Loads standalone revisions or non-recursive project directories. */
export async function loadSpecDiffSources(
  beforePath: string,
  afterPath: string,
): Promise<SourcePair> {
  const [old, next] = await Promise.all([readPathSources(beforePath), readPathSources(afterPath)]);
  if (!old.directory && !next.directory) return pairSpecRevisions(old.entries[0]!, next.entries[0]!);
  return { before: old.entries, after: next.entries };
}

/** Compares two `.jiku` files or two non-recursive directories of `.jiku` files. */
export async function diffSpecPaths(
  beforePath: string,
  afterPath: string,
): Promise<SpecProjectDiffResult> {
  const { before, after } = await loadSpecDiffSources(beforePath, afterPath);
  return diffSpecSources(before, after);
}

function listGitJikuAtRev(
  rev: string,
  inputRoots: readonly string[],
  cwd: string,
): DiffSourceEntry[] {
  const relRoots = inputRoots.map((root) => {
    const rel = relative(cwd, resolve(cwd, root)).replaceAll("\\", "/");
    return rel || ".";
  });
  // NUL framing preserves spaces, tabs, newlines and non-ASCII names even
  // with Git's default core.quotePath. A missing path is an empty listing.
  const git = (args: string[]) => execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  });
  const files = new Set<string>();
  function list(path: string, expand: boolean) {
    const listing = git(["ls-tree", "-z", rev, "--", path]);
    for (const item of listing.split("\0")) {
      if (!item) continue;
      const tab = item.indexOf("\t");
      const kind = item.slice(0, tab).split(" ")[1];
      const file = item.slice(tab + 1);
      if (expand && kind === "tree") list(file + "/", false);
      if (kind === "blob" && (file.endsWith(".jiku") || isMarkdownFilePath(file))) files.add(file);
    }
  }
  for (const root of relRoots) list(root, root !== ".");
  const entries: DiffSourceEntry[] = [];
  for (const file of [...files].sort()) {
    const source = git(["show", `${rev}:${file}`]);
    if (isMarkdownFilePath(file) && !hasEmbeddedJiku(source)) continue;
    entries.push({ file, source });
  }
  return entries;
}

/**
 * Loads `.jiku` source sets across a git revision range `<base>..<head>` (or
 * `<base>...<head>`). Only files explicitly under `inputRoots` (non-recursive)
 * are inspected.
 */
export function loadGitDiffSources(
  rangeSpec: string,
  inputRoots: readonly string[],
  cwd: string = process.cwd(),
): { before: DiffSourceEntry[]; after: DiffSourceEntry[] } {
  const sep = rangeSpec.includes("...") ? "..." : "..";
  const parts = rangeSpec.split(sep);
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(
      `--git の範囲指定が不正です（例: main..HEAD）: ${rangeSpec}`,
    );
  }
  const [baseRef, headRef] = parts;
  for (const ref of [baseRef, headRef]) {
    execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], {
      cwd, stdio: "ignore",
    });
  }
  const resolvedBase =
    sep === "..."
      ? execFileSync("git", ["merge-base", baseRef, headRef], {
          cwd,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }).trim()
      : baseRef;
  const before = listGitJikuAtRev(resolvedBase, inputRoots, cwd);
  const after = listGitJikuAtRev(headRef, inputRoots, cwd);
  return { before, after };
}

/**
 * Compares `.jiku` files across a git revision range `<base>..<head>` (or
 * `<base>...<head>`). Only files explicitly under `inputRoots` (non-recursive)
 * are inspected.
 */
export function diffGitRevisionRange(
  rangeSpec: string,
  inputRoots: readonly string[],
  cwd: string = process.cwd(),
): SpecProjectDiffResult {
  const { before, after } = loadGitDiffSources(rangeSpec, inputRoots, cwd);
  return diffSpecSources(before, after);
}

const MAX_DIFF_EXAMPLES = 5;

export function comparisonLimit(
  reason: SpecBehaviorDiff["decisionTables"][number]["reason"],
  locale: "ja" | "en",
): string {
  const ja = locale === "ja";
  switch (reason) {
    case "condition_count_changed":
      return ja ? "条件列の数が変わりました" : "The number of condition columns changed";
    case "condition_columns_changed":
      return ja ? "条件列の名前または順序が変わりました" : "Condition names or order changed";
    case "combination_limit_exceeded":
      return ja ? "入力の組み合わせが上限を超えました" : "Input combinations exceeded the limit";
    case "no_concrete_choices":
      return ja ? "比較用の具体的な入力がありません" : "No concrete inputs were available";
    default:
      return ja ? "比較を完了できませんでした" : "Comparison was incomplete";
  }
}

function escapeMarkdownCell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
}

function formatInputCondition(
  labels: readonly string[],
  inputs: readonly string[],
): string {
  return inputs
    .map((val, idx) => (labels[idx] ? `${labels[idx]}=${val}` : val))
    .join(", ");
}

function formatOutcomeList(outcomes: readonly (readonly string[])[]): string {
  if (outcomes.length === 0) return "∅";
  return outcomes.map((row) => row.join(" / ")).join(" ; ");
}

function formatStateSnapshot(snapshot: Readonly<Record<string, string | null>>): string {
  const entries = Object.entries(snapshot);
  if (entries.length === 1 && entries[0]?.[0] === "main") {
    return entries[0][1] ?? "∅";
  }
  return entries.map(([axis, state]) => `${axis}=${state ?? "∅"}`).join(", ");
}

function formatTransitionEdge(t: {
  axisId: string;
  from: string | null;
  to: string;
  event: string;
}): string {
  const prefix = t.axisId !== "main" ? `[${t.axisId}] ` : "";
  return `${prefix}${t.from ?? "*"} —(${t.event})→ ${t.to}`;
}

/** Formats a semantic + behavioral diff as readable plain text with concrete examples. */
export function formatSpecDiffText(diff: SpecProjectDiffResult, locale: "ja" | "en" = "ja"): string {
  const ja = locale === "ja";
  if (!diff.hasChanges && diff.review.complete) {
    const message = ja ? "仕様に意味的な変更はありません。未検査" : "No semantic changes. Unchecked";
    return `${message} · ${diff.review.unchecked.join(", ")}\n`;
  }
  const lines = [
    `${ja ? "判定" : "Review"} · ${diff.review.impact} · complete=${diff.review.complete}`,
    `${ja ? "要承認" : "Approval"} · ${diff.review.approvals.join(", ") || "—"}`,
    `${ja ? "未検査" : "Unchecked"} · ${diff.review.unchecked.join(", ")}`,
  ];
  for (const finding of diff.review.findings.slice(0, 8)) {
    lines.push(`  ${finding.file}:${finding.line ?? "—"} ${finding.reason} · ${finding.example}`);
  }
  for (const page of diff.pages) {
    if (page.action === "added") {
      lines.push(ja ? `+ [${page.specKey}] ${page.afterTitle ?? ""} (追加: ${page.afterFile})` : `+ [${page.specKey}] ${page.afterTitle ?? ""} (Added: ${page.afterFile})`);
      continue;
    }
    if (page.action === "removed") {
      lines.push(ja ? `- [${page.specKey}] ${page.beforeTitle ?? ""} (削除: ${page.beforeFile})` : `- [${page.specKey}] ${page.beforeTitle ?? ""} (Removed: ${page.beforeFile})`);
      continue;
    }
    lines.push(`~ [${page.specKey}] ${page.afterTitle ?? page.beforeTitle ?? ""}`);
    if (page.semantic?.headerChanged) {
      lines.push(ja ? `  ヘッダ変更: ${page.semantic.headerChanges.join("; ") || "更新"}` : `  Header changed: ${page.semantic.headerChanges.join("; ") || "Updated"}`);
    }
    for (const blk of page.semantic?.blockChanges ?? []) {
      lines.push(ja ? `  ブロック #${blk.id} (${blk.type}): ${blk.action}` : `  Block #${blk.id} (${blk.type}): ${blk.action}`);
    }
    for (const tbd of page.semantic?.tbdChanges ?? []) {
      lines.push(`  TBD ${tbd.action}: ${tbd.path}`);
    }
    if (page.behavior) {
      for (const dt of page.behavior.decisionTables) {
        if (!dt.comparable) {
          lines.push(ja ? `  [行動差分] decision_table #${dt.blockId}: 比較不能（${comparisonLimit(dt.reason, locale)}）` : `  [Behavior] decision_table #${dt.blockId}: Not comparable(${comparisonLimit(dt.reason, locale)})`);
        } else lines.push(
          ja ? `  [行動差分] decision_table #${dt.blockId}: 結果変更 ${dt.changedOutcomes.length} 件 / 新規カバー ${dt.newlyCovered.length} 件 / 未カバー化 ${dt.newlyUncovered.length} 件` : `  [Behavior] decision_table #${dt.blockId}: Changed outcomes ${dt.changedOutcomes.length} / New coverage ${dt.newlyCovered.length} / Lost coverage ${dt.newlyUncovered.length}`,
        );
        for (const item of dt.changedOutcomes.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    - 結果変更: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.beforeOutcomes)} -> ${formatOutcomeList(item.afterOutcomes)}` : `    - Changed outcomes: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.beforeOutcomes)} -> ${formatOutcomeList(item.afterOutcomes)}`,
          );
        }
        if (dt.changedOutcomes.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${dt.changedOutcomes.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${dt.changedOutcomes.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const item of dt.newlyCovered.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    - 新規カバー: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.afterOutcomes)}` : `    - New coverage: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.afterOutcomes)}`,
          );
        }
        if (dt.newlyCovered.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${dt.newlyCovered.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${dt.newlyCovered.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const item of dt.newlyUncovered.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    - 未カバー化: ${formatInputCondition(dt.conditionLabels, item.inputs)} (旧: ${formatOutcomeList(item.beforeOutcomes)})` : `    - Lost coverage: ${formatInputCondition(dt.conditionLabels, item.inputs)} (previous: ${formatOutcomeList(item.beforeOutcomes)})`,
          );
        }
        if (dt.newlyUncovered.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${dt.newlyUncovered.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${dt.newlyUncovered.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const c of dt.addedConflicts.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    - 新規ルール衝突 (${c.policy}): 行 #${c.rowA + 1} / #${c.rowB + 1} 入力 [${formatInputCondition(dt.conditionLabels, c.witness)}]` : `    - New conflict (${c.policy}): rows #${c.rowA + 1} / #${c.rowB + 1} input [${formatInputCondition(dt.conditionLabels, c.witness)}]`,
          );
        }
        if (dt.addedConflicts.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES}`);
        }
      }
      for (const st of page.behavior.stateMachines) {
        if (st.truncated) lines.push(ja ? `  #${st.blockId}: 探索上限に達したため、以下は部分的な結果です。` : `  #${st.blockId}: Partial results. Search limit reached.`);
        const invSummary =
          st.newlyViolatedInvariants.length > 0 ||
          st.resolvedInvariantViolations.length > 0
            ? ja ? ` / 不変条件違反 +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}` : ` / Invariant violations +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}`
            : "";
        lines.push(
          ja ? `  [行動差分] state_transitions #${st.blockId}: 遷移追加 ${st.addedTransitions.length} / 削除 ${st.removedTransitions.length} / 新規デッドロック ${st.newlyDeadlocked.length} / 解消 ${st.resolvedDeadlocks.length}${invSummary}` : `  [Behavior] state_transitions #${st.blockId}: Added transition ${st.addedTransitions.length} / Removed ${st.removedTransitions.length} / New deadlocks ${st.newlyDeadlocked.length} / Resolved ${st.resolvedDeadlocks.length}${invSummary}`,
        );
        for (const t of st.addedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(ja ? `    + 遷移追加: ${formatTransitionEdge(t)}` : `    + Added transition: ${formatTransitionEdge(t)}`);
        }
        if (st.addedTransitions.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    + ...他 ${st.addedTransitions.length - MAX_DIFF_EXAMPLES} 件` : `    + ...plus ${st.addedTransitions.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const t of st.removedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(ja ? `    - 遷移削除: ${formatTransitionEdge(t)}` : `    - Removed transition: ${formatTransitionEdge(t)}`);
        }
        if (st.removedTransitions.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${st.removedTransitions.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${st.removedTransitions.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const snap of st.newlyDeadlocked.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(ja ? `    ! 新規デッドロック: ${formatStateSnapshot(snap)}` : `    ! New deadlocks: ${formatStateSnapshot(snap)}`);
        }
        if (st.newlyDeadlocked.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    ! ...他 ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES} 件` : `    ! ...plus ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const snap of st.resolvedDeadlocks.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(ja ? `    ✓ デッドロック解消: ${formatStateSnapshot(snap)}` : `    ✓ Resolved deadlock: ${formatStateSnapshot(snap)}`);
        }
        if (st.resolvedDeadlocks.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    ✓ ...他 ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES} 件` : `    ✓ ...plus ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES}`);
        }
        for (const inv of st.newlyViolatedInvariants.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    ! 新規不変条件違反 #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}` : `    ! New invariant violation #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}`,
          );
        }
        if (st.newlyViolatedInvariants.length > MAX_DIFF_EXAMPLES) {
          lines.push(
            ja ? `    ! ...他 ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES} 件` : `    ! ...plus ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES}`,
          );
        }
        for (const inv of st.resolvedInvariantViolations.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            ja ? `    ✓ 不変条件違反解消 #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}` : `    ✓ Resolved invariant violation #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}`,
          );
        }
        if (st.resolvedInvariantViolations.length > MAX_DIFF_EXAMPLES) {
          lines.push(
            ja ? `    ✓ ...他 ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES} 件` : `    ✓ ...plus ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES}`,
          );
        }
      }
      for (const pm of page.behavior.permissionMatrices) {
        lines.push(
          ja ? `  [行動差分] permission_matrix #${pm.blockId}: 権限変更 ${pm.changes.length} 件` : `  [Behavior] permission_matrix #${pm.blockId}: Permissions changed ${pm.changes.length}`,
        );
        for (const ch of pm.changes.slice(0, MAX_DIFF_EXAMPLES)) {
          const target = ch.resource ? `${ch.action} (${ch.resource})` : ch.action;
          lines.push(
            `    - ${ch.roleId} / ${target}: ${ch.beforeLevel ?? "—"} -> ${ch.afterLevel ?? "—"}`,
          );
        }
        if (pm.changes.length > MAX_DIFF_EXAMPLES) {
          lines.push(ja ? `    - ...他 ${pm.changes.length - MAX_DIFF_EXAMPLES} 件` : `    - ...plus ${pm.changes.length - MAX_DIFF_EXAMPLES}`);
        }
      }
    }
  }
  if (diff.impactedReferences.length > 0) {
    lines.push(ja ? "影響を受ける他ページからの参照:" : "Affected references:");
    for (const imp of diff.impactedReferences) {
      lines.push(`  - ${imp.fromSpecKey} (${imp.fromFile}) -> ${imp.href}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function suggestedTestJa(reason: string) {
  switch (reason) {
    case "outcome_changed": return "この入力と境界の両側をテストしてください";
    case "permission_revoked": case "permission_escalated": case "permission_changed": return "許可・拒否の両方のロールを確認してください";
    case "api_contract_removed": case "api_schema_incompatible": return "従来のリクエストと応答契約を再検査してください";
    case "invariant_violated": case "baseline_invariant_violated": return "反例を再現し禁止状態に到達しないことを確認してください";
    case "invariant_changed": case "invariant_removed": return "禁止条件を復元するか、変更の承認を得てください";
    case "invalid_source": case "unresolved_tbd": return "入力を修正して再検査してください";
    default: return "対象の定義と利用箇所、未検査の範囲を確認してください";
  }
}

function reviewTable(review: Review, ja: boolean): string[] {
  const labels = ja ? { breaking: "互換性破壊", impact: "影響あり", incomplete: "比較不能", unchanged: "影響なし" }
    : { breaking: "Breaking", impact: "Impact", incomplete: "Incomplete", unchanged: "Unchanged" };
  const ranked = [...review.findings].sort((a, b) =>
    ["breaking", "incomplete", "impact"].indexOf(a.impact) - ["breaking", "incomplete", "impact"].indexOf(b.impact));
  const safe = (s: string) => escapeMarkdownCell(s).replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("`", "&#96;").replaceAll("@", "＠");
  const lines = [
    `**${labels[review.impact]}** · ${ja ? (review.complete ? "検査対象の比較完了" : "未検証の範囲あり") : (review.complete ? "Modeled checks complete" : "Incomplete comparison")}`,
    `${ja ? "要承認" : "Approval"} · ${review.approvals.join(", ") || "—"}`,
    `${ja ? "未検査" : "Unchecked"} · ${review.unchecked.map(safe).join(", ")}`,
    ja ? "Markdown 本文と実装は検査対象外です。行番号はブロックの先頭を示します。" : "Prose and implementation are outside the checks. Lines point to block headers.",
    "",
    ja ? "| 判定 | ファイル・行 | 影響例・反例 | 推奨テスト |" : "| Impact | File and line | Example or counterexample | Suggested test |",
    "| --- | --- | --- | --- |",
  ];
  for (const f of ranked.slice(0, 8)) {
    const path = `${f.side} · ${f.file}${f.line ? ":" + f.line : ""}${f.blockId ? " #" + f.blockId : ""}`;
    lines.push(`| ${labels[f.impact]} | ${safe(path)} | ${safe(f.reason)} · ${safe(f.example)} | ${safe(ja ? suggestedTestJa(f.reason) : f.test)} |`);
  }
  if (ranked.length > 8) lines.push("", ja ? `ほか ${ranked.length - 8} 件。全件は JSON の review.findings を参照してください。` : `Additional findings · ${ranked.length - 8}. See review.findings in JSON.`);
  return lines;
}

/** Formats a semantic + behavioral diff as PR-ready GitHub Flavored Markdown with concrete examples. */
export function formatSpecDiffMarkdown(diff: SpecProjectDiffResult, locale: "ja" | "en" = "ja"): string {
  const ja = locale === "ja";
  if (!diff.hasChanges && diff.review.complete) {
    return (ja ? "## Jiku 仕様差分\n\n" : "## Jiku spec diff\n\n") + formatSpecDiffText(diff, locale);
  }
  const lines: string[] = [
    ja ? "## Jiku 仕様差分サマリー" : "## Jiku review summary",
    ...reviewTable(diff.review, ja),
    "",
    ja ? "| ページ | 変更種別 | ブロック変更 | 行動差分 | TBD 増減 |" : "| Page | Change | Blocks | Behavior | TBD delta |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const page of diff.pages) {
    const blkCount = page.semantic?.blockChanges.length ?? 0;
    const behCount = page.behavior
      ? page.behavior.decisionTables.length +
        page.behavior.stateMachines.length +
        page.behavior.permissionMatrices.length
      : 0;
    const tbdAdded =
      page.semantic?.tbdChanges.filter((t) => t.action === "added").length ?? 0;
    const tbdResolved =
      page.semantic?.tbdChanges.filter((t) => t.action === "resolved").length ?? 0;
    const tbdSummary =
      tbdAdded || tbdResolved ? `+${tbdAdded} / -${tbdResolved}` : "—";
    lines.push(
      `| \`${page.specKey}\` ${escapeMarkdownCell(page.afterTitle ?? page.beforeTitle ?? "")} | ${page.action} | ${blkCount} | ${behCount} | ${tbdSummary} |`,
    );
  }

  const behaviorSections: string[] = [];
  for (const page of diff.pages) {
    if (!page.behavior) continue;
    for (const dt of page.behavior.decisionTables) {
      if (!dt.comparable) {
        behaviorSections.push(
          ja ? `- **\`${page.specKey}#${dt.blockId}\`** (判定表): ⚠️ 比較不能（${comparisonLimit(dt.reason, locale)}）` : `- **\`${page.specKey}#${dt.blockId}\`** (Decision table): ⚠️ Not comparable(${comparisonLimit(dt.reason, locale)})`,
        );
      } else behaviorSections.push(
        ja ? `- **\`${page.specKey}#${dt.blockId}\`** (判定表): 結果変更 ${dt.changedOutcomes.length} 件、新規カバー ${dt.newlyCovered.length} 件、未カバー化 ${dt.newlyUncovered.length} 件` : `- **\`${page.specKey}#${dt.blockId}\`** (Decision table): Changed outcomes ${dt.changedOutcomes.length}, New coverage ${dt.newlyCovered.length}, Lost coverage ${dt.newlyUncovered.length}`,
      );
      const rows: string[] = [];
      for (const item of dt.changedOutcomes.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | ${escapeMarkdownCell(formatOutcomeList(item.beforeOutcomes))} | **${escapeMarkdownCell(formatOutcomeList(item.afterOutcomes))}** |`,
        );
      }
      for (const item of dt.newlyCovered.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          ja ? `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | （未定義） | **${escapeMarkdownCell(formatOutcomeList(item.afterOutcomes))}** |` : `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | (undefined) | **${escapeMarkdownCell(formatOutcomeList(item.afterOutcomes))}** |`,
        );
      }
      for (const item of dt.newlyUncovered.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          ja ? `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | ${escapeMarkdownCell(formatOutcomeList(item.beforeOutcomes))} | **（未定義）** |` : `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | ${escapeMarkdownCell(formatOutcomeList(item.beforeOutcomes))} | **(undefined)** |`,
        );
      }
      if (rows.length > 0) {
        behaviorSections.push(
          "",
          ja ? "| 影響を受ける具体入力 | 変更前 | 変更後 |" : "| Affected input | Before | After |",
          "| --- | --- | --- |",
          ...rows,
          "",
        );
      }
      const omittedDt =
        Math.max(0, dt.changedOutcomes.length - MAX_DIFF_EXAMPLES) +
        Math.max(0, dt.newlyCovered.length - MAX_DIFF_EXAMPLES) +
        Math.max(0, dt.newlyUncovered.length - MAX_DIFF_EXAMPLES);
      if (omittedDt > 0) {
        behaviorSections.push(ja ? `  - ...他 ${omittedDt} 件の入力差分` : `  - ...plus ${omittedDt} input changes`);
      }
      for (const c of dt.addedConflicts.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          ja ? `  - ⚠️ 新規ルール衝突 (${c.policy}): 行 #${c.rowA + 1} / #${c.rowB + 1}（入力例: \`${formatInputCondition(dt.conditionLabels, c.witness)}\`）` : `  - ⚠️ New conflict (${c.policy}): rows #${c.rowA + 1} / #${c.rowB + 1}(Example input: \`${formatInputCondition(dt.conditionLabels, c.witness)}\`)`,
        );
      }
      if (dt.addedConflicts.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES} 件の衝突` : `  - ...plus ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES} conflicts`,
        );
      }
    }
    for (const st of page.behavior.stateMachines) {
      if (st.truncated) behaviorSections.push(ja ? `- ⚠️ #${st.blockId}: 探索上限に達したため、以下は部分的な結果です。` : `- ⚠️ #${st.blockId}: Partial results. Search limit reached.`);
      const invSummary =
        st.newlyViolatedInvariants.length > 0 ||
        st.resolvedInvariantViolations.length > 0
          ? ja ? `、不変条件違反 +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}` : `, Invariant violations +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}`
          : "";
      behaviorSections.push(
        ja ? `- **\`${page.specKey}#${st.blockId}\`** (状態遷移): 遷移 +${st.addedTransitions.length}/-${st.removedTransitions.length}、デッドロック +${st.newlyDeadlocked.length}/-${st.resolvedDeadlocks.length}${invSummary}` : `- **\`${page.specKey}#${st.blockId}\`** (State machine): Transitions +${st.addedTransitions.length}/-${st.removedTransitions.length}, Deadlocks +${st.newlyDeadlocked.length}/-${st.resolvedDeadlocks.length}${invSummary}`,
      );
      for (const t of st.addedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(ja ? `  - ➕ 遷移追加: \`${formatTransitionEdge(t)}\`` : `  - ➕ Added transition: \`${formatTransitionEdge(t)}\``);
      }
      if (st.addedTransitions.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.addedTransitions.length - MAX_DIFF_EXAMPLES} 件の追加遷移` : `  - ...plus ${st.addedTransitions.length - MAX_DIFF_EXAMPLES} added transitions`,
        );
      }
      for (const t of st.removedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(ja ? `  - ➖ 遷移削除: \`${formatTransitionEdge(t)}\`` : `  - ➖ Removed transition: \`${formatTransitionEdge(t)}\``);
      }
      if (st.removedTransitions.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.removedTransitions.length - MAX_DIFF_EXAMPLES} 件の削除遷移` : `  - ...plus ${st.removedTransitions.length - MAX_DIFF_EXAMPLES} removed transitions`,
        );
      }
      for (const snap of st.newlyDeadlocked.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(ja ? `  - ⚠️ 新規デッドロック: \`${formatStateSnapshot(snap)}\`` : `  - ⚠️ New deadlocks: \`${formatStateSnapshot(snap)}\``);
      }
      if (st.newlyDeadlocked.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES} 件の新規デッドロック` : `  - ...plus ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES} new deadlocks`,
        );
      }
      for (const snap of st.resolvedDeadlocks.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(ja ? `  - ✅ デッドロック解消: \`${formatStateSnapshot(snap)}\`` : `  - ✅ Resolved deadlock: \`${formatStateSnapshot(snap)}\``);
      }
      if (st.resolvedDeadlocks.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES} 件の解消` : `  - ...plus ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES} resolved`,
        );
      }
      for (const inv of st.newlyViolatedInvariants.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          ja ? `  - ⚠️ 新規不変条件違反 \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\`` : `  - ⚠️ New invariant violation \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\``,
        );
      }
      if (st.newlyViolatedInvariants.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES} 件の新規不変条件違反` : `  - ...plus ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES} new invariant violations`,
        );
      }
      for (const inv of st.resolvedInvariantViolations.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          ja ? `  - ✅ 不変条件違反解消 \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\`` : `  - ✅ Resolved invariant violation \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\``,
        );
      }
      if (st.resolvedInvariantViolations.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          ja ? `  - ...他 ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES} 件の解消` : `  - ...plus ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES} resolved`,
        );
      }
    }
    for (const pm of page.behavior.permissionMatrices) {
      behaviorSections.push(
        ja ? `- **\`${page.specKey}#${pm.blockId}\`** (権限表): 権限セル変更 ${pm.changes.length} 件` : `- **\`${page.specKey}#${pm.blockId}\`** (Permissions): Changed grants ${pm.changes.length}`,
      );
      if (pm.changes.length > 0) {
        behaviorSections.push(
          "",
          ja ? "| ロール | 操作 | 変更前 | 変更後 |" : "| Role | Action | Before | After |",
          "| --- | --- | --- | --- |",
          ...pm.changes.slice(0, MAX_DIFF_EXAMPLES).map((ch) => {
            const target = ch.resource ? `${ch.action} (${ch.resource})` : ch.action;
            return `| \`${escapeMarkdownCell(ch.roleId)}\` | ${escapeMarkdownCell(target)} | ${escapeMarkdownCell(ch.beforeLevel ?? "—")} | **${escapeMarkdownCell(ch.afterLevel ?? "—")}** |`;
          }),
          "",
        );
        if (pm.changes.length > MAX_DIFF_EXAMPLES) {
          behaviorSections.push(
            ja ? `  - ...他 ${pm.changes.length - MAX_DIFF_EXAMPLES} 件の権限変更` : `  - ...plus ${pm.changes.length - MAX_DIFF_EXAMPLES} permission changes`,
          );
        }
      }
    }
  }
  if (behaviorSections.length > 0) {
    lines.push("", ja ? "### 行動差分（Behavioral Diff）" : "### Behavioral Diff", "", ...behaviorSections);
  }

  if (diff.impactedReferences.length > 0) {
    lines.push("", ja ? "### 影響を受ける参照元ページ" : "### Affected referring pages", "");
    for (const imp of diff.impactedReferences) {
      lines.push(`- \`${imp.fromSpecKey}\` (\`${imp.fromFile}\`) → \`${imp.href}\``);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Formats a diff report as one-line well-formed Unicode JSON (tooling.md T-11). */
export function formatSpecDiffJson(diff: SpecProjectDiffResult): string {
  return JSON.stringify(diff, (_k, value) =>
    typeof value === "string" ? value.replace(loneSurrogate, "\uFFFD") : value,
  );
}
