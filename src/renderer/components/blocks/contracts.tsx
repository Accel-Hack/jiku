import { createElement, Fragment, useMemo } from "react";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { unconditionalUniqueKeys } from "@jiku-lang/jiku/catalog-helpers";
import {
  errorDefinitionFieldLabels,
  errorRetryLabels,
  JSON_MEDIA_TYPE,
  tableScopeLabels,
} from "@jiku-lang/jiku/presentation";
import { Button, Disclosure, Input } from "@jiku-lang/jiku/ui";
import { buildDataModelDomainModel } from "../../data-model-layout";
import { renderDataModelToSvgTemplate } from "../../diagram-renderer";
import { useDiagramStyle } from "../../diagram-style-context";
import {
  buildErExplorerIndex,
  computeDeleteCascade,
  computeHopNeighborhood,
  generateSqlDdl,
  generateTypeScriptTypes,
} from "../../er-explorer";
import {
  buildDiagramInspectorPayload,
  serializeJsonForScript,
} from "../../inspector-model";
import { buildJsonSchemaRows, generateApiCurl } from "../../simulators";
import { ReferenceLink, type ResolveLink, SpecRefList } from "../reader-links";
import {
  CopyCodeButton,
  CopyStatusRegion,
  KeyValueTable,
  Undocumented,
} from "./block-primitives";
import { DesignTable } from "./design-table";
import { DiagramBlock } from "./media";

type Model = Extract<BlockOf<"data_model">, { mode: "physical" }>;
function entityRelations(tables: Model["tables"]) {
  const lines = ["erDiagram"];
  tables.forEach((table, i) => {
    lines.push(`T${i}["${table.name}"]`);
    for (const fk of table.foreign_keys ?? []) {
      const target = tables.findIndex((t) => t.name === fk.table);
      const optional = table.columns.some(
        (c) => fk.columns.includes(c.name) && c.nullable,
      );
      const one = unconditionalUniqueKeys(table).some((key) =>
        key.every((k) => fk.columns.includes(k)),
      );
      const identifying = fk.columns.every((k) =>
        table.primary_key.includes(k),
      );
      lines.push(
        `T${target} ${optional ? "|o" : "||"}${identifying ? "--" : ".."}${one ? "o|" : "o{"} T${i} : "${fk.columns.join(", ")}"`,
      );
    }
  });
  return lines.join("\n");
}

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

const identityResolveLink: ResolveLink = (href) => href;

export function DataModelBlock({
  block,
  resolveLink = identityResolveLink,
}: {
  block: Model;
  resolveLink?: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const domainModel = useMemo(() => buildDataModelDomainModel(block), [block]);
  const defaultView = domainModel.effectiveDefaultView;
  const hasFk = block.tables.some((t) => (t.foreign_keys?.length ?? 0) > 0);
  const showZoom = domainModel.isGrouped || block.tables.length >= 10;

  const { fullSvgTemplate, svgTemplatesByDomain } = useMemo(() => {
    const full =
      renderDataModelToSvgTemplate(block, diagramStyle, {
        tableDomainMap: domainModel.tableDomainMap,
        domainTitles: domainModel.domainTitles,
      }) ?? "";
    const byDomain: Record<string, string> = {};
    if (domainModel.isGrouped) {
      byDomain.__all__ = full;
      for (const domain of domainModel.domains) {
        byDomain[domain.id] =
          renderDataModelToSvgTemplate(block, diagramStyle, {
            domainId: domain.id,
            tableDomainMap: domainModel.tableDomainMap,
            domainTitles: domainModel.domainTitles,
          }) ?? full;
      }
    }
    return { fullSvgTemplate: full, svgTemplatesByDomain: byDomain };
  }, [block, diagramStyle, domainModel]);

  const initialDomain = domainModel.isGrouped
    ? (domainModel.domains[0]?.id ?? "__all__")
    : "__all__";

  const erExplorerData = useMemo(() => {
    const erIndex = buildErExplorerIndex(block);
    return {
      isGrouped: domainModel.isGrouped,
      initialDomain,
      domains: domainModel.domains,
      crossDomainEdges: domainModel.crossDomainEdges,
      svgTemplatesByDomain: domainModel.isGrouped
        ? svgTemplatesByDomain
        : undefined,
      tables: block.tables.map((t) => {
        const domId = domainModel.tableDomainMap.get(t.name);
        return {
          name: t.name,
          domain: domId,
          domainTitle: domId ? domainModel.domainTitles.get(domId) : undefined,
          scope: t.scope ?? "local",
          description: t.description,
          columns: t.columns.map((c) => c.name),
        };
      }),
      cascadesByTable: Object.fromEntries(
        block.tables.map((t) => [
          t.name,
          computeDeleteCascade(block, t.name, erIndex),
        ]),
      ),
      neighborsByTable: Object.fromEntries(
        block.tables.map((t) => [
          t.name,
          computeHopNeighborhood(block, t.name, 1, erIndex),
        ]),
      ),
    };
  }, [block, domainModel, initialDomain, svgTemplatesByDomain]);
  const ddlText = useMemo(() => generateSqlDdl(block), [block]);
  const tsText = useMemo(() => generateTypeScriptTypes(block), [block]);
  const inspectorPayload = useMemo(
    () => buildDiagramInspectorPayload(block, resolveLink),
    [block, resolveLink],
  );
  const erSource = useMemo(() => entityRelations(block.tables), [block.tables]);
  const overviewMarkerId = `er-ov-arr-${block.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  const viewTabs = domainModel.isGrouped
    ? ([
        ["overview", "ドメインマップ"],
        ["diagram", "ER図"],
        ["tables", "テーブル一覧"],
        ["ddl", "SQL DDL"],
        ["types", "TypeScript 型"],
      ] as const)
    : ([
        ["diagram", "ER図"],
        ["tables", "テーブル一覧"],
        ["ddl", "SQL DDL"],
        ["types", "TypeScript 型"],
      ] as const);

  return createElement(
    "jiku-data-model",
    {
      className: "data-model-explorer",
      "data-default-view": defaultView,
      "data-grouped": domainModel.isGrouped ? "true" : undefined,
    },
    <>
      <script
        type="application/json"
        data-er-explorer=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(erExplorerData),
        }}
      />
      <div className="interactive-toolbar er-toolbar" data-er-toolbar="" hidden>
        <fieldset className="filter-group">
          <legend className="visually-hidden">表示形式</legend>
          <div className="filter-pills">
            {viewTabs.map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-er-view-btn={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
        <div className="er-diagram-tools" data-er-diagram-tools="">
          <Input
            type="search"
            className="er-search-input"
            placeholder="テーブル・カラム検索…"
            aria-label="テーブル・カラム名で絞り込み"
            data-er-search=""
          />
          {domainModel.hasSharedTables && (
            <label className="filter-toggle">
              <Input type="checkbox" data-er-hide-shared="" />
              <span>共通マスタを隠す</span>
            </label>
          )}
          {hasFk && (
            <label className="filter-toggle">
              <Input type="checkbox" data-er-hop-filter="" />
              <span>1ホップ近傍のみ</span>
            </label>
          )}
          {hasFk && (
            <Button
              type="button"
              className="filter-pill er-cascade-btn"
              data-er-cascade-mode=""
              aria-pressed="false"
            >
              DELETE 連鎖シミュレーター
            </Button>
          )}
          {showZoom && (
            <div className="diagram-zoom-controls" data-er-zoom-controls="">
              <Button
                type="button"
                className="filter-pill"
                data-er-zoom="out"
                aria-label="縮小"
              >
                −
              </Button>
              <span className="diagram-zoom-readout" data-er-zoom-label="">
                100%
              </span>
              <Button
                type="button"
                className="filter-pill"
                data-er-zoom="in"
                aria-label="拡大"
              >
                ＋
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-er-zoom="reset"
              >
                原寸
              </Button>
            </div>
          )}
        </div>
      </div>
      {domainModel.isGrouped && (
        <section
          className="er-search-results"
          data-er-search-results=""
          aria-label="テーブル検索結果"
          hidden
        />
      )}
      {domainModel.isGrouped && (
        <div
          className="domain-pill-bar"
          data-er-domain-bar=""
          hidden={defaultView !== "diagram" && defaultView !== "tables"}
        >
          <Button
            type="button"
            className="filter-pill"
            data-er-domain-pill="__all__"
            aria-pressed="false"
          >
            全ドメイン ({block.tables.length})
          </Button>
          {domainModel.domains.map((domain) => (
            <Button
              key={domain.id}
              type="button"
              className={`filter-pill area-tone-${domain.colorIndex}`}
              data-er-domain-pill={domain.id}
              aria-pressed={initialDomain === domain.id ? "true" : "false"}
            >
              <span className="domain-pill-dot" aria-hidden="true" />
              {domain.title} ({domain.tableCount})
            </Button>
          ))}
        </div>
      )}
      <CopyStatusRegion />
      {domainModel.isGrouped && domainModel.overviewLayout && (
        <div
          className="cluster-overview-panel"
          data-er-panel="overview"
          hidden={defaultView !== "overview"}
        >
          <p className="cluster-overview-hint">
            全 {block.tables.length} テーブルを {domainModel.domains.length}{" "}
            ドメインに集約表示しています。ドメインカードをクリックすると対象ドメインの
            ER 図（他ドメインへの外部キーポータル付き）を開きます。
          </p>
          <div className="cluster-overview-scroll">
            <div
              className="cluster-overview-stage"
              style={{
                width: `${domainModel.overviewLayout.width}px`,
                height: `${domainModel.overviewLayout.height}px`,
              }}
            >
              <svg
                className="cluster-overview-svg"
                width={domainModel.overviewLayout.width}
                height={domainModel.overviewLayout.height}
                viewBox={`0 0 ${domainModel.overviewLayout.width} ${domainModel.overviewLayout.height}`}
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id={overviewMarkerId}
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
                </defs>
                {domainModel.overviewLayout.edges.map((edge) => (
                  <path
                    key={edge.key}
                    className="cluster-overview-edge"
                    data-er-ov-edge={edge.key}
                    data-from-domain={edge.fromDomain}
                    data-to-domain={edge.toDomain}
                    d={buildOverviewPolylinePath(edge.points)}
                    markerEnd={`url(#${overviewMarkerId})`}
                  />
                ))}
              </svg>
              {domainModel.domains.map((domain) => {
                const pos = domainModel.overviewLayout?.nodes[domain.id];
                if (!pos) return null;
                return (
                  <Button
                    key={domain.id}
                    type="button"
                    className={`cluster-overview-card area-tone-${domain.colorIndex}`}
                    data-er-ov-card={domain.id}
                    style={{
                      left: `${pos.x}px`,
                      top: `${pos.y}px`,
                      width: `${pos.width}px`,
                      height: `${pos.height}px`,
                    }}
                  >
                    <span className="cluster-overview-card-head">
                      <strong>{domain.title}</strong>
                      <span className="spec-badge subtle">
                        {domain.tableCount} tbl
                      </span>
                    </span>
                    {domain.description && (
                      <span className="cluster-overview-card-desc">
                        {domain.description}
                      </span>
                    )}
                    <span className="cluster-overview-card-meta">
                      {domain.sharedCount > 0 && (
                        <span className="spec-badge subtle">
                          共通 {domain.sharedCount}
                        </span>
                      )}
                      <span>
                        FK: 内 {domain.internalFkCount} / 外{" "}
                        {domain.outgoingFkCount} / 被 {domain.incomingFkCount}
                      </span>
                    </span>
                    <span className="cluster-overview-card-samples">
                      {domain.tableNames.slice(0, 3).join(", ")}
                      {domain.tableNames.length > 3
                        ? ` …他 ${domain.tableNames.length - 3}`
                        : ""}
                    </span>
                  </Button>
                );
              })}
              {domainModel.overviewLayout.edges.map((edge) => (
                <Button
                  key={edge.key}
                  type="button"
                  className="cluster-overview-badge"
                  data-er-ov-badge={edge.key}
                  style={{
                    left: `${edge.labelX}px`,
                    top: `${edge.labelY}px`,
                  }}
                  title={`${domainModel.domainTitles.get(edge.fromDomain) ?? edge.fromDomain} → ${domainModel.domainTitles.get(edge.toDomain) ?? edge.toDomain}: ${edge.count} 件の外部キー`}
                >
                  {edge.count} FK
                </Button>
              ))}
            </div>
          </div>
          <div
            className="cluster-edge-detail"
            data-er-edge-detail=""
            role="status"
            aria-live="polite"
            hidden
          />
        </div>
      )}
      <div
        data-er-panel="diagram"
        hidden={defaultView !== "diagram" && domainModel.isGrouped}
      >
        <div className="diagram-zoom-frame" data-er-zoom-frame="">
          <DiagramBlock
            svgTemplate={
              domainModel.isGrouped
                ? (svgTemplatesByDomain[initialDomain] ?? fullSvgTemplate)
                : fullSvgTemplate
            }
            inspector={inspectorPayload}
            block={{
              id: block.id,
              title: block.title,
              type: "diagram",
              source: erSource,
              description: domainModel.isGrouped
                ? `テーブル間の参照関係（全 ${block.tables.length} テーブル・${domainModel.domains.length} ドメイン）`
                : "テーブル間の参照関係",
            }}
          />
        </div>
        <div
          className="er-cascade-panel"
          data-er-cascade-panel=""
          role="status"
          aria-live="polite"
          hidden
        />
      </div>
      <div data-er-panel="tables">
        {block.tables.map((t) => {
          const domId = domainModel.tableDomainMap.get(t.name);
          const domTitle = domId
            ? domainModel.domainTitles.get(domId)
            : undefined;
          const extra = (["default", "check", "enum"] as const).filter((key) =>
            t.columns.some((c) => c[key] !== undefined),
          );
          return (
            <div
              key={t.name}
              className="contract-table"
              data-er-table-card={t.name}
              data-er-domain={domId}
              data-er-scope={t.scope ?? "local"}
            >
              <h3 id={block.id + "." + t.name}>
                {t.name}
                {domTitle && (
                  <>
                    {" "}
                    <span className="spec-badge subtle">{domTitle}</span>
                  </>
                )}
                {t.scope === "shared" && (
                  <>
                    {" "}
                    <span className="spec-badge subtle">
                      {tableScopeLabels[t.scope]}
                    </span>
                  </>
                )}
              </h3>
              {t.description && <p>{t.description}</p>}
              <DesignTable
                title={t.name}
                columns={[
                  "カラム",
                  "型",
                  "NULL",
                  "説明",
                  ...extra.map((key) =>
                    key === "default"
                      ? "既定値"
                      : key === "check"
                        ? "CHECK"
                        : "列挙値",
                  ),
                ]}
                rowIds={t.columns.map(
                  (c) => block.id + "." + t.name + "." + c.name,
                )}
                rows={t.columns.map((c) => [
                  c.name,
                  c.type,
                  c.nullable ? "可" : "不可",
                  c.description ?? <Undocumented />,
                  ...extra.map((key) =>
                    key === "enum"
                      ? c.enum
                        ? c.enum.map((value, idx) => (
                            <Fragment key={value}>
                              {idx > 0 && " / "}
                              <code>{value}</code>
                            </Fragment>
                          ))
                        : undefined
                      : c[key],
                  ),
                ])}
              />
              <p>
                <strong>主キー</strong>　<code>{t.primary_key.join(", ")}</code>
              </p>
              {t.foreign_keys?.map((f) => (
                <p key={JSON.stringify(f)}>
                  <strong>外部キー</strong>　
                  <code>
                    {f.columns.join(", ")} → {f.table}({f.references.join(", ")}
                    ){f.on_update && " · ON UPDATE " + f.on_update}
                    {f.on_delete && " · ON DELETE " + f.on_delete}
                  </code>
                </p>
              ))}
              {t.indexes?.map((ix) => (
                <p key={ix.name}>
                  <strong>{ix.unique ? "一意索引" : "索引"}</strong>　
                  <code>
                    {ix.name} (
                    {ix.columns ? ix.columns.join(", ") : ix.expression})
                    {ix.where ? ` WHERE ${ix.where}` : ""}
                  </code>
                  {ix.description && <>　{ix.description}</>}
                </p>
              ))}
            </div>
          );
        })}
      </div>
      <div className="code-box er-code-panel" data-er-panel="ddl" hidden>
        <div className="code-tab-header">
          <h3>SQL DDL（自動生成）</h3>
          <span className="spec-badge subtle">SQL</span>
          <CopyCodeButton ariaLabel="SQL DDL をコピー" />
        </div>
        <pre className="code-tab-pre">
          <code>{ddlText}</code>
        </pre>
      </div>
      <div className="code-box er-code-panel" data-er-panel="types" hidden>
        <div className="code-tab-header">
          <h3>TypeScript 型定義（自動生成）</h3>
          <span className="spec-badge subtle">TypeScript</span>
          <CopyCodeButton ariaLabel="TypeScript 型定義をコピー" />
        </div>
        <pre className="code-tab-pre">
          <code>{tsText}</code>
        </pre>
      </div>
    </>,
  );
}

type Operation = BlockOf<"api_operation">;
type Media = NonNullable<Operation["request_body"]>["content"][string];
export function JsonPayload({
  media,
  mediaType = JSON_MEDIA_TYPE,
}: {
  media: Media;
  mediaType?: string;
}) {
  const schemaRows = buildJsonSchemaRows(media.schema);
  return (
    <div className="disclosures">
      {schemaRows.length > 0 && (
        <div className="scroll api-schema-tree-wrap">
          <table className="api-schema-tree" aria-label="スキーマ項目一覧">
            <thead>
              <tr>
                <th scope="col">項目</th>
                <th scope="col">型</th>
                <th scope="col">必須</th>
                <th scope="col">説明・制約</th>
              </tr>
            </thead>
            <tbody>
              {schemaRows.map((row) => {
                const detailParts = [
                  row.description,
                  ...row.constraints,
                  row.example ? `例: ${row.example}` : undefined,
                ].filter(Boolean);
                return (
                  <tr key={row.path}>
                    <th scope="row" className="row-key">
                      <span
                        className="schema-tree-name"
                        style={{
                          paddingInlineStart: `${Math.min(row.depth, 4) * 14}px`,
                        }}
                      >
                        {row.depth > 0 && (
                          <span
                            className="schema-tree-branch"
                            aria-hidden="true"
                          >
                            └
                          </span>
                        )}
                        <code>{row.name}</code>
                      </span>
                    </th>
                    <td>
                      <code>{row.type}</code>
                    </td>
                    <td>
                      {row.required ? (
                        <span className="spec-badge">必須</span>
                      ) : (
                        "任意"
                      )}
                    </td>
                    <td>
                      {detailParts.length > 0 ? detailParts.join(" / ") : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Disclosure summary="JSON Schema">
        <pre>{JSON.stringify(media.schema, null, 2)}</pre>
      </Disclosure>
      {media.example !== undefined && (
        <>
          <h4>{mediaType === JSON_MEDIA_TYPE ? "JSON" : mediaType} の例</h4>
          <pre>
            {mediaType !== JSON_MEDIA_TYPE && typeof media.example === "string"
              ? media.example
              : JSON.stringify(media.example, null, 2)}
          </pre>
        </>
      )}
    </div>
  );
}
function Payload({ content }: { content: Record<string, Media> }) {
  return Object.entries(content).map(([type, media]) => (
    <div key={type}>
      <code>{type}</code>
      <JsonPayload media={media} mediaType={type} />
    </div>
  ));
}

function apiStatusTone(status: string): string {
  if (status.startsWith("2")) return "status-2xx";
  if (status.startsWith("3")) return "status-3xx";
  if (status.startsWith("4")) return "status-4xx";
  if (status.startsWith("5")) return "status-5xx";
  return "status-other";
}

export function ApiOperationBlock({
  block,
  resolveLink,
}: {
  block: Operation;
  resolveLink: ResolveLink;
}) {
  const responseEntries = Object.entries(block.responses);
  const curlSnippet = generateApiCurl(block);
  return createElement(
    "jiku-api-operation",
    {
      className: "api-contract",
      "data-api-auth": block.authentication ?? "",
    },
    <>
      <p className="contract-path">
        <strong>{block.method}</strong> <code>{block.path}</code>
      </p>
      {block.description && <p>{block.description}</p>}
      <p>
        <strong>認証・権限</strong>　{block.authentication ?? <Undocumented />}
      </p>
      <CopyStatusRegion />
      <div className="api-curl-wrap">
        <Disclosure summary="cURL リクエスト例">
          <div className="code-box api-curl-box">
            <pre className="code-tab-pre">
              <code>{curlSnippet}</code>
            </pre>
            <CopyCodeButton ariaLabel="cURL コマンドをコピー" />
          </div>
        </Disclosure>
      </div>
      {block.common_response_refs?.length ? (
        <div className="contract-common-responses">
          <p>
            <strong>共通応答</strong>
          </p>
          <SpecRefList
            refs={block.common_response_refs}
            resolveLink={resolveLink}
          />
        </div>
      ) : null}
      {block.parameters && (
        <DesignTable
          title="引数"
          columns={["名前", "位置", "型", "必須", "説明", "例"]}
          rows={block.parameters.map((p) => [
            p.name,
            p.in,
            p.type,
            p.required ? "必須" : "任意",
            p.description,
            p.example,
          ])}
        />
      )}
      {block.request_body && (
        <>
          <h3>リクエスト本文{block.request_body.required ? "（必須）" : ""}</h3>
          {block.request_body.description && (
            <p>{block.request_body.description}</p>
          )}
          <Payload content={block.request_body.content} />
        </>
      )}
      <h3>応答</h3>
      {responseEntries.length > 1 && (
        <div
          className="interactive-toolbar api-resp-toolbar"
          data-api-resp-toolbar=""
          hidden
        >
          <fieldset className="filter-group">
            <legend className="visually-hidden">
              応答ステータスで絞り込み
            </legend>
            <div className="filter-pills">
              <Button
                type="button"
                className="filter-pill"
                data-api-status-btn=""
                aria-pressed="true"
              >
                すべて（{responseEntries.length}）
              </Button>
              {responseEntries.map(([status]) => (
                <Button
                  key={status}
                  type="button"
                  className={`filter-pill api-status-pill ${apiStatusTone(status)}`}
                  data-api-status-btn={status}
                  aria-pressed="false"
                >
                  {status}
                </Button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {responseEntries.map(([status, r]) => (
        <div
          key={status}
          className="contract-response"
          data-api-status={status}
        >
          <h4>
            <code className={apiStatusTone(status)}>{status}</code>
            <span>{r.description}</span>
          </h4>
          {r.error_ref && (
            <ReferenceLink
              icon="file"
              href={r.error_ref}
              resolveLink={resolveLink}
              label="エラーの定義・対処手順"
              compactLabel
            />
          )}
          {r.headers && (
            <DesignTable
              title="応答ヘッダー"
              columns={["ヘッダー", "型", "説明", "例"]}
              rows={r.headers.map((h) => [
                h.name,
                h.type,
                h.description,
                h.example,
              ])}
            />
          )}
          {r.content && <Payload content={r.content} />}
        </div>
      ))}
    </>,
  );
}
export function ErrorDefinitionBlock({
  block,
}: {
  block: BlockOf<"error_definition">;
}) {
  return (
    <>
      <p className="contract-path">
        <code>{block.id}</code>
      </p>
      <KeyValueTable
        title={block.title}
        valueHeader="定義"
        rows={[
          { label: errorDefinitionFieldLabels.cause, value: block.cause },
          {
            label: errorDefinitionFieldLabels.audience,
            value: block.audience ?? <Undocumented />,
          },
          { label: errorDefinitionFieldLabels.message, value: block.message },
          {
            label: errorDefinitionFieldLabels.retry,
            value: errorRetryLabels[block.retry],
          },
          {
            label: errorDefinitionFieldLabels.recovery,
            value: block.recovery ?? <Undocumented />,
          },
        ]}
      />
    </>
  );
}
