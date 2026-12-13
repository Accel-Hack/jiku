// biome-ignore-all lint/suspicious/noArrayIndexKey: Ordered read-only Jiku lists preserve authored order.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { dataFlowStageKindLabels } from "@jiku-lang/jiku/presentation";
import { Button, Input } from "@jiku-lang/jiku/ui";
import { createElement, useMemo } from "react";
import {
  buildDataFlowSteps,
  buildDataFlowSvg,
  type StageTransitionDiff,
} from "../../data-flow-model";
import {
  buildDiagramInspectorPayload,
  serializeJsonForScript,
} from "../../inspector-model";
import { useDiagramStyle } from "../../diagram-style-context";
import { renderSpecTargetLink, type ResolveLink } from "../reader-links";
import { DesignTable } from "./design-table";

function InitialStageDetail({
  step,
  resolveLink,
}: {
  step: StageTransitionDiff;
  resolveLink: ResolveLink;
}) {
  return (
    <div className="df-detail-card" data-df-detail="">
      <div className="df-detail-head">
        <div className="df-detail-title-group">
          <span className="spec-badge">{step.stageKindLabel}</span>
          <h3 data-df-detail-title="">{step.stageLabel}</h3>
          {step.format && (
            <code className="df-detail-format">{step.format}</code>
          )}
        </div>
        <div className="df-detail-badges">
          {step.pii && <span className="spec-badge warning">PII を含む</span>}
          {step.encrypted && (
            <span className="spec-badge subtle">暗号化・保護</span>
          )}
          {step.ref && renderSpecTargetLink(resolveLink, step.ref, "関連仕様")}
        </div>
      </div>
      {step.summary && <p className="df-detail-summary">{step.summary}</p>}
      {step.transforms.length > 0 && (
        <div className="df-detail-section">
          <strong>このステージでの変換・加工</strong>
          <ul className="compact-list">
            {step.transforms.map((t, idx) => (
              <li key={idx}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {step.sampleDiffs.length > 0 && (
        <div className="df-detail-section">
          <strong>ペイロード構造（サンプル値）</strong>
          <ul className="df-diff-list">
            {step.sampleDiffs.map((entry) => (
              <li key={entry.key} className={`df-diff-row is-${entry.status}`}>
                <span className="df-diff-mark" aria-hidden="true">
                  {entry.status === "added"
                    ? "+"
                    : entry.status === "removed"
                      ? "−"
                      : entry.status === "modified"
                        ? "~"
                        : "·"}
                </span>
                <code className="df-diff-key">{entry.key}</code>
                <code className="df-diff-val">
                  {entry.status === "modified"
                    ? `${entry.before} → ${entry.after}`
                    : (entry.after ?? entry.before ?? "")}
                </code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function DataFlowBlock({
  block,
  resolveLink,
}: {
  block: Extract<BlockOf<"data_flow">, { mode: "pipeline" }>;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const defaultView = block.display?.view ?? "diagram";
  const svg = useMemo(
    () => buildDataFlowSvg(block, diagramStyle),
    [block, diagramStyle],
  );
  const steps = useMemo(() => buildDataFlowSteps(block), [block]);
  const inspector = useMemo(
    () => buildDiagramInspectorPayload(block, resolveLink),
    [block, resolveLink],
  );
  const hasSecurityTags = block.stages.some((s) => s.pii || s.encrypted);
  const stageNames = useMemo(
    () => new Map(block.stages.map((s) => [s.id, s.title])),
    [block.stages],
  );
  const firstStep = steps[0];

  const resolvedSteps = useMemo(
    () =>
      steps.map((step) => ({
        ...step,
        resolvedRefHref: step.ref ? resolveLink(step.ref) : undefined,
      })),
    [steps, resolveLink],
  );

  return createElement(
    "jiku-data-flow",
    {
      className: "data-flow-explorer",
      "data-default-view": defaultView,
    },
    <>
      <script
        type="application/json"
        data-df-steps=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(resolvedSteps),
        }}
      />
      <script
        type="application/json"
        data-diagram-inspector=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(inspector),
        }}
      />
      {block.entity && (
        <p className="df-entity-meta">
          <strong>対象データ</strong> <span>{block.entity}</span>
        </p>
      )}
      <div className="interactive-toolbar df-toolbar" data-df-toolbar="" hidden>
        <fieldset className="filter-group">
          <legend className="visually-hidden">データ遷移の表示形式</legend>
          <div className="filter-pills">
            {(
              [
                ["diagram", "データ遷移図"],
                ["table", "ステージ一覧表"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-df-view-btn={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
        {hasSecurityTags && (
          <label className="filter-toggle" data-df-pii-wrap="">
            <Input type="checkbox" data-df-pii-only="" />
            <span>PII・暗号化を強調</span>
          </label>
        )}
        {steps.length > 1 && (
          <div className="df-step-controls" data-df-step-controls="">
            <Button type="button" className="filter-pill" data-df-prev="">
              ◀ 前へ
            </Button>
            <span
              className="progress-status"
              data-df-step-status=""
              role="status"
              aria-live="polite"
            >
              1 / {steps.length}
            </span>
            <Button type="button" className="filter-pill" data-df-next="">
              次へ ▶
            </Button>
          </div>
        )}
      </div>
      <div
        className="df-diagram-panel"
        data-df-panel="diagram"
        hidden={defaultView !== "diagram"}
      >
        <div
          className="df-canvas"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: buildDataFlowSvg escapes all XML text.
          dangerouslySetInnerHTML={{ __html: svg }}
        />
        {firstStep && (
          <InitialStageDetail step={firstStep} resolveLink={resolveLink} />
        )}
      </div>
      <div
        className="df-table-panel"
        data-df-panel="table"
        hidden={defaultView === "diagram"}
      >
        <DesignTable
          title={`${block.title}（ステージ一覧）`}
          columns={[
            "ステージ",
            "種別",
            "形式",
            "主な項目",
            "変換・保護",
            "関連仕様",
          ]}
          rowIds={block.stages.map((s) => `${block.id}.${s.id}`)}
          rows={block.stages.map((s) => [
            s.title,
            dataFlowStageKindLabels[s.kind],
            s.format,
            s.fields?.join(", "),
            [
              ...(s.transforms ?? []),
              ...(s.pii ? ["PII"] : []),
              ...(s.encrypted ? ["暗号化"] : []),
            ].join(" / ") || undefined,
            renderSpecTargetLink(resolveLink, s.ref),
          ])}
        />
        {block.flows.length > 0 && (
          <DesignTable
            title="遷移経路"
            columns={["遷移元", "遷移先", "内容", "プロトコル", "条件"]}
            rows={block.flows.map((f) => [
              stageNames.get(f.from) ?? f.from,
              stageNames.get(f.to) ?? f.to,
              f.title,
              f.protocol,
              f.condition,
            ])}
          />
        )}
      </div>
      {steps.length > 0 && (
        <div
          className="jiku-print-expansion"
          data-print-expansion="data-flow-stages"
        >
          <div className="jiku-print-expansion-head">
            <span className="jiku-print-expansion-badge">
              全ステージ詳細・ペイロード差分展開
            </span>
            <strong>
              ステージ別の変換ルールとサンプル値（全 {steps.length} 段階）
            </strong>
          </div>
          <div className="jiku-print-df-list">
            {steps.map((step, idx) => (
              <div
                key={step.stageId}
                className="jiku-print-df-stage"
                data-print-stage-id={step.stageId}
              >
                <div className="jiku-print-df-head">
                  <span className="jiku-print-step-num">{idx + 1}</span>
                  <span className="spec-badge">{step.stageKindLabel}</span>
                  <strong>{step.stageLabel}</strong>
                  {step.format && (
                    <code className="df-detail-format">{step.format}</code>
                  )}
                  {step.pii && (
                    <span className="spec-badge warning">PII を含む</span>
                  )}
                  {step.encrypted && (
                    <span className="spec-badge subtle">暗号化・保護</span>
                  )}
                </div>
                {step.summary && (
                  <p className="jiku-print-df-summary">{step.summary}</p>
                )}
                {step.transforms.length > 0 && (
                  <div className="jiku-print-df-section">
                    <span className="jiku-print-df-label">変換・加工:</span>
                    <ul className="compact-list">
                      {step.transforms.map((t, tIdx) => (
                        <li key={tIdx}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {step.sampleDiffs.length > 0 && (
                  <div className="jiku-print-df-section">
                    <span className="jiku-print-df-label">
                      ペイロード差分:
                    </span>
                    <ul className="df-diff-list">
                      {step.sampleDiffs.map((entry) => (
                        <li
                          key={entry.key}
                          className={`df-diff-row is-${entry.status}`}
                        >
                          <span className="df-diff-mark" aria-hidden="true">
                            {entry.status === "added"
                              ? "+"
                              : entry.status === "removed"
                                ? "−"
                                : entry.status === "modified"
                                  ? "~"
                                  : "·"}
                          </span>
                          <code className="df-diff-key">{entry.key}</code>
                          <code className="df-diff-val">
                            {entry.status === "modified"
                              ? `${entry.before} → ${entry.after}`
                              : (entry.after ?? entry.before ?? "")}
                          </code>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>,
  );
}
