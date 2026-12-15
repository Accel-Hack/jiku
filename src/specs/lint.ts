import { findInvisibleCharacters, formatInvisibleCharacterHit } from "../text";
import { addDirectedEdge, stronglyConnectedComponents } from "./directed-graph";
import type { Block, BlockOf, SpecBlock, SpecDocument } from "./document";
import { validateJsonSchemaExample } from "./json-schema-check";
import {
  analyzeStateMachine,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  verifyAcceptanceAgainstDecisionTables,
} from "./logic";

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

function checkUnusedGroups(
  out: SpecLintWarning[],
  block: Pick<Block, "id" | "title" | "type">,
  groups: readonly { id: string; title: string }[] | undefined,
  items: readonly { group?: string }[],
) {
  if (!groups?.length) return;
  const used = new Set(
    items.flatMap((item) => (item.group ? [item.group] : [])),
  );
  for (const group of groups) {
    if (!used.has(group.id)) {
      addWarning(
        out,
        block,
        "unused_group",
        `ブロック「${block.title}」(#${block.id}) のグループ「${group.title}」(${group.id}) はどの項目からも参照されていません。`,
        group.id,
      );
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
  axisLabel?: string,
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
  const axisPrefix = axisLabel ? `（軸「${axisLabel}」）` : "";
  for (const state of reachableTargets) {
    if (!outgoing.has(state) && !terminals.has(state)) {
      addWarning(
        out,
        block,
        "state_deadlock",
        `状態遷移「${block.title}」(#${block.id})${axisPrefix} の状態「${state}」は出口遷移がなく terminal にも登録されていません。`,
        state,
      );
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
    addWarning(
      out,
      block,
      "state_cycle_without_terminal",
      `状態遷移「${block.title}」(#${block.id})${axisPrefix} の状態「${states.join("」「")}」は循環し、どの終端状態にも到達できません。`,
      states[0],
    );
  }
}

function checkInvisibleCharacters(
  out: SpecLintWarning[],
  block: Pick<SpecBlock, "id" | "title" | "type">,
  value: unknown,
  path: string,
) {
  if (typeof value === "string") {
    for (const hit of findInvisibleCharacters(value)) {
      out.push({
        rule: "invisible_character",
        blockId: block.id,
        blockTitle: block.title,
        blockType: block.type,
        codePoint: hit.codePoint,
        path,
        index: hit.index,
        count: hit.count,
        message: `ブロック (#${block.id}) の ${path} に不可視文字 ${formatInvisibleCharacterHit(hit)}。エスケープ表記が実体の文字に置き換わっていないか確認してください。`,
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      checkInvisibleCharacters(out, block, item, `${path}[${index}]`);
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
      );
    }
  }
}

/** Collects only the `invisible_character` warnings of a spec document. */
export function collectInvisibleCharacterWarnings(
  doc: Pick<SpecDocument, "blocks">,
): SpecLintWarning[] {
  const out: SpecLintWarning[] = [];
  for (const block of doc.blocks) {
    checkInvisibleCharacters(out, block, block, "");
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
): SpecLintWarning[] {
  const out: SpecLintWarning[] = [];
  for (const block of doc.blocks) {
    switch (block.type) {
      case "data_model": {
        if (block.mode === "physical") {
          checkUnusedGroups(out, block, block.groups, block.tables);
        }
        break;
      }
      case "decision_table": {
        for (const conflict of detectDecisionTableConflicts(block)) {
          const detail =
            conflict.policy === "unique"
              ? "重複します（unique 違反）"
              : "異なる結果を返します（any 違反）";
          addWarning(
            out,
            block,
            "decision_table_conflict",
            `判定表「${block.title}」(#${block.id}) のルール #${conflict.rowA + 1} と #${conflict.rowB + 1} が共通入力（${conflict.witness.join(" / ")}）で${detail}。`,
            conflict.targetId,
          );
        }
        if (
          block.condition_domains &&
          block.conditions.every((col) => Boolean(block.condition_domains?.[col]))
        ) {
          const gaps = detectDecisionTableGaps(block);
          if (gaps.checked && gaps.uncoveredCount > 0) {
            const sample = gaps.sampleUncovered[0]?.join(" / ") ?? "";
            addWarning(
              out,
              block,
              "decision_table_gap",
              `判定表「${block.title}」(#${block.id}) は宣言済みドメインの全 ${gaps.totalCombinations} 通りのうち ${gaps.uncoveredCount} 通りが未定義です（例: ${sample}）。`,
              "gap",
            );
          } else if (!gaps.checked && gaps.totalCombinations > 0) {
            addWarning(
              out,
              block,
              "decision_table_gap_truncated",
              `判定表「${block.title}」(#${block.id}) の宣言済みドメイン組合せ数（${gaps.totalCombinations} 通り以上）が上限を超えたため網羅性検査を打ち切りました。`,
              "gap_truncated",
            );
          }
        }
        break;
      }
      case "state_transitions": {
        if (block.mode === "single") {
          checkStateGraphDeadlocks(out, block, block);
          if (block.invariants?.length) {
            const analysis = analyzeStateMachine(block);
            for (const violation of analysis.invariantViolations) {
              const traceText =
                violation.trace.length > 0
                  ? `（経路: ${violation.trace.map((s) => s.event).join(" → ")}）`
                  : "（初期状態）";
              addWarning(
                out,
                block,
                "state_invariant_violation",
                `状態遷移「${block.title}」(#${block.id}) の禁止状態不変条件「${violation.description ?? violation.invariantId}」(${violation.invariantId}) に到達します${traceText}。`,
                violation.invariantId,
              );
            }
            if (analysis.truncated) {
              addWarning(
                out,
                block,
                "state_space_truncated",
                `状態遷移「${block.title}」(#${block.id}) の状態探索が上限（${analysis.reachableStateCount} 状態）に達したため探索を打ち切りました。`,
                "truncated",
              );
            }
          }
        } else {
          const axisTitleById = new Map(
            block.axes.map((axis) => [axis.id, axis.title]),
          );
          for (const axis of block.axes) {
            checkStateGraphDeadlocks(out, block, axis, axis.title);
          }
          const analysis = analyzeStateMachine(block);
          if (!analysis.truncated) {
            for (const transition of analysis.unreachableTransitions) {
              const axisTitle =
                axisTitleById.get(transition.axisId) ?? transition.axisId;
              addWarning(
                out,
                block,
                "state_unreachable_transition",
                `状態遷移「${block.title}」(#${block.id})（軸「${axisTitle}」）の遷移「${transition.from ?? "*"} -> ${transition.to} : ${transition.event}」は初期状態から requires.axes 制約を満たす経路で一度も発火できません。`,
                transition.key,
              );
            }
          } else {
            addWarning(
              out,
              block,
              "state_space_truncated",
              `状態遷移「${block.title}」(#${block.id}) の状態探索が上限（${analysis.reachableStateCount} 状態）に達したため探索を打ち切りました。`,
              "truncated",
            );
          }
          for (const violation of analysis.invariantViolations) {
            const traceText =
              violation.trace.length > 0
                ? `（経路: ${violation.trace.map((s) => s.event).join(" → ")}）`
                : "（初期状態）";
            addWarning(
              out,
              block,
              "state_invariant_violation",
              `状態遷移「${block.title}」(#${block.id}) の禁止状態不変条件「${violation.description ?? violation.invariantId}」(${violation.invariantId}) に到達します${traceText}。`,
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
            const issues = validateJsonSchemaExample(media.schema, media.example);
            if (issues.length > 0) {
              addWarning(
                out,
                block,
                "api_example_invalid",
                `API 操作「${block.title}」(#${block.id}) のリクエスト例（${mediaType}）がスキーマに適合しません: ${issues[0]}`,
                `request_body:${mediaType}`,
              );
            }
          }
        }
        for (const [status, response] of Object.entries(block.responses)) {
          if (!response.content) continue;
          for (const [mediaType, media] of Object.entries(response.content)) {
            if (media.example === undefined) continue;
            const issues = validateJsonSchemaExample(media.schema, media.example);
            if (issues.length > 0) {
              addWarning(
                out,
                block,
                "api_example_invalid",
                `API 操作「${block.title}」(#${block.id}) の応答 ${status} 例（${mediaType}）がスキーマに適合しません: ${issues[0]}`,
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
    checkInvisibleCharacters(out, block, block, "");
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
        result.message,
        result.caseId,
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
): Map<string, SpecLintWarning[]> {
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
          item.message,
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
 * `SpecDocument` objects.
 */
export function collectProjectLintWarnings(
  pages: readonly Pick<SpecDocument, "spec_key" | "blocks">[],
): Map<string, SpecLintWarning[]> {
  return collectCrossPageLintWarningsFromSummaries(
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
  );
}
