import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  cloudServiceCatalog,
  componentStatusLabels,
  connectionTransportLabels,
  infraNodeKindLabels,
  jobKindLabels,
} from "@jiku-lang/jiku/presentation";
import { Button, Input } from "@jiku-lang/jiku/ui";
import { createElement, useMemo } from "react";
import { computeDeploymentDiff } from "../../design-explorers";
import {
  formatJobExit,
  formatSystemComponentLabel,
  jobMatchLabels,
} from "../../diagram-labels";
import {
  renderDeploymentEnvToSvgTemplate,
  renderJobFlowToSvgTemplate,
  renderLogicalErToSvgTemplate,
  renderSwimlaneToSvgTemplate,
  renderSystemStructureToSvgTemplate,
} from "../../diagram-renderer";
import { useDiagramStyle } from "../../diagram-style-context";
import {
  buildDiagramInspectorPayload,
  buildDeploymentEnvPayload,
  type DiagramInspectorPayload,
  serializeJsonForScript,
} from "../../inspector-model";
import {
  buildJobFlowGroupModel,
  formatMinutesAsClock,
  type JobTimelineBar,
} from "../../job-flow-layout";
import { renderSpecTargetLink, type ResolveLink } from "../reader-links";
import { Undocumented } from "./block-primitives";
import { JobDetailCard } from "./catalog-blocks";
import { DesignTable } from "./design-table";
import { DiagramBlock, encodeMermaidLabel } from "./media";

type DesignDiagramInput =
  | BlockOf<"architecture">
  | BlockOf<"swimlane">
  | Extract<BlockOf<"data_model">, { mode: "logical" }>
  | BlockOf<"job_flow">;

type ResolveImage = (asset: string) => string;

function nodeId(id: string) {
  return `n_${id.replaceAll("_", "_u").replaceAll("-", "_h")}`;
}
function node(id: string, title: string) {
  return `${nodeId(id)}["${encodeMermaidLabel(title)}"]`;
}
function edge(from: string, to: string, caption: string) {
  return `${nodeId(from)} -->|"${encodeMermaidLabel(caption)}"| ${nodeId(to)}`;
}
function grouped(items: { id: string; label: string; group: string }[]) {
  return [...new Set(items.map((i) => i.group))].flatMap((group, i) => [
    `subgraph g_${i}["${encodeMermaidLabel(group)}"]`,
    ...items.filter((n) => n.group === group).map((n) => node(n.id, n.label)),
    "end",
  ]);
}
const leftCount = { "0..1": "|o", "1": "||", "0..*": "}o", "1..*": "}|" };
const rightCount = { "0..1": "o|", "1": "||", "0..*": "o{", "1..*": "|{" };

function buildOverviewPolylinePath(
  points: readonly { x: number; y: number }[],
): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  if (points.length === 2) {
    return `M ${points[0]!.x} ${points[0]!.y} L ${points[1]!.x} ${points[1]!.y}`;
  }
  const parts = [`M ${points[0]!.x} ${points[0]!.y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i]!;
    const next = points[i + 1]!;
    const midX = Math.round(((curr.x + next.x) / 2) * 10) / 10;
    const midY = Math.round(((curr.y + next.y) / 2) * 10) / 10;
    parts.push(`Q ${curr.x} ${curr.y} ${midX} ${midY}`);
  }
  const last = points[points.length - 1]!;
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
}

function DeliveryLegend() {
  return (
    <div className="delivery-legend" role="note" aria-label="通信種別の凡例">
      <span className="delivery-legend-item" data-delivery="sync">
        <span className="delivery-swatch" aria-hidden="true" />
        同期 (sync)
      </span>
      <span className="delivery-legend-item" data-delivery="async">
        <span className="delivery-swatch" aria-hidden="true" />
        非同期キュー (async)
      </span>
      <span className="delivery-legend-item" data-delivery="event">
        <span className="delivery-swatch" aria-hidden="true" />
        イベント (event)
      </span>
      <span className="delivery-legend-item" data-delivery="dlq">
        <span className="delivery-swatch" aria-hidden="true" />
        DLQ / 失敗 (dlq)
      </span>
    </div>
  );
}

function JobChoiceMenu({
  pickerKind,
  label,
  value,
  options,
}: {
  pickerKind: "sim" | "focus";
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
}) {
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <div
      className={`job-choice-menu job-${pickerKind}-choice`}
      data-job-picker={pickerKind}
      data-value={selected?.value ?? ""}
    >
      <Button
        type="button"
        className="job-choice-trigger"
        data-job-picker-trigger=""
        aria-haspopup="menu"
        aria-expanded="false"
        aria-label={label}
      >
        <span className="job-choice-label" data-job-picker-label="">
          {selected?.label ?? ""}
        </span>
        <span className="job-choice-caret" aria-hidden="true">
          ▾
        </span>
      </Button>
      <div
        className="job-choice-panel"
        data-job-picker-panel=""
        role="menu"
        aria-label={label}
        hidden
      >
        {options.map((opt) => (
          <Button
            key={opt.value}
            type="button"
            className="job-choice-option"
            role="menuitemradio"
            aria-checked={opt.value === selected?.value ? "true" : "false"}
            data-job-picker-option={opt.value}
          >
            {opt.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function GeneratedDiagram({
  block,
  lines,
  description,
  svgTemplate,
  inspector,
}: {
  block: { id: string; title: string; display?: { menu_group?: string } };
  lines: string[];
  description?: string;
  svgTemplate?: string;
  inspector?: DiagramInspectorPayload;
}) {
  return (
    <DiagramBlock
      generatedLabels
      svgTemplate={svgTemplate ?? ""}
      inspector={inspector}
      block={{
        id: block.id,
        title: block.title,
        display: block.display?.menu_group
          ? { menu_group: block.display.menu_group }
          : undefined,
        type: "diagram",
        source: lines.join("\n"),
        description,
      }}
    />
  );
}

function mermaidSubgraphNode(
  id: string,
  title: string,
  nested: string[],
): string[] {
  return nested.length
    ? [
        `subgraph ${nodeId(id)}["${encodeMermaidLabel(title)}"]`,
        ...nested,
        "end",
      ]
    : [node(id, title)];
}

function ArchitectureLogicalBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: Extract<BlockOf<"architecture">, { mode: "logical" }>;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  const diagramStyle = useDiagramStyle();
  const { nodes: components } = block;
  const names = new Map(components.map((c) => [c.id, c.title]));
  const hasParent = components.some((c) => c.parent !== undefined);
  const hasZone = components.some((c) => c.zone !== undefined);
  const hasStatus = components.some((c) => c.status !== undefined);
  const hasService = components.some((c) => c.service !== undefined);
  const hasKind = components.some((c) => c.kind !== undefined);
  const hasSpec = components.some((c) => c.spec !== undefined);
  const hasInstances = components.some((c) => c.instances !== undefined);
  const hasTransport = block.connections.some((c) => c.transport !== undefined);
  const hasProtocol = block.connections.some((c) => c.protocol !== undefined);
  const hasPort = block.connections.some((c) => c.port !== undefined);
  const showSearch = components.length >= 6 || hasService || hasTransport;
  const showZoom = components.length >= 8;
  const orderedSteps = block.connections
    .map((c, idx) => ({
      idx,
      order: c.order,
      from: c.from,
      to: c.to,
      transport: c.transport,
      protocol: c.protocol,
      port: c.port,
      ref: c.ref,
      purpose: c.title,
      fromLabel: names.get(c.from) ?? c.from,
      toLabel: names.get(c.to) ?? c.to,
    }))
    .filter((c) => c.order !== undefined)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const hasOrder = orderedSteps.length > 0;
  const allConnectionsOrdered =
    hasOrder && orderedSteps.length === block.connections.length;
  const hasStepRef = orderedSteps.some((step) => step.ref !== undefined);
  const showToolbar =
    hasStatus || hasOrder || hasTransport || showSearch || showZoom;
  function renderComponent(c: (typeof components)[number]): string[] {
    const nested = components
      .filter((child) => child.parent === c.id)
      .flatMap(renderComponent);
    return mermaidSubgraphNode(c.id, formatSystemComponentLabel(c), nested);
  }
  const roots = components.filter((c) => !c.parent);
  const zonedRoots = roots.filter((c) => c.zone !== undefined);
  const unzonedRoots = roots.filter((c) => c.zone === undefined);
  const groupedRoots = [
    ...[...new Set(zonedRoots.map((c) => c.zone as string))].flatMap(
      (zone, i) => [
        `subgraph g_${i}["${encodeMermaidLabel(zone)}"]`,
        ...zonedRoots.filter((c) => c.zone === zone).flatMap(renderComponent),
        "end",
      ],
    ),
    ...unzonedRoots.flatMap(renderComponent),
  ];
  const archSvgTemplate = useMemo(
    () =>
      renderSystemStructureToSvgTemplate(block, diagramStyle, {
        resolveImage,
      }),
    [block, diagramStyle, resolveImage],
  );
  const archInspector = useMemo(
    () => buildDiagramInspectorPayload(block, resolveLink, resolveImage),
    [block, resolveLink, resolveImage],
  );
  return createElement(
    "jiku-system-structure",
    {
      className: "system-structure-explorer",
      "data-all-connections-ordered": allConnectionsOrdered
        ? "true"
        : undefined,
    },
    <>
      {hasOrder && (
        <script
          type="application/json"
          data-sys-steps=""
          // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
          dangerouslySetInnerHTML={{
            __html: serializeJsonForScript(orderedSteps),
          }}
        />
      )}
      {showToolbar && (
        <div
          className="interactive-toolbar sys-toolbar"
          data-sys-toolbar=""
          hidden
        >
          {hasStatus && (
            <fieldset className="filter-group">
              <legend className="visually-hidden">構成時期の切替</legend>
              <div className="filter-pills">
                {(
                  [
                    ["diff", "差分すべて"],
                    ["as-is", "現行 (As-Is)"],
                    ["to-be", "移行後 (To-Be)"],
                  ] as const
                ).map(([mode, label]) => (
                  <Button
                    key={mode}
                    type="button"
                    className="filter-pill"
                    data-sys-mode={mode}
                    aria-pressed={mode === "diff" ? "true" : "false"}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {hasTransport && (
            <fieldset className="filter-group">
              <legend className="visually-hidden">通信種別の絞り込み</legend>
              <div className="filter-pills">
                {(
                  [
                    ["", "すべての通信"],
                    ["sync", "同期"],
                    ["async", "非同期キュー"],
                    ["event", "イベント"],
                    ["dlq", "DLQ / 失敗"],
                  ] as const
                ).map(([deliv, label]) => (
                  <Button
                    key={deliv || "all"}
                    type="button"
                    className="filter-pill"
                    data-sys-delivery={deliv}
                    aria-pressed={deliv === "" ? "true" : "false"}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {hasOrder && (
            <div className="flow-journey-controls">
              <Button type="button" className="filter-pill" data-sys-play="">
                ▶ 処理順序を再生
              </Button>
              <Button type="button" className="filter-pill" data-sys-step="">
                次へ
              </Button>
              <Button type="button" className="filter-pill" data-sys-stop="">
                停止
              </Button>
              <span
                className="progress-status"
                data-sys-step-status=""
                role="status"
                aria-live="polite"
              />
            </div>
          )}
          {showSearch && (
            <Input
              type="search"
              className="er-search-input"
              placeholder="コンポーネント・サービス検索…"
              aria-label="コンポーネントやサービス名で絞り込み"
              data-sys-search=""
            />
          )}
          {showZoom && (
            <div className="diagram-zoom-controls">
              <Button
                type="button"
                className="filter-pill"
                data-sys-zoom="out"
                aria-label="縮小"
              >
                −
              </Button>
              <span className="diagram-zoom-readout" data-sys-zoom-label="">
                100%
              </span>
              <Button
                type="button"
                className="filter-pill"
                data-sys-zoom="in"
                aria-label="拡大"
              >
                ＋
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-sys-zoom="reset"
              >
                原寸
              </Button>
            </div>
          )}
        </div>
      )}
      {hasTransport && <DeliveryLegend />}
      <div className="diagram-zoom-frame" data-sys-zoom-frame="">
        <GeneratedDiagram
          block={block}
          svgTemplate={archSvgTemplate}
          inspector={archInspector}
          lines={[
            "flowchart LR",
            ...groupedRoots,
            ...block.connections.map((c) =>
              edge(
                c.from,
                c.to,
                c.order !== undefined ? `${c.order}. ${c.title}` : c.title,
              ),
            ),
          ]}
        />
      </div>
      <DesignTable
        title="構成要素"
        columns={[
          "構成要素",
          ...(hasService ? ["サービス"] : []),
          ...(hasKind ? ["種別"] : []),
          ...(hasParent ? ["親要素"] : []),
          ...(hasZone ? ["境界 / ゾーン"] : []),
          ...(hasSpec ? ["スペック"] : []),
          ...(hasInstances ? ["台数"] : []),
          "責務",
          ...(hasStatus ? ["状態"] : []),
        ]}
        rowIds={components.map((c) => `${block.id}.${c.id}`)}
        rowDataAttrs={components.map((c) => ({
          "data-component-status": c.status ?? "current",
          ...(c.service ? { "data-service": c.service } : {}),
        }))}
        rows={components.map((c) => [
          renderSpecTargetLink(resolveLink, c.ref, c.title),
          ...(hasService
            ? [c.service ? cloudServiceCatalog[c.service].name : "—"]
            : []),
          ...(hasKind ? [c.kind ? infraNodeKindLabels[c.kind] : "—"] : []),
          ...(hasParent ? [c.parent ? names.get(c.parent) : "—"] : []),
          ...(hasZone ? [c.zone ?? "—"] : []),
          ...(hasSpec ? [c.spec ?? "—"] : []),
          ...(hasInstances ? [c.instances ? `×${c.instances}` : "—"] : []),
          c.responsibility ?? <Undocumented />,
          ...(hasStatus
            ? [c.status ? componentStatusLabels[c.status] : "—"]
            : []),
        ])}
      />
      <div data-arch-connections-table="true">
        <DesignTable
          title="インターフェース"
          columns={[
            ...(hasOrder ? ["順序"] : []),
            "呼び出し元",
            "接続先",
            ...(hasTransport ? ["通信種別"] : []),
            ...(hasProtocol ? ["プロトコル"] : []),
            ...(hasPort ? ["ポート"] : []),
            "目的",
            "関連仕様",
          ]}
          rowDataAttrs={block.connections.map((c) => ({
            "data-delivery": c.transport ?? "sync",
          }))}
          rows={block.connections.map((c, idx) => [
            ...(hasOrder
              ? [c.order !== undefined ? String(c.order) : "—"]
              : []),
            names.get(c.from),
            names.get(c.to),
            ...(hasTransport
              ? [
                  <span
                    key={`deliv-${idx}-${c.from}-${c.to}`}
                    className="delivery-badge"
                    data-delivery={c.transport ?? "sync"}
                  >
                    {c.transport
                      ? connectionTransportLabels[c.transport]
                      : "同期"}
                  </span>,
                ]
              : []),
            ...(hasProtocol ? [c.protocol ?? "—"] : []),
            ...(hasPort ? [c.port ?? "—"] : []),
            c.title,
            renderSpecTargetLink(resolveLink, c.ref),
          ])}
        />
      </div>
      {hasOrder && (
        <div
          className="jiku-print-expansion"
          data-print-expansion="architecture-sequence"
        >
          <div className="jiku-print-expansion-head">
            <span className="jiku-print-expansion-badge">処理順序展開</span>
            <strong>処理シーケンス（全 {orderedSteps.length} ステップ）</strong>
          </div>
          <table className="jiku-print-step-table">
            <thead>
              <tr>
                <th>順</th>
                {hasTransport && <th>通信種別</th>}
                <th>呼び出し元</th>
                <th>接続先</th>
                {hasProtocol && <th>プロトコル</th>}
                {hasPort && <th>ポート</th>}
                <th>処理内容</th>
                {hasStepRef && <th>関連仕様</th>}
              </tr>
            </thead>
            <tbody>
              {orderedSteps.map((step) => (
                <tr key={step.idx} data-delivery={step.transport ?? "sync"}>
                  <td className="jiku-print-num-cell">{step.order}</td>
                  {hasTransport && (
                    <td>
                      <span
                        className="delivery-badge"
                        data-delivery={step.transport ?? "sync"}
                      >
                        {step.transport
                          ? connectionTransportLabels[step.transport]
                          : "同期"}
                      </span>
                    </td>
                  )}
                  <td>{step.fromLabel}</td>
                  <td>{step.toLabel}</td>
                  {hasProtocol && <td>{step.protocol ?? "—"}</td>}
                  {hasPort && <td>{step.port ?? "—"}</td>}
                  <td>{step.purpose}</td>
                  {hasStepRef && (
                    <td>
                      {step.ref
                        ? renderSpecTargetLink(resolveLink, step.ref)
                        : "—"}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
}

const identityResolveLink: ResolveLink = (href) => href;

function SwimlaneBlock({ block }: { block: BlockOf<"swimlane"> }) {
  const diagramStyle = useDiagramStyle();
  const actors = [...new Set(block.steps.map((s) => s.actor))];
  const steps = new Map(
    block.steps.map((s) => [s.id, `${s.actor} / ${s.title}`]),
  );
  const showToolbar = actors.length > 1 || block.handoffs.length > 0;
  const swimlaneSvgTemplate = useMemo(
    () => renderSwimlaneToSvgTemplate(block, diagramStyle),
    [block, diagramStyle],
  );
  const swimlaneInspector = useMemo(
    () => buildDiagramInspectorPayload(block, identityResolveLink),
    [block],
  );
  return createElement(
    "jiku-swimlane",
    { className: "swimlane-explorer" },
    <>
      {showToolbar && (
        <div
          className="interactive-toolbar swimlane-toolbar"
          data-swimlane-toolbar=""
          hidden
        >
          {actors.length > 1 && (
            <fieldset className="filter-group">
              <legend className="visually-hidden">
                担当レーンにフォーカス
              </legend>
              <div className="filter-pills">
                <Button
                  type="button"
                  className="filter-pill"
                  data-swimlane-actor=""
                  aria-pressed="true"
                >
                  全員
                </Button>
                {actors.map((actor) => (
                  <Button
                    key={actor}
                    type="button"
                    className="filter-pill"
                    data-swimlane-actor={actor}
                    aria-pressed="false"
                  >
                    {actor}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {block.handoffs.length > 0 && (
            <div className="swimlane-step-controls">
              <Button
                type="button"
                className="filter-pill"
                data-swimlane-prev=""
              >
                ◀ 前へ
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-swimlane-next=""
              >
                手順を追う ▶
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-swimlane-clear=""
                hidden
              >
                解除
              </Button>
              <span
                className="progress-status"
                data-swimlane-step-status=""
                role="status"
                aria-live="polite"
              />
            </div>
          )}
        </div>
      )}
      <GeneratedDiagram
        block={block}
        svgTemplate={swimlaneSvgTemplate}
        inspector={swimlaneInspector}
        lines={[
          "flowchart LR",
          ...grouped(
            block.steps.map((s) => ({
              id: s.id,
              label: s.title,
              group: s.actor,
            })),
          ),
          ...block.handoffs.map((h) =>
            edge(
              h.from,
              h.to,
              [h.condition, h.deliverable].filter(Boolean).join("・"),
            ),
          ),
        ]}
      />
      <DesignTable
        title="引き継ぎ"
        columns={["引き渡し元", "引き渡し先", "成果物", "条件"]}
        rowDataAttrs={block.handoffs.map((h, idx) => ({
          "data-handoff-idx": String(idx),
          "data-handoff-from": h.from,
          "data-handoff-to": h.to,
        }))}
        rows={block.handoffs.map((h) => [
          steps.get(h.from),
          steps.get(h.to),
          h.deliverable,
          h.condition,
        ])}
      />
    </>,
  );
}

function LogicalErBlock({
  block,
  resolveLink,
}: {
  block: Extract<BlockOf<"data_model">, { mode: "logical" }>;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const names = new Map(block.entities.map((e) => [e.id, e.title]));
  const hasDesc = block.entities.some((e) => e.description !== undefined);
  const hasAttrs = block.entities.some((e) => e.attributes?.length);
  const logicalErSvgTemplate = useMemo(
    () => renderLogicalErToSvgTemplate(block, diagramStyle),
    [block, diagramStyle],
  );
  const logicalErInspector = useMemo(
    () => buildDiagramInspectorPayload(block, resolveLink),
    [block, resolveLink],
  );
  return createElement(
    "jiku-logical-er",
    { className: "logical-er-explorer" },
    <>
      <div
        className="interactive-toolbar er-toolbar"
        data-ler-toolbar=""
        hidden
      >
        <Input
          type="search"
          className="er-search-input"
          placeholder="エンティティ・属性を検索…"
          aria-label="エンティティや属性名で絞り込み"
          data-ler-search=""
        />
        <span
          className="progress-status"
          data-ler-status=""
          role="status"
          aria-live="polite"
        >
          全 {block.entities.length} エンティティ
        </span>
      </div>
      <GeneratedDiagram
        block={block}
        svgTemplate={logicalErSvgTemplate}
        inspector={logicalErInspector}
        lines={[
          "erDiagram",
          ...block.entities.map((e) => node(e.id, e.title)),
          ...block.relations.map(
            (r) =>
              `${nodeId(r.from)} ${leftCount[r.from_count]}..${rightCount[r.to_count]} ${nodeId(r.to)} : "${encodeMermaidLabel(r.title)}"`,
          ),
        ]}
      />
      <DesignTable
        title="エンティティ"
        columns={[
          "業務名",
          ...(hasDesc ? ["説明"] : []),
          ...(hasAttrs ? ["主要属性"] : []),
          "対応する物理モデル",
        ]}
        rowIds={block.entities.map((e) => `${block.id}.${e.id}`)}
        rows={block.entities.map((e) => [
          e.title,
          ...(hasDesc ? [e.description ?? "—"] : []),
          ...(hasAttrs ? [e.attributes?.join("、") ?? "—"] : []),
          renderSpecTargetLink(resolveLink, e.ref),
        ])}
      />
      <DesignTable
        title="関連"
        columns={["起点", "多重度（起点）", "関連名", "終点", "多重度（終点）"]}
        rows={block.relations.map((r) => [
          names.get(r.from),
          r.from_count,
          r.title,
          names.get(r.to),
          r.to_count,
        ])}
      />
    </>,
  );
}

function computeTimelineBarStyle(
  bar: JobTimelineBar,
  windowStartMin: number,
  windowEndMin: number,
): {
  leftPct: number;
  widthPct: number;
  labelPos: "inside" | "outside" | "outside-left";
  caption: string;
} {
  if (bar.continuous || bar.startMin === undefined) {
    return {
      leftPct: 0,
      widthPct: 100,
      labelPos: "inside",
      caption: bar.schedule
        ? `常時 (${bar.schedule})`
        : bar.cron
          ? `Cron: ${bar.cron}`
          : "常時稼働 / イベント駆動",
    };
  }
  const span = Math.max(60, windowEndMin - windowStartMin);
  const dur = bar.durationMin ?? 20;
  const rawLeft = ((bar.startMin - windowStartMin) / span) * 100;
  const rawWidth = Math.max(1.8, (dur / span) * 100);
  const leftPct = Math.max(0, Math.min(98, rawLeft));
  const widthPct = Math.min(100 - leftPct, rawWidth);
  const endClock = formatMinutesAsClock(bar.startMin + dur);
  const caption = `${bar.startTime ?? formatMinutesAsClock(bar.startMin)}–${endClock} (${dur}m)`;
  const labelPos =
    widthPct >= 18
      ? "inside"
      : leftPct + widthPct > 64
        ? "outside-left"
        : "outside";
  return { leftPct, widthPct, labelPos, caption };
}

function hasJobDetails(job: BlockOf<"job_flow">["jobs"][number]): boolean {
  return Boolean(
    job.target ||
      job.inputs ||
      job.outputs ||
      job.dependencies?.length ||
      job.run_key ||
      job.idempotency ||
      job.monitoring?.length ||
      job.steps?.length ||
      job.error_ref ||
      job.runbook_ref,
  );
}

function JobFlowBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"job_flow">;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const triggers = block.triggers ?? [];
  const isSingleDetailCard =
    block.jobs.length === 1 &&
    triggers.length === 0 &&
    !block.display?.view &&
    hasJobDetails(block.jobs[0]!);

  const groupModel = useMemo(
    () =>
      isSingleDetailCard ? null : buildJobFlowGroupModel(block, resolveLink),
    [block, resolveLink, isSingleDetailCard],
  );
  const exitCodesByJob = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (isSingleDetailCard) return out;
    for (const job of block.jobs) {
      const codes = new Set<string>(["success", "failure"]);
      for (const trig of triggers) {
        for (const c of trig.after) {
          if (c.job === job.id) codes.add(c.exit);
        }
      }
      out[job.id] = [...codes];
    }
    return out;
  }, [block.jobs, triggers, isSingleDetailCard]);

  const { fullSvgTemplate, svgTemplatesByGroup } = useMemo(() => {
    if (!groupModel) {
      return {
        fullSvgTemplate: "",
        svgTemplatesByGroup: {} as Record<string, string>,
      };
    }
    const full =
      renderJobFlowToSvgTemplate(block, diagramStyle, {
        jobGroupMap: groupModel.jobGroupMap,
        groupTitles: groupModel.groupTitles,
      }) ?? "";
    const byGroup: Record<string, string> = {};
    if (groupModel.isGrouped) {
      byGroup.__all__ = full;
      for (const g of groupModel.groups) {
        byGroup[g.id] =
          renderJobFlowToSvgTemplate(block, diagramStyle, {
            groupId: g.id,
            jobGroupMap: groupModel.jobGroupMap,
            groupTitles: groupModel.groupTitles,
          }) ?? full;
      }
    }
    return { fullSvgTemplate: full, svgTemplatesByGroup: byGroup };
  }, [block, diagramStyle, groupModel]);
  const jobFlowInspector = useMemo(
    () =>
      isSingleDetailCard || !groupModel
        ? undefined
        : buildDiagramInspectorPayload(block, resolveLink),
    [block, resolveLink, isSingleDetailCard, groupModel],
  );

  if (isSingleDetailCard || !groupModel) {
    return <JobDetailCard job={block.jobs[0]!} resolveLink={resolveLink} />;
  }

  const defaultView = groupModel.effectiveDefaultView;
  const jobs = new Map(block.jobs.map((j) => [j.id, j]));
  const useInlineSimPills = block.jobs.length <= 12;
  const showZoom = groupModel.isGrouped || block.jobs.length >= 10;

  const initialGroup = groupModel.isGrouped
    ? (groupModel.groups[0]?.id ?? "__all__")
    : "__all__";
  const initialFocusId = block.jobs[0]?.id ?? "";
  const initialFocus = initialFocusId
    ? groupModel.focusRecords[initialFocusId]
    : undefined;

  const safeBlockId = block.id.replace(/[^a-zA-Z0-9_-]/g, "_");
  const ovMarkerId = `jf-ov-arr-${safeBlockId}`;
  const ovErrMarkerId = `jf-ov-arr-err-${safeBlockId}`;

  const renderJob = (id: string) =>
    renderSpecTargetLink(
      resolveLink,
      jobs.get(id)?.ref,
      jobs.get(id)?.title ?? id,
    );
  const links = triggers.flatMap((t, i) => [
    `gate_${i}{"${jobMatchLabels[t.match]}"}`,
    ...t.after.map(
      (c) =>
        `${nodeId(c.job)} -->|"${encodeMermaidLabel(formatJobExit(c.exit))}"| gate_${i}`,
    ),
    `gate_${i} --> ${nodeId(t.target)}`,
  ]);

  const viewTabs: [string, string][] = [];
  if (groupModel.isGrouped) viewTabs.push(["overview", "フェーズマップ"]);
  if (groupModel.timeline.hasSchedule)
    viewTabs.push(["timeline", "スケジュール"]);
  viewTabs.push(["diagram", "依存フロー"]);
  if (groupModel.showViewSwitcher) {
    viewTabs.push(["focus", "紙芝居"]);
    viewTabs.push(["table", "一覧"]);
  }

  const hasGroupCol = groupModel.isGrouped;
  const hasKindCol = block.jobs.some((j) => j.kind !== undefined);
  const hasServiceCol = block.jobs.some((j) => j.service !== undefined);
  const hasScheduleCol = block.jobs.some(
    (j) =>
      j.schedule !== undefined ||
      j.start_time !== undefined ||
      j.duration_min !== undefined,
  );
  const hasCronCol = block.jobs.some((j) => j.cron !== undefined);
  const hasSlaCol = block.jobs.some((j) => j.sla !== undefined);
  const showJobListTable =
    hasGroupCol ||
    hasKindCol ||
    hasServiceCol ||
    hasScheduleCol ||
    hasCronCol ||
    hasSlaCol;
  const detailedJobs = block.jobs.filter(hasJobDetails);

  const tl = groupModel.timeline;
  const tlSpan = Math.max(60, tl.windowEndMin - tl.windowStartMin);
  const tlStep = tlSpan <= 480 ? 60 : tlSpan <= 960 ? 120 : 180;
  const tlTicks: number[] = [];
  for (let m = tl.windowStartMin; m <= tl.windowEndMin; m += tlStep) {
    tlTicks.push(m);
  }

  return createElement(
    "jiku-job-flow",
    {
      className: "job-flow-explorer",
      "data-default-view": defaultView,
      "data-grouped": groupModel.isGrouped ? "true" : undefined,
      "data-has-timeline": tl.hasSchedule ? "true" : undefined,
      "data-has-switcher": groupModel.showViewSwitcher ? "true" : undefined,
    },
    <>
      <script
        type="application/json"
        data-job-flow-sim=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript({
            isGrouped: groupModel.isGrouped,
            initialGroup,
            initialFocusId,
            groups: groupModel.groups,
            crossGroupEdges: groupModel.crossGroupEdges,
            svgTemplatesByGroup: groupModel.isGrouped
              ? svgTemplatesByGroup
              : undefined,
            focusRecords: groupModel.showViewSwitcher
              ? groupModel.focusRecords
              : undefined,
            timelineWindow: tl.hasSchedule
              ? {
                  windowStartMin: tl.windowStartMin,
                  windowEndMin: tl.windowEndMin,
                  slaMarkers: tl.slaMarkers,
                }
              : undefined,
            jobs: block.jobs.map((j) => ({
              id: j.id,
              label: j.title,
              group: groupModel.jobGroupMap.get(j.id),
              kind: j.kind,
              service: j.service,
              schedule: j.schedule,
              startTime: j.start_time,
              cron: j.cron,
              sla: j.sla,
            })),
            triggers,
            exitCodesByJob,
          }),
        }}
      />
      <div
        className="interactive-toolbar job-toolbar"
        data-job-toolbar=""
        hidden
      >
        {groupModel.showViewSwitcher && (
          <fieldset className="filter-group">
            <legend className="visually-hidden">表示形式</legend>
            <div className="filter-pills">
              {viewTabs.map(([mode, label]) => (
                <Button
                  key={mode}
                  type="button"
                  className="filter-pill"
                  data-job-view-btn={mode}
                  aria-pressed={defaultView === mode ? "true" : "false"}
                >
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        {groupModel.showViewSwitcher && (
          <Input
            type="search"
            className="er-search-input"
            placeholder="ジョブ・キュー・時刻検索…"
            aria-label="ジョブ名やスケジュールで絞り込み"
            data-job-search=""
          />
        )}
        <Button
          type="button"
          className="filter-pill er-cascade-btn"
          data-job-sim-toggle=""
          aria-pressed="false"
        >
          障害シミュレーター
        </Button>
        {showZoom && (
          <div className="diagram-zoom-controls" data-job-zoom-controls="">
            <Button
              type="button"
              className="filter-pill"
              data-job-zoom="out"
              aria-label="縮小"
            >
              −
            </Button>
            <span className="diagram-zoom-readout" data-job-zoom-label="">
              100%
            </span>
            <Button
              type="button"
              className="filter-pill"
              data-job-zoom="in"
              aria-label="拡大"
            >
              ＋
            </Button>
            <Button type="button" className="filter-pill" data-job-zoom="reset">
              原寸
            </Button>
          </div>
        )}
        <div
          className={
            useInlineSimPills ? "filter-pills" : "job-sim-scalable-bar"
          }
          data-job-sim-pills=""
          hidden
        >
          {useInlineSimPills ? (
            <>
              {block.jobs.map((j) => (
                <Button
                  key={j.id}
                  type="button"
                  className="filter-pill"
                  data-job-exit-btn={j.id}
                  data-job-exit="success"
                >
                  {j.title}: 成功
                </Button>
              ))}
              <Button
                type="button"
                className="filter-pill"
                data-job-sim-reset=""
              >
                すべて成功に戻す
              </Button>
            </>
          ) : (
            <>
              <JobChoiceMenu
                pickerKind="sim"
                label="障害を発生させるジョブを選択"
                value={block.jobs[0]?.id ?? ""}
                options={block.jobs.map((j) => {
                  const gid = groupModel.jobGroupMap.get(j.id);
                  const gTitle = gid ? groupModel.groupTitles.get(gid) : "";
                  return {
                    value: j.id,
                    label: `${gTitle ? `[${gTitle}] ` : ""}${j.title}`,
                  };
                })}
              />
              <Button
                type="button"
                className="filter-pill"
                data-job-sim-cycle-selected=""
              >
                選択ジョブの終了状態を切替
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-job-sim-reset=""
              >
                すべて成功に戻す
              </Button>
              <div
                className="job-sim-active-chips"
                data-job-sim-active-chips=""
              />
            </>
          )}
        </div>
        <span
          className="progress-status"
          data-job-sim-status=""
          role="status"
          aria-live="polite"
        />
      </div>

      {groupModel.isGrouped && (
        <section
          className="er-search-results"
          data-job-search-results=""
          aria-label="ジョブ検索結果"
          hidden
        />
      )}

      {groupModel.isGrouped && (
        <div
          className="domain-pill-bar"
          data-job-group-bar=""
          hidden={defaultView !== "diagram" && defaultView !== "table"}
        >
          <Button
            type="button"
            className="filter-pill"
            data-job-group-pill="__all__"
            aria-pressed="false"
          >
            全フェーズ ({block.jobs.length})
          </Button>
          {groupModel.groups.map((g) => (
            <Button
              key={g.id}
              type="button"
              className={`filter-pill area-tone-${g.colorIndex}`}
              data-job-group-pill={g.id}
              aria-pressed={initialGroup === g.id ? "true" : "false"}
            >
              <span className="domain-pill-dot" aria-hidden="true" />
              {g.title} ({g.jobCount})
            </Button>
          ))}
        </div>
      )}

      {groupModel.isGrouped && groupModel.overviewLayout && (
        <div
          className="cluster-overview-panel"
          data-job-panel="overview"
          hidden={defaultView !== "overview"}
        >
          <p className="cluster-overview-hint">
            全 {block.jobs.length} ジョブを {groupModel.groups.length}{" "}
            フェーズに集約表示しています。フェーズカードをクリックすると対象フェーズの依存フロー（他フェーズへのポータル付き）を開きます。
          </p>
          <div className="cluster-overview-scroll">
            <div
              className="cluster-overview-stage"
              style={{
                width: `${groupModel.overviewLayout.width}px`,
                height: `${groupModel.overviewLayout.height}px`,
              }}
            >
              <svg
                className="cluster-overview-svg"
                width={groupModel.overviewLayout.width}
                height={groupModel.overviewLayout.height}
                viewBox={`0 0 ${groupModel.overviewLayout.width} ${groupModel.overviewLayout.height}`}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id={ovMarkerId}
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path
                      d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.5 5 Z"
                      fill="currentColor"
                    />
                  </marker>
                  <marker
                    id={ovErrMarkerId}
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto"
                  >
                    <path
                      d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.5 5 Z"
                      fill="#dc2626"
                    />
                  </marker>
                </defs>
                {groupModel.overviewLayout.edges.map((e) => {
                  const isErrOnly =
                    e.failureCount > 0 && e.failureCount === e.count;
                  return (
                    <path
                      key={e.key}
                      className={
                        isErrOnly
                          ? "cluster-overview-edge is-failure"
                          : "cluster-overview-edge"
                      }
                      data-job-ov-edge={e.key}
                      data-from-group={e.fromGroup}
                      data-to-group={e.toGroup}
                      d={buildOverviewPolylinePath(e.points)}
                      markerEnd={`url(#${isErrOnly ? ovErrMarkerId : ovMarkerId})`}
                    />
                  );
                })}
              </svg>
              {groupModel.groups.map((g) => {
                const pos = groupModel.overviewLayout?.nodes[g.id];
                if (!pos) return null;
                return (
                  <Button
                    key={g.id}
                    type="button"
                    className={`cluster-overview-card area-tone-${g.colorIndex}`}
                    data-job-ov-card={g.id}
                    style={{
                      left: `${pos.x}px`,
                      top: `${pos.y}px`,
                      width: `${pos.width}px`,
                      height: `${pos.height}px`,
                    }}
                  >
                    <span className="cluster-overview-card-head">
                      <strong>{g.title}</strong>
                      <span className="spec-badge subtle">{g.jobCount} 件</span>
                    </span>
                    {g.schedule && (
                      <span className="cluster-overview-card-schedule">
                        {g.schedule}
                      </span>
                    )}
                    {g.description && (
                      <span className="cluster-overview-card-desc">
                        {g.description}
                      </span>
                    )}
                    <span className="cluster-overview-card-meta">
                      {g.queueCount > 0 && (
                        <span className="spec-badge subtle">
                          Queue {g.queueCount}
                        </span>
                      )}
                      {g.dlqCount > 0 && (
                        <span className="spec-badge subtle">
                          DLQ {g.dlqCount}
                        </span>
                      )}
                      <span>
                        依存: 内 {g.internalEdgeCount} / 出{" "}
                        {g.outgoingEdgeCount} / 入 {g.incomingEdgeCount}
                      </span>
                    </span>
                    <span
                      className="cluster-overview-sim-badge"
                      data-job-ov-sim-badge={g.id}
                      hidden
                    />
                  </Button>
                );
              })}
              {groupModel.overviewLayout.edges.map((e) => (
                <Button
                  key={e.key}
                  type="button"
                  className={
                    e.failureCount > 0
                      ? "cluster-overview-badge is-has-failure"
                      : "cluster-overview-badge"
                  }
                  data-job-ov-badge={e.key}
                  style={{
                    left: `${e.labelX}px`,
                    top: `${e.labelY}px`,
                  }}
                  title={`${groupModel.groupTitles.get(e.fromGroup) ?? e.fromGroup} → ${groupModel.groupTitles.get(e.toGroup) ?? e.toGroup}: ${e.count} 本のジョブ連携`}
                >
                  {e.count}本
                </Button>
              ))}
            </div>
          </div>
          <div
            className="cluster-edge-detail"
            data-job-edge-detail=""
            role="status"
            aria-live="polite"
            hidden
          />
        </div>
      )}

      {tl.hasSchedule && (
        <div
          className="job-timeline-panel"
          data-job-panel="timeline"
          hidden={defaultView !== "timeline"}
        >
          <div className="job-timeline-bar">
            <fieldset className="filter-group">
              <legend className="visually-hidden">時間軸スケール</legend>
              <div className="filter-pills">
                <Button
                  type="button"
                  className="filter-pill"
                  data-job-tl-scale="window"
                  aria-pressed="true"
                >
                  稼働ウィンドウ ({formatMinutesAsClock(tl.windowStartMin)}–
                  {formatMinutesAsClock(tl.windowEndMin)})
                </Button>
                <Button
                  type="button"
                  className="filter-pill"
                  data-job-tl-scale="24h"
                  aria-pressed="false"
                >
                  24時間 (00:00–24:00)
                </Button>
              </div>
            </fieldset>
            <div className="job-timeline-stats">
              <span>定時ジョブ {tl.scheduledCount} 件</span>
              {tl.continuousCount > 0 && (
                <span>常時・キュー {tl.continuousCount} 件</span>
              )}
              {tl.slaMarkers.length > 0 && (
                <span>SLA 期限 {tl.slaMarkers.length} 件</span>
              )}
            </div>
            <div
              className="job-timeline-legend"
              role="note"
              aria-label="タイムライン凡例"
            >
              <span className="job-tl-leg-item" data-job-kind="batch">
                <i aria-hidden="true" />
                バッチ
              </span>
              <span className="job-tl-leg-item" data-job-kind="queue">
                <i aria-hidden="true" />
                キュー / イベント
              </span>
              <span className="job-tl-leg-item" data-job-kind="dlq">
                <i aria-hidden="true" />
                DLQ
              </span>
              {tl.slaMarkers.length > 0 && (
                <span className="job-tl-leg-item is-sla">
                  <i aria-hidden="true" />
                  SLA 期限
                </span>
              )}
            </div>
          </div>
          <div className="job-timeline-scroll">
            <div
              className="job-timeline-board"
              data-job-tl-board=""
              data-scale="window"
              data-window-start={String(tl.windowStartMin)}
              data-window-end={String(tl.windowEndMin)}
            >
              <div className="job-tl-header-row">
                <div className="job-tl-label-col job-tl-corner">
                  フェーズ / ジョブ
                </div>
                <div className="job-tl-track job-tl-ruler" data-job-tl-ruler="">
                  {tlTicks.map((m) => {
                    const pct = ((m - tl.windowStartMin) / tlSpan) * 100;
                    const align =
                      pct <= 3 ? "start" : pct >= 97 ? "end" : "center";
                    return (
                      <span
                        key={m}
                        className="job-tl-tick"
                        data-align={align}
                        style={{ left: `${pct}%` }}
                      >
                        {formatMinutesAsClock(m)}
                      </span>
                    );
                  })}
                  {(() => {
                    const placed: {
                      min: number;
                      time: string;
                      labels: string[];
                      pct: number;
                      row: number;
                    }[] = [];
                    const raw = tl.slaMarkers.map((sla) => ({
                      ...sla,
                      pct: Math.max(
                        7,
                        Math.min(
                          93,
                          ((sla.min - tl.windowStartMin) / tlSpan) * 100,
                        ),
                      ),
                    }));
                    // Place final deadline first so the critical batch SLA is always shown.
                    const ordered =
                      raw.length > 1
                        ? [raw[raw.length - 1]!, ...raw.slice(0, -1)]
                        : raw;
                    for (const item of ordered) {
                      let chosenRow = -1;
                      for (const r of [0, 1]) {
                        const clash = placed.some(
                          (p) => p.row === r && Math.abs(p.pct - item.pct) < 15,
                        );
                        if (!clash) {
                          chosenRow = r;
                          break;
                        }
                      }
                      if (chosenRow >= 0) {
                        placed.push({ ...item, row: chosenRow });
                      }
                    }
                    placed.sort((a, b) => a.min - b.min);
                    return placed.map((sla) => (
                      <span
                        key={sla.min}
                        className="job-tl-sla-pill"
                        data-job-tl-sla-min={String(sla.min)}
                        data-sla-row={String(sla.row)}
                        style={{ left: `${sla.pct}%` }}
                        title={`SLA ${sla.time}: ${sla.labels.join(" / ")}`}
                      >
                        SLA {sla.time}
                      </span>
                    ));
                  })()}
                </div>
              </div>

              {tl.lanes.map((lane) => (
                <div
                  key={lane.groupId}
                  className={`job-tl-lane area-tone-${lane.colorIndex}`}
                  data-job-tl-lane={lane.groupId}
                >
                  <div className="job-tl-lane-head">
                    <span className="job-tl-lane-title">
                      <span className="domain-pill-dot" aria-hidden="true" />
                      <strong>{lane.title}</strong>
                      {lane.schedule && (
                        <span className="job-tl-lane-sched">
                          {lane.schedule}
                        </span>
                      )}
                    </span>
                    {groupModel.isGrouped && (
                      <Button
                        type="button"
                        className="filter-pill job-tl-open-btn"
                        data-job-open-group={lane.groupId}
                      >
                        依存フローを開く →
                      </Button>
                    )}
                  </div>
                  {lane.bars.map((bar) => {
                    const geom = computeTimelineBarStyle(
                      bar,
                      tl.windowStartMin,
                      tl.windowEndMin,
                    );
                    return (
                      <div
                        key={bar.id}
                        className="job-tl-row"
                        data-job-tl-row={bar.id}
                        data-job-group={bar.groupId}
                        data-job-kind={bar.kind ?? "batch"}
                      >
                        <div className="job-tl-label-col">
                          <Button
                            type="button"
                            className="job-tl-job-btn"
                            data-job-tl-open={bar.id}
                            title={`${bar.label}${bar.cron ? ` · cron: ${bar.cron}` : ""}${bar.sla ? ` · SLA: ${bar.sla}` : ""}`}
                          >
                            <span className="job-tl-job-name">{bar.label}</span>
                            {(bar.cron || bar.serviceLabel || bar.sla) && (
                              <span className="job-tl-job-sub">
                                {[
                                  bar.serviceLabel,
                                  bar.cron,
                                  bar.sla ? `SLA ${bar.sla}` : undefined,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            )}
                          </Button>
                        </div>
                        <div className="job-tl-track">
                          {tlTicks.map((m) => (
                            <span
                              key={m}
                              className="job-tl-gridline"
                              style={{
                                left: `${((m - tl.windowStartMin) / tlSpan) * 100}%`,
                              }}
                              aria-hidden="true"
                            />
                          ))}
                          {tl.slaMarkers.map((sla) => (
                            <span
                              key={sla.min}
                              className="job-tl-sla-line"
                              data-job-tl-sla-min={String(sla.min)}
                              style={{
                                left: `${((sla.min - tl.windowStartMin) / tlSpan) * 100}%`,
                              }}
                              aria-hidden="true"
                            />
                          ))}
                          <Button
                            type="button"
                            className={
                              bar.continuous || bar.startMin === undefined
                                ? "job-tl-bar is-continuous"
                                : "job-tl-bar"
                            }
                            data-job-tl-bar={bar.id}
                            data-job-kind={bar.kind ?? "batch"}
                            data-start-min={
                              bar.startMin !== undefined
                                ? String(bar.startMin)
                                : ""
                            }
                            data-duration-min={
                              bar.durationMin !== undefined
                                ? String(bar.durationMin)
                                : ""
                            }
                            data-continuous={
                              bar.continuous || bar.startMin === undefined
                                ? "true"
                                : "false"
                            }
                            data-label-pos={geom.labelPos}
                            style={{
                              left: `${geom.leftPct}%`,
                              width: `${geom.widthPct}%`,
                            }}
                            title={`${bar.label}: ${geom.caption}`}
                          >
                            <span className="job-tl-bar-label">
                              {geom.caption}
                            </span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div
        data-job-panel="diagram"
        hidden={groupModel.showViewSwitcher && defaultView !== "diagram"}
      >
        {groupModel.hasQueuesOrDlq && <DeliveryLegend />}
        <div className="diagram-zoom-frame" data-job-zoom-frame="">
          <GeneratedDiagram
            block={block}
            svgTemplate={
              groupModel.isGrouped
                ? (svgTemplatesByGroup[initialGroup] ?? fullSvgTemplate)
                : fullSvgTemplate
            }
            inspector={jobFlowInspector}
            lines={[
              "flowchart LR",
              ...block.jobs.map((j) => node(j.id, j.title)),
              ...links,
            ]}
          />
        </div>
      </div>

      {groupModel.showViewSwitcher && (
        <div
          className="job-focus-panel"
          data-job-panel="focus"
          hidden={defaultView !== "focus"}
        >
          <div className="job-focus-bar">
            <div className="job-focus-picker">
              <span>対象ジョブ:</span>
              <JobChoiceMenu
                pickerKind="focus"
                label="対象ジョブを選択"
                value={initialFocusId}
                options={block.jobs.map((j) => {
                  const gid = groupModel.jobGroupMap.get(j.id);
                  const gTitle = gid ? groupModel.groupTitles.get(gid) : "";
                  return {
                    value: j.id,
                    label: `${gTitle ? `[${gTitle}] ` : ""}${j.title}`,
                  };
                })}
              />
            </div>
            <div className="job-focus-trail" data-job-focus-trail="" />
          </div>
          <div className="job-focus-stage" data-job-focus-stage="">
            {initialFocus && (
              <>
                <div className="job-focus-col">
                  <h4 className="job-focus-col-title">
                    先行ジョブ ({initialFocus.upstream.length})
                    {initialFocus.upstreamMatch
                      ? ` · ${initialFocus.upstreamMatch}`
                      : ""}
                  </h4>
                  {initialFocus.upstream.length > 0 ? (
                    <ul className="job-focus-list">
                      {initialFocus.upstream.map((u) => (
                        <li key={`${u.job}-${u.exit}`}>
                          <Button
                            type="button"
                            className="job-focus-nav-card"
                            data-job-focus-goto={u.job}
                          >
                            <span className="job-focus-nav-main">
                              {u.label}
                            </span>
                            <span className="job-focus-nav-meta">
                              {u.exitLabel}
                              {u.groupTitle ? ` · ${u.groupTitle}` : ""}
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="job-focus-empty">
                      起点ジョブ（先行ジョブなし）
                    </p>
                  )}
                </div>
                <div className="job-focus-current">
                  <div className="job-focus-badges">
                    {initialFocus.groupTitle && (
                      <span className="spec-badge subtle">
                        {initialFocus.groupTitle}
                      </span>
                    )}
                    {initialFocus.kindLabel && (
                      <span className="spec-badge">
                        {initialFocus.kindLabel}
                      </span>
                    )}
                    {initialFocus.serviceLabel && (
                      <span className="spec-badge subtle">
                        {initialFocus.serviceLabel}
                      </span>
                    )}
                  </div>
                  <h4>{initialFocus.label}</h4>
                  <dl className="job-focus-meta-grid">
                    {(initialFocus.startTime || initialFocus.schedule) && (
                      <div>
                        <dt>実行スケジュール</dt>
                        <dd>
                          {initialFocus.startTime
                            ? `${initialFocus.startTime}${initialFocus.durationMin ? ` (${initialFocus.durationMin}分)` : ""}`
                            : initialFocus.schedule}
                        </dd>
                      </div>
                    )}
                    {initialFocus.cron && (
                      <div>
                        <dt>Cron 式</dt>
                        <dd>
                          <code>{initialFocus.cron}</code>
                        </dd>
                      </div>
                    )}
                    {initialFocus.sla && (
                      <div>
                        <dt>SLA 期限</dt>
                        <dd>{initialFocus.sla}</dd>
                      </div>
                    )}
                  </dl>
                </div>
                <div className="job-focus-col">
                  <h4 className="job-focus-col-title">
                    後続ジョブ ({initialFocus.downstream.length})
                  </h4>
                  {initialFocus.downstream.length > 0 ? (
                    <ul className="job-focus-list">
                      {initialFocus.downstream.map((d) => (
                        <li key={`${d.job}-${d.exit}`}>
                          <Button
                            type="button"
                            className="job-focus-nav-card"
                            data-job-focus-goto={d.job}
                            data-job-kind={d.kind}
                          >
                            <span className="job-focus-nav-main">
                              {d.label}
                            </span>
                            <span className="job-focus-nav-meta">
                              {d.exitLabel} ({d.matchLabel})
                              {d.groupTitle ? ` · ${d.groupTitle}` : ""}
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="job-focus-empty">終端ジョブ（後続なし）</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div
        data-job-panel="table"
        hidden={groupModel.showViewSwitcher && defaultView !== "table"}
      >
        {showJobListTable && (
          <DesignTable
            title="ジョブ一覧"
            columns={[
              "ジョブ",
              ...(hasGroupCol ? ["フェーズ"] : []),
              ...(hasKindCol ? ["種別"] : []),
              ...(hasServiceCol ? ["サービス"] : []),
              ...(hasScheduleCol ? ["実行予定"] : []),
              ...(hasCronCol ? ["Cron"] : []),
              ...(hasSlaCol ? ["SLA"] : []),
            ]}
            rowDataAttrs={block.jobs.map((j) => {
              const gid = groupModel.jobGroupMap.get(j.id);
              return {
                "data-job-row": j.id,
                ...(gid ? { "data-job-group": gid } : {}),
              };
            })}
            rows={block.jobs.map((j) => {
              const gid = groupModel.jobGroupMap.get(j.id);
              const schedText = j.start_time
                ? `${j.start_time}${j.duration_min ? ` (${j.duration_min}分)` : ""}`
                : (j.schedule ?? "—");
              return [
                renderJob(j.id),
                ...(hasGroupCol
                  ? [gid ? (groupModel.groupTitles.get(gid) ?? gid) : "—"]
                  : []),
                ...(hasKindCol ? [j.kind ? jobKindLabels[j.kind] : "—"] : []),
                ...(hasServiceCol
                  ? [j.service ? cloudServiceCatalog[j.service].name : "—"]
                  : []),
                ...(hasScheduleCol ? [schedText] : []),
                ...(hasCronCol ? [j.cron ? <code>{j.cron}</code> : "—"] : []),
                ...(hasSlaCol ? [j.sla ?? "—"] : []),
              ];
            })}
          />
        )}
        {triggers.length > 0 && (
          <DesignTable
            title="起動条件"
            columns={["後続ジョブ", "合流", "先行ジョブと終了条件"]}
            rowDataAttrs={triggers.map((t) => {
              const gid = groupModel.jobGroupMap.get(t.target);
              return {
                "data-job-trigger-row": t.target,
                ...(gid ? { "data-job-group": gid } : {}),
              };
            })}
            rows={triggers.map((t) => [
              renderJob(t.target),
              jobMatchLabels[t.match],
              <ul key={t.target} className="compact-list">
                {t.after.map((c) => (
                  <li key={JSON.stringify([c.job, c.exit])}>
                    {renderJob(c.job)} · {formatJobExit(c.exit)}
                  </li>
                ))}
              </ul>,
            ])}
          />
        )}
        {detailedJobs.length > 0 && (
          <div className="job-detail-cards">
            {detailedJobs.map((job) => (
              <div key={job.id} className="job-detail-card-wrap">
                <h3>{job.title}</h3>
                <JobDetailCard job={job} resolveLink={resolveLink} />
              </div>
            ))}
          </div>
        )}
      </div>
    </>,
  );
}

function renderDeploymentNodes(
  nodes: Extract<
    BlockOf<"architecture">,
    { mode: "environments" }
  >["environments"][number]["nodes"],
  parent?: string,
): string[] {
  return nodes
    .filter((n) => n.parent === parent)
    .flatMap((n) =>
      mermaidSubgraphNode(
        n.id,
        `${n.title}${n.instances ? ` ×${n.instances}` : ""}`,
        renderDeploymentNodes(nodes, n.id),
      ),
    );
}

function ArchitectureEnvironmentsBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: Extract<BlockOf<"architecture">, { mode: "environments" }>;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  const diagramStyle = useDiagramStyle();
  const hasMultipleEnvs = block.environments.length > 1;
  const hasTransport = block.environments.some((env) =>
    env.connections.some((c) => c.transport !== undefined),
  );
  const hasService = block.environments.some((env) =>
    env.nodes.some((n) => n.service !== undefined),
  );
  const maxNodes = Math.max(
    0,
    ...block.environments.map((env) => env.nodes.length),
  );
  const showSearch = maxNodes >= 6 || hasService;
  const showZoom = maxNodes >= 8;
  const showToolbar = hasMultipleEnvs || hasTransport || showSearch || showZoom;
  const baseEnv = block.environments[0];
  const diffsByEnv = useMemo(
    () =>
      hasMultipleEnvs && baseEnv
        ? Object.fromEntries(
            block.environments
              .slice(1)
              .map((env) => [env.title, computeDeploymentDiff(baseEnv, env)]),
          )
        : {},
    [block.environments, hasMultipleEnvs, baseEnv],
  );
  const envDiagrams = useMemo(
    () =>
      block.environments.map((env) => ({
        svgTemplate: renderDeploymentEnvToSvgTemplate(env, diagramStyle, {
          resolveImage,
        }),
        inspector: buildDeploymentEnvPayload(
          block.id,
          block.title,
          env,
          resolveLink,
          resolveImage,
        ),
      })),
    [block.id, block.title, block.environments, diagramStyle, resolveLink, resolveImage],
  );

  return createElement(
    "jiku-deployment",
    { className: "deployment-explorer" },
    <>
      {hasMultipleEnvs && (
        <script
          type="application/json"
          data-deploy-diffs=""
          // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
          dangerouslySetInnerHTML={{
            __html: serializeJsonForScript(diffsByEnv),
          }}
        />
      )}
      {showToolbar && (
        <div
          className="interactive-toolbar deploy-toolbar"
          data-deploy-toolbar=""
          hidden
        >
          {hasMultipleEnvs && (
            <>
              <fieldset className="filter-group">
                <legend className="visually-hidden">環境の切替</legend>
                <div className="filter-pills">
                  {block.environments.map((env, idx) => (
                    <Button
                      key={env.title}
                      type="button"
                      className="filter-pill"
                      data-deploy-tab={env.title}
                      aria-pressed={idx === 0 ? "true" : "false"}
                    >
                      {env.title}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <label className="filter-toggle">
                <Input type="checkbox" data-deploy-diff-toggle="" />
                <span>{baseEnv?.title} との差分を強調</span>
              </label>
            </>
          )}
          {hasTransport && (
            <fieldset className="filter-group">
              <legend className="visually-hidden">通信種別の絞り込み</legend>
              <div className="filter-pills">
                {(
                  [
                    ["", "すべての通信"],
                    ["sync", "同期"],
                    ["async", "非同期キュー"],
                    ["event", "イベント"],
                    ["dlq", "DLQ / 失敗"],
                  ] as const
                ).map(([deliv, label]) => (
                  <Button
                    key={deliv || "all"}
                    type="button"
                    className="filter-pill"
                    data-deploy-delivery={deliv}
                    aria-pressed={deliv === "" ? "true" : "false"}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {showSearch && (
            <Input
              type="search"
              className="er-search-input"
              placeholder="ノード・サービス・ゾーン検索…"
              aria-label="配置ノードやサービス名で絞り込み"
              data-deploy-search=""
            />
          )}
          {showZoom && (
            <div className="diagram-zoom-controls">
              <Button
                type="button"
                className="filter-pill"
                data-deploy-zoom="out"
                aria-label="縮小"
              >
                −
              </Button>
              <span className="diagram-zoom-readout" data-deploy-zoom-label="">
                100%
              </span>
              <Button
                type="button"
                className="filter-pill"
                data-deploy-zoom="in"
                aria-label="拡大"
              >
                ＋
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-deploy-zoom="reset"
              >
                原寸
              </Button>
            </div>
          )}
        </div>
      )}
      {hasTransport && <DeliveryLegend />}
      {block.environments.map((env, idx) => {
        const names = new Map(env.nodes.map((n) => [n.id, n.title]));
        const diff = idx > 0 ? diffsByEnv[env.title] : undefined;
        const envHasService = env.nodes.some((n) => n.service !== undefined);
        const envHasKind = env.nodes.some((n) => n.kind !== undefined);
        const envHasZone = env.nodes.some((n) => n.zone !== undefined);
        const envHasSpec = env.nodes.some((n) => n.spec !== undefined);
        const envHasResp = env.nodes.some(
          (n) => n.responsibility !== undefined,
        );
        const envHasStatus = env.nodes.some((n) => n.status !== undefined);
        const envHasTransport = env.connections.some(
          (c) => c.transport !== undefined,
        );
        const envHasOrder = env.connections.some((c) => c.order !== undefined);
        const envHasTitle = env.connections.some((c) => c.title !== undefined);
        const envHasConnRef = env.connections.some((c) => c.ref !== undefined);
        return (
          <div
            key={env.title}
            className="deployment-env-panel"
            data-deploy-env={env.title}
          >
            <h3>{env.title}</h3>
            {diff && (
              <div
                className="deploy-diff-summary"
                data-deploy-diff-summary=""
                hidden
              >
                <strong>{diff.baseName} からの主な差分:</strong>{" "}
                {[
                  ...Object.entries(diff.nodeDiffs)
                    .filter(([, d]) => d.kind !== "same")
                    .map(
                      ([id, d]) =>
                        `${names.get(id) ?? id}（${d.detail ?? d.kind}）`,
                    ),
                  ...diff.removedNodes.map((n) => `${n.label}（削除）`),
                ].join(" / ") || "構成ノードの差分なし"}
              </div>
            )}
            <div className="diagram-zoom-frame" data-deploy-zoom-frame="">
              <GeneratedDiagram
                block={block}
                svgTemplate={envDiagrams[idx]?.svgTemplate}
                inspector={envDiagrams[idx]?.inspector}
                lines={[
                  "flowchart LR",
                  ...renderDeploymentNodes(env.nodes),
                  ...env.connections.map((c) =>
                    edge(
                      c.from,
                      c.to,
                      [c.protocol, c.port].filter(Boolean).join(" / "),
                    ),
                  ),
                ]}
                description={`${env.title}の配置`}
              />
            </div>
            <DesignTable
              title="配置先"
              columns={[
                "要素",
                ...(envHasService ? ["サービス"] : []),
                ...(envHasKind ? ["種別"] : []),
                "配置先",
                ...(envHasZone ? ["配置ゾーン"] : []),
                ...(envHasSpec ? ["スペック"] : []),
                "台数",
                ...(envHasResp ? ["責務"] : []),
                ...(envHasStatus ? ["状態"] : []),
                "論理構成",
              ]}
              rows={env.nodes.map((n) => [
                n.title,
                ...(envHasService
                  ? [n.service ? cloudServiceCatalog[n.service].name : "—"]
                  : []),
                ...(envHasKind
                  ? [n.kind ? infraNodeKindLabels[n.kind] : "—"]
                  : []),
                n.parent ? names.get(n.parent) : env.title,
                ...(envHasZone ? [n.zone ?? "—"] : []),
                ...(envHasSpec ? [n.spec ?? "—"] : []),
                n.instances,
                ...(envHasResp ? [n.responsibility ?? "—"] : []),
                ...(envHasStatus
                  ? [n.status ? componentStatusLabels[n.status] : "—"]
                  : []),
                renderSpecTargetLink(resolveLink, n.ref),
              ])}
            />
            <DesignTable
              title="通信経路"
              columns={[
                ...(envHasOrder ? ["順序"] : []),
                "送信元",
                "受信先",
                ...(envHasTransport ? ["通信種別"] : []),
                "プロトコル",
                "ポート",
                ...(envHasTitle ? ["目的"] : []),
                ...(envHasConnRef ? ["関連仕様"] : []),
              ]}
              rowDataAttrs={env.connections.map((c) => ({
                "data-delivery": c.transport ?? "sync",
              }))}
              rows={env.connections.map((c) => [
                ...(envHasOrder
                  ? [c.order !== undefined ? String(c.order) : "—"]
                  : []),
                names.get(c.from),
                names.get(c.to),
                ...(envHasTransport
                  ? [
                      c.transport
                        ? connectionTransportLabels[c.transport]
                        : "同期",
                    ]
                  : []),
                c.protocol,
                c.port,
                ...(envHasTitle ? [c.title ?? "—"] : []),
                ...(envHasConnRef
                  ? [renderSpecTargetLink(resolveLink, c.ref)]
                  : []),
              ])}
            />
          </div>
        );
      })}
    </>,
  );
}

export function DesignDiagramBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: DesignDiagramInput;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  switch (block.type) {
    case "architecture":
      return block.mode === "logical" ? (
        <ArchitectureLogicalBlock
          block={block}
          resolveLink={resolveLink}
          resolveImage={resolveImage}
        />
      ) : (
        <ArchitectureEnvironmentsBlock
          block={block}
          resolveLink={resolveLink}
          resolveImage={resolveImage}
        />
      );
    case "swimlane":
      return <SwimlaneBlock block={block} />;
    case "data_model":
      return <LogicalErBlock block={block} resolveLink={resolveLink} />;
    case "job_flow":
      return <JobFlowBlock block={block} resolveLink={resolveLink} />;
  }
}
