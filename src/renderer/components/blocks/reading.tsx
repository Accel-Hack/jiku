// biome-ignore-all lint/suspicious/noArrayIndexKey: Ordered rules, states and disclosures can have repeated text.
import { createElement, useMemo } from "react";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { decisionHitPolicyLabels } from "@jiku-lang/jiku/presentation";
import { Button, Disclosure } from "@jiku-lang/jiku/ui";
import {
  renderStateTransitionAxisToSvgTemplate,
  renderStateTransitionsToSvgTemplate,
} from "../../diagram-renderer";
import { useDiagramStyle } from "../../diagram-style-context";
import {
  buildStateGraphInspectorPayload,
  serializeJsonForScript,
} from "../../inspector-model";
import {
  buildStateMachineModel,
  collectConditionChoices,
  detectDecisionTableGaps,
  isDecisionWildcard,
} from "../../simulators";
import { ReferenceLink, type ResolveLink } from "../reader-links";
import { scopedBlockPrefix } from "./block-primitives";
import { type ResolveImage, RichText } from "./content";
import { DiagramBlock, encodeMermaidLabel } from "./media";

const stateDiagramLabelPattern = /["#%&*.:;<>@[\\\]_`{|}~]/g;

function encodeStateDiagramLabel(value: string) {
  return encodeMermaidLabel(value, stateDiagramLabelPattern).trim();
}

type StateTransitionBlock = BlockOf<"state_transitions">;
type StateTransitionAxis = Extract<
  StateTransitionBlock,
  { mode: "multi" }
>["axes"][number];
type TransitionRequires = {
  axes?: Record<string, string[]>;
  flags?: Record<string, boolean>;
};
type StateTransitionGraph = {
  initial?: string;
  terminal?: readonly string[];
  states?: readonly {
    name: string;
    description: string;
    attributes?: readonly string[];
  }[];
  creation_transitions?: readonly {
    event: string;
    to: string;
    guard?: string;
    requires?: TransitionRequires;
    ref?: string;
  }[];
  transitions: readonly {
    from: string;
    event: string;
    to: string;
    guard?: string;
    requires?: TransitionRequires;
    ref?: string;
  }[];
};

function stateDiagramSource(graph: StateTransitionGraph) {
  const states = new Map<string, string>();
  const register = (state: string) => {
    let key = states.get(state);
    if (!key) {
      key = `S${states.size}`;
      states.set(state, key);
    }
    return key;
  };
  for (const edge of graph.transitions) {
    register(edge.from);
    register(edge.to);
  }
  for (const edge of graph.creation_transitions ?? []) {
    register(edge.to);
  }
  const lines = ["stateDiagram-v2", "  direction LR"];
  for (const [label, key] of states)
    lines.push(`  state "${encodeStateDiagramLabel(label)}" as ${key}`);
  const creations = graph.creation_transitions ?? [];
  if (graph.initial && !creations.some((c) => c.to === graph.initial)) {
    const start = states.get(graph.initial);
    if (start) lines.push(`  [*] --> ${start}`);
  }
  for (const edge of creations) {
    const to = states.get(edge.to);
    if (!to) continue;
    const text = edge.guard ? `${edge.event} [${edge.guard}]` : edge.event;
    lines.push(`  [*] --> ${to} : ${encodeStateDiagramLabel(text)}`);
  }
  for (const edge of graph.transitions) {
    const from = states.get(edge.from);
    const to = states.get(edge.to);
    if (!from || !to) continue;
    const text = edge.guard ? `${edge.event} [${edge.guard}]` : edge.event;
    lines.push(`  ${from} --> ${to} : ${encodeStateDiagramLabel(text)}`);
  }
  for (const term of graph.terminal ?? []) {
    const end = states.get(term);
    if (end) lines.push(`  ${end} --> [*]`);
  }
  return lines.join("\n");
}

function RequiresBadges({
  requires,
  axisTitles,
  flagLabels,
}: {
  requires?: TransitionRequires;
  axisTitles: ReadonlyMap<string, string>;
  flagLabels: ReadonlyMap<string, string>;
}) {
  if (!requires) return <>—</>;
  const axisEntries = Object.entries(requires.axes ?? {});
  const flagEntries = Object.entries(requires.flags ?? {});
  if (axisEntries.length === 0 && flagEntries.length === 0) return <>—</>;
  return (
    <div className="state-requires">
      {axisEntries.map(([axisId, states]) => (
        <span key={`axis-${axisId}`} className="state-req-badge" title={axisId}>
          {axisTitles.get(axisId) ?? axisId}: {states.join(" / ")}
        </span>
      ))}
      {flagEntries.map(([flagId, expected]) => (
        <span
          key={`flag-${flagId}`}
          className="state-req-badge state-req-flag"
          title={flagId}
        >
          {flagLabels.get(flagId) ?? flagId} = {expected ? "ON" : "OFF"}
        </span>
      ))}
    </div>
  );
}

function StateTransitionGraphView({
  axisId,
  diagramId,
  title,
  graph,
  svgTemplate,
  axisTitles,
  flagLabels,
  resolveLink,
}: {
  axisId: string;
  diagramId: string;
  title: string;
  graph: StateTransitionGraph;
  svgTemplate: string;
  axisTitles: ReadonlyMap<string, string>;
  flagLabels: ReadonlyMap<string, string>;
  resolveLink: ResolveLink;
}) {
  const terminals = new Set(graph.terminal ?? []);
  const creations = graph.creation_transitions ?? [];
  const hasRequires =
    creations.some((row) => row.requires) ||
    graph.transitions.some((row) => row.requires);
  const hasGuard =
    creations.some((row) => row.guard) ||
    graph.transitions.some((row) => row.guard);
  const hasRef =
    creations.some((row) => row.ref) ||
    graph.transitions.some((row) => row.ref);
  const hasStateAttrs = Boolean(
    graph.states?.some((state) => state.attributes?.length),
  );
  const inspector = useMemo(
    () => buildStateGraphInspectorPayload(diagramId, title, graph, resolveLink),
    [diagramId, title, graph, resolveLink],
  );
  const diagramSource = useMemo(() => stateDiagramSource(graph), [graph]);
  return (
    <>
      <div data-state-diagram-part="" data-state-axis-id={axisId}>
        <DiagramBlock
          generatedLabels
          svgTemplate={svgTemplate}
          inspector={inspector}
          block={{
            id: diagramId,
            title: `${title}（状態遷移図）`,
            type: "diagram",
            source: diagramSource,
            description: "状態遷移の全体像",
          }}
        />
      </div>
      <div data-state-table-part="">
        {(graph.initial || terminals.size > 0) && (
          <div className="state-meta">
            {graph.initial && (
              <span>
                <span className="spec-badge">開始</span> {graph.initial}
              </span>
            )}
            {terminals.size > 0 && (
              <span>
                <span className="spec-badge subtle">終了</span>{" "}
                {[...terminals].join("、")}
              </span>
            )}
          </div>
        )}
        {graph.states?.length ? (
          <div className="scroll">
            <table aria-label={`${title}（状態定義）`}>
              <thead>
                <tr>
                  <th scope="col">状態</th>
                  <th scope="col">説明</th>
                  {hasStateAttrs && <th scope="col">主な属性</th>}
                </tr>
              </thead>
              <tbody>
                {graph.states.map((state) => (
                  <tr key={state.name}>
                    <th scope="row" className="row-key">
                      {state.name}
                    </th>
                    <td>{state.description}</td>
                    {hasStateAttrs && (
                      <td>{state.attributes?.join("、") ?? "—"}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="scroll">
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">変更前</th>
                <th scope="col">きっかけ</th>
                {hasRequires && <th scope="col">前提</th>}
                {hasGuard && <th scope="col">条件</th>}
                <th scope="col">変更後</th>
                {hasRef && <th scope="col">関連仕様</th>}
              </tr>
            </thead>
            <tbody>
              {[
                ...creations.map((row, i) => ({
                  key: `create-${i}`,
                  from: <span className="spec-badge">作成</span>,
                  row,
                })),
                ...graph.transitions.map((row, i) => ({
                  key: `trans-${i}`,
                  from: row.from,
                  row,
                })),
              ].map(({ key, from, row }) => (
                <tr key={key}>
                  <td>{from}</td>
                  <td>{row.event}</td>
                  {hasRequires && (
                    <td>
                      <RequiresBadges
                        requires={row.requires}
                        axisTitles={axisTitles}
                        flagLabels={flagLabels}
                      />
                    </td>
                  )}
                  {hasGuard && <td>{row.guard ?? "—"}</td>}
                  <td>
                    <strong>{row.to}</strong>
                  </td>
                  {hasRef && (
                    <td>
                      {row.ref ? (
                        <ReferenceLink
                          icon="file"
                          href={row.ref}
                          resolveLink={resolveLink}
                          label="詳細を確認"
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function StateFlagsTable({
  blockId,
  title,
  flags,
}: {
  blockId: string;
  title: string;
  flags: NonNullable<StateTransitionBlock["flags"]>;
}) {
  const hasDefault = flags.some((flag) => flag.default !== undefined);
  const hasDescription = flags.some((flag) => flag.description !== undefined);
  const hasSetWhen = flags.some((flag) => flag.set_when !== undefined);
  const hasClearWhen = flags.some((flag) => flag.clear_when !== undefined);
  const hasImpact = flags.some((flag) => flag.impact !== undefined);
  return (
    <div className="state-flags" data-state-table-part="">
      <h3 className="state-axis-heading">フラグ</h3>
      <div className="scroll">
        <table aria-label={`${title}（フラグ一覧）`}>
          <thead>
            <tr>
              <th scope="col">フラグ</th>
              {hasDefault && <th scope="col">初期値</th>}
              {hasDescription && <th scope="col">説明</th>}
              {hasSetWhen && <th scope="col">立つ条件</th>}
              {hasClearWhen && <th scope="col">消える条件</th>}
              {hasImpact && <th scope="col">影響</th>}
            </tr>
          </thead>
          <tbody>
            {flags.map((flag) => (
              <tr key={flag.id} id={`${blockId}.${flag.id}`}>
                <th scope="row" className="row-key">
                  {flag.title} <code className="state-flag-id">{flag.id}</code>
                </th>
                {hasDefault && (
                  <td>
                    {flag.default === undefined ? (
                      "—"
                    ) : (
                      <span
                        className={
                          flag.default ? "spec-badge" : "spec-badge subtle"
                        }
                      >
                        {flag.default ? "ON" : "OFF"}
                      </span>
                    )}
                  </td>
                )}
                {hasDescription && <td>{flag.description ?? "—"}</td>}
                {hasSetWhen && <td>{flag.set_when ?? "—"}</td>}
                {hasClearWhen && <td>{flag.clear_when ?? "—"}</td>}
                {hasImpact && <td>{flag.impact ?? "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DecisionTable({ block }: { block: BlockOf<"decision_table"> }) {
  const outcomeHeaders = block.outcome_columns ?? ["結果"];
  const hasReason = block.rules.some((rule) => rule.reason !== undefined);
  const { choices, gaps, decisionPayload } = useMemo(() => {
    const nextChoices = collectConditionChoices(block);
    const nextGaps = detectDecisionTableGaps(block);
    const headers = block.outcome_columns ?? ["結果"];
    return {
      choices: nextChoices,
      gaps: nextGaps,
      decisionPayload: {
        conditions: block.conditions,
        outcomeColumns: headers,
        hitPolicy: block.hit_policy ?? "first",
        rules: block.rules.map((rule) => ({
          values: rule.values.map((cell) =>
            isDecisionWildcard(cell)
              ? null
              : Array.isArray(cell)
                ? cell.map((item) => item.trim())
                : cell.trim(),
          ),
          outcomes: rule.outcomes,
          reason: rule.reason ?? "",
        })),
        gaps: nextGaps,
      },
    };
  }, [block]);
  return createElement(
    "jiku-decision-table",
    { className: "decision-table" },
    <>
      <script
        type="application/json"
        data-decision-model=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(decisionPayload),
        }}
      />
      {block.description && <p>{block.description}</p>}
      {block.hit_policy && (
        <div className="state-meta">
          <span>
            <span className="spec-badge subtle">適用ルール</span>{" "}
            {decisionHitPolicyLabels[block.hit_policy]}
          </span>
        </div>
      )}
      <div className="dt-simulator-bar" data-dt-toolbar="" hidden>
        <div className="dt-simulator-head">
          <span className="dt-simulator-title">What-If 判定シミュレーター</span>
          <div className="dt-simulator-actions">
            {gaps.checked &&
              (gaps.uncoveredCount > 0 ? (
                <Button
                  type="button"
                  className="filter-pill dt-gap-btn"
                  data-dt-load-gap=""
                >
                  未定義の組合せ {gaps.uncoveredCount} 件を確認
                </Button>
              ) : (
                <span className="spec-badge progress-done">
                  全 {gaps.totalCombinations} パターン網羅済
                </span>
              ))}
            <Button type="button" className="toolbar-button" data-dt-reset="">
              条件をクリア
            </Button>
          </div>
        </div>
        <div className="dt-cond-grid">
          {choices.map((cond) => (
            <fieldset key={cond.index} className="dt-cond-field">
              <legend>{cond.label}</legend>
              <div className="filter-pills">
                <Button
                  type="button"
                  className="filter-pill"
                  data-dt-cond={String(cond.index)}
                  data-dt-val=""
                  aria-pressed="true"
                >
                  指定なし
                </Button>
                {cond.choices.map((val) => (
                  <Button
                    key={val}
                    type="button"
                    className="filter-pill"
                    data-dt-cond={String(cond.index)}
                    data-dt-val={val}
                    aria-pressed="false"
                  >
                    {val}
                  </Button>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div
          className="dt-verdict"
          data-dt-verdict=""
          role="status"
          aria-live="polite"
          hidden
        />
      </div>
      <div className="scroll">
        <table aria-label={block.title}>
          <thead>
            <tr>
              {block.conditions.map((label, i) => (
                <th key={i} scope="col">
                  {label}
                </th>
              ))}
              {outcomeHeaders.map((label, i) => (
                <th key={`out-${i}`} scope="col">
                  {label}
                </th>
              ))}
              {hasReason && <th scope="col">理由</th>}
            </tr>
          </thead>
          <tbody>
            {block.rules.map((rule, i) => (
              <tr key={i}>
                {rule.values.map((value, j) => (
                  <td key={j}>
                    {Array.isArray(value) ? value.join(" / ") : value}
                  </td>
                ))}
                {rule.outcomes.map((outcome, j) => (
                  <td key={`out-${j}`}>
                    <strong>{outcome}</strong>
                  </td>
                ))}
                {hasReason && <td>{rule.reason ?? "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
}

function StateInvariantsTable({
  blockId,
  title,
  invariants,
  axisTitles,
  flagLabels,
}: {
  blockId: string;
  title: string;
  invariants: NonNullable<StateTransitionBlock["invariants"]>;
  axisTitles: ReadonlyMap<string, string>;
  flagLabels: ReadonlyMap<string, string>;
}) {
  return (
    <div className="state-invariants" data-state-table-part="">
      <h3 className="state-axis-heading">禁止状態（不変条件）</h3>
      <div className="scroll">
        <table aria-label={`${title}（不変条件一覧）`}>
          <thead>
            <tr>
              <th scope="col">ID</th>
              <th scope="col">禁止する組み合わせ</th>
              <th scope="col">説明</th>
            </tr>
          </thead>
          <tbody>
            {invariants.map((inv) => {
              const parts: string[] = [];
              if ("states" in inv.forbid && inv.forbid.states) {
                parts.push(`状態: ${inv.forbid.states.join(" / ")}`);
              }
              if ("axes" in inv.forbid && inv.forbid.axes) {
                for (const [axisId, states] of Object.entries(inv.forbid.axes)) {
                  const axisLabel = axisTitles.get(axisId) ?? axisId;
                  parts.push(`${axisLabel} = ${states.join(" / ")}`);
                }
              }
              if (inv.forbid.flags) {
                for (const [flagId, flagVal] of Object.entries(inv.forbid.flags)) {
                  const flagLabel = flagLabels.get(flagId) ?? flagId;
                  parts.push(`${flagLabel} = ${flagVal ? "ON" : "OFF"}`);
                }
              }
              return (
                <tr key={inv.id} id={`${blockId}.${inv.id}`}>
                  <th scope="row" className="row-key">
                    <code>{inv.id}</code>
                  </th>
                  <td>{parts.join(" かつ ")}</td>
                  <td>{inv.description ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StateTransitions({
  block,
  resolveLink,
}: {
  block: StateTransitionBlock;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const defaultView = block.display?.view ?? "diagram";
  const simModel = useMemo(() => buildStateMachineModel(block), [block]);
  const axisTitles = useMemo(
    () =>
      new Map(
        block.mode === "multi"
          ? block.axes.map((axis: StateTransitionAxis) => [axis.id, axis.title])
          : [],
      ),
    [block],
  );
  const flagLabels = useMemo(
    () => new Map((block.flags ?? []).map((flag) => [flag.id, flag.title])),
    [block.flags],
  );
  const singleGraph = useMemo(
    () =>
      block.mode === "multi"
        ? null
        : {
            initial: block.initial,
            terminal: block.terminal,
            states: block.states,
            creation_transitions: block.creation_transitions,
            transitions: block.transitions,
          },
    [block],
  );
  const svgByAxis = useMemo(() => {
    if (block.mode === "multi") {
      return new Map(
        block.axes.map((axis) => [
          axis.id,
          renderStateTransitionAxisToSvgTemplate(axis, diagramStyle) ?? "",
        ]),
      );
    }
    return new Map([
      ["main", renderStateTransitionsToSvgTemplate(block, diagramStyle) ?? ""],
    ]);
  }, [block, diagramStyle]);
  return createElement(
    "jiku-state-simulator",
    {
      className: "state-transitions",
      "data-default-view": defaultView,
    },
    <>
      <script
        type="application/json"
        data-state-sim-model=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(simModel),
        }}
      />
      <div
        className="interactive-toolbar state-sim-toolbar"
        data-state-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">状態遷移の表示形式</legend>
          <div className="filter-pills">
            {(
              [
                ["diagram", "状態遷移図"],
                ["simulator", "シミュレーター"],
                ["table", "遷移表"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-state-view-btn={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
        <Button
          type="button"
          className="toolbar-button"
          data-state-reset=""
          hidden
        >
          初期状態に戻す
        </Button>
      </div>
      <div className="state-sim-panel" data-state-sim-panel="" hidden>
        <div className="state-sim-axes" data-state-axes-bar="" />
        {simModel.flags.length > 0 && (
          <div className="state-sim-flags" data-state-flags-bar="" />
        )}
        <div
          className="state-sim-actions"
          data-state-actions=""
          role="status"
          aria-live="polite"
        />
        <div className="state-sim-history" data-state-history="" hidden />
      </div>
      {block.mode === "multi" ? (
        block.axes.map((axis) => (
          <div
            key={axis.id}
            id={`${block.id}.${axis.id}`}
            className="state-axis"
          >
            <h3 className="state-axis-heading">
              {axis.title} <code className="state-axis-id">{axis.id}</code>
            </h3>
            {axis.description && (
              <p className="state-axis-description">{axis.description}</p>
            )}
            <StateTransitionGraphView
              axisId={axis.id}
              diagramId={`${block.id}-${axis.id}`}
              title={`${block.title} / ${axis.title}`}
              graph={axis}
              svgTemplate={svgByAxis.get(axis.id) ?? ""}
              axisTitles={axisTitles}
              flagLabels={flagLabels}
              resolveLink={resolveLink}
            />
          </div>
        ))
      ) : (
        <StateTransitionGraphView
          axisId="main"
          diagramId={block.id}
          title={block.title}
          graph={singleGraph!}
          svgTemplate={svgByAxis.get("main") ?? ""}
          axisTitles={axisTitles}
          flagLabels={flagLabels}
          resolveLink={resolveLink}
        />
      )}
      {block.flags?.length ? (
        <StateFlagsTable
          blockId={block.id}
          title={block.title}
          flags={block.flags}
        />
      ) : null}
      {block.invariants?.length ? (
        <StateInvariantsTable
          blockId={block.id}
          title={block.title}
          invariants={block.invariants}
          axisTitles={axisTitles}
          flagLabels={flagLabels}
        />
      ) : null}
    </>,
  );
}
export function DisclosureBlock({
  block,
  resolveLink,
  resolveImage,
  scope,
}: {
  block: BlockOf<"disclosure">;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
  scope?: string;
}) {
  const groupName =
    block.items.length > 1
      ? `disclosure:${scopedBlockPrefix(block.id, scope)}`
      : undefined;
  return (
    <div className="disclosures">
      {block.items.map((item, i) => (
        <Disclosure
          key={i}
          name={groupName}
          open={item.open}
          summary={item.title}
        >
          <div>
            <RichText
              body={item.body}
              resolveLink={resolveLink}
              resolveImage={resolveImage}
            />
          </div>
        </Disclosure>
      ))}
    </div>
  );
}
