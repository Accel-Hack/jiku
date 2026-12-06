// biome-ignore-all lint/suspicious/noArrayIndexKey: Findings and paths are read-only and may revisit a target.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { Button, Input, Link } from "@jiku-lang/jiku/ui";
import { createElement } from "react";
import { buildReportCsvPreview } from "../../block-enhancements";
import {
  buildMappingFlowSvg,
  buildRequirementsRibbonSvg,
  sliceRecordSample,
} from "../../design-explorers";
import { buildCrudPairInspectorItem } from "../../er-explorer";
import { serializeJsonForScript } from "../../inspector-model";
import {
  renderSpecTargetLink,
  type ResolveLink,
  SpecRefList,
} from "../reader-links";
import { CopyStatusRegion, Undocumented } from "./block-primitives";
import { DesignTable } from "./design-table";

type DesignRecordInput =
  | BlockOf<"requirements">
  | BlockOf<"impact_analysis">
  | BlockOf<"crud_matrix">
  | BlockOf<"record_layout">
  | Extract<BlockOf<"data_flow">, { mode: "mapping" }>
  | BlockOf<"report_layout">;

const impactStatusLabels = {
  affected: "影響あり",
  unaffected: "影響なし",
  unverified: "未調査",
} as const;

const reportBandKindLabels = {
  header: "見出し",
  detail: "明細",
  summary: "集計",
  footer: "フッター",
} as const;

function RequirementsBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"requirements">;
  resolveLink: ResolveLink;
}) {
  const hasRationale = block.items.some((r) => r.rationale !== undefined);
  const defaultView = block.display?.view ?? "ribbon";
  const unallocatedCount = block.items.filter(
    (r) => !r.test_refs?.length,
  ).length;
  const ribbonSvg = buildRequirementsRibbonSvg(block);

  return createElement(
    "adetx-requirements",
    {
      className: "requirements-explorer",
      "data-default-view": defaultView,
    },
    <>
      <div
        className="interactive-toolbar req-toolbar"
        data-req-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">要件追跡の表示形式</legend>
          <div className="filter-pills">
            {(
              [
                ["ribbon", "トレースリボン図"],
                ["table", "一覧表"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-req-view-btn={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
        {unallocatedCount > 0 && (
          <label className="filter-toggle">
            <Input type="checkbox" data-req-unallocated-only="" />
            <span>未検証のみ表示（{unallocatedCount}件）</span>
          </label>
        )}
      </div>
      <div
        className="trace-ribbon-wrap"
        data-req-panel="ribbon"
        hidden={defaultView !== "ribbon"}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: buildRequirementsRibbonSvg escapes all XML text.
        dangerouslySetInnerHTML={{ __html: ribbonSvg }}
      />
      <div data-req-panel="table" hidden={defaultView === "ribbon"}>
        <DesignTable
          title={block.title}
          columns={[
            "要件 ID",
            "目的",
            ...(hasRationale ? ["理由・背景"] : []),
            "要求元",
            "対象範囲",
            "優先度",
            "設計先",
            "検証先",
          ]}
          rowIds={block.items.map((r) => `${block.id}.${r.id}`)}
          rowDataAttrs={block.items.map((r) => ({
            "data-req-row": r.id,
            "data-unallocated": !r.test_refs?.length ? "true" : "false",
          }))}
          rows={block.items.map((r) => [
            r.id,
            r.goal,
            ...(hasRationale ? [r.rationale] : []),
            r.source ?? <Undocumented />,
            r.scope ?? <Undocumented />,
            r.priority ?? <Undocumented />,
            <SpecRefList
              key="design"
              refs={r.design_refs}
              resolveLink={resolveLink}
            />,
            r.test_refs?.length ? (
              <SpecRefList
                key="test"
                refs={r.test_refs}
                resolveLink={resolveLink}
              />
            ) : (
              "未割当"
            ),
          ])}
        />
      </div>
    </>,
  );
}

function ImpactAnalysisBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"impact_analysis">;
  resolveLink: ResolveLink;
}) {
  return (
    <>
      <p className="impact-origin">
        <strong>変更起点</strong>
        {renderSpecTargetLink(resolveLink, block.origin)}
      </p>
      <ul className="impact-findings" aria-label={block.title}>
        {block.findings.map((f, i) => (
          <li key={i}>
            <div className="impact-heading">
              <span className={`impact-status ${f.status}`}>
                {impactStatusLabels[f.status]}
              </span>
              <strong>{renderSpecTargetLink(resolveLink, f.target)}</strong>
            </div>
            <dl>
              <dt>関係・経路</dt>
              <dd>
                {f.relation}（{f.via?.length ? "間接" : "直接"}）
                {f.via?.length ? (
                  <ol aria-label="経由する仕様">
                    {f.via.map((via, j) => (
                      <li key={j}>{renderSpecTargetLink(resolveLink, via)}</li>
                    ))}
                  </ol>
                ) : null}
              </dd>
              <dt>根拠</dt>
              <dd>{f.reason}</dd>
              {f.action && (
                <>
                  <dt>対応</dt>
                  <dd>{f.action}</dd>
                </>
              )}
              {f.test_ref && (
                <>
                  <dt>再試験先</dt>
                  <dd>{renderSpecTargetLink(resolveLink, f.test_ref)}</dd>
                </>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function CrudMatrixBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"crud_matrix">;
  resolveLink: ResolveLink;
}) {
  const pairItems: Record<string, unknown> = {};
  for (const fn of block.functions) {
    for (const acc of fn.access) {
      const item = buildCrudPairInspectorItem(
        block,
        fn.id,
        acc.resource,
        resolveLink,
      );
      if (item) pairItems[`${fn.id}:${acc.resource}`] = item;
    }
  }
  return createElement(
    "adetx-crud-matrix",
    { className: "crud-matrix-explorer" },
    <>
      <script
        type="application/json"
        data-crud-data=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript({ pairs: pairItems }),
        }}
      />
      <div
        className="interactive-toolbar crud-toolbar"
        data-crud-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">資源で機能を絞り込み</legend>
          <div className="filter-pills">
            <Button
              type="button"
              className="filter-pill"
              data-crud-res-filter=""
              aria-pressed="true"
            >
              すべての資源
            </Button>
            {block.resources.map((r) => (
              <Button
                key={r.id}
                type="button"
                className="filter-pill"
                data-crud-res-filter={r.id}
                aria-pressed="false"
              >
                {r.title}
              </Button>
            ))}
          </div>
        </fieldset>
        <span
          className="progress-status"
          data-crud-status=""
          role="status"
          aria-live="polite"
        >
          表示中 {block.functions.length} / {block.functions.length} 機能
        </span>
      </div>
      <p>C 作成　R 参照　U 更新　D 削除</p>
      <DesignTable
        title={block.title}
        matrix
        columns={["機能", ...block.resources.map((r) => r.title)]}
        rowDataAttrs={block.functions.map((f) => ({
          "data-crud-fn-row": f.id,
          "data-crud-resources": f.access.map((a) => a.resource).join(","),
        }))}
        rows={block.functions.map((f) => {
          const access = new Map(
            f.access.map((a) => [a.resource, a.operations.join(" · ")]),
          );
          return [
            renderSpecTargetLink(resolveLink, f.ref, f.title),
            ...block.resources.map((r) => {
              const ops = access.get(r.id);
              if (!ops) return "—";
              return (
                <span
                  className="crud-cell-wrap"
                  data-crud-pair={`${f.id}:${r.id}`}
                >
                  {renderSpecTargetLink(resolveLink, r.ref, ops)}
                  <Button
                    type="button"
                    className="crud-pair-btn"
                    data-crud-inspect={`${f.id}:${r.id}`}
                    aria-label={`${f.title} × ${r.title} の詳細をドロワー表示`}
                    hidden
                  >
                    詳細
                  </Button>
                </span>
              );
            }),
          ];
        })}
      />
    </>,
  );
}

function RecordLayoutBlock({ block }: { block: BlockOf<"record_layout"> }) {
  const segments = sliceRecordSample(block);
  const unitLabel =
    block.format === "fixed" ? (block.unit === "bytes" ? "B" : "文字") : "列";
  return createElement(
    "adetx-record-layout",
    { className: "record-layout-explorer" },
    <>
      <p>
        {block.format === "fixed" ? "固定長" : "区切り形式"} · {block.encoding}
        {block.format === "fixed" &&
          ` · ${block.unit === "bytes" ? "バイト単位" : "文字単位"}`}
      </p>
      {block.format === "delimited" && (
        <p>
          区切り文字 <code>{JSON.stringify(block.delimiter)}</code>　引用符{" "}
          <code>{JSON.stringify(block.quote) ?? "なし"}</code>
        </p>
      )}
      {block.null_value !== undefined && (
        <p>
          NULL 表現 <code>{JSON.stringify(block.null_value)}</code>
        </p>
      )}
      {segments.length > 0 && (
        <div className="record-ruler-box" data-record-ruler="">
          <div className="record-ruler-head">
            <span>サンプル対照ルーラー（ホバーで行ハイライト）</span>
            <span
              className="record-ruler-readout"
              data-record-readout=""
              role="status"
              aria-live="polite"
            >
              各フィールドにカーソルを合わせると位置と型を表示
            </span>
          </div>
          <div className="record-ruler-track">
            {segments.map((seg, idx) => (
              <span
                key={idx}
                className={
                  seg.kind === "field"
                    ? `record-slice record-slice-c${seg.colorIndex}`
                    : "record-slice record-slice-gap"
                }
                data-record-field={seg.fieldName}
                data-record-meta={
                  seg.fieldName
                    ? block.format === "fixed"
                      ? `${seg.fieldName}（${seg.fieldType}） [${seg.start}..${seg.end} ${unitLabel} / 長さ ${seg.length}]`
                      : `${seg.fieldName}（${seg.fieldType}） [第${seg.start}列]`
                    : `隙間 [${seg.start}..${seg.end}]`
                }
              >
                <small className="record-slice-pos">
                  {block.format === "fixed"
                    ? `${seg.start}-${seg.end}`
                    : `#${seg.start}`}
                </small>
                <code className="record-slice-val">{seg.text || "∅"}</code>
                {seg.fieldName && (
                  <small className="record-slice-name">{seg.fieldName}</small>
                )}
              </span>
            ))}
          </div>
        </div>
      )}
      <DesignTable
        title={block.title}
        columns={[
          "項目",
          "型",
          ...(block.format === "fixed"
            ? ["開始位置（1始まり）", "長さ", "終了位置"]
            : []),
          "説明",
        ]}
        rowDataAttrs={block.fields.map((f) => ({
          "data-record-field": f.name,
        }))}
        rows={
          block.format === "fixed"
            ? block.fields.map((f) => [
                f.name,
                f.type,
                f.start,
                f.length,
                f.start + f.length - 1,
                f.description,
              ])
            : block.fields.map((f) => [f.name, f.type, f.description])
        }
      />
      {block.sample && (
        <pre>
          <code>{block.sample}</code>
        </pre>
      )}
    </>,
  );
}

function DataMappingBlock({
  block,
  resolveLink,
}: {
  block: Extract<BlockOf<"data_flow">, { mode: "mapping" }>;
  resolveLink: ResolveLink;
}) {
  const defaultView = block.display?.view ?? "flow";
  const flowSvg = buildMappingFlowSvg(block);
  return createElement(
    "adetx-data-mapping",
    {
      className: "data-mapping-explorer",
      "data-default-view": defaultView,
    },
    <>
      <div
        className="interactive-toolbar mapping-toolbar"
        data-mapping-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">変換対応の表示形式</legend>
          <div className="filter-pills">
            {(
              [
                ["flow", "変換フロー図"],
                ["table", "一覧表"],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-mapping-view-btn={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
      </div>
      <div
        className="mapping-flow-wrap"
        data-mapping-panel="flow"
        hidden={defaultView !== "flow"}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: buildMappingFlowSvg escapes all XML text.
        dangerouslySetInnerHTML={{ __html: flowSvg }}
      />
      <div data-mapping-panel="table" hidden={defaultView === "flow"}>
        <DesignTable
          title={block.title}
          columns={[
            "変換元",
            "変換先",
            "変換規則",
            "欠損時",
            "照合条件",
            "変換前",
            "変換後",
          ]}
          rowDataAttrs={block.mappings.map((_, idx) => ({
            "data-mapping-row": String(idx),
          }))}
          rows={block.mappings.map((m) => [
            <>
              {m.sources.join(" + ")}
              <SpecRefList refs={m.source_refs} resolveLink={resolveLink} />
            </>,
            renderSpecTargetLink(resolveLink, m.target_ref, m.target),
            m.transform,
            m.on_missing ?? <Undocumented />,
            m.verify ?? <Undocumented />,
            m.before,
            m.after,
          ])}
        />
      </div>
    </>,
  );
}

function ReportLayoutBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"report_layout">;
  resolveLink: ResolveLink;
}) {
  const fields = block.sections.flatMap((s) => s.fields);
  const numbers = new Map(fields.map((f, i) => [f.id, i + 1]));
  const csvPreview = buildReportCsvPreview(block);
  return createElement(
    "adetx-report-layout",
    { className: "report-layout-explorer" },
    <>
      <div
        className="interactive-toolbar report-toolbar"
        data-report-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">帳票の表示形式</legend>
          <div className="filter-pills">
            <Button
              type="button"
              className="filter-pill"
              data-report-view-btn="sheet"
              aria-pressed="true"
            >
              帳票プレビュー
            </Button>
            <Button
              type="button"
              className="filter-pill"
              data-report-view-btn="csv"
              aria-pressed="false"
            >
              CSV 出力イメージ
            </Button>
          </div>
        </fieldset>
        <label className="filter-toggle" data-report-source-wrap="">
          <Input type="checkbox" data-report-show-source="" />
          <span>データ元パスを表示</span>
        </label>
      </div>
      <CopyStatusRegion />
      <div className="report-sheet" data-report-panel="sheet">
        {block.sections.map((s) => (
          <div className="report-band" key={s.fields[0]?.id}>
            <strong>
              {s.title} · {reportBandKindLabels[s.kind]}
            </strong>
            <div>
              {s.fields.map((f) => (
                <Link
                  key={f.id}
                  data-annot-num={String(numbers.get(f.id) ?? "")}
                  data-field-id={f.id}
                  data-report-example={f.example ?? ""}
                  data-report-source={f.source}
                  href={resolveLink(`#${block.id}.${f.id}`)}
                >
                  <small>
                    {numbers.get(f.id)}　{f.title}
                  </small>
                  <span data-report-cell-val="">
                    {f.example ?? <Undocumented />}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="report-csv-panel" data-report-panel="csv" hidden>
        <div className="report-csv-head">
          <span>RFC-4180 CSV 出力イメージ（見出し＋サンプル行）</span>
          <Button
            type="button"
            className="toolbar-button"
            data-report-csv-copy=""
          >
            CSV をコピー
          </Button>
        </div>
        <pre className="report-csv-code">
          <code data-report-csv-code="">{csvPreview.csvText}</code>
        </pre>
      </div>
      {block.page_break && <p>改ページ条件　{block.page_break}</p>}
      <DesignTable
        title="出力項目"
        columns={["番号・項目", "データ元", "書式", "集計"]}
        rowIds={fields.map((f) => `${block.id}.${f.id}`)}
        rowDataAttrs={fields.map((f) => ({
          "data-annot-num": String(numbers.get(f.id) ?? ""),
          "data-field-id": f.id,
        }))}
        rows={fields.map((f) => [
          `${numbers.get(f.id)}　${f.title}`,
          renderSpecTargetLink(resolveLink, f.ref, f.source),
          f.format,
          f.aggregate,
        ])}
      />
    </>,
  );
}

export function DesignRecordBlock({
  block,
  resolveLink,
}: {
  block: DesignRecordInput;
  resolveLink: ResolveLink;
}) {
  switch (block.type) {
    case "requirements":
      return <RequirementsBlock block={block} resolveLink={resolveLink} />;
    case "impact_analysis":
      return <ImpactAnalysisBlock block={block} resolveLink={resolveLink} />;
    case "crud_matrix":
      return <CrudMatrixBlock block={block} resolveLink={resolveLink} />;
    case "record_layout":
      return <RecordLayoutBlock block={block} />;
    case "data_flow":
      return <DataMappingBlock block={block} resolveLink={resolveLink} />;
    case "report_layout":
      return <ReportLayoutBlock block={block} resolveLink={resolveLink} />;
  }
}
