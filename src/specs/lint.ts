import { findInvisibleCharacters, formatInvisibleCharacterHit } from "../text";
import { addDirectedEdge, stronglyConnectedComponents } from "./directed-graph";
import type { Block, BlockOf, SpecBlock, SpecDocument } from "./document";
import { validateJsonSchemaExample } from "./json-schema-check";
import { analyzeDecisionTableSymbolic, verifyCrossBlock } from "./formal";
import {
  type AcceptanceDecisionCheckResult,
  analyzeStateMachine,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  verifyAcceptanceAgainstDecisionTables,
} from "./logic";

export type SpecLintLocale = "en" | "ja";

export type SpecLintOptions = {
  /** Diagnostic language (`"ja"` default for backward compatibility, `"en"` for English). */
  locale?: SpecLintLocale;
};

export type SpecLintRule =
  | "unused_group"
  | "state_deadlock"
  | "state_cycle_without_terminal"
  | "state_unreachable_transition"
  | "state_invariant_violation"
  | "state_space_truncated"
  | "decision_table_conflict"
  | "decision_table_gap"
  | "decision_table_gap_truncated"
  | "decision_table_subsumed_rule"
  | "cross_block_unsatisfiable_guard"
  | "cross_block_permission_dead_transition"
  | "cross_block_sod_violation"
  | "cross_block_state_enum_mismatch"
  | "acceptance_case_mismatch"
  | "api_example_invalid"
  | "invisible_character";

export type SpecLintWarning = {
  rule: SpecLintRule;
  blockId: string;
  blockTitle: string;
  blockType: SpecBlock["type"];
  targetId?: string;
  /** `invisible_character` only: `U+XXXX` notation of the detected character. */
  codePoint?: string;
  /** `invisible_character` only: field path inside the block (e.g. `rows[0][1]`). */
  path?: string;
  /** `invisible_character` only: 0-based UTF-16 offset of the first occurrence. */
  index?: number;
  /** `invisible_character` only: number of occurrences in the field. */
  count?: number;
  message: string;
};

function addWarning(
  out: SpecLintWarning[],
  block: Pick<Block, "id" | "title" | "type">,
  rule: SpecLintRule,
  message: string,
  targetId?: string,
) {
  out.push({
    rule,
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    ...(targetId !== undefined ? { targetId } : {}),
    message,
  });
}

function formatAcceptanceMismatchMessage(
  result: AcceptanceDecisionCheckResult,
  locale: SpecLintLocale,
): string {
  if (locale === "ja") return result.message;
  const inputLabel = result.selection?.length ? ` (${result.selection.join(" / ")})` : "";
  if (result.status === "uncovered") {
    return `Acceptance case #${result.caseId}${inputLabel} matched no rule in decision table #${result.targetBlockId}.`;
  }
  if (result.status === "conflict") {
    const matched = (result.matchedIndices ?? []).map((i) => `#${i + 1}`).join(", ");
    return `Acceptance case #${result.caseId}${inputLabel} hit conflicting rules (${matched}) in decision table #${result.targetBlockId}.`;
  }
  const actual = (result.actualOutcomes ?? []).map((row) => row.join(" / ")).join("; ");
  return `Acceptance case #${result.caseId}${inputLabel} expected "${result.expected}" but decision table #${result.targetBlockId} produced "${actual}".`;
}

function checkUnusedGroups(
  out: SpecLintWarning[],
  block: Pick<Block, "id" | "title" | "type">,
  groups: readonly { id: string; title: string }[] | undefined,
  items: readonly { group?: string }[],
  locale: SpecLintLocale,
) {
  if (!groups?.length) return;
  const used = new Set(
    items.flatMap((item) => (item.group ? [item.group] : [])),
  );
  for (const group of groups) {
    if (!used.has(group.id)) {
      const msg =
        locale === "en"
          ? `Group "${group.title}" (#${group.id}) in block "${block.title}" (#${block.id}) is not referenced by any item.`
          : `ブロック「${block.title}」(#${block.id}) のグループ「${group.title}」(${group.id}) はどの項目からも参照されていません。`;
      addWarning(out, block, "unused_group", msg, group.id);
    }
  }
}

function checkStateGraphDeadlocks(
  out: SpecLintWarning[],
  block: Pick<Block, "id" | "title" | "type">,
  graph: {
    initial?: string;
    terminal?: readonly string[];
    creation_transitions?: readonly { to: string }[];
    transitions: readonly { from: string; to: string }[];
  },
  axisLabel: string | undefined,
  locale: SpecLintLocale,
) {
  const outgoing = new Map<string, string[]>();
  for (const { from, to } of graph.transitions)
    addDirectedEdge(outgoing, from, to);
  const terminals = new Set(graph.terminal ?? []);
  const reachableTargets = new Set<string>([
    ...(graph.initial ? [graph.initial] : []),
    ...(graph.creation_transitions ?? []).map((t) => t.to),
    ...graph.transitions.map((t) => t.to),
  ]);
  const axisPrefixJa = axisLabel ? `（軸「${axisLabel}」）` : "";
  const axisPrefixEn = axisLabel ? ` (axis "${axisLabel}")` : "";
  for (const state of reachableTargets) {
    if (!outgoing.has(state) && !terminals.has(state)) {
      const msg =
        locale === "en"
          ? `State "${state}" in #${block.id}${axisPrefixEn} has no outgoing transitions and is not declared terminal.`
          : `状態遷移「${block.title}」(#${block.id})${axisPrefixJa} の状態「${state}」は出口遷移がなく terminal にも登録されていません。`;
      addWarning(out, block, "state_deadlock", msg, state);
    }
  }

  if (!terminals.size) return;
  const canReachTerminal = new Set(terminals);
  for (const states of stronglyConnectedComponents(outgoing)) {
    if (
      states.some(
        (state) =>
          canReachTerminal.has(state) ||
          outgoing.get(state)?.some((next) => canReachTerminal.has(next)),
      )
    ) {
      for (const state of states) canReachTerminal.add(state);
      continue;
    }
    const [first] = states;
    if (
      first === undefined ||
      (states.length === 1 && !outgoing.get(first)?.includes(first))
    )
      continue;
    states.sort();
    const msg =
      locale === "en"
        ? `States (${states.join(", ")}) in #${block.id}${axisPrefixEn} form a cycle that cannot reach any terminal state.`
        : `状態遷移「${block.title}」(#${block.id})${axisPrefixJa} の状態「${states.join("」「")}」は循環し、どの終端状態にも到達できません。`;
    addWarning(out, block, "state_cycle_without_terminal", msg, states[0]);
  }
}

function checkInvisibleCharacters(
  out: SpecLintWarning[],
  block: Pick<SpecBlock, "id" | "title" | "type">,
  value: unknown,
  path: string,
  locale: SpecLintLocale,
) {
  if (typeof value === "string") {
    for (const hit of findInvisibleCharacters(value)) {
      const message =
        locale === "en"
          ? `Field '${path}' in block #${block.id} contains ${hit.count} occurrence(s) of invisible character ${hit.codePoint} (first at UTF-16 index ${hit.index}).`
          : `ブロック (#${block.id}) の ${path} に不可視文字 ${formatInvisibleCharacterHit(hit)}。エスケープ表記が実体の文字に置き換わっていないか確認してください。`;
      out.push({
        rule: "invisible_character",
        blockId: block.id,
        blockTitle: block.title,
        blockType: block.type,
        codePoint: hit.codePoint,
        path,
        index: hit.index,
        count: hit.count,
        message,
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      checkInvisibleCharacters(out, block, item, `${path}[${index}]`, locale);
    });
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      checkInvisibleCharacters(
        out,
        block,
        child,
        path ? `${path}.${key}` : key,
        locale,
      );
    }
  }
}

/** Collects only the `invisible_character` warnings of a spec document. */
export function collectInvisibleCharacterWarnings(
  doc: Pick<SpecDocument, "blocks">,
  options?: SpecLintOptions,
): SpecLintWarning[] {
  const locale: SpecLintLocale = options?.locale ?? "ja";
  const out: SpecLintWarning[] = [];
  for (const block of doc.blocks) {
    checkInvisibleCharacters(out, block, block, "", locale);
  }
  return out;
}

/**
 * Collects behavioral and structural design-quality warnings for a validated
 * Jiku document (deadlocks, invariants, decision-table conflicts/gaps,
 * acceptance cross-checks, API example schemas, unused groups, invisible chars).
 */
export function collectSpecLintWarnings(
  doc: Pick<SpecDocument, "blocks"> & { spec_key?: string },
  options?: SpecLintOptions,
): SpecLintWarning[] {
  const locale: SpecLintLocale = options?.locale ?? "ja";
  const isEn = locale === "en";
  const out: SpecLintWarning[] = [];
  for (const block of doc.blocks) {
    switch (block.type) {
      case "data_model": {
        if (block.mode === "physical") {
          checkUnusedGroups(out, block, block.groups, block.tables, locale);
        }
        break;
      }
      case "decision_table": {
        for (const conflict of detectDecisionTableConflicts(block)) {
          const message = isEn
            ? `Rules #${conflict.rowA + 1} and #${conflict.rowB + 1} in #${block.id} overlap on (${conflict.witness.join(" / ")}) — ${
                conflict.policy === "unique"
                  ? "violates hit_policy = unique."
                  : "produces conflicting outcomes (violates hit_policy = any)."
              }`
            : `判定表「${block.title}」(#${block.id}) のルール #${conflict.rowA + 1} と #${conflict.rowB + 1} が共通入力（${conflict.witness.join(" / ")}）で${
                conflict.policy === "unique"
                  ? "重複します（unique 違反）"
                  : "異なる結果を返します（any 違反）"
              }。`;
          addWarning(
            out,
            block,
            "decision_table_conflict",
            message,
            conflict.targetId,
          );
        }
        for (const sub of analyzeDecisionTableSymbolic(block).subsumedRules) {
          const row = sub.ruleIndex + 1;
          const byJa = sub.subsumedBy.map((i) => `#${i + 1}`).join("・");
          const byEn = sub.subsumedBy.map((i) => `#${i + 1}`).join(", ");
          const message = isEn
            ? sub.subsumedBy.length === 0
              ? `Rule #${row} in #${block.id} has an unsatisfiable condition and can never match.`
              : `Rule #${row} in #${block.id} is completely subsumed by earlier rule(s) (${byEn}) and can never fire.`
            : sub.subsumedBy.length === 0
              ? `判定表「${block.title}」(#${block.id}) のルール #${row} は条件が空集合のため一度も一致しません。`
              : `判定表「${block.title}」(#${block.id}) のルール #${row} は先行ルール（${byJa}）に完全に包含されるため一度も採用されません。`;
          addWarning(
            out,
            block,
            "decision_table_subsumed_rule",
            message,
            String(row),
          );
        }
        if (
          block.condition_domains &&
          block.conditions.every((col) => Boolean(block.condition_domains?.[col]))
        ) {
          const gaps = detectDecisionTableGaps(block);
          if (gaps.checked && gaps.uncoveredCount > 0) {
            const sample = gaps.sampleUncovered[0]?.join(" / ") ?? "";
            const message = isEn
              ? `${gaps.uncoveredCount} of ${gaps.totalCombinations} declared domain combination(s) in #${block.id} are uncovered (e.g. ${sample}).`
              : `判定表「${block.title}」(#${block.id}) は宣言済みドメインの全 ${gaps.totalCombinations} 通りのうち ${gaps.uncoveredCount} 通りが未定義です（例: ${sample}）。`;
            addWarning(out, block, "decision_table_gap", message, "gap");
          } else if (!gaps.checked && gaps.totalCombinations > 0) {
            const message = isEn
              ? `Decision table #${block.id} condition_domains (${gaps.totalCombinations}+ combinations) exceeded the completeness check limit.`
              : `判定表「${block.title}」(#${block.id}) の宣言済みドメイン組合せ数（${gaps.totalCombinations} 通り以上）が上限を超えたため網羅性検査を打ち切りました。`;
            addWarning(
              out,
              block,
              "decision_table_gap_truncated",
              message,
              "gap_truncated",
            );
          }
        }
        break;
      }
      case "state_transitions": {
        const formatInvariantViolation = (
          violation: ReturnType<typeof analyzeStateMachine>["invariantViolations"][number],
        ): string => {
          const label = violation.description ?? violation.invariantId;
          const pathEn =
            violation.trace.length > 0
              ? ` via ${violation.trace.map((s) => s.event).join(" -> ")}`
              : " from the initial state";
          const pathJa =
            violation.trace.length > 0
              ? `（経路: ${violation.trace.map((s) => s.event).join(" → ")}）`
              : "（初期状態）";
          switch (violation.kind) {
            case "precedence":
              return isEn
                ? `Precedence invariant "${label}" (#${violation.invariantId}) in #${block.id} is violated${pathEn}.`
                : `状態遷移「${block.title}」(#${block.id}) の先行条件不変条件「${label}」(${violation.invariantId}) が破られます${pathJa}。`;
            case "eventually":
              return isEn
                ? `Eventually invariant "${label}" (#${violation.invariantId}) in #${block.id} cannot reach its target${pathEn}.`
                : `状態遷移「${block.title}」(#${block.id}) の到達可能性不変条件「${label}」(${violation.invariantId}) を満たせない状態に到達します${pathJa}。`;
            case "irreversible":
              return isEn
                ? `Irreversible invariant "${label}" (#${violation.invariantId}) in #${block.id} is violated${pathEn}.`
                : `状態遷移「${block.title}」(#${block.id}) の不可逆不変条件「${label}」(${violation.invariantId}) が破られます${pathJa}。`;
            default:
              return isEn
                ? `Forbidden invariant "${label}" (#${violation.invariantId}) in #${block.id} is reachable${pathEn}.`
                : `状態遷移「${block.title}」(#${block.id}) の禁止状態不変条件「${label}」(${violation.invariantId}) に到達します${pathJa}。`;
          }
        };
        if (block.mode === "single") {
          checkStateGraphDeadlocks(out, block, block, undefined, locale);
          if (block.invariants?.length) {
            const analysis = analyzeStateMachine(block);
            for (const violation of analysis.invariantViolations) {
              addWarning(
                out,
                block,
                "state_invariant_violation",
                formatInvariantViolation(violation),
                violation.invariantId,
              );
            }
            if (analysis.truncated) {
              const message = isEn
                ? `State space exploration in #${block.id} reached the limit (${analysis.reachableStateCount} states).`
                : `状態遷移「${block.title}」(#${block.id}) の状態探索が上限（${analysis.reachableStateCount} 状態）に達したため探索を打ち切りました。`;
              addWarning(out, block, "state_space_truncated", message, "truncated");
            }
          }
        } else {
          const axisTitleById = new Map(
            block.axes.map((axis) => [axis.id, axis.title]),
          );
          for (const axis of block.axes) {
            checkStateGraphDeadlocks(out, block, axis, axis.title, locale);
          }
          const analysis = analyzeStateMachine(block);
          if (!analysis.truncated) {
            for (const transition of analysis.unreachableTransitions) {
              const axisTitle =
                axisTitleById.get(transition.axisId) ?? transition.axisId;
              const message = isEn
                ? `Transition "${transition.from ?? "*"} -> ${transition.to} : ${transition.event}" in #${block.id} (axis "${axisTitle}") is unreachable under requires.axes constraints.`
                : `状態遷移「${block.title}」(#${block.id})（軸「${axisTitle}」）の遷移「${transition.from ?? "*"} -> ${transition.to} : ${transition.event}」は初期状態から requires.axes 制約を満たす経路で一度も発火できません。`;
              addWarning(
                out,
                block,
                "state_unreachable_transition",
                message,
                transition.key,
              );
            }
          } else {
            const message = isEn
              ? `State space exploration in #${block.id} reached the limit (${analysis.reachableStateCount} states).`
              : `状態遷移「${block.title}」(#${block.id}) の状態探索が上限（${analysis.reachableStateCount} 状態）に達したため探索を打ち切りました。`;
            addWarning(out, block, "state_space_truncated", message, "truncated");
          }
          for (const violation of analysis.invariantViolations) {
            addWarning(
              out,
              block,
              "state_invariant_violation",
              formatInvariantViolation(violation),
              violation.invariantId,
            );
          }
        }
        break;
      }
      case "api_operation": {
        if (block.request_body) {
          for (const [mediaType, media] of Object.entries(
            block.request_body.content,
          )) {
            if (media.example === undefined) continue;
            const issues = validateJsonSchemaExample(
              media.schema,
              media.example,
              "$",
              locale,
            );
            if (issues.length > 0) {
              const message = isEn
                ? `API #${block.id} request_body (${mediaType}) example violates schema: ${issues[0]}`
                : `API 操作「${block.title}」(#${block.id}) のリクエスト例（${mediaType}）がスキーマに適合しません: ${issues[0]}`;
              addWarning(
                out,
                block,
                "api_example_invalid",
                message,
                `request_body:${mediaType}`,
              );
            }
          }
        }
        for (const [status, response] of Object.entries(block.responses)) {
          if (!response.content) continue;
          for (const [mediaType, media] of Object.entries(response.content)) {
            if (media.example === undefined) continue;
            const issues = validateJsonSchemaExample(
              media.schema,
              media.example,
              "$",
              locale,
            );
            if (issues.length > 0) {
              const message = isEn
                ? `API #${block.id} response ${status} (${mediaType}) example violates schema: ${issues[0]}`
                : `API 操作「${block.title}」(#${block.id}) の応答 ${status} 例（${mediaType}）がスキーマに適合しません: ${issues[0]}`;
              addWarning(
                out,
                block,
                "api_example_invalid",
                message,
                `response:${status}:${mediaType}`,
              );
            }
          }
        }
        break;
      }
      default:
        break;
    }
    checkInvisibleCharacters(out, block, block, "", locale);
  }
  if (doc.spec_key) {
    const acceptanceById = new Map(
      doc.blocks.flatMap((block) =>
        block.type === "acceptance_criteria" ? [[block.id, block] as const] : [],
      ),
    );
    const report = verifyAcceptanceAgainstDecisionTables({
      spec_key: doc.spec_key,
      blocks: doc.blocks,
    });
    for (const result of report.results) {
      if (
        result.targetSpecKey !== doc.spec_key ||
        result.status === "pass" ||
        result.status === "skipped"
      ) {
        continue;
      }
      const block = acceptanceById.get(result.blockId);
      if (!block) continue;
      addWarning(
        out,
        block,
        "acceptance_case_mismatch",
        formatAcceptanceMismatchMessage(result, locale),
        result.caseId,
      );
    }
  }
  const hasCrossBlockCandidates = doc.blocks.some(
    (b) =>
      b.type === "state_transitions" ||
      (b.type === "data_model" && b.mode === "physical"),
  );
  if (hasCrossBlockCandidates) {
    const blockById = new Map(doc.blocks.map((b) => [b.id, b]));
    const cross = verifyCrossBlock(doc);
    for (const finding of cross.findings) {
      const block = blockById.get(finding.blockId);
      if (
        !block ||
        (block.type !== "state_transitions" && block.type !== "data_model")
      ) {
        continue;
      }
      addWarning(
        out,
        block,
        finding.rule,
        isEn ? finding.detail : finding.detailJa,
        finding.targetId,
      );
    }
  }
  return out;
}

export type ProjectLintPageInput = {
  spec_key: string;
  decisionTables: readonly BlockOf<"decision_table">[];
  acceptanceBlocks: readonly BlockOf<"acceptance_criteria">[];
};

/**
 * Evaluates cross-page lint rules across a validated project input set without
 * duplicating single-page findings:
 * - Cross-page `acceptance_case_mismatch` (acceptance_criteria -> another page's decision_table)
 */
export function collectCrossPageLintWarningsFromSummaries(
  pages: readonly ProjectLintPageInput[],
  options?: SpecLintOptions,
): Map<string, SpecLintWarning[]> {
  const locale: SpecLintLocale = options?.locale ?? "ja";
  const result = new Map<string, SpecLintWarning[]>();
  if (pages.length <= 1) return result;

  const docsByKey = new Map<
    string,
    Pick<SpecDocument, "spec_key" | "blocks">
  >();

  for (const page of pages) {
    docsByKey.set(page.spec_key, {
      spec_key: page.spec_key,
      blocks: [...page.decisionTables, ...page.acceptanceBlocks],
    });
  }

  for (const page of pages) {
    const warnings: SpecLintWarning[] = [];
    if (page.acceptanceBlocks.length > 0) {
      const acceptanceById = new Map(
        page.acceptanceBlocks.map((b) => [b.id, b]),
      );
      const report = verifyAcceptanceAgainstDecisionTables(
        { spec_key: page.spec_key, blocks: [...page.acceptanceBlocks] },
        docsByKey,
      );
      for (const item of report.results) {
        if (
          item.targetSpecKey === page.spec_key ||
          item.status === "pass" ||
          item.status === "skipped"
        ) {
          continue;
        }
        const block = acceptanceById.get(item.blockId);
        if (!block) continue;
        addWarning(
          warnings,
          block,
          "acceptance_case_mismatch",
          formatAcceptanceMismatchMessage(item, locale),
          item.caseId,
        );
      }
    }

    if (warnings.length > 0) {
      result.set(page.spec_key, warnings);
    }
  }
  return result;
}

/**
 * Convenience wrapper for running cross-page lint rules directly on full
 * `SpecDocument` objects (including cross-page acceptance & cross-block checks).
 */
export function collectProjectLintWarnings(
  pages: readonly Pick<SpecDocument, "spec_key" | "blocks">[],
  options?: SpecLintOptions,
): Map<string, SpecLintWarning[]> {
  const isEn = (options?.locale ?? "ja") === "en";
  const result = collectCrossPageLintWarningsFromSummaries(
    pages.map((page) => ({
      spec_key: page.spec_key,
      decisionTables: page.blocks.filter(
        (b): b is BlockOf<"decision_table"> => b.type === "decision_table",
      ),
      acceptanceBlocks: page.blocks.filter(
        (b): b is BlockOf<"acceptance_criteria"> =>
          b.type === "acceptance_criteria",
      ),
    })),
    options,
  );
  if (pages.length <= 1) return result;
  for (const page of pages) {
    const cross = verifyCrossBlock(page, pages);
    const blockById = new Map(page.blocks.map((b) => [b.id, b]));
    for (const finding of cross.findings) {
      if (finding.relatedSpecKey === page.spec_key) continue;
      const block = blockById.get(finding.blockId);
      if (
        !block ||
        (block.type !== "state_transitions" && block.type !== "data_model")
      ) {
        continue;
      }
      const bucket = result.get(page.spec_key) ?? [];
      addWarning(
        bucket,
        block,
        finding.rule,
        isEn ? finding.detail : finding.detailJa,
        finding.targetId,
      );
      result.set(page.spec_key, bucket);
    }
  }
  return result;
}
