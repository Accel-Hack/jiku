// biome-ignore-all lint/suspicious/noArrayIndexKey: Layout items preserve authored order and allow repeated field references.
import type { BlockOf, ScreenLayoutRegionKind } from "@jiku-lang/jiku/document";
import {
  orderScreenLayoutRegions,
  parseScreenLayoutAreas,
} from "@jiku-lang/jiku/catalog-helpers";
import {
  extractHtmlFieldIds,
  type FieldNumberingPlan,
} from "@jiku-lang/jiku/field-numbering";
import { screenLayoutRegionKindLabels } from "@jiku-lang/jiku/presentation";
import { Button, Link } from "@jiku-lang/jiku/ui";
import { type CSSProperties, createElement } from "react";
import { useDiagramStyle } from "../../diagram-style-context";
import type { ResolveLink } from "../reader-links";
import { buildHtmlMockSrcDoc } from "./media";

type FieldDef = BlockOf<"field_definitions">["fields"][number];
type ScreenLayoutRegion = BlockOf<"screen_layout">["regions"][number];
type ScreenLayoutCustomRegion = Extract<ScreenLayoutRegion, { kind: "custom" }>;
type ScreenLayoutStandardRegion = Exclude<ScreenLayoutRegion, { kind: "custom" }>;
type ScreenLayoutItem = ScreenLayoutStandardRegion["items"][number];

type WireframeControlKind =
  | "button"
  | "badge"
  | "checkbox"
  | "select"
  | "textarea"
  | "date"
  | "number"
  | "readonly"
  | "input";

const HORIZONTAL_REGION_KINDS = new Set<ScreenLayoutRegionKind>([
  "header",
  "toolbar",
  "actions",
  "footer",
]);

function inferWireframeControl(
  field: FieldDef,
  regionKind: ScreenLayoutRegionKind,
): WireframeControlKind {
  const typeText = field.type.toLowerCase();
  const constraintText = (field.constraint ?? "").toLowerCase();

  if (
    regionKind === "actions" ||
    /\b(button|btn|action|submit|link)\b/.test(typeText) ||
    /ボタン|アクション|送信/.test(field.type)
  ) {
    return "button";
  }
  if (
    /\b(status|badge|tag|chip|pill)\b/.test(typeText) ||
    /状態|ステータス|バッジ|タグ/.test(field.type)
  ) {
    return "badge";
  }
  if (
    /\b(bool|boolean|checkbox|toggle|switch)\b/.test(typeText) ||
    /チェック|真偽|トグル|スイッチ/.test(field.type)
  ) {
    return "checkbox";
  }
  if (
    /\b(select|enum|dropdown|pulldown|radio|choice)\b/.test(typeText) ||
    /選択|区分|プルダウン|ラジオ/.test(field.type)
  ) {
    return "select";
  }
  if (
    /\b(textarea|text_area|multiline|markdown|richtext)\b/.test(typeText) ||
    /複数行|長文|本文/.test(field.type)
  ) {
    return "textarea";
  }
  if (
    /\b(date|datetime|time|timestamp)\b/.test(typeText) ||
    /日付|日時|時刻|年月/.test(field.type)
  ) {
    return "date";
  }
  if (
    /\b(readonly|read_only|label|display|heading|title)\b/.test(typeText) ||
    /読み取り専用|表示専用|参照専用|readonly/.test(constraintText) ||
    regionKind === "header" ||
    regionKind === "summary" ||
    regionKind === "footer"
  ) {
    if (
      /\b(int|integer|number|decimal|float|money|currency|amount|count)\b/.test(
        typeText,
      ) ||
      /円|金額|整数|数値|件数|%/.test(field.type)
    ) {
      return "number";
    }
    return "readonly";
  }
  if (
    /\b(int|integer|number|decimal|float|money|currency|amount|count)\b/.test(
      typeText,
    ) ||
    /円|金額|整数|数値|件数/.test(field.type)
  ) {
    return "number";
  }
  if (field.action && !field.example && !field.editable_when) {
    return "button";
  }
  return "input";
}

function ControlGlyph({ kind }: { kind: "select" | "date" | "checkbox" }) {
  if (kind === "checkbox") {
    return (
      <svg
        className="screen-layout-glyph"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="1.25"
          y="1.25"
          width="11.5"
          height="11.5"
          rx="2.5"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path
          d="M3.7 7.2L6.1 9.5L10.4 4.8"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "select") {
    return (
      <svg
        className="screen-layout-glyph"
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2.5 4.5L6 8L9.5 4.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      className="screen-layout-glyph"
      width="13"
      height="13"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="2.5"
        width="11"
        height="10"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="M1.5 5.6H12.5M4.5 1.3V3.4M9.5 1.3V3.4"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

function buildMetaSummary(field: FieldDef): string {
  const parts = [field.type];
  if (field.constraint) parts.push(field.constraint);
  return parts.join(" · ");
}

function renderItemTooltip(
  label: string | undefined,
  field: FieldDef,
  item: ScreenLayoutItem,
): string {
  const parts: string[] = [];
  parts.push(label ? `${label} ${field.name}` : field.name);
  parts.push(`${field.type}${field.required ? " / 必須" : " / 任意"}`);
  if (field.visible_when) parts.push(`表示: ${field.visible_when}`);
  if (field.editable_when) parts.push(`編集: ${field.editable_when}`);
  if (field.action) parts.push(`操作: ${field.action}`);
  if (item.note) parts.push(item.note);
  return parts.join(" — ");
}

function WireframeItem({
  item,
  regionKind,
  effectiveCols,
  field,
  label,
  targetBlockId,
  resolveLink,
  isPrimaryAction,
}: {
  item: ScreenLayoutItem;
  regionKind: ScreenLayoutRegionKind;
  effectiveCols: number;
  field: FieldDef | undefined;
  label: string | undefined;
  targetBlockId: string | undefined;
  resolveLink: ResolveLink;
  isPrimaryAction: boolean;
}) {
  const span =
    !HORIZONTAL_REGION_KINDS.has(regionKind) && item.span !== undefined
      ? Math.min(item.span, effectiveCols)
      : undefined;
  const itemStyle: CSSProperties | undefined =
    span && span > 1 ? { gridColumn: `span ${span}` } : undefined;

  if (!field) {
    return (
      <div
        className="screen-layout-item is-undefined-field"
        style={itemStyle}
        data-field-id={item.field}
        title={`未定義の項目 ID: ${item.field}`}
      >
        <span className="screen-layout-item-head">
          <code className="screen-layout-missing-id">{item.field}</code>
          <span className="screen-layout-missing-tag">未定義</span>
        </span>
        {item.note && <span className="screen-layout-item-note">{item.note}</span>}
      </div>
    );
  }

  const control = inferWireframeControl(field, regionKind);
  const href = targetBlockId ? resolveLink(`#${targetBlockId}.${item.field}`) : `#${item.field}`;
  const exampleText = field.example ?? (control === "number" ? "0" : "入力例未設定");
  const hasExample = field.example !== undefined;
  const metaText = buildMetaSummary(field);
  const isReadonlyNumber =
    control === "number" &&
    (regionKind === "summary" ||
      regionKind === "header" ||
      regionKind === "footer" ||
      /読み取り専用|表示専用|参照専用|readonly/i.test(field.constraint ?? ""));

  if (control === "button") {
    return (
      <Link
        className={`screen-layout-item is-control-button${isPrimaryAction ? " is-primary" : ""}`}
        style={itemStyle}
        data-annot-num={label}
        data-field-id={item.field}
        href={href}
        title={renderItemTooltip(label, field, item)}
      >
        {label && (
          <span className="field-annot-badge" aria-hidden="true">
            {label}
          </span>
        )}
        <span className="screen-layout-btn-label">{field.name}</span>
        {item.note && <span className="screen-layout-item-note">{item.note}</span>}
      </Link>
    );
  }

  if (control === "badge") {
    return (
      <Link
        className="screen-layout-item is-control-badge"
        style={itemStyle}
        data-annot-num={label}
        data-field-id={item.field}
        href={href}
        title={renderItemTooltip(label, field, item)}
      >
        {label && (
          <span className="field-annot-badge" aria-hidden="true">
            {label}
          </span>
        )}
        <span className="screen-layout-badge-name">{field.name}</span>
        <span
          className={`screen-layout-status-pill${hasExample ? "" : " is-placeholder"}`}
          data-sl-value=""
          data-sl-example={field.example ?? field.name}
          data-sl-meta={metaText}
        >
          {field.example ?? field.name}
        </span>
      </Link>
    );
  }

  if (control === "checkbox") {
    return (
      <Link
        className="screen-layout-item is-control-checkbox"
        style={itemStyle}
        data-annot-num={label}
        data-field-id={item.field}
        href={href}
        title={renderItemTooltip(label, field, item)}
      >
        <span className="screen-layout-item-head">
          {label && (
            <span className="field-annot-badge" aria-hidden="true">
              {label}
            </span>
          )}
          <ControlGlyph kind="checkbox" />
          <span className="screen-layout-item-name">{field.name}</span>
          {field.required && (
            <span className="screen-layout-req" aria-label="必須">
              必須
            </span>
          )}
          {field.visible_when && (
            <span className="screen-layout-cond-chip">条件</span>
          )}
        </span>
        <span
          className="screen-layout-meta-caption"
          data-sl-value=""
          data-sl-example={field.example ?? ""}
          data-sl-meta={metaText}
        >
          {field.example ?? ""}
        </span>
        {item.note && <span className="screen-layout-item-note">{item.note}</span>}
      </Link>
    );
  }

  const isDisplayOnly = control === "readonly" || isReadonlyNumber;
  return (
    <Link
      className={`screen-layout-item is-control-${control}${isDisplayOnly ? " is-display-only" : ""}`}
      style={itemStyle}
      data-annot-num={label}
      data-field-id={item.field}
      href={href}
      title={renderItemTooltip(label, field, item)}
    >
      <span className="screen-layout-item-head">
        {label && (
          <span className="field-annot-badge" aria-hidden="true">
            {label}
          </span>
        )}
        <span className="screen-layout-item-name">{field.name}</span>
        {field.required && !isDisplayOnly && (
          <span className="screen-layout-req" aria-label="必須">
            必須
          </span>
        )}
        {field.visible_when && (
          <span className="screen-layout-cond-chip">条件</span>
        )}
      </span>
      <span
        className={`screen-layout-box is-box-${control}${isDisplayOnly ? " is-readonly" : ""}${hasExample ? "" : " is-placeholder"}`}
      >
        <span
          className="screen-layout-box-text"
          data-sl-value=""
          data-sl-example={exampleText}
          data-sl-meta={metaText}
        >
          {exampleText}
        </span>
        {control === "select" && <ControlGlyph kind="select" />}
        {control === "date" && <ControlGlyph kind="date" />}
      </span>
      {item.note && <span className="screen-layout-item-note">{item.note}</span>}
    </Link>
  );
}

function CustomRegionBody({
  blockTitle,
  region,
  fieldsById,
  fieldNumbering,
  targetBlockId,
  resolveLink,
}: {
  blockTitle: string;
  region: ScreenLayoutCustomRegion;
  fieldsById: ReadonlyMap<string, FieldDef>;
  fieldNumbering?: FieldNumberingPlan;
  targetBlockId: string | undefined;
  resolveLink: ResolveLink;
}) {
  const slotFieldIds = extractHtmlFieldIds(region.source);
  const labels = fieldNumbering?.labels;
  return (
    <div className="screen-layout-custom-slot">
      <iframe
        className="screen-layout-custom-iframe"
        title={`${blockTitle} - ${region.title}`}
        sandbox=""
        referrerPolicy="no-referrer"
        style={
          region.display?.height !== undefined
            ? { height: `${region.display.height}px` }
            : undefined
        }
        srcDoc={buildHtmlMockSrcDoc(region.source, fieldNumbering)}
      />
      {slotFieldIds.length > 0 && (
        <nav
          className="html-mock-fields is-slot"
          aria-label={`${region.title} の項目番号`}
        >
          {slotFieldIds.map((fieldId) => {
            const field = fieldsById.get(fieldId);
            const label = labels?.get(fieldId);
            if (!field) {
              return (
                <span
                  key={fieldId}
                  className="html-mock-field-chip is-undefined-field"
                  data-field-id={fieldId}
                  title={`未定義の項目 ID: ${fieldId}`}
                >
                  <code className="screen-layout-missing-id">{fieldId}</code>
                  <span className="screen-layout-missing-tag">未定義</span>
                </span>
              );
            }
            const href = targetBlockId
              ? resolveLink(`#${targetBlockId}.${fieldId}`)
              : `#${fieldId}`;
            return (
              <Link
                key={fieldId}
                className="html-mock-field-chip"
                data-annot-num={label}
                data-field-id={fieldId}
                href={href}
                title={label ? `${label} ${field.name}` : field.name}
              >
                {label && (
                  <span className="field-annot-badge" aria-hidden="true">
                    {label}
                  </span>
                )}
                <span>{field.name}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

function TableRegionBody({
  region,
  fieldsById,
  labels,
  targetBlockId,
  resolveLink,
}: {
  region: ScreenLayoutStandardRegion;
  fieldsById: ReadonlyMap<string, FieldDef>;
  labels: ReadonlyMap<string, string>;
  targetBlockId: string | undefined;
  resolveLink: ResolveLink;
}) {
  return (
    <div className="screen-layout-table-wrap">
      <table className="screen-layout-table">
        <thead>
          <tr>
            {region.items.map((item, idx) => {
              const field = fieldsById.get(item.field);
              const label = labels.get(item.field);
              if (!field) {
                return (
                  <th key={`${item.field}:${idx}`} className="is-undefined-field">
                    <code className="screen-layout-missing-id">{item.field}</code>{" "}
                    <span className="screen-layout-missing-tag">未定義</span>
                  </th>
                );
              }
              const href = targetBlockId
                ? resolveLink(`#${targetBlockId}.${item.field}`)
                : `#${item.field}`;
              return (
                <th key={`${item.field}:${idx}`}>
                  <Link
                    className="screen-layout-th-link"
                    data-annot-num={label}
                    data-field-id={item.field}
                    href={href}
                    title={renderItemTooltip(label, field, item)}
                  >
                    {label && (
                      <span className="field-annot-badge" aria-hidden="true">
                        {label}
                      </span>
                    )}
                    <span>{field.name}</span>
                    {field.required && (
                      <span className="screen-layout-req" aria-label="必須">
                        必須
                      </span>
                    )}
                  </Link>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr>
            {region.items.map((item, idx) => {
              const field = fieldsById.get(item.field);
              const label = labels.get(item.field);
              if (!field) {
                return (
                  <td key={`${item.field}:${idx}`} className="is-placeholder">
                    —
                  </td>
                );
              }
              const exampleText = field.example ?? "—";
              const metaText = buildMetaSummary(field);
              return (
                <td
                  key={`${item.field}:${idx}`}
                  data-annot-num={label}
                  data-field-id={item.field}
                  className={field.example ? undefined : "is-placeholder"}
                >
                  <span
                    data-sl-value=""
                    data-sl-example={exampleText}
                    data-sl-meta={metaText}
                  >
                    {exampleText}
                  </span>
                  {item.note && (
                    <span className="screen-layout-item-note">{item.note}</span>
                  )}
                </td>
              );
            })}
          </tr>
          <tr className="screen-layout-skeleton-row" aria-hidden="true">
            {region.items.map((item, idx) => (
              <td key={`skel:${item.field}:${idx}`}>
                <span className="screen-layout-skeleton-bar" />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function ScreenLayoutBlock({
  block,
  fieldsBlock,
  fieldNumbering,
  fieldsTargetBlockId,
  resolveLink,
}: {
  block: BlockOf<"screen_layout">;
  fieldsBlock?: BlockOf<"field_definitions">;
  fieldNumbering?: FieldNumberingPlan;
  fieldsTargetBlockId?: string;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const parsed = parseScreenLayoutAreas(block.areas);
  const numberingMode = block.display?.numbering ?? "flat";
  const labels = fieldNumbering?.labels ?? new Map<string, string>();
  const targetBlockId =
    fieldsTargetBlockId ?? fieldNumbering?.fieldsBlockId ?? fieldsBlock?.id ?? block.fields;

  const fieldsById = new Map<string, FieldDef>();
  for (const field of fieldsBlock?.fields ?? []) {
    if (field.id) fieldsById.set(field.id, field);
  }

  const frameStyle: CSSProperties = parsed
    ? {
        gridTemplateAreas: parsed.rows
          .map((row) => `"${row.join(" ")}"`)
          .join(" "),
        gridTemplateColumns: `repeat(${parsed.colCount}, minmax(0, 1fr))`,
      }
    : {};

  return createElement(
    "jiku-screen-layout",
    {
      className: "screen-layout-explorer",
      "data-diagram-style": diagramStyle,
      "data-numbering": numberingMode,
    },
    <>
      <div
        className="interactive-toolbar screen-layout-toolbar"
        data-sl-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">ワイヤーフレームの表示内容</legend>
          <div className="filter-pills">
            <Button
              type="button"
              className="filter-pill"
              data-sl-mode-btn="example"
              aria-pressed="true"
            >
              入力例
            </Button>
            <Button
              type="button"
              className="filter-pill"
              data-sl-mode-btn="meta"
              aria-pressed="false"
            >
              型・制約
            </Button>
          </div>
        </fieldset>
      </div>
      <figure className="screen-layout-figure">
        <div
          className="screen-layout-frame"
          style={frameStyle}
          role="group"
          aria-label={block.title}
        >
          {orderScreenLayoutRegions(block.areas, block.regions).map(
            (region, regionIdx) => {
              const regionNum =
                numberingMode === "by_region"
                  ? (fieldNumbering?.regionNumbers?.get(region.id) ??
                    regionIdx + 1)
                  : undefined;
              const regionHeadingId = `${block.id}.${region.id}.title`;

              if (region.kind === "custom") {
                return (
                  <div
                    key={region.id}
                    id={`${block.id}.${region.id}`}
                    role="region"
                    aria-labelledby={regionHeadingId}
                    className="screen-layout-region is-kind-custom"
                    style={parsed ? { gridArea: region.id } : undefined}
                    data-region-id={region.id}
                    data-region-kind={region.kind}
                  >
                    <header className="screen-layout-region-head">
                      {regionNum !== undefined && (
                        <span
                          className="screen-layout-region-num"
                          aria-hidden="true"
                        >
                          {regionNum}
                        </span>
                      )}
                      <strong
                        id={regionHeadingId}
                        className="screen-layout-region-title"
                      >
                        {region.title}
                      </strong>
                      <span className="screen-layout-region-kind">
                        {screenLayoutRegionKindLabels[region.kind]}
                      </span>
                    </header>
                    <CustomRegionBody
                      blockTitle={block.title}
                      region={region}
                      fieldsById={fieldsById}
                      fieldNumbering={fieldNumbering}
                      targetBlockId={targetBlockId}
                      resolveLink={resolveLink}
                    />
                  </div>
                );
              }

              const isHorizontal = HORIZONTAL_REGION_KINDS.has(region.kind);
              const effectiveCols =
                region.cols ??
                (isHorizontal
                  ? 1
                  : Math.min(
                      Math.max(1, ...region.items.map((item) => item.span ?? 1)),
                      12,
                    ));
              const bodyStyle: CSSProperties | undefined =
                !isHorizontal && region.kind !== "table"
                  ? ({ "--sl-cols": String(effectiveCols) } as CSSProperties)
                  : undefined;
              const lastActionIdx =
                region.kind === "actions" ? region.items.length - 1 : -1;

              return (
                <div
                  key={region.id}
                  id={`${block.id}.${region.id}`}
                  role="region"
                  aria-labelledby={regionHeadingId}
                  className={`screen-layout-region is-kind-${region.kind} is-align-${region.align ?? (isHorizontal ? "start" : "stretch")}`}
                  style={parsed ? { gridArea: region.id } : undefined}
                  data-region-id={region.id}
                  data-region-kind={region.kind}
                >
                  <header className="screen-layout-region-head">
                    {regionNum !== undefined && (
                      <span
                        className="screen-layout-region-num"
                        aria-hidden="true"
                      >
                        {regionNum}
                      </span>
                    )}
                    <strong
                      id={regionHeadingId}
                      className="screen-layout-region-title"
                    >
                      {region.title}
                    </strong>
                    <span className="screen-layout-region-kind">
                      {screenLayoutRegionKindLabels[region.kind]}
                    </span>
                  </header>
                  {region.kind === "table" ? (
                    <TableRegionBody
                      region={region}
                      fieldsById={fieldsById}
                      labels={labels}
                      targetBlockId={targetBlockId}
                      resolveLink={resolveLink}
                    />
                  ) : (
                    <div
                      className={
                        isHorizontal
                          ? "screen-layout-row"
                          : "screen-layout-grid"
                      }
                      style={bodyStyle}
                    >
                      {region.items.map((item, idx) => {
                        const field = fieldsById.get(item.field);
                        return (
                          <WireframeItem
                            key={`${item.field}:${idx}`}
                            item={item}
                            regionKind={region.kind}
                            effectiveCols={effectiveCols}
                            field={field}
                            label={labels.get(item.field)}
                            targetBlockId={targetBlockId}
                            resolveLink={resolveLink}
                            isPrimaryAction={
                              region.kind === "actions" &&
                              (field?.required === true ||
                                idx === lastActionIdx)
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            },
          )}
        </div>
        {block.description && <figcaption>{block.description}</figcaption>}
      </figure>
    </>,
  );
}
