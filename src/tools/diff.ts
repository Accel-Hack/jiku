import { execFileSync } from "node:child_process";
import { stat } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { diffSpecBehavior, type SpecBehaviorDiff } from "@jiku-lang/jiku/logic";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import {
  diffSpecJiku,
  extractEmbeddedJiku,
  hasEmbeddedJiku,
  isMarkdownFilePath,
  validateJikuInput,
} from "@jiku-lang/jiku/spec-blocks";
import type { JikuSemanticDiff } from "../core/diff";
import { listJikuInputs, readUtf8File } from "./inputs";

export type DiffSourceEntry = {
  file: string;
  source: string;
};

export type PageDiffEntry = {
  specKey: string;
  action: "added" | "removed" | "modified";
  beforeFile?: string;
  afterFile?: string;
  beforeTitle?: string;
  afterTitle?: string;
  semantic?: JikuSemanticDiff;
  behavior?: SpecBehaviorDiff;
};

export type ImpactedReferenceEntry = {
  fromFile: string;
  fromSpecKey: string;
  href: string;
  targetSpecKey: string;
  targetAnchor?: string;
};

export type SpecProjectDiffResult = {
  version: 1;
  hasChanges: boolean;
  pages: PageDiffEntry[];
  impactedReferences: ImpactedReferenceEntry[];
};

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function hasSemanticChanges(diff: JikuSemanticDiff): boolean {
  return (
    diff.headerChanged ||
    diff.blockOrderChanged ||
    diff.blockChanges.length > 0 ||
    diff.tbdChanges.length > 0
  );
}

function hasBehaviorChanges(diff: SpecBehaviorDiff): boolean {
  return (
    diff.decisionTables.length > 0 ||
    diff.stateMachines.length > 0 ||
    diff.permissionMatrices.length > 0
  );
}

function parseEntry(entry: DiffSourceEntry): {
  file: string;
  source: string;
  compareSource: string;
  specKey: string;
  title?: string;
  document?: SpecDocument;
} {
  const isMd = isMarkdownFilePath(entry.file);
  const res = validateJikuInput(entry.source, {
    allowTbd: true,
    filePath: entry.file,
  });
  const compareSource = isMd
    ? extractEmbeddedJiku(entry.source).combinedSource
    : entry.source;
  const specKey =
    res.ast.header?.specKey ??
    res.document?.spec_key ??
    basename(entry.file, ".jiku");
  return {
    file: entry.file,
    source: entry.source,
    compareSource,
    specKey,
    title: res.ast.header?.title ?? res.document?.title,
    document: res.document,
  };
}

/**
 * Compares two sets of `.jiku` / Markdown-embedded Jiku pages by `spec_key`,
 * producing semantic AST diffs (ignoring comments, prose & formatting),
 * Layer 3 behavioral diffs (`decision_table`, `state_transitions`,
 * `permission_matrix`), TBD deltas, and cross-page impacted references.
 */
export function diffSpecSources(
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
): SpecProjectDiffResult {
  const beforeMap = new Map<string, ReturnType<typeof parseEntry>>();
  const afterMap = new Map<string, ReturnType<typeof parseEntry>>();
  for (const s of beforeSources) {
    const parsed = parseEntry(s);
    if (!beforeMap.has(parsed.specKey)) beforeMap.set(parsed.specKey, parsed);
  }
  for (const s of afterSources) {
    const parsed = parseEntry(s);
    if (!afterMap.has(parsed.specKey)) afterMap.set(parsed.specKey, parsed);
  }

  const keys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const pages: PageDiffEntry[] = [];
  const changedSpecKeys = new Set<string>();
  const changedAnchors = new Set<string>();

  for (const specKey of keys) {
    const before = beforeMap.get(specKey);
    const after = afterMap.get(specKey);
    if (!before && after) {
      pages.push({
        specKey,
        action: "added",
        afterFile: after.file,
        ...(after.title ? { afterTitle: after.title } : {}),
      });
      changedSpecKeys.add(specKey);
      continue;
    }
    if (before && !after) {
      pages.push({
        specKey,
        action: "removed",
        beforeFile: before.file,
        ...(before.title ? { beforeTitle: before.title } : {}),
      });
      changedSpecKeys.add(specKey);
      continue;
    }
    if (!before || !after) continue;

    const semantic = diffSpecJiku(before.compareSource, after.compareSource);
    let behavior: SpecBehaviorDiff | undefined;
    if (before.document && after.document) {
      const b = diffSpecBehavior(before.document, after.document);
      if (hasBehaviorChanges(b)) behavior = b;
    }

    if (hasSemanticChanges(semantic) || behavior) {
      pages.push({
        specKey,
        action: "modified",
        beforeFile: before.file,
        afterFile: after.file,
        ...(before.title ? { beforeTitle: before.title } : {}),
        ...(after.title ? { afterTitle: after.title } : {}),
        semantic,
        ...(behavior ? { behavior } : {}),
      });
      changedSpecKeys.add(specKey);
      for (const blk of semantic.blockChanges) {
        changedAnchors.add(`${specKey}#${blk.id}`);
      }
    }
  }

  // Find cross-page references in `afterSources` pointing to any modified or removed target.
  const impactedReferences: ImpactedReferenceEntry[] = [];
  const seenImpact = new Set<string>();
  for (const entry of afterMap.values()) {
    if (!entry.document) continue;
    for (const ref of collectSpecReferences(entry.document)) {
      if (ref.key === entry.specKey) continue;
      const targetPageRemovedOrChanged = changedSpecKeys.has(ref.key);
      if (!targetPageRemovedOrChanged) continue;
      const targetAction = pages.find((p) => p.specKey === ref.key)?.action;
      const anchorRoot = ref.anchor?.split(".")[0];
      const hit =
        targetAction === "removed" ||
        !ref.anchor ||
        (anchorRoot ? changedAnchors.has(`${ref.key}#${anchorRoot}`) : false);
      if (!hit) continue;
      const dedupeKey = `${entry.file}\0${ref.href}`;
      if (seenImpact.has(dedupeKey)) continue;
      seenImpact.add(dedupeKey);
      impactedReferences.push({
        fromFile: entry.file,
        fromSpecKey: entry.specKey,
        href: ref.href,
        targetSpecKey: ref.key,
        ...(ref.anchor ? { targetAnchor: ref.anchor } : {}),
      });
    }
  }

  return {
    version: 1,
    hasChanges: pages.length > 0,
    pages,
    impactedReferences,
  };
}

async function readPathSources(targetPath: string): Promise<DiffSourceEntry[]> {
  const st = await stat(targetPath);
  const files = st.isDirectory() ? await listJikuInputs(targetPath) : [targetPath];
  return Promise.all(
    files.map(async (file) => ({
      file,
      source: await readUtf8File(file),
    })),
  );
}

/** Loads `.jiku` source sets from two files or non-recursive directories. */
export async function loadSpecDiffSources(
  beforePath: string,
  afterPath: string,
): Promise<{ before: DiffSourceEntry[]; after: DiffSourceEntry[] }> {
  const [before, after] = await Promise.all([
    readPathSources(beforePath),
    readPathSources(afterPath),
  ]);
  return { before, after };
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
  // List blobs non-recursively inside each specified root (rationale.md §2.7).
  const files = new Set<string>();
  for (const relRoot of relRoots) {
    const target = relRoot === "." ? rev : `${rev}:${relRoot}`;
    try {
      const out = execFileSync("git", ["ls-tree", "--name-only", target], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      for (const name of out.split("\n").map((s) => s.trim()).filter(Boolean)) {
        if (!name.endsWith(".jiku") && !isMarkdownFilePath(name)) continue;
        const fullRel = relRoot === "." ? name : `${relRoot.replace(/\/$/, "")}/${name}`;
        files.add(fullRel);
      }
    } catch {
      // Root may be a single .jiku or Markdown file, or may not exist at this revision.
      if (relRoot.endsWith(".jiku") || isMarkdownFilePath(relRoot)) {
        try {
          execFileSync("git", ["cat-file", "-e", `${rev}:${relRoot}`], {
            cwd,
            stdio: "ignore",
          });
          files.add(relRoot);
        } catch {
          // File did not exist at this revision.
        }
      }
    }
  }
  const sorted = [...files].sort();
  const entries: DiffSourceEntry[] = [];
  for (const file of sorted) {
    try {
      const source = execFileSync("git", ["show", `${rev}:${file}`], {
        cwd,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
      if (isMarkdownFilePath(file) && !hasEmbeddedJiku(source)) continue;
      entries.push({ file, source });
    } catch {
      // Skip unreadable blob.
    }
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
  if (outcomes.length === 0) return "（未定義）";
  return outcomes.map((row) => row.join(" / ")).join(" ; ");
}

function formatStateSnapshot(snapshot: Readonly<Record<string, string | null>>): string {
  const entries = Object.entries(snapshot);
  if (entries.length === 1 && entries[0]?.[0] === "main") {
    return entries[0][1] ?? "未作成";
  }
  return entries.map(([axis, state]) => `${axis}=${state ?? "未作成"}`).join(", ");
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
export function formatSpecDiffText(diff: SpecProjectDiffResult): string {
  if (!diff.hasChanges) return "仕様に意味的な変更はありません。\n";
  const lines: string[] = [];
  for (const page of diff.pages) {
    if (page.action === "added") {
      lines.push(`+ [${page.specKey}] ${page.afterTitle ?? ""} (追加: ${page.afterFile})`);
      continue;
    }
    if (page.action === "removed") {
      lines.push(`- [${page.specKey}] ${page.beforeTitle ?? ""} (削除: ${page.beforeFile})`);
      continue;
    }
    lines.push(`~ [${page.specKey}] ${page.afterTitle ?? page.beforeTitle ?? ""}`);
    if (page.semantic?.headerChanged) {
      lines.push(`  ヘッダ変更: ${page.semantic.headerChanges.join("; ") || "更新"}`);
    }
    for (const blk of page.semantic?.blockChanges ?? []) {
      lines.push(`  ブロック #${blk.id} (${blk.type}): ${blk.action}`);
    }
    for (const tbd of page.semantic?.tbdChanges ?? []) {
      lines.push(`  TBD ${tbd.action}: ${tbd.path}`);
    }
    if (page.behavior) {
      for (const dt of page.behavior.decisionTables) {
        if (!dt.comparable) {
          lines.push(`  [行動差分] decision_table #${dt.blockId}: 比較不能（${comparisonLimit(dt.reason, "ja")}）`);
        } else lines.push(
          `  [行動差分] decision_table #${dt.blockId}: 結果変更 ${dt.changedOutcomes.length} 件 / 新規カバー ${dt.newlyCovered.length} 件 / 未カバー化 ${dt.newlyUncovered.length} 件`,
        );
        for (const item of dt.changedOutcomes.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    - 結果変更: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.beforeOutcomes)} -> ${formatOutcomeList(item.afterOutcomes)}`,
          );
        }
        if (dt.changedOutcomes.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${dt.changedOutcomes.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const item of dt.newlyCovered.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    - 新規カバー: ${formatInputCondition(dt.conditionLabels, item.inputs)} => ${formatOutcomeList(item.afterOutcomes)}`,
          );
        }
        if (dt.newlyCovered.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${dt.newlyCovered.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const item of dt.newlyUncovered.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    - 未カバー化: ${formatInputCondition(dt.conditionLabels, item.inputs)} (旧: ${formatOutcomeList(item.beforeOutcomes)})`,
          );
        }
        if (dt.newlyUncovered.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${dt.newlyUncovered.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const c of dt.addedConflicts.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    - 新規ルール衝突 (${c.policy}): 行 #${c.rowA + 1} / #${c.rowB + 1} 入力 [${formatInputCondition(dt.conditionLabels, c.witness)}]`,
          );
        }
        if (dt.addedConflicts.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES} 件`);
        }
      }
      for (const st of page.behavior.stateMachines) {
        if (st.truncated) lines.push(`  #${st.blockId}: 探索上限に達したため、以下は部分的な結果です。`);
        const invSummary =
          st.newlyViolatedInvariants.length > 0 ||
          st.resolvedInvariantViolations.length > 0
            ? ` / 不変条件違反 +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}`
            : "";
        lines.push(
          `  [行動差分] state_transitions #${st.blockId}: 遷移追加 ${st.addedTransitions.length} / 削除 ${st.removedTransitions.length} / 新規デッドロック ${st.newlyDeadlocked.length} / 解消 ${st.resolvedDeadlocks.length}${invSummary}`,
        );
        for (const t of st.addedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(`    + 遷移追加: ${formatTransitionEdge(t)}`);
        }
        if (st.addedTransitions.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    + ...他 ${st.addedTransitions.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const t of st.removedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(`    - 遷移削除: ${formatTransitionEdge(t)}`);
        }
        if (st.removedTransitions.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${st.removedTransitions.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const snap of st.newlyDeadlocked.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(`    ! 新規デッドロック: ${formatStateSnapshot(snap)}`);
        }
        if (st.newlyDeadlocked.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    ! ...他 ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const snap of st.resolvedDeadlocks.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(`    ✓ デッドロック解消: ${formatStateSnapshot(snap)}`);
        }
        if (st.resolvedDeadlocks.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    ✓ ...他 ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES} 件`);
        }
        for (const inv of st.newlyViolatedInvariants.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    ! 新規不変条件違反 #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}`,
          );
        }
        if (st.newlyViolatedInvariants.length > MAX_DIFF_EXAMPLES) {
          lines.push(
            `    ! ...他 ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES} 件`,
          );
        }
        for (const inv of st.resolvedInvariantViolations.slice(0, MAX_DIFF_EXAMPLES)) {
          lines.push(
            `    ✓ 不変条件違反解消 #${inv.invariantId}: ${formatStateSnapshot(inv.snapshot)}`,
          );
        }
        if (st.resolvedInvariantViolations.length > MAX_DIFF_EXAMPLES) {
          lines.push(
            `    ✓ ...他 ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES} 件`,
          );
        }
      }
      for (const pm of page.behavior.permissionMatrices) {
        lines.push(
          `  [行動差分] permission_matrix #${pm.blockId}: 権限変更 ${pm.changes.length} 件`,
        );
        for (const ch of pm.changes.slice(0, MAX_DIFF_EXAMPLES)) {
          const target = ch.resource ? `${ch.action} (${ch.resource})` : ch.action;
          lines.push(
            `    - ${ch.roleId} / ${target}: ${ch.beforeLevel ?? "—"} -> ${ch.afterLevel ?? "—"}`,
          );
        }
        if (pm.changes.length > MAX_DIFF_EXAMPLES) {
          lines.push(`    - ...他 ${pm.changes.length - MAX_DIFF_EXAMPLES} 件`);
        }
      }
    }
  }
  if (diff.impactedReferences.length > 0) {
    lines.push("影響を受ける他ページからの参照:");
    for (const imp of diff.impactedReferences) {
      lines.push(`  - ${imp.fromSpecKey} (${imp.fromFile}) -> ${imp.href}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Formats a semantic + behavioral diff as PR-ready GitHub Flavored Markdown with concrete examples. */
export function formatSpecDiffMarkdown(diff: SpecProjectDiffResult): string {
  if (!diff.hasChanges) {
    return "## Jiku 仕様差分\n\n検査対象の Jiku ブロックに意味的な変更はありません。Markdown 本文は比較対象外です。\n";
  }
  const lines: string[] = [
    "## Jiku 仕様差分サマリー",
    "",
    "| ページ | 変更種別 | ブロック変更 | 行動差分 | TBD 増減 |",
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
          `- **\`${page.specKey}#${dt.blockId}\`** (判定表): ⚠️ 比較不能（${comparisonLimit(dt.reason, "ja")}）`,
        );
      } else behaviorSections.push(
        `- **\`${page.specKey}#${dt.blockId}\`** (判定表): 結果変更 ${dt.changedOutcomes.length} 件、新規カバー ${dt.newlyCovered.length} 件、未カバー化 ${dt.newlyUncovered.length} 件`,
      );
      const rows: string[] = [];
      for (const item of dt.changedOutcomes.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | ${escapeMarkdownCell(formatOutcomeList(item.beforeOutcomes))} | **${escapeMarkdownCell(formatOutcomeList(item.afterOutcomes))}** |`,
        );
      }
      for (const item of dt.newlyCovered.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | （未定義） | **${escapeMarkdownCell(formatOutcomeList(item.afterOutcomes))}** |`,
        );
      }
      for (const item of dt.newlyUncovered.slice(0, MAX_DIFF_EXAMPLES)) {
        rows.push(
          `| ${escapeMarkdownCell(formatInputCondition(dt.conditionLabels, item.inputs))} | ${escapeMarkdownCell(formatOutcomeList(item.beforeOutcomes))} | **（未定義）** |`,
        );
      }
      if (rows.length > 0) {
        behaviorSections.push(
          "",
          "| 影響を受ける具体入力 | 変更前 | 変更後 |",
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
        behaviorSections.push(`  - ...他 ${omittedDt} 件の入力差分`);
      }
      for (const c of dt.addedConflicts.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          `  - ⚠️ 新規ルール衝突 (${c.policy}): 行 #${c.rowA + 1} / #${c.rowB + 1}（入力例: \`${formatInputCondition(dt.conditionLabels, c.witness)}\`）`,
        );
      }
      if (dt.addedConflicts.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${dt.addedConflicts.length - MAX_DIFF_EXAMPLES} 件の衝突`,
        );
      }
    }
    for (const st of page.behavior.stateMachines) {
      if (st.truncated) behaviorSections.push(`- ⚠️ #${st.blockId}: 探索上限に達したため、以下は部分的な結果です。`);
      const invSummary =
        st.newlyViolatedInvariants.length > 0 ||
        st.resolvedInvariantViolations.length > 0
          ? `、不変条件違反 +${st.newlyViolatedInvariants.length}/-${st.resolvedInvariantViolations.length}`
          : "";
      behaviorSections.push(
        `- **\`${page.specKey}#${st.blockId}\`** (状態遷移): 遷移 +${st.addedTransitions.length}/-${st.removedTransitions.length}、デッドロック +${st.newlyDeadlocked.length}/-${st.resolvedDeadlocks.length}${invSummary}`,
      );
      for (const t of st.addedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(`  - ➕ 遷移追加: \`${formatTransitionEdge(t)}\``);
      }
      if (st.addedTransitions.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.addedTransitions.length - MAX_DIFF_EXAMPLES} 件の追加遷移`,
        );
      }
      for (const t of st.removedTransitions.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(`  - ➖ 遷移削除: \`${formatTransitionEdge(t)}\``);
      }
      if (st.removedTransitions.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.removedTransitions.length - MAX_DIFF_EXAMPLES} 件の削除遷移`,
        );
      }
      for (const snap of st.newlyDeadlocked.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(`  - ⚠️ 新規デッドロック: \`${formatStateSnapshot(snap)}\``);
      }
      if (st.newlyDeadlocked.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.newlyDeadlocked.length - MAX_DIFF_EXAMPLES} 件の新規デッドロック`,
        );
      }
      for (const snap of st.resolvedDeadlocks.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(`  - ✅ デッドロック解消: \`${formatStateSnapshot(snap)}\``);
      }
      if (st.resolvedDeadlocks.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.resolvedDeadlocks.length - MAX_DIFF_EXAMPLES} 件の解消`,
        );
      }
      for (const inv of st.newlyViolatedInvariants.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          `  - ⚠️ 新規不変条件違反 \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\``,
        );
      }
      if (st.newlyViolatedInvariants.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.newlyViolatedInvariants.length - MAX_DIFF_EXAMPLES} 件の新規不変条件違反`,
        );
      }
      for (const inv of st.resolvedInvariantViolations.slice(0, MAX_DIFF_EXAMPLES)) {
        behaviorSections.push(
          `  - ✅ 不変条件違反解消 \`#${inv.invariantId}\`: \`${formatStateSnapshot(inv.snapshot)}\``,
        );
      }
      if (st.resolvedInvariantViolations.length > MAX_DIFF_EXAMPLES) {
        behaviorSections.push(
          `  - ...他 ${st.resolvedInvariantViolations.length - MAX_DIFF_EXAMPLES} 件の解消`,
        );
      }
    }
    for (const pm of page.behavior.permissionMatrices) {
      behaviorSections.push(
        `- **\`${page.specKey}#${pm.blockId}\`** (権限表): 権限セル変更 ${pm.changes.length} 件`,
      );
      if (pm.changes.length > 0) {
        behaviorSections.push(
          "",
          "| ロール | 操作 | 変更前 | 変更後 |",
          "| --- | --- | --- | --- |",
          ...pm.changes.slice(0, MAX_DIFF_EXAMPLES).map((ch) => {
            const target = ch.resource ? `${ch.action} (${ch.resource})` : ch.action;
            return `| \`${escapeMarkdownCell(ch.roleId)}\` | ${escapeMarkdownCell(target)} | ${escapeMarkdownCell(ch.beforeLevel ?? "—")} | **${escapeMarkdownCell(ch.afterLevel ?? "—")}** |`;
          }),
          "",
        );
        if (pm.changes.length > MAX_DIFF_EXAMPLES) {
          behaviorSections.push(
            `  - ...他 ${pm.changes.length - MAX_DIFF_EXAMPLES} 件の権限変更`,
          );
        }
      }
    }
  }
  if (behaviorSections.length > 0) {
    lines.push("", "### 行動差分（Behavioral Diff）", "", ...behaviorSections);
  }

  if (diff.impactedReferences.length > 0) {
    lines.push("", "### 影響を受ける参照元ページ", "");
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
