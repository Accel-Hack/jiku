import { blockSearchTypeLabels } from "@jiku-lang/jiku/block-labels";
import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import type { BlockOf, SpecBlock, SpecDocument } from "@jiku-lang/jiku/document";
import type {
  DecisionTableBehaviorDiff,
  PermissionMatrixBehaviorDiff,
  SpecBehaviorDiff,
  StateMachineBehaviorDiff,
} from "@jiku-lang/jiku/logic";
import {
  renderStateTransitionDiffToSvgTemplate,
  type StateTransitionDiffGraphInput,
} from "../diagram-renderer";
import { DiagramStyleContext } from "../diagram-style-context";
import { BlockContent, type DocumentResources } from "./document-view";

export type VisualDiffSectionSummary = {
  key: string;
  action: "added" | "removed" | "modified" | "renamed";
  fromTitle?: string;
  toTitle?: string;
  statementChanges: readonly string[];
};

export type VisualDiffBlockSummary = {
  id: string;
  type: string;
  action: "added" | "removed" | "modified";
  renamed?: { from: string; to: string };
  typeChanged?: { from: string; to: string };
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: readonly string[];
  sectionChanges: readonly VisualDiffSectionSummary[];
};

export type VisualDiffTbdChange = {
  path: string;
  action: "added" | "resolved" | "updated";
  fromNote?: string;
  toNote?: string;
  resolvedValue?: string;
};

export type VisualDiffPageEntry = {
  specKey: string;
  action: "added" | "removed" | "modified";
  beforeTitle?: string;
  afterTitle?: string;
  beforeFile?: string;
  afterFile?: string;
  beforeDocument?: SpecDocument;
  afterDocument?: SpecDocument;
  headerChanges?: readonly string[];
  blockOrderChanged?: boolean;
  blockChanges?: readonly VisualDiffBlockSummary[];
  tbdChanges?: readonly VisualDiffTbdChange[];
  behavior?: SpecBehaviorDiff;
};

export type VisualDiffImpactedRef = {
  fromFile: string;
  fromSpecKey: string;
  href: string;
  targetSpecKey: string;
  targetAnchor?: string;
};

export type SpecVisualDiffFilter = "all" | "behavior" | "blocks";

export type SpecVisualDiffViewProps = {
  pages: readonly VisualDiffPageEntry[];
  impactedReferences?: readonly VisualDiffImpactedRef[];
  locale?: "ja" | "en";
  title?: string;
  subtitle?: string;
  diagramStyle?: DiagramStyle;
  showFilterBar?: boolean;
  activeFilter?: SpecVisualDiffFilter;
  onFilterChange?: (filter: SpecVisualDiffFilter) => void;
  resources?: DocumentResources;
};

const DEFAULT_RESOURCES: DocumentResources = {
  imageSource: (asset) => asset,
  linkTarget: (href) => (href.startsWith("#") ? href : "#"),
};

const MAX_VISUAL_DT_ROWS = 20;

function formatSnapshot(
  snapshot: Readonly<Record<string, string | null>>,
  locale: "ja" | "en",
): string {
  const uncreated = locale === "ja" ? "未作成" : "(uncreated)";
  const entries = Object.entries(snapshot);
  if (entries.length === 1 && entries[0]?.[0] === "main") {
    return entries[0][1] ?? uncreated;
  }
  return entries.map(([k, v]) => `${k}=${v ?? uncreated}`).join(" / ");
}

function formatInputCondition(
  labels: readonly string[],
  inputs: readonly string[],
): string {
  return inputs
    .map((val, idx) => (labels[idx] ? `${labels[idx]}=${val}` : val))
    .join(", ");
}

function formatOutcomes(
  outcomes: readonly (readonly string[])[],
  locale: "ja" | "en",
): string {
  if (outcomes.length === 0) return locale === "ja" ? "（未定義）" : "(undefined)";
  return outcomes.map((row) => row.join(" / ")).join(" ; ");
}

function formatTrace(
  trace: readonly {
    axisId: string;
    from: string | null;
    to: string;
    event: string;
  }[],
  multiAxis: boolean,
  locale: "ja" | "en",
): string {
  if (trace.length === 0) {
    return locale === "ja" ? "初期状態で発生" : "Occurs at initial state";
  }
  const uncreated = locale === "ja" ? "未作成" : "(uncreated)";
  return trace
    .map((s) => {
      const prefix = multiAxis ? `[${s.axisId}] ` : "";
      return `${prefix}${s.from ?? uncreated} —(${s.event})→ ${s.to}`;
    })
    .join(" → ");
}

function extractAxisGraphs(
  block: BlockOf<"state_transitions"> | undefined,
): Map<string, { title: string; graph: StateTransitionDiffGraphInput }> {
  const out = new Map<
    string,
    { title: string; graph: StateTransitionDiffGraphInput }
  >();
  if (!block) return out;
  if (block.mode === "multi") {
    for (const axis of block.axes) {
      out.set(axis.id, {
        title: axis.title,
        graph: {
          initial: axis.initial,
          terminal: axis.terminal,
          creation_transitions: axis.creation_transitions,
          transitions: axis.transitions,
        },
      });
    }
  } else {
    out.set("main", {
      title: block.title,
      graph: {
        initial: block.initial,
        terminal: block.terminal,
        creation_transitions: block.creation_transitions,
        transitions: block.transitions,
      },
    });
  }
  return out;
}

function collectStatesForAxis(
  snapshots: readonly Readonly<Record<string, string | null>>[],
  axisId: string,
): Set<string> {
  const out = new Set<string>();
  for (const snap of snapshots) {
    const val = snap[axisId];
    if (val) out.add(val);
  }
  return out;
}

function StateTransitionVisualDiff({
  specKey,
  diff,
  beforeBlock,
  afterBlock,
  diagramStyle,
  locale,
}: {
  specKey: string;
  diff: StateMachineBehaviorDiff;
  beforeBlock?: BlockOf<"state_transitions">;
  afterBlock?: BlockOf<"state_transitions">;
  diagramStyle: DiagramStyle;
  locale: "ja" | "en";
}) {
  const beforeAxes = extractAxisGraphs(beforeBlock);
  const afterAxes = extractAxisGraphs(afterBlock);
  const axisIds = [...new Set([...afterAxes.keys(), ...beforeAxes.keys()])];
  const multiAxis =
    afterBlock?.mode === "multi" || beforeBlock?.mode === "multi";

  return (
    <section
      className="spec-vdiff-card spec-vdiff-behavior-card"
      data-vdiff-kind="state_transitions"
      data-vdiff-block-id={diff.blockId}
    >
      <header className="spec-vdiff-card-head">
        <div className="spec-vdiff-card-title">
          <span className="spec-badge subtle">
            {locale === "ja" ? "状態遷移" : "State Machine"}
          </span>
          <h4>{diff.blockTitle}</h4>
          <code>#{diff.blockId}</code>
        </div>
        <div className="spec-vdiff-metrics">
          {diff.addedTransitions.length > 0 && (
            <span className="spec-vdiff-pill is-added">
              +{diff.addedTransitions.length}{" "}
              {locale === "ja" ? "遷移追加" : "added"}
            </span>
          )}
          {diff.removedTransitions.length > 0 && (
            <span className="spec-vdiff-pill is-removed">
              −{diff.removedTransitions.length}{" "}
              {locale === "ja" ? "遷移削除" : "removed"}
            </span>
          )}
          {diff.resolvedDeadlocks.length > 0 && (
            <span className="spec-vdiff-pill is-added">
              ✓{" "}
              {locale === "ja"
                ? `デッドロック解消 ${diff.resolvedDeadlocks.length}`
                : `${diff.resolvedDeadlocks.length} deadlock fixed`}
            </span>
          )}
          {diff.newlyDeadlocked.length > 0 && (
            <span className="spec-vdiff-pill is-danger">
              !{" "}
              {locale === "ja"
                ? `新規デッドロック ${diff.newlyDeadlocked.length}`
                : `${diff.newlyDeadlocked.length} new deadlock`}
            </span>
          )}
          {diff.resolvedInvariantViolations.length > 0 && (
            <span className="spec-vdiff-pill is-added">
              ✓{" "}
              {locale === "ja"
                ? `不変条件解消 ${diff.resolvedInvariantViolations.length}`
                : `${diff.resolvedInvariantViolations.length} invariant fixed`}
            </span>
          )}
          {diff.newlyViolatedInvariants.length > 0 && (
            <span className="spec-vdiff-pill is-danger">
              !{" "}
              {locale === "ja"
                ? `不変条件違反 ${diff.newlyViolatedInvariants.length}`
                : `${diff.newlyViolatedInvariants.length} invariant violation`}
            </span>
          )}
        </div>
      </header>

      <div className="spec-vdiff-legend" aria-label="Diff legend">
        <span className="spec-vdiff-legend-item is-added">
          {locale === "ja" ? "+ 追加 / 解消" : "+ Added / Fixed"}
        </span>
        <span className="spec-vdiff-legend-item is-modified">
          {locale === "ja" ? "~ ガード・条件変更" : "~ Guard updated"}
        </span>
        <span className="spec-vdiff-legend-item is-removed">
          {locale === "ja" ? "− 削除 / 新規違反・停止" : "− Removed / New fault"}
        </span>
      </div>

      <div className="spec-vdiff-diagrams">
        {axisIds.map((axisId) => {
          const bAxis = beforeAxes.get(axisId);
          const aAxis = afterAxes.get(axisId);
          const svg = renderStateTransitionDiffToSvgTemplate(
            bAxis?.graph ?? null,
            aAxis?.graph ?? null,
            {
              newlyDeadlockedStates: collectStatesForAxis(
                diff.newlyDeadlocked,
                axisId,
              ),
              resolvedDeadlockStates: collectStatesForAxis(
                diff.resolvedDeadlocks,
                axisId,
              ),
              newlyViolatedStates: collectStatesForAxis(
                diff.newlyViolatedInvariants.map((v) => v.snapshot),
                axisId,
              ),
              resolvedInvariantStates: collectStatesForAxis(
                diff.resolvedInvariantViolations.map((v) => v.snapshot),
                axisId,
              ),
              uidSalt: `vd_${specKey}_${diff.blockId}_${axisId}`,
            },
            diagramStyle,
          );
          if (!svg) return null;
          return (
            <figure
              key={axisId}
              className="spec-vdiff-svg-figure"
              data-vdiff-axis={axisId}
            >
              {multiAxis && (
                <figcaption className="spec-vdiff-axis-caption">
                  {aAxis?.title ?? bAxis?.title ?? axisId} (<code>#{axisId}</code>)
                </figcaption>
              )}
              <div
                className="spec-vdiff-svg-wrap"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: deterministic inline SVG rendered by built-in structured renderer.
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </figure>
          );
        })}
      </div>

      {(diff.newlyViolatedInvariants.length > 0 ||
        diff.resolvedInvariantViolations.length > 0 ||
        diff.newlyDeadlocked.length > 0 ||
        diff.resolvedDeadlocks.length > 0 ||
        diff.addedTransitions.length > 0 ||
        diff.removedTransitions.length > 0) && (
        <ul className="spec-vdiff-deltas">
          {diff.newlyViolatedInvariants.map((inv, idx) => (
            <li key={`inv-new-${idx}`} className="spec-vdiff-delta is-danger">
              <strong>
                {locale === "ja"
                  ? `新規不変条件違反 #${inv.invariantId}`
                  : `New invariant violation #${inv.invariantId}`}
              </strong>
              {inv.description ? ` (${inv.description})` : ""} —{" "}
              <code>{formatSnapshot(inv.snapshot, locale)}</code>
              <div className="spec-vdiff-trace">
                {locale === "ja" ? "反例経路: " : "Counterexample: "}
                {formatTrace(inv.trace, multiAxis, locale)}
              </div>
            </li>
          ))}
          {diff.resolvedInvariantViolations.map((inv, idx) => (
            <li key={`inv-fix-${idx}`} className="spec-vdiff-delta is-added">
              <strong>
                {locale === "ja"
                  ? `不変条件違反を解消 #${inv.invariantId}`
                  : `Invariant violation fixed #${inv.invariantId}`}
              </strong>
              {inv.description ? ` (${inv.description})` : ""} —{" "}
              <code>{formatSnapshot(inv.snapshot, locale)}</code>
            </li>
          ))}
          {diff.newlyDeadlocked.map((snap, idx) => (
            <li key={`dl-new-${idx}`} className="spec-vdiff-delta is-danger">
              <strong>
                {locale === "ja" ? "新規デッドロック: " : "New deadlock: "}
              </strong>
              <code>{formatSnapshot(snap, locale)}</code>
            </li>
          ))}
          {diff.resolvedDeadlocks.map((snap, idx) => (
            <li key={`dl-fix-${idx}`} className="spec-vdiff-delta is-added">
              <strong>
                {locale === "ja" ? "デッドロック解消: " : "Deadlock resolved: "}
              </strong>
              <code>{formatSnapshot(snap, locale)}</code>
            </li>
          ))}
          {diff.addedTransitions.map((t, idx) => (
            <li key={`tr-add-${idx}`} className="spec-vdiff-delta is-added">
              <span>+ </span>
              <code>
                {`${t.axisId !== "main" ? `[${t.axisId}] ` : ""}${t.from ?? "*"} —(${t.event})→ ${t.to}`}
              </code>
            </li>
          ))}
          {diff.removedTransitions.map((t, idx) => (
            <li key={`tr-rem-${idx}`} className="spec-vdiff-delta is-removed">
              <span>− </span>
              <code>
                {`${t.axisId !== "main" ? `[${t.axisId}] ` : ""}${t.from ?? "*"} —(${t.event})→ ${t.to}`}
              </code>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function serializeDecisionRule(rule: {
  values: readonly (string | readonly string[])[];
  outcomes: readonly string[];
}): string {
  return JSON.stringify([rule.values, rule.outcomes]);
}

function formatRuleCell(cell: string | readonly string[]): string {
  return Array.isArray(cell) ? cell.join(" / ") : String(cell);
}

function DecisionTableVisualDiff({
  diff,
  beforeBlock,
  afterBlock,
  locale,
}: {
  diff: DecisionTableBehaviorDiff;
  beforeBlock?: BlockOf<"decision_table">;
  afterBlock?: BlockOf<"decision_table">;
  locale: "ja" | "en";
}) {
  const beforeRuleSigs = new Set(
    (beforeBlock?.rules ?? []).map(serializeDecisionRule),
  );
  const afterRuleSigs = new Set(
    (afterBlock?.rules ?? []).map(serializeDecisionRule),
  );
  const removedRules = (beforeBlock?.rules ?? []).filter(
    (r) => !afterRuleSigs.has(serializeDecisionRule(r)),
  );
  const conditionHeaders = afterBlock?.conditions ?? diff.conditionLabels;
  const outcomeHeaders = afterBlock?.outcome_columns ?? diff.outcomeLabels;

  const impactRows: {
    key: string;
    kind: "changed" | "added" | "removed";
    input: string;
    before: string;
    after: string;
  }[] = [];

  for (const item of diff.changedOutcomes.slice(0, MAX_VISUAL_DT_ROWS)) {
    impactRows.push({
      key: `chg-${impactRows.length}`,
      kind: "changed",
      input: formatInputCondition(diff.conditionLabels, item.inputs),
      before: formatOutcomes(item.beforeOutcomes, locale),
      after: formatOutcomes(item.afterOutcomes, locale),
    });
  }
  for (const item of diff.newlyCovered.slice(0, MAX_VISUAL_DT_ROWS)) {
    impactRows.push({
      key: `cov-${impactRows.length}`,
      kind: "added",
      input: formatInputCondition(diff.conditionLabels, item.inputs),
      before: locale === "ja" ? "（未定義）" : "(undefined)",
      after: formatOutcomes(item.afterOutcomes, locale),
    });
  }
  for (const item of diff.newlyUncovered.slice(0, MAX_VISUAL_DT_ROWS)) {
    impactRows.push({
      key: `uncov-${impactRows.length}`,
      kind: "removed",
      input: formatInputCondition(diff.conditionLabels, item.inputs),
      before: formatOutcomes(item.beforeOutcomes, locale),
      after: locale === "ja" ? "（未定義）" : "(undefined)",
    });
  }

  const totalImpactCount =
    diff.changedOutcomes.length +
    diff.newlyCovered.length +
    diff.newlyUncovered.length;

  return (
    <section
      className="spec-vdiff-card spec-vdiff-behavior-card"
      data-vdiff-kind="decision_table"
      data-vdiff-block-id={diff.blockId}
    >
      <header className="spec-vdiff-card-head">
        <div className="spec-vdiff-card-title">
          <span className="spec-badge subtle">
            {locale === "ja" ? "判定表" : "Decision Table"}
          </span>
          <h4>{diff.blockTitle}</h4>
          <code>#{diff.blockId}</code>
        </div>
        <div className="spec-vdiff-metrics">
          {diff.changedOutcomes.length > 0 && (
            <span className="spec-vdiff-pill is-modified">
              {locale === "ja"
                ? `結果変更 ${diff.changedOutcomes.length} 件`
                : `${diff.changedOutcomes.length} outcome changed`}
            </span>
          )}
          {diff.newlyCovered.length > 0 && (
            <span className="spec-vdiff-pill is-added">
              +{diff.newlyCovered.length}{" "}
              {locale === "ja" ? "新規カバー" : "covered"}
            </span>
          )}
          {diff.newlyUncovered.length > 0 && (
            <span className="spec-vdiff-pill is-removed">
              −{diff.newlyUncovered.length}{" "}
              {locale === "ja" ? "未カバー化" : "uncovered"}
            </span>
          )}
          {diff.addedConflicts.length > 0 && (
            <span className="spec-vdiff-pill is-danger">
              !{" "}
              {locale === "ja"
                ? `新規衝突 ${diff.addedConflicts.length}`
                : `${diff.addedConflicts.length} new conflict`}
            </span>
          )}
          {diff.removedConflicts.length > 0 && (
            <span className="spec-vdiff-pill is-added">
              ✓{" "}
              {locale === "ja"
                ? `衝突解消 ${diff.removedConflicts.length}`
                : `${diff.removedConflicts.length} conflict fixed`}
            </span>
          )}
        </div>
      </header>

      {impactRows.length > 0 && (
        <div className="spec-vdiff-table-wrap">
          <table className="spec-vdiff-table">
            <thead>
              <tr>
                <th>
                  {locale === "ja"
                    ? "影響を受ける具体入力"
                    : "Affected Concrete Input"}
                </th>
                <th>{locale === "ja" ? "変更前" : "Before"}</th>
                <th>{locale === "ja" ? "変更後" : "After"}</th>
              </tr>
            </thead>
            <tbody>
              {impactRows.map((row) => (
                <tr key={row.key} className={`spec-vdiff-row-${row.kind}`}>
                  <td>
                    <code>{row.input}</code>
                  </td>
                  <td>
                    <del className="spec-vdiff-del">{row.before}</del>
                  </td>
                  <td>
                    <ins className="spec-vdiff-ins">{row.after}</ins>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {totalImpactCount > impactRows.length && (
            <p className="spec-vdiff-more">
              {locale === "ja"
                ? `...他 ${totalImpactCount - impactRows.length} 件の入力組み合わせ`
                : `...and ${totalImpactCount - impactRows.length} more input combination(s)`}
            </p>
          )}
        </div>
      )}

      {(diff.addedConflicts.length > 0 || diff.removedConflicts.length > 0) && (
        <ul className="spec-vdiff-deltas">
          {diff.addedConflicts.map((c, idx) => (
            <li key={`conf-add-${idx}`} className="spec-vdiff-delta is-danger">
              <strong>
                {locale === "ja"
                  ? `新規ルール衝突 (${c.policy}): `
                  : `New rule conflict (${c.policy}): `}
              </strong>
              {locale === "ja"
                ? `行 #${c.rowA + 1} / #${c.rowB + 1}（入力例: `
                : `rows #${c.rowA + 1} / #${c.rowB + 1} (witness: `}
              <code>{formatInputCondition(diff.conditionLabels, c.witness)}</code>
              {locale === "ja" ? "）" : ")"}
            </li>
          ))}
          {diff.removedConflicts.map((c, idx) => (
            <li key={`conf-rem-${idx}`} className="spec-vdiff-delta is-added">
              <strong>
                {locale === "ja"
                  ? `ルール衝突を解消 (${c.policy}): `
                  : `Rule conflict resolved (${c.policy}): `}
              </strong>
              <code>{formatInputCondition(diff.conditionLabels, c.witness)}</code>
            </li>
          ))}
        </ul>
      )}

      {afterBlock && (
        <details className="spec-vdiff-details" open={impactRows.length === 0}>
          <summary>
            {locale === "ja"
              ? `ルール行の視覚差分（現行 ${afterBlock.rules.length} 行 / 削除 ${removedRules.length} 行）`
              : `Rule table visual diff (${afterBlock.rules.length} current / ${removedRules.length} removed)`}
          </summary>
          <div className="spec-vdiff-table-wrap">
            <table className="spec-vdiff-table">
              <thead>
                <tr>
                  <th>{locale === "ja" ? "差分" : "Diff"}</th>
                  {conditionHeaders.map((h, i) => (
                    <th key={`c-${i}`}>{h}</th>
                  ))}
                  {outcomeHeaders.map((h, i) => (
                    <th key={`o-${i}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {removedRules.map((rule, idx) => (
                  <tr key={`rem-${idx}`} className="spec-vdiff-row-removed">
                    <td>
                      <span className="spec-vdiff-row-tag is-removed">−</span>
                    </td>
                    {rule.values.map((v, j) => (
                      <td key={`rc-${j}`}>{formatRuleCell(v)}</td>
                    ))}
                    {rule.outcomes.map((o, j) => (
                      <td key={`ro-${j}`}>
                        <del className="spec-vdiff-del">{o}</del>
                      </td>
                    ))}
                  </tr>
                ))}
                {afterBlock.rules.map((rule, idx) => {
                  const isAdded = !beforeRuleSigs.has(
                    serializeDecisionRule(rule),
                  );
                  return (
                    <tr
                      key={`cur-${idx}`}
                      className={
                        isAdded ? "spec-vdiff-row-added" : "spec-vdiff-row-same"
                      }
                    >
                      <td>
                        <span
                          className={
                            isAdded
                              ? "spec-vdiff-row-tag is-added"
                              : "spec-vdiff-row-tag"
                          }
                        >
                          {isAdded ? "+" : "="}
                        </span>
                      </td>
                      {rule.values.map((v, j) => (
                        <td key={`ac-${j}`}>{formatRuleCell(v)}</td>
                      ))}
                      {rule.outcomes.map((o, j) => (
                        <td key={`ao-${j}`}>
                          {isAdded ? (
                            <ins className="spec-vdiff-ins">{o}</ins>
                          ) : (
                            o
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

function PermissionMatrixVisualDiff({
  diff,
  beforeBlock,
  afterBlock,
  locale,
}: {
  diff: PermissionMatrixBehaviorDiff;
  beforeBlock?: BlockOf<"permission_matrix">;
  afterBlock?: BlockOf<"permission_matrix">;
  locale: "ja" | "en";
}) {
  const roleMap = new Map<string, string>();
  for (const r of afterBlock?.roles ?? []) roleMap.set(r.id, r.title);
  for (const r of beforeBlock?.roles ?? []) {
    if (!roleMap.has(r.id)) roleMap.set(r.id, r.title);
  }
  for (const ch of diff.changes) {
    if (!roleMap.has(ch.roleId)) roleMap.set(ch.roleId, ch.roleId);
  }
  const roles = [...roleMap.entries()];

  type ActionRow = {
    key: string;
    action: string;
    resource?: string;
    beforePerms: Readonly<Record<string, string>>;
    afterPerms: Readonly<Record<string, string>>;
  };
  const actionMap = new Map<string, ActionRow>();
  const actionKey = (a: string, res?: string) => `${a}\0${res ?? ""}`;
  for (const act of afterBlock?.actions ?? []) {
    const k = actionKey(act.action, act.resource);
    actionMap.set(k, {
      key: k,
      action: act.action,
      resource: act.resource,
      beforePerms: {},
      afterPerms: act.permissions,
    });
  }
  for (const act of beforeBlock?.actions ?? []) {
    const k = actionKey(act.action, act.resource);
    const existing = actionMap.get(k);
    if (existing) {
      existing.beforePerms = act.permissions;
    } else {
      actionMap.set(k, {
        key: k,
        action: act.action,
        resource: act.resource,
        beforePerms: act.permissions,
        afterPerms: {},
      });
    }
  }
  const rows = [...actionMap.values()];

  return (
    <section
      className="spec-vdiff-card spec-vdiff-behavior-card"
      data-vdiff-kind="permission_matrix"
      data-vdiff-block-id={diff.blockId}
    >
      <header className="spec-vdiff-card-head">
        <div className="spec-vdiff-card-title">
          <span className="spec-badge subtle">
            {locale === "ja" ? "権限マトリクス" : "Permission Matrix"}
          </span>
          <h4>{diff.blockTitle}</h4>
          <code>#{diff.blockId}</code>
        </div>
        <div className="spec-vdiff-metrics">
          <span className="spec-vdiff-pill is-modified">
            {locale === "ja"
              ? `権限変更 ${diff.changes.length} セル`
              : `${diff.changes.length} cell(s) changed`}
          </span>
        </div>
      </header>

      <div className="spec-vdiff-table-wrap">
        <table className="spec-vdiff-table spec-vdiff-perm-table">
          <thead>
            <tr>
              <th>{locale === "ja" ? "操作" : "Action"}</th>
              {roles.map(([id, label]) => (
                <th key={id}>
                  {label}
                  {label !== id ? (
                    <span className="spec-vdiff-th-id"> ({id})</span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  {row.action}
                  {row.resource ? (
                    <span className="spec-vdiff-res"> ({row.resource})</span>
                  ) : null}
                </th>
                {roles.map(([roleId]) => {
                  const beforeVal = row.beforePerms[roleId];
                  const afterVal = row.afterPerms[roleId];
                  if (beforeVal === afterVal) {
                    return (
                      <td key={roleId} className="spec-vdiff-cell-same">
                        {afterVal ?? "—"}
                      </td>
                    );
                  }
                  if (!beforeVal && afterVal) {
                    return (
                      <td
                        key={roleId}
                        className="spec-vdiff-cell-added"
                        data-diff-cell="added"
                      >
                        <ins className="spec-vdiff-ins">+ {afterVal}</ins>
                      </td>
                    );
                  }
                  if (beforeVal && !afterVal) {
                    return (
                      <td
                        key={roleId}
                        className="spec-vdiff-cell-removed"
                        data-diff-cell="removed"
                      >
                        <del className="spec-vdiff-del">− {beforeVal}</del>
                      </td>
                    );
                  }
                  return (
                    <td
                      key={roleId}
                      className="spec-vdiff-cell-changed"
                      data-diff-cell="changed"
                    >
                      <del className="spec-vdiff-del">{beforeVal}</del>
                      {" → "}
                      <ins className="spec-vdiff-ins">{afterVal}</ins>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ScreenFlowVisualDiff({
  beforeBlock,
  afterBlock,
  locale,
}: {
  beforeBlock: BlockOf<"screen_flow">;
  afterBlock: BlockOf<"screen_flow">;
  locale: "ja" | "en";
}) {
  const beforeScreens = new Map(beforeBlock.screens.map((s) => [s.id, s]));
  const afterScreens = new Map(afterBlock.screens.map((s) => [s.id, s]));
  const screenIds = [
    ...new Set([...afterScreens.keys(), ...beforeScreens.keys()]),
  ];

  const screenDiffs = screenIds
    .map((id) => {
      const b = beforeScreens.get(id);
      const a = afterScreens.get(id);
      if (!b && a) return { id, status: "added" as const, title: a.title };
      if (b && !a) return { id, status: "removed" as const, title: b.title };
      if (b && a && JSON.stringify(b) !== JSON.stringify(a)) {
        return {
          id,
          status: "modified" as const,
          title: b.title !== a.title ? `${b.title} → ${a.title}` : a.title,
        };
      }
      return null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const edgeTarget = (t: {
    to?: string;
    to_ref?: string;
    to_title?: string;
  }) => t.to ?? t.to_ref ?? t.to_title ?? "?";
  const edgeKey = (t: {
    from: string;
    to?: string;
    to_ref?: string;
    to_title?: string;
    condition: string;
  }) => `${t.from}\0${edgeTarget(t)}\0${t.condition}`;
  const beforeEdges = new Map(
    beforeBlock.transitions.map((t) => [edgeKey(t), t]),
  );
  const afterEdges = new Map(
    afterBlock.transitions.map((t) => [edgeKey(t), t]),
  );
  const addedEdges = afterBlock.transitions.filter(
    (t) => !beforeEdges.has(edgeKey(t)),
  );
  const removedEdges = beforeBlock.transitions.filter(
    (t) => !afterEdges.has(edgeKey(t)),
  );

  return (
    <div className="spec-vdiff-screenflow" data-vdiff-kind="screen_flow">
      {screenDiffs.length > 0 && (
        <div className="spec-vdiff-sf-group">
          <h5>{locale === "ja" ? "変更された画面" : "Changed Screens"}</h5>
          <div className="spec-vdiff-sf-chips">
            {screenDiffs.map((s) => (
              <span
                key={s.id}
                className={`spec-vdiff-pill is-${s.status}`}
              >
                {s.status === "added"
                  ? "+ "
                  : s.status === "removed"
                    ? "− "
                    : "~ "}
                {s.title} (<code>#{s.id}</code>)
              </span>
            ))}
          </div>
        </div>
      )}
      {(addedEdges.length > 0 || removedEdges.length > 0) && (
        <div className="spec-vdiff-sf-group">
          <h5>{locale === "ja" ? "画面遷移の変更" : "Changed Transitions"}</h5>
          <ul className="spec-vdiff-deltas">
            {addedEdges.map((t, idx) => (
              <li key={`sf-a-${idx}`} className="spec-vdiff-delta is-added">
                + <code>{`${t.from} —(${t.condition})→ ${edgeTarget(t)}`}</code>
              </li>
            ))}
            {removedEdges.map((t, idx) => (
              <li key={`sf-r-${idx}`} className="spec-vdiff-delta is-removed">
                − <code>{`${t.from} —(${t.condition})→ ${edgeTarget(t)}`}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function blockTypeLabel(type: string, locale: "ja" | "en"): string {
  if (locale === "ja") {
    return (
      (blockSearchTypeLabels as Readonly<Record<string, string>>)[type] ?? type
    );
  }
  return type;
}

function actionLabel(
  action: "added" | "removed" | "modified",
  locale: "ja" | "en",
): string {
  if (locale === "ja") {
    return action === "added" ? "追加" : action === "removed" ? "削除" : "変更";
  }
  return action === "added"
    ? "Added"
    : action === "removed"
      ? "Removed"
      : "Modified";
}

function BlockVisualDiffCard({
  change,
  beforeBlock,
  afterBlock,
  resources,
  locale,
}: {
  change: VisualDiffBlockSummary;
  beforeBlock?: SpecBlock;
  afterBlock?: SpecBlock;
  resources: DocumentResources;
  locale: "ja" | "en";
}) {
  const displayTitle =
    afterBlock?.title ?? beforeBlock?.title ?? `#${change.id}`;
  const isScreenFlowPair =
    change.action === "modified" &&
    beforeBlock?.type === "screen_flow" &&
    afterBlock?.type === "screen_flow";

  return (
    <section
      className={`spec-vdiff-card spec-vdiff-block-card is-${change.action}`}
      data-vdiff-block-action={change.action}
      data-vdiff-block-id={change.id}
    >
      <header className="spec-vdiff-card-head">
        <div className="spec-vdiff-card-title">
          <span className={`spec-vdiff-pill is-${change.action}`}>
            {actionLabel(change.action, locale)}
          </span>
          <span className="spec-badge subtle">
            {blockTypeLabel(change.type, locale)}
          </span>
          <h4>{displayTitle}</h4>
          <code>#{change.id}</code>
        </div>
        <div className="spec-vdiff-metrics">
          {change.renamed && (
            <span className="spec-vdiff-pill is-modified">
              {locale === "ja"
                ? `改題: ${change.renamed.from} → ${change.renamed.to}`
                : `Renamed: ${change.renamed.from} → ${change.renamed.to}`}
            </span>
          )}
          {change.moved && (
            <span className="spec-vdiff-pill">
              {locale === "ja"
                ? `順序移動: #${change.moved.fromIndex + 1} → #${change.moved.toIndex + 1}`
                : `Moved: #${change.moved.fromIndex + 1} → #${change.moved.toIndex + 1}`}
            </span>
          )}
          {change.sectionChanges.length > 0 && (
            <span className="spec-vdiff-pill">
              {locale === "ja"
                ? `セクション変更 ${change.sectionChanges.length} 件`
                : `${change.sectionChanges.length} section(s) changed`}
            </span>
          )}
        </div>
      </header>

      {isScreenFlowPair && (
        <ScreenFlowVisualDiff
          beforeBlock={beforeBlock}
          afterBlock={afterBlock}
          locale={locale}
        />
      )}

      {change.action === "added" && afterBlock && (
        <div className="spec-vdiff-rendered-pane is-added">
          <BlockContent block={afterBlock} resources={resources} />
        </div>
      )}

      {change.action === "removed" && beforeBlock && (
        <div className="spec-vdiff-rendered-pane is-removed">
          <BlockContent block={beforeBlock} resources={resources} />
        </div>
      )}

      {change.action === "modified" && afterBlock && !isScreenFlowPair && (
        <div className="spec-vdiff-rendered-pane is-modified">
          <div className="spec-vdiff-pane-label">
            {locale === "ja" ? "変更後の表示" : "Rendered After"}
          </div>
          <BlockContent block={afterBlock} resources={resources} />
        </div>
      )}

      {change.action === "modified" && beforeBlock && !isScreenFlowPair && (
        <details className="spec-vdiff-details">
          <summary>
            {locale === "ja"
              ? "変更前の表示を比較する"
              : "Compare rendered before"}
          </summary>
          <div className="spec-vdiff-rendered-pane is-before">
            <BlockContent block={beforeBlock} resources={resources} />
          </div>
        </details>
      )}

      {(change.statementChanges.length > 0 ||
        change.sectionChanges.length > 0) && (
        <details className="spec-vdiff-details">
          <summary>
            {locale === "ja"
              ? `構造差分の詳細（${change.statementChanges.length + change.sectionChanges.length} 件）`
              : `Structural diff details (${change.statementChanges.length + change.sectionChanges.length})`}
          </summary>
          <ul className="spec-vdiff-stmt-list">
            {change.statementChanges.slice(0, 20).map((s, idx) => (
              <li key={`st-${idx}`}>
                <code>{s}</code>
              </li>
            ))}
            {change.sectionChanges.slice(0, 20).map((sec, idx) => (
              <li key={`sec-${idx}`}>
                <code>{sec.key}</code> ({sec.action})
                {sec.fromTitle && sec.toTitle
                  ? `: ${sec.fromTitle} → ${sec.toTitle}`
                  : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * Layer 4 visual diff renderer: presents semantic and behavioral specification
 * changes directly as highlighted SVG state-transition diffs, concrete
 * decision-table impact tables, Role × Action permission matrices, and rendered
 * block previews so reviewers do not need to read raw `.jiku` syntax.
 */
export function SpecVisualDiffView({
  pages,
  impactedReferences = [],
  locale = "ja",
  title,
  subtitle,
  diagramStyle = defaultDiagramStyle,
  showFilterBar = false,
  activeFilter = "all",
  onFilterChange,
  resources = DEFAULT_RESOURCES,
}: SpecVisualDiffViewProps) {
  let behaviorBlockCount = 0;
  let newDeadlocks = 0;
  let fixedDeadlocks = 0;
  let newInvariants = 0;
  let fixedInvariants = 0;
  let tbdAdded = 0;
  let tbdResolved = 0;

  for (const page of pages) {
    if (page.behavior) {
      behaviorBlockCount +=
        page.behavior.decisionTables.length +
        page.behavior.stateMachines.length +
        page.behavior.permissionMatrices.length;
      for (const sm of page.behavior.stateMachines) {
        newDeadlocks += sm.newlyDeadlocked.length;
        fixedDeadlocks += sm.resolvedDeadlocks.length;
        newInvariants += sm.newlyViolatedInvariants.length;
        fixedInvariants += sm.resolvedInvariantViolations.length;
      }
    }
    for (const tbd of page.tbdChanges ?? []) {
      if (tbd.action === "added") tbdAdded += 1;
      else if (tbd.action === "resolved") tbdResolved += 1;
    }
  }

  const behaviorPagesCount = pages.filter(
    (p) =>
      p.behavior &&
      (p.behavior.decisionTables.length > 0 ||
        p.behavior.stateMachines.length > 0 ||
        p.behavior.permissionMatrices.length > 0),
  ).length;

  const visiblePages = pages.filter((page) => {
    const hasBeh = Boolean(
      page.behavior &&
        (page.behavior.decisionTables.length > 0 ||
          page.behavior.stateMachines.length > 0 ||
          page.behavior.permissionMatrices.length > 0),
    );
    if (activeFilter === "behavior") return hasBeh;
    if (activeFilter === "blocks") {
      return (
        page.action !== "modified" || (page.blockChanges?.length ?? 0) > 0
      );
    }
    return true;
  });

  return (
    <DiagramStyleContext.Provider value={diagramStyle}>
      <div className="spec-vdiff-root" data-spec-vdiff="">
        {(title || subtitle) && (
          <header className="spec-vdiff-hero">
            {title && <h1>{title}</h1>}
            {subtitle && <p className="spec-vdiff-subtitle">{subtitle}</p>}
          </header>
        )}

        {pages.length === 0 ? (
          <div className="spec-vdiff-empty" role="status">
            <span className="spec-vdiff-pill is-added">
              {locale === "ja" ? "意味・振る舞い差分なし" : "No Semantic Diff"}
            </span>
            <p>
              {locale === "ja"
                ? "意味的・振る舞い上の変更はありません（コメントや空白・整形の変更のみ）。"
                : "No semantic or behavioral changes detected (comments or formatting only)."}
            </p>
          </div>
        ) : (
          <>
            <section
              className="spec-vdiff-kpis"
              aria-label={locale === "ja" ? "差分サマリー" : "Diff Summary"}
            >
              <div className="spec-vdiff-kpi">
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "変更ページ" : "Changed Pages"}
                </span>
                <strong className="spec-vdiff-kpi-value">{pages.length}</strong>
              </div>
              <div className="spec-vdiff-kpi">
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "行動差分ブロック" : "Behavioral Diffs"}
                </span>
                <strong className="spec-vdiff-kpi-value">
                  {behaviorBlockCount}
                </strong>
              </div>
              <div
                className={`spec-vdiff-kpi ${newDeadlocks > 0 ? "is-danger" : fixedDeadlocks > 0 ? "is-added" : ""}`}
              >
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "デッドロック増減" : "Deadlocks"}
                </span>
                <strong className="spec-vdiff-kpi-value">
                  +{newDeadlocks} / −{fixedDeadlocks}
                </strong>
              </div>
              <div
                className={`spec-vdiff-kpi ${newInvariants > 0 ? "is-danger" : fixedInvariants > 0 ? "is-added" : ""}`}
              >
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "不変条件違反増減" : "Invariants"}
                </span>
                <strong className="spec-vdiff-kpi-value">
                  +{newInvariants} / −{fixedInvariants}
                </strong>
              </div>
              <div className="spec-vdiff-kpi">
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "TBD 増減" : "TBD Delta"}
                </span>
                <strong className="spec-vdiff-kpi-value">
                  +{tbdAdded} / −{tbdResolved}
                </strong>
              </div>
              <div className="spec-vdiff-kpi">
                <span className="spec-vdiff-kpi-label">
                  {locale === "ja" ? "影響参照" : "Impacted Refs"}
                </span>
                <strong className="spec-vdiff-kpi-value">
                  {impactedReferences.length}
                </strong>
              </div>
            </section>

            {showFilterBar && (
              <div
                className="spec-vdiff-filter-bar"
                data-vdiff-filter-bar=""
                role="toolbar"
                aria-label={locale === "ja" ? "差分フィルタ" : "Diff filter"}
              >
                {(
                  [
                    [
                      "all",
                      locale === "ja"
                        ? `すべて (${pages.length})`
                        : `All (${pages.length})`,
                    ],
                    [
                      "behavior",
                      locale === "ja"
                        ? `行動差分あり (${behaviorPagesCount})`
                        : `Behavioral (${behaviorPagesCount})`,
                    ],
                    [
                      "blocks",
                      locale === "ja" ? "ブロック変更" : "Block Changes",
                    ],
                  ] as const
                ).map(([filterKey, label]) => (
                  <button
                    key={filterKey}
                    type="button"
                    className={`filter-pill spec-vdiff-filter-btn ${activeFilter === filterKey ? "is-active" : ""}`}
                    data-vdiff-filter={filterKey}
                    aria-pressed={activeFilter === filterKey}
                    onClick={
                      onFilterChange
                        ? () => onFilterChange(filterKey)
                        : undefined
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="spec-vdiff-pages">
              {visiblePages.map((page) => {
                const beforeBlocks = new Map(
                  (page.beforeDocument?.blocks ?? []).map((b) => [b.id, b]),
                );
                const afterBlocks = new Map(
                  (page.afterDocument?.blocks ?? []).map((b) => [b.id, b]),
                );
                const behaviorRenderedIds = new Set<string>();
                for (const sm of page.behavior?.stateMachines ?? []) {
                  behaviorRenderedIds.add(sm.blockId);
                }
                for (const dt of page.behavior?.decisionTables ?? []) {
                  behaviorRenderedIds.add(dt.blockId);
                }
                for (const pm of page.behavior?.permissionMatrices ?? []) {
                  behaviorRenderedIds.add(pm.blockId);
                }
                const hasBehavior = behaviorRenderedIds.size > 0;
                const nonBehaviorBlockChanges = (
                  page.blockChanges ?? []
                ).filter(
                  (blk) =>
                    !(
                      blk.action === "modified" &&
                      behaviorRenderedIds.has(blk.id)
                    ),
                );
                const pageTitle =
                  page.afterTitle &&
                  page.beforeTitle &&
                  page.afterTitle !== page.beforeTitle
                    ? `${page.beforeTitle} → ${page.afterTitle}`
                    : (page.afterTitle ?? page.beforeTitle ?? page.specKey);

                const hasBlockChanges =
                  page.action !== "modified" ||
                  (page.blockChanges?.length ?? 0) > 0;
                return (
                  <article
                    key={page.specKey}
                    className={`spec-vdiff-page is-${page.action}`}
                    data-vdiff-page={page.specKey}
                    data-vdiff-has-behavior={hasBehavior ? "true" : "false"}
                    data-vdiff-has-blocks={hasBlockChanges ? "true" : "false"}
                  >
                    <header className="spec-vdiff-page-head">
                      <div className="spec-vdiff-page-title">
                        <span className={`spec-vdiff-pill is-${page.action}`}>
                          {actionLabel(page.action, locale)}
                        </span>
                        <code className="spec-vdiff-key">{page.specKey}</code>
                        <h2>{pageTitle}</h2>
                      </div>
                      {(page.afterFile || page.beforeFile) && (
                        <div className="spec-vdiff-file-meta">
                          <code>{page.afterFile ?? page.beforeFile}</code>
                        </div>
                      )}
                    </header>

                    {page.headerChanges && page.headerChanges.length > 0 && (
                      <div className="spec-vdiff-meta-strip">
                        <strong>
                          {locale === "ja" ? "ヘッダ変更: " : "Header changes: "}
                        </strong>
                        {page.headerChanges.join(" / ")}
                      </div>
                    )}

                    {page.tbdChanges && page.tbdChanges.length > 0 && (
                      <div className="spec-vdiff-meta-strip">
                        <strong>
                          {locale === "ja" ? "TBD 変更: " : "TBD changes: "}
                        </strong>
                        <span className="spec-vdiff-tbd-list">
                          {page.tbdChanges.map((tbd, idx) => (
                            <span
                              key={`tbd-${idx}`}
                              className={`spec-vdiff-pill ${
                                tbd.action === "resolved"
                                  ? "is-added"
                                  : tbd.action === "added"
                                    ? "is-danger"
                                    : "is-modified"
                              }`}
                            >
                              {tbd.action}: <code>{tbd.path}</code>
                            </span>
                          ))}
                        </span>
                      </div>
                    )}

                    {page.behavior && (
                      <div className="spec-vdiff-section">
                        {page.behavior.stateMachines.map((sm) => {
                          const bBlk = beforeBlocks.get(sm.blockId);
                          const aBlk = afterBlocks.get(sm.blockId);
                          return (
                            <StateTransitionVisualDiff
                              key={`sm-${sm.blockId}`}
                              specKey={page.specKey}
                              diff={sm}
                              beforeBlock={
                                bBlk?.type === "state_transitions"
                                  ? bBlk
                                  : undefined
                              }
                              afterBlock={
                                aBlk?.type === "state_transitions"
                                  ? aBlk
                                  : undefined
                              }
                              diagramStyle={diagramStyle}
                              locale={locale}
                            />
                          );
                        })}

                        {page.behavior.decisionTables.map((dt) => {
                          const bBlk = beforeBlocks.get(dt.blockId);
                          const aBlk = afterBlocks.get(dt.blockId);
                          return (
                            <DecisionTableVisualDiff
                              key={`dt-${dt.blockId}`}
                              diff={dt}
                              beforeBlock={
                                bBlk?.type === "decision_table"
                                  ? bBlk
                                  : undefined
                              }
                              afterBlock={
                                aBlk?.type === "decision_table"
                                  ? aBlk
                                  : undefined
                              }
                              locale={locale}
                            />
                          );
                        })}

                        {page.behavior.permissionMatrices.map((pm) => {
                          const bBlk = beforeBlocks.get(pm.blockId);
                          const aBlk = afterBlocks.get(pm.blockId);
                          return (
                            <PermissionMatrixVisualDiff
                              key={`pm-${pm.blockId}`}
                              diff={pm}
                              beforeBlock={
                                bBlk?.type === "permission_matrix"
                                  ? bBlk
                                  : undefined
                              }
                              afterBlock={
                                aBlk?.type === "permission_matrix"
                                  ? aBlk
                                  : undefined
                              }
                              locale={locale}
                            />
                          );
                        })}
                      </div>
                    )}

                    {page.action === "added" && page.afterDocument && (
                      <div className="spec-vdiff-section">
                        {page.afterDocument.blocks.map((blk) => (
                          <BlockVisualDiffCard
                            key={`add-page-blk-${blk.id}`}
                            change={{
                              id: blk.id,
                              type: blk.type,
                              action: "added",
                              statementChanges: [],
                              sectionChanges: [],
                            }}
                            afterBlock={blk}
                            resources={resources}
                            locale={locale}
                          />
                        ))}
                      </div>
                    )}

                    {page.action === "removed" && page.beforeDocument && (
                      <div className="spec-vdiff-section">
                        {page.beforeDocument.blocks.map((blk) => (
                          <BlockVisualDiffCard
                            key={`rem-page-blk-${blk.id}`}
                            change={{
                              id: blk.id,
                              type: blk.type,
                              action: "removed",
                              statementChanges: [],
                              sectionChanges: [],
                            }}
                            beforeBlock={blk}
                            resources={resources}
                            locale={locale}
                          />
                        ))}
                      </div>
                    )}

                    {nonBehaviorBlockChanges.length > 0 && (
                      <div className="spec-vdiff-section">
                        {nonBehaviorBlockChanges.map((change) => (
                          <BlockVisualDiffCard
                            key={`blk-${change.id}`}
                            change={change}
                            beforeBlock={beforeBlocks.get(change.id)}
                            afterBlock={afterBlocks.get(change.id)}
                            resources={resources}
                            locale={locale}
                          />
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {impactedReferences.length > 0 && (
              <section
                className="spec-vdiff-card spec-vdiff-impacted"
                data-vdiff-impacted=""
              >
                <h3>
                  {locale === "ja"
                    ? `影響を受ける他ページからの参照（${impactedReferences.length} 件）`
                    : `Impacted Cross-Page References (${impactedReferences.length})`}
                </h3>
                <ul className="spec-vdiff-deltas">
                  {impactedReferences.map((imp, idx) => (
                    <li key={`imp-${idx}`} className="spec-vdiff-delta is-modified">
                      <code>{imp.fromSpecKey}</code> (<code>{imp.fromFile}</code>
                      ) → <code>{imp.href}</code>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </DiagramStyleContext.Provider>
  );
}
