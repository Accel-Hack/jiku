import { findInvisibleCharacters, formatInvisibleCharacterHit } from "../text";
import { addDirectedEdge, stronglyConnectedComponents } from "./directed-graph";
import type { Block, SpecBlock, SpecDocument } from "./document";
import { resolveDocumentFieldNumbering } from "./field-numbering";
import {
  analyzeStateMachine,
  detectDecisionTableConflicts,
  verifyAcceptanceAgainstDecisionTables,
} from "./logic";

export type SpecLintRule =
  | "unused_group"
  | "isolated_screen"
  | "isolated_node"
  | "isolated_job"
  | "isolated_stage"
  | "isolated_step"
  | "state_deadlock"
  | "state_cycle_without_terminal"
  | "state_unreachable_transition"
  | "decision_table_conflict"
  | "acceptance_case_mismatch"
  | "undefined_field_id"
  | "unplaced_field_id"
  | "invisible_character"
  | "oversized_markdown";

/** Markdown blocks longer than this are reported by the oversized_markdown rule. */
export const oversizedMarkdownThreshold = 8000;

// Keep JS and native lint diagnostics identical on engines without locale data.
function formatCharacterCount(length: number): string {
  return String(length).replace(/\B(?=(\d{3})+$)/g, ",");
}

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

function checkArchitectureNodes(
  out: SpecLintWarning[],
  block: Pick<Block, "id" | "title" | "type">,
  nodes: readonly { id: string; title: string; parent?: string }[],
  connections: readonly { from: string; to: string }[],
  envTitle?: string,
) {
  if (nodes.length <= 1 || connections.length === 0) return;
  const connected = new Set(connections.flatMap((c) => [c.from, c.to]));
  const parentIds = new Set(nodes.flatMap((n) => (n.parent ? [n.parent] : [])));
  const scopePrefix = envTitle ? `（環境「${envTitle}」）` : "";
  for (const node of nodes) {
    if (!connected.has(node.id) && !parentIds.has(node.id)) {
      addWarning(
        out,
        block,
        "isolated_node",
        `構成図「${block.title}」(#${block.id})${scopePrefix} の構成要素「${node.title}」(${node.id}) はどの接続にも関与していません。`,
        node.id,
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
    // Downstream components have already been processed. Any exit to a
    // terminal-reaching component gives every state in this component a path.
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
 * Collects non-blocking design-quality warnings (unused groups, isolated diagram
 * elements, non-terminal deadlock states, and invisible characters) for a
 * validated spec document.
 */
export function collectSpecLintWarnings(
  doc: Pick<SpecDocument, "blocks"> & { spec_key?: string },
): SpecLintWarning[] {
  const out: SpecLintWarning[] = [];
  const fieldNumbering = resolveDocumentFieldNumbering(doc.blocks);
  for (const block of doc.blocks) {
    switch (block.type) {
      case "html":
      case "screen_layout": {
        const plan = fieldNumbering.byBinderId.get(block.id);
        if (!plan) break;
        const kindLabel =
          block.type === "html" ? "HTML モック" : "画面レイアウト";
        const refLabel =
          block.type === "html" ? "data-field-id" : "項目参照";
        for (const fieldId of plan.undefinedFieldIds) {
          addWarning(
            out,
            block,
            "undefined_field_id",
            `${kindLabel}「${block.title}」(#${block.id}) の ${refLabel} "${fieldId}" は参照先の項目定義 (#${plan.fieldsBlockId}) に定義されていません。`,
            fieldId,
          );
        }
        for (const fieldId of plan.unplacedFieldIds) {
          const fieldName = plan.names.get(fieldId);
          const label = fieldName ? `「${fieldName}」(${fieldId})` : fieldId;
          addWarning(
            out,
            block,
            "unplaced_field_id",
            `項目定義 (#${plan.fieldsBlockId}) の項目 ${label} が${kindLabel}「${block.title}」(#${block.id}) に配置されていません。`,
            fieldId,
          );
        }
        break;
      }
      case "markdown": {
        if (block.body.length > oversizedMarkdownThreshold) {
          addWarning(
            out,
            block,
            "oversized_markdown",
            `本文ブロック「${block.title}」(#${block.id}) は ${formatCharacterCount(block.body.length)} 文字あります（目安 ${formatCharacterCount(oversizedMarkdownThreshold)} 文字）。話題ごとに ### 見出しを境に別のブロックへ分けると、検索・リンク・部分更新・レビューの単位が細かくなります。`,
          );
        }
        break;
      }
      case "screen_flow": {
        checkUnusedGroups(out, block, block.groups, block.screens);
        if (block.screens.length > 1 && block.transitions.length > 0) {
          const connected = new Set<string>([
            ...(block.initial ? [block.initial] : []),
            ...block.transitions.flatMap((t) => [
              t.from,
              ...(t.to ? [t.to] : []),
            ]),
            ...block.screens.flatMap((s) =>
              s.mock_actions?.length
                ? [s.id, ...s.mock_actions.map((a) => a.goto)]
                : [],
            ),
          ]);
          for (const screen of block.screens) {
            if (!connected.has(screen.id)) {
              addWarning(
                out,
                block,
                "isolated_screen",
                `画面遷移「${block.title}」(#${block.id}) の画面「${screen.title}」(${screen.id}) はどの遷移にも接続されていません。`,
                screen.id,
              );
            }
          }
        }
        break;
      }
      case "swimlane": {
        if (!block.handoffs.length) break;
        const connected = new Set(
          block.handoffs.flatMap(({ from, to }) => [from, to]),
        );
        for (const step of block.steps) {
          if (!connected.has(step.id)) {
            addWarning(
              out,
              block,
              "isolated_step",
              `業務フロー「${block.title}」(#${block.id}) の手順「${step.title}」(${step.id}) はどの引き渡しにも接続されていません。`,
              step.id,
            );
          }
        }
        break;
      }
      case "data_model": {
        if (block.mode === "physical") {
          checkUnusedGroups(out, block, block.groups, block.tables);
        }
        break;
      }
      case "job_flow": {
        checkUnusedGroups(out, block, block.groups, block.jobs);
        const triggers = block.triggers ?? [];
        if (block.jobs.length > 1 && triggers.length > 0) {
          const connected = new Set(
            triggers.flatMap((t) => [t.target, ...t.after.map((c) => c.job)]),
          );
          for (const job of block.jobs) {
            const hasSchedule = Boolean(
              job.schedule || job.start_time || job.cron,
            );
            if (!connected.has(job.id) && !hasSchedule) {
              addWarning(
                out,
                block,
                "isolated_job",
                `ジョブフロー「${block.title}」(#${block.id}) のジョブ「${job.title}」(${job.id}) は起動条件（triggers）にもスケジュールにも紐づいていません。`,
                job.id,
              );
            }
          }
        }
        break;
      }
      case "architecture": {
        if (block.mode === "logical") {
          checkArchitectureNodes(out, block, block.nodes, block.connections);
        } else {
          for (const env of block.environments) {
            checkArchitectureNodes(
              out,
              block,
              env.nodes,
              env.connections,
              env.title,
            );
          }
        }
        break;
      }
      case "data_flow": {
        if (
          block.mode === "pipeline" &&
          block.stages.length > 1 &&
          block.flows.length > 0
        ) {
          const connected = new Set(block.flows.flatMap((f) => [f.from, f.to]));
          for (const stage of block.stages) {
            if (!connected.has(stage.id)) {
              addWarning(
                out,
                block,
                "isolated_stage",
                `データ遷移「${block.title}」(#${block.id}) のステージ「${stage.title}」(${stage.id}) はどの経路にも接続されていません。`,
                stage.id,
              );
            }
          }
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
        break;
      }
      case "state_transitions": {
        if (block.mode === "single") {
          checkStateGraphDeadlocks(out, block, block);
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
