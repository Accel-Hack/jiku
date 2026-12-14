// biome-ignore-all lint/suspicious/noArrayIndexKey: Parallel transitions remain in authored order.
import type { BlockOf, ScreenFlowView } from "@jiku-lang/jiku/document";
import { specAssetContentTypeForFilename } from "@jiku-lang/jiku/asset";
import { isHttpReference } from "@jiku-lang/jiku/spec-link";
import {
  screenKindLabels,
  screenScopeLabels,
  screenTransitionTriggerLabels,
} from "@jiku-lang/jiku/presentation";
import { Button, Input, Link } from "@jiku-lang/jiku/ui";
import { createElement, useMemo } from "react";
import { serializeJsonForScript } from "../../inspector-model";
import {
  arrangeFlatScreenFlow,
  buildMultiAreaScreenFlowLayouts,
  type AreaSubgraphLayout,
  type FlatScreenFlowLayout,
  type OverviewGraphLayout,
} from "../../screen-flow-layout";
import {
  buildScreenFlowAreaEdgeInspectors,
  buildScreenFlowClientRecords,
  buildScreenFlowInspectorPayload,
  formatExternalTargetLabel,
  resolveDefaultScreenFlowView,
  resolveJourneySteps,
  resolveScreenFlowAreas,
  SCREEN_FLOW_SEARCH_MIN_SCREENS,
  type ScreenFlowAreaModel,
  type ScreenFlowClientScreen,
  type ScreenFlowClientTransition,
  screenFlowViewLabels,
  screenProgressLabels,
  transitionToneLabels,
} from "../../screen-flow-model";
import { ReferenceLink, type ResolveLink } from "../reader-links";
import {
  ArrowMarker,
  scopedAnchorId,
  scopedBlockPrefix,
} from "./block-primitives";

type Flow = BlockOf<"screen_flow">;

const SCREEN_FLOW_MIN_WIDTH_RATIO = 0.7;
const SCREEN_FLOW_ARROW_SIZE = 6;
const PRINT_COMPACT_FLOW_MAX_SCREENS = 12;

function ScreenFlowFlatCanvas({
  block,
  layoutData,
  prefix,
  anchor,
  href,
  hidden,
}: {
  block: Flow;
  layoutData: FlatScreenFlowLayout;
  prefix: string;
  anchor: (id: string) => string;
  href: (id: string) => string;
  hidden: boolean;
}) {
  const { width, height } = layoutData;
  const markerId = `arrow:${prefix}`;
  return (
    <div
      className="flow-viewport"
      data-flow-viewport=""
      hidden={hidden || undefined}
    >
      <div
        className="flow-graph"
        style={{
          width: "100%",
          minWidth: Math.ceil(width * SCREEN_FLOW_MIN_WIDTH_RATIO),
          maxWidth: width,
          height,
        }}
      >
        <svg
          aria-hidden="true"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          <defs>
            <ArrowMarker id={markerId} size={SCREEN_FLOW_ARROW_SIZE} />
          </defs>
          {layoutData.edges.map((edge) => (
            <polyline
              key={edge.index}
              data-edge-index={String(edge.index)}
              data-from={edge.from}
              data-to={edge.to ?? ""}
              data-ext-to={edge.externalKey}
              data-tone={edge.tone}
              points={edge.points.map((p) => `${p.x},${p.y}`).join(" ")}
              markerEnd={`url(#${markerId})`}
            />
          ))}
        </svg>
        {block.screens.map((screen) => {
          const node = layoutData.nodes[screen.id];
          if (!node) return null;
          return (
            <Link
              key={screen.id}
              id={anchor(screen.id)}
              data-screen={screen.id}
              data-screen-kind={screen.kind}
              data-screen-scope={screen.scope ?? "local"}
              data-progress={screen.progress}
              data-roles={screen.roles?.join(",")}
              className="flow-node"
              href={href(screen.id)}
              title={
                screen.path ? `${screen.title} (${screen.path})` : screen.title
              }
              style={{
                left: `${(100 * node.x) / width}%`,
                top: node.y,
                width: `${(100 * node.width) / width}%`,
                height: node.height,
              }}
            >
              <span className="flow-node-head">
                <small>
                  {screen.id}
                  {screen.kind ? ` · ${screenKindLabels[screen.kind]}` : ""}
                </small>
                {screen.scope === "shared" && (
                  <span className="flow-hub-tag">
                    {screenScopeLabels.shared}
                  </span>
                )}
                {screen.progress && (
                  <span
                    className={`flow-progress-dot progress-${screen.progress}`}
                    title={screenProgressLabels[screen.progress]}
                  >
                    {screenProgressLabels[screen.progress]}
                  </span>
                )}
              </span>
              <strong>{screen.title}</strong>
              {screen.path && <code className="flow-path">{screen.path}</code>}
            </Link>
          );
        })}
        {layoutData.externalNodes.map((ext) => {
          const isHttp = Boolean(ext.href && isHttpReference(ext.href));
          const style = {
            left: `${(100 * ext.x) / width}%`,
            top: ext.y,
            width: `${(100 * ext.width) / width}%`,
            height: ext.height,
          };
          if (!ext.href) {
            return (
              <div
                key={ext.key}
                className="flow-portal-node flow-portal-external"
                data-ext-node={ext.key}
                title={`コード参照: ${ext.label} (${ext.ref})`}
                style={style}
              >
                <small>コード参照</small>
                <strong>{ext.label}</strong>
              </div>
            );
          }
          const kindCaption = isHttp ? "外部リンク" : "外部仕様";
          return (
            <Link
              key={ext.key}
              className="flow-portal-node flow-portal-external"
              href={ext.href}
              target={isHttp ? "_blank" : undefined}
              rel={isHttp ? "noopener noreferrer" : undefined}
              data-spec-ref={ext.isSpec ? ext.ref : undefined}
              data-ext-node={ext.key}
              title={`${kindCaption}: ${ext.label} (${ext.ref})`}
              style={style}
            >
              <small>{kindCaption} ↗</small>
              <strong>{ext.label}</strong>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function ScreenFlowOverviewCanvas({
  block,
  areaModel,
  overview,
  prefix,
  hidden,
}: {
  block: Flow;
  areaModel: ScreenFlowAreaModel;
  overview: OverviewGraphLayout;
  prefix: string;
  hidden: boolean;
}) {
  const { width, height } = overview;
  const markerId = `arrow-ov:${prefix}`;
  return (
    <div
      className="flow-overview-view"
      data-flow-overview=""
      hidden={hidden || undefined}
    >
      <div className="flow-overview-bar">
        <span className="flow-overview-summary" data-flow-overview-summary="">
          {areaModel.areas.length} 領域 · {block.screens.length} 画面 ·{" "}
          {block.transitions.length} 遷移
        </span>
        <span className="flow-legend-hint">
          領域クリックで内部マップへ · 矢印バッジで領域間遷移を表示
        </span>
        <div className="flow-overview-zoom-tools">
          <Button
            type="button"
            className="filter-pill"
            data-overview-zoom="fit"
            aria-pressed="true"
          >
            全体表示
          </Button>
          <Button
            type="button"
            className="filter-pill"
            data-overview-zoom="actual"
            aria-pressed="false"
          >
            原寸 (100%)
          </Button>
        </div>
      </div>
      <div className="flow-overview-viewport" data-flow-overview-viewport="">
        <div
          className="flow-overview-zoom-stage"
          data-flow-overview-stage=""
          style={{ width, height }}
        >
          <div
            className="flow-overview-graph"
            data-flow-overview-graph=""
            data-base-width={String(width)}
            data-base-height={String(height)}
            style={{
              width,
              height,
            }}
          >
            <svg
              aria-hidden="true"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
            >
              <defs>
                <ArrowMarker id={markerId} size={SCREEN_FLOW_ARROW_SIZE} />
              </defs>
              {overview.edges.map((edge) => (
                <polyline
                  key={edge.key}
                  className="flow-overview-edge"
                  data-area-edge={edge.key}
                  data-from-area={edge.fromArea}
                  data-to-area={edge.toArea}
                  data-count={String(edge.count)}
                  points={edge.points.map((p) => `${p.x},${p.y}`).join(" ")}
                  markerEnd={`url(#${markerId})`}
                />
              ))}
            </svg>
            {overview.edges.map((edge) => {
              const fromTitle =
                areaModel.areaTitleById.get(edge.fromArea) ?? edge.fromArea;
              const toTitle =
                areaModel.areaTitleById.get(edge.toArea) ?? edge.toArea;
              const desc = `${fromTitle} → ${toTitle}（${edge.count}件の遷移）`;
              return (
                <Button
                  key={edge.key}
                  type="button"
                  className="flow-overview-edge-badge"
                  data-area-edge-btn={edge.key}
                  data-from-area={edge.fromArea}
                  data-to-area={edge.toArea}
                  data-from-title={fromTitle}
                  data-to-title={toTitle}
                  data-total-count={String(edge.count)}
                  title={desc}
                  aria-label={desc}
                  style={{ left: edge.labelX, top: edge.labelY }}
                >
                  {edge.count}件
                </Button>
              );
            })}
            {areaModel.areas.map((area) => {
              const pos = overview.nodes[area.id];
              if (!pos) return null;
              const pct =
                area.screenCount > 0
                  ? Math.round((area.doneCount / area.screenCount) * 100)
                  : 0;
              const hasProgress =
                area.doneCount + area.inProgressCount + area.todoCount > 0;
              return (
                <Button
                  key={area.id}
                  type="button"
                  className="flow-area-card"
                  data-overview-area={area.id}
                  data-area-color={String(area.colorIndex)}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: pos.width,
                    height: pos.height,
                  }}
                >
                  <span className="flow-area-card-head">
                    <span className="flow-area-card-title">{area.title}</span>
                    <span className="flow-area-count">
                      {area.screenCount}画面
                    </span>
                  </span>
                  {area.description && (
                    <span className="flow-area-card-desc">
                      {area.description}
                    </span>
                  )}
                  {hasProgress && (
                    <span className="flow-area-progress" aria-hidden="true">
                      <span
                        className="flow-area-progress-fill"
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                  )}
                  <span className="flow-area-card-meta">
                    <span>領域内 {area.internalTransitionCount}</span>
                    <span>
                      出 {area.externalOutCount + area.externalRefCount} / 入{" "}
                      {area.externalInCount}
                    </span>
                    {area.hubCount > 0 && (
                      <span className="flow-area-hub-count">
                        ハブ {area.hubCount}
                      </span>
                    )}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function ScreenFlowAreaCanvas({
  areaLayout,
  screensById,
  prefix,
  anchor,
  href,
  hidden,
}: {
  areaLayout: AreaSubgraphLayout;
  screensById: Readonly<Record<string, ScreenFlowClientScreen>>;
  prefix: string;
  anchor: (id: string) => string;
  href: (id: string) => string;
  hidden: boolean;
}) {
  const { width, height } = areaLayout;
  const markerId = `arrow:${prefix}`;
  return (
    <div
      className="flow-viewport"
      data-flow-viewport=""
      hidden={hidden || undefined}
    >
      <div
        className="flow-zoom-stage"
        data-flow-zoom-stage=""
        style={{ width, height }}
      >
        <div
          className="flow-graph flow-area-graph"
          data-flow-graph=""
          data-base-width={String(width)}
          data-base-height={String(height)}
          style={{ width, height }}
        >
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
          >
            <defs>
              <ArrowMarker id={markerId} size={SCREEN_FLOW_ARROW_SIZE} />
            </defs>
            {areaLayout.edges.map((edge) => (
              <polyline
                key={edge.index}
                data-edge-index={String(edge.index)}
                data-from={edge.from}
                data-to={edge.to ?? ""}
                data-portal-key={edge.portalKey}
                data-portal-dir={edge.portalDirection}
                data-tone={edge.tone}
                points={edge.points.map((p) => `${p.x},${p.y}`).join(" ")}
                markerEnd={`url(#${markerId})`}
              />
            ))}
          </svg>
          {areaLayout.nodes.map((node) => {
            const screen = screensById[node.id];
            if (!screen) return null;
            return (
              <Link
                key={screen.id}
                id={anchor(screen.id)}
                data-screen={screen.id}
                data-screen-area={screen.area}
                data-area-color={
                  screen.areaColorIndex !== undefined
                    ? String(screen.areaColorIndex)
                    : undefined
                }
                data-screen-kind={screen.kind}
                data-screen-scope={screen.scope}
                data-progress={screen.progress}
                data-roles={screen.roles?.join(",")}
                className="flow-node"
                href={href(screen.id)}
                title={
                  screen.path
                    ? `${screen.title} (${screen.path})`
                    : screen.title
                }
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                }}
              >
                <span className="flow-node-head">
                  <small>
                    {screen.id}
                    {screen.kindLabel ? ` · ${screen.kindLabel}` : ""}
                  </small>
                  {screen.scope === "shared" && (
                    <span className="flow-hub-tag">
                      {screenScopeLabels.shared}
                    </span>
                  )}
                  {screen.progress && screen.progressLabel && (
                    <span
                      className={`flow-progress-dot progress-${screen.progress}`}
                      title={screen.progressLabel}
                    >
                      {screen.progressLabel}
                    </span>
                  )}
                </span>
                <strong>{screen.title}</strong>
                {screen.path && (
                  <code className="flow-path">{screen.path}</code>
                )}
              </Link>
            );
          })}
          {areaLayout.portals.map((portal) =>
            portal.kind === "area" ? (
              <Button
                key={portal.key}
                type="button"
                className={`flow-portal-node flow-portal-${portal.direction}`}
                data-portal-key={portal.key}
                data-portal-area={portal.targetAreaId}
                data-portal-screen={portal.targetScreenId}
                data-area-color={
                  portal.colorIndex !== undefined
                    ? String(portal.colorIndex)
                    : undefined
                }
                style={{
                  left: portal.x,
                  top: portal.y,
                  width: portal.width,
                  height: portal.height,
                }}
              >
                <small>
                  {portal.direction === "in"
                    ? `← ${portal.count}件の遷移元`
                    : `→ ${portal.count}件の遷移先`}
                </small>
                <strong>{portal.title}</strong>
              </Button>
            ) : portal.href ? (
              (() => {
                const isHttp = isHttpReference(portal.href);
                const kindCaption = isHttp ? "外部リンク" : "外部仕様";
                return (
                  <Link
                    key={portal.key}
                    className="flow-portal-node flow-portal-external"
                    data-portal-key={portal.key}
                    href={portal.href}
                    target={isHttp ? "_blank" : undefined}
                    rel={isHttp ? "noopener noreferrer" : undefined}
                    data-spec-ref={
                      portal.ref?.startsWith("spec://") ? portal.ref : undefined
                    }
                    style={{
                      left: portal.x,
                      top: portal.y,
                      width: portal.width,
                      height: portal.height,
                    }}
                  >
                    <small>
                      {kindCaption} ↗ ({portal.count}件)
                    </small>
                    <strong>{portal.title}</strong>
                  </Link>
                );
              })()
            ) : (
              <div
                key={portal.key}
                className="flow-portal-node flow-portal-external"
                data-portal-key={portal.key}
                style={{
                  left: portal.x,
                  top: portal.y,
                  width: portal.width,
                  height: portal.height,
                }}
              >
                <small>コード参照 ({portal.count}件)</small>
                <strong>{portal.title}</strong>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

function ScreenFlowFocusPanel({
  initialScreen,
  screensById,
  transitions,
  hasAreas,
  hidden,
}: {
  initialScreen: ScreenFlowClientScreen | undefined;
  screensById: Readonly<Record<string, ScreenFlowClientScreen>>;
  transitions: readonly ScreenFlowClientTransition[];
  hasAreas: boolean;
  hidden: boolean;
}) {
  if (!initialScreen) {
    return (
      <div
        className="flow-focus-view"
        data-flow-focus=""
        hidden={hidden || undefined}
      />
    );
  }
  const incoming = transitions.filter((t) => t.to === initialScreen.id);
  const outgoing = transitions.filter((t) => t.from === initialScreen.id);
  const uiOutgoing = outgoing.filter((t) => t.trigger === "ui");
  const nonUiOutgoing = outgoing.filter((t) => t.trigger !== "ui");
  const hasImage = Boolean(initialScreen.imageUrl);
  const imagePinnedUi = hasImage ? uiOutgoing.filter((t) => t.hotspot) : [];
  const imageListUi = hasImage ? uiOutgoing.filter((t) => !t.hotspot) : [];
  const wireHeaderUi = !hasImage ? uiOutgoing.slice(0, 2) : [];
  const wireBodyUi = !hasImage ? uiOutgoing.slice(2) : [];

  const renderOutgoingCard = (
    tr: ScreenFlowClientTransition,
    keyAttr: string,
    numIndex: number | null,
  ) => {
    const colorAttr = numIndex !== null ? String(numIndex % 6) : undefined;
    const isNonUi = tr.trigger !== "ui";
    if (tr.isExternal) {
      const isHttpTarget = Boolean(tr.toHref && isHttpReference(tr.toHref));
      const badgeLabel = tr.toHref
        ? isHttpTarget
          ? "外部リンク"
          : "外部仕様"
        : "コード参照";
      const content = (
        <>
          <span className="flow-focus-edge-top">
            {numIndex !== null && (
              <span className="flow-hotspot-num" data-hotspot-color={colorAttr}>
                {numIndex + 1}
              </span>
            )}
            {isNonUi && (
              <span className="flow-trigger-badge" data-trigger={tr.trigger}>
                {tr.triggerLabel}
              </span>
            )}
            <strong>{tr.toHref ? `${tr.toLabel} ↗` : tr.toLabel}</strong>
            <span className="spec-badge subtle">{badgeLabel}</span>
          </span>
          <span className="flow-focus-edge-cond">
            {tr.action ? `${tr.action} — ${tr.condition}` : tr.condition}
          </span>
        </>
      );
      if (!tr.toHref) {
        return (
          <div
            key={tr.index}
            className={`flow-focus-edge-card flow-focus-external tone-${tr.tone}${isNonUi ? " is-nonui" : ""}`}
            data-focus-target-key={keyAttr}
            data-hotspot-color={colorAttr}
            data-trigger={isNonUi ? tr.trigger : undefined}
          >
            {content}
          </div>
        );
      }
      return (
        <Link
          key={tr.index}
          className={`flow-focus-edge-card flow-focus-external tone-${tr.tone}${isNonUi ? " is-nonui" : ""}`}
          href={tr.toHref}
          target={isHttpTarget ? "_blank" : undefined}
          rel={isHttpTarget ? "noopener noreferrer" : undefined}
          data-spec-ref={tr.toRef?.startsWith("spec://") ? tr.toRef : undefined}
          data-focus-target-key={keyAttr}
          data-hotspot-color={colorAttr}
          data-trigger={isNonUi ? tr.trigger : undefined}
        >
          {content}
        </Link>
      );
    }
    const dst = tr.to ? screensById[tr.to] : undefined;
    if (!dst) return null;
    const crossArea = hasAreas && dst.area && dst.area !== initialScreen.area;
    return (
      <Button
        key={tr.index}
        type="button"
        className={`flow-focus-edge-card tone-${tr.tone}${isNonUi ? " is-nonui" : ""}`}
        data-focus-goto={dst.id}
        data-focus-target-key={keyAttr}
        data-hotspot-color={colorAttr}
        data-trigger={isNonUi ? tr.trigger : undefined}
      >
        <span className="flow-focus-edge-top">
          {numIndex !== null && (
            <span className="flow-hotspot-num" data-hotspot-color={colorAttr}>
              {numIndex + 1}
            </span>
          )}
          {isNonUi && (
            <span className="flow-trigger-badge" data-trigger={tr.trigger}>
              {tr.triggerLabel}
            </span>
          )}
          <strong>{dst.title} →</strong>
          {crossArea && dst.areaTitle && (
            <span
              className="flow-area-chip"
              data-area-color={String(dst.areaColorIndex ?? 0)}
            >
              {dst.areaTitle}
            </span>
          )}
        </span>
        <span className="flow-focus-edge-cond">
          {tr.action ? `${tr.action} — ${tr.condition}` : tr.condition}
        </span>
        <span className="flow-focus-edge-id">{dst.id}</span>
      </Button>
    );
  };

  return (
    <div
      className="flow-focus-view"
      data-flow-focus=""
      hidden={hidden || undefined}
    >
      <div className="flow-focus-trail" data-flow-focus-trail="">
        <Button
          type="button"
          className="filter-pill"
          data-focus-back=""
          disabled
        >
          ← 戻る
        </Button>
        <div className="flow-trail-crumbs" data-focus-crumbs="">
          <span className="flow-trail-current">{initialScreen.title}</span>
        </div>
        <span className="flow-focus-counts">
          遷移元 {incoming.length}件 · 画面操作 {uiOutgoing.length}件
          {nonUiOutgoing.length > 0
            ? ` · 画面外トリガー ${nonUiOutgoing.length}件`
            : ""}
        </span>
      </div>
      <div className="flow-focus-stage" data-flow-focus-stage="">
        <svg
          className="flow-focus-arrows"
          data-focus-arrows=""
          aria-hidden="true"
        />
        <section className="flow-focus-col" aria-label="遷移元の画面">
          <h4 className="flow-focus-col-title">
            遷移元（{incoming.length}件）
          </h4>
          {incoming.length === 0 ? (
            <p className="flow-focus-empty">この画面への遷移元はありません。</p>
          ) : (
            <div className="flow-focus-cards">
              {incoming.map((tr) => {
                const src = screensById[tr.from];
                if (!src) return null;
                const crossArea =
                  hasAreas && src.area && src.area !== initialScreen.area;
                return (
                  <Button
                    key={tr.index}
                    type="button"
                    className={`flow-focus-edge-card tone-${tr.tone}`}
                    data-focus-goto={src.id}
                  >
                    <span className="flow-focus-edge-top">
                      <strong>{src.title}</strong>
                      {tr.trigger !== "ui" && (
                        <span
                          className="flow-trigger-badge"
                          data-trigger={tr.trigger}
                        >
                          {tr.triggerLabel}
                        </span>
                      )}
                      {crossArea && src.areaTitle && (
                        <span
                          className="flow-area-chip"
                          data-area-color={String(src.areaColorIndex ?? 0)}
                        >
                          {src.areaTitle}
                        </span>
                      )}
                    </span>
                    <span className="flow-focus-edge-cond">
                      {tr.action
                        ? `${tr.action} — ${tr.condition}`
                        : tr.condition}
                    </span>
                  </Button>
                );
              })}
            </div>
          )}
        </section>

        <article
          className="flow-focus-center"
          data-focus-center=""
          tabIndex={-1}
          data-area-color={
            initialScreen.areaColorIndex !== undefined
              ? String(initialScreen.areaColorIndex)
              : undefined
          }
        >
          <div className="flow-focus-head-bar">
            <div className="flow-focus-badges">
              {initialScreen.areaTitle && (
                <Button
                  type="button"
                  className="flow-area-chip"
                  data-area-color={String(initialScreen.areaColorIndex ?? 0)}
                  data-focus-open-area={initialScreen.area}
                >
                  {initialScreen.areaTitle}
                </Button>
              )}
              {initialScreen.scope === "shared" && (
                <span className="flow-hub-tag">{screenScopeLabels.shared}</span>
              )}
              {initialScreen.kindLabel && (
                <span className="spec-badge subtle">
                  {initialScreen.kindLabel}
                </span>
              )}
              {initialScreen.progress && initialScreen.progressLabel && (
                <span
                  className={`spec-badge progress-${initialScreen.progress}`}
                >
                  {initialScreen.progressLabel}
                </span>
              )}
            </div>
            <div className="flow-focus-id-row">
              <code>{initialScreen.id}</code>
              {initialScreen.roles?.map((r) => (
                <span key={r} className="spec-badge subtle">
                  {r}
                </span>
              ))}
            </div>
          </div>

          <div className="flow-focus-screen-frame">
            <div className="flow-focus-chrome">
              <span className="flow-focus-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <code className="flow-focus-url">
                {initialScreen.path ?? `/${initialScreen.id}`}
              </code>
              {initialScreen.kindLabel && (
                <span className="flow-focus-kind-pill">
                  {initialScreen.kindLabel}
                </span>
              )}
            </div>

            {hasImage && initialScreen.imageUrl ? (
              <div className="flow-focus-img-body">
                <div className="flow-focus-img-stage">
                  <img
                    src={initialScreen.imageUrl}
                    alt={initialScreen.imageAlt ?? initialScreen.title}
                    loading="lazy"
                  />
                  {imagePinnedUi.map((tr) => {
                    const numIndex = uiOutgoing.indexOf(tr);
                    const colorAttr = String(numIndex % 6);
                    const hs = tr.hotspot;
                    if (!hs) return null;
                    const label = hs.label ?? tr.action ?? tr.condition;
                    const isZone =
                      hs.width !== undefined && hs.height !== undefined;
                    const style = isZone
                      ? {
                          left: `${hs.x}%`,
                          top: `${hs.y}%`,
                          width: `${hs.width}%`,
                          height: `${hs.height}%`,
                        }
                      : { left: `${hs.x}%`, top: `${hs.y}%` };
                    const cls = isZone
                      ? "flow-hotspot-zone"
                      : "flow-hotspot-pin";
                    const inner = (
                      <>
                        <span className="flow-hotspot-pin-num">
                          {numIndex + 1}
                        </span>
                        {!isZone && (
                          <span className="flow-hotspot-pin-label">
                            {label}
                          </span>
                        )}
                      </>
                    );
                    const hotspotAria = `${numIndex + 1}. ${label} → ${tr.toLabel}`;
                    if (tr.isExternal) {
                      if (tr.toHref) {
                        const isHttp = isHttpReference(tr.toHref);
                        return (
                          <Link
                            key={tr.index}
                            className={cls}
                            href={tr.toHref}
                            target={isHttp ? "_blank" : undefined}
                            rel={isHttp ? "noopener noreferrer" : undefined}
                            data-spec-ref={
                              tr.toRef?.startsWith("spec://")
                                ? tr.toRef
                                : undefined
                            }
                            data-focus-src-key={`ui-${tr.index}`}
                            data-hotspot-color={colorAttr}
                            title={hotspotAria}
                            aria-label={hotspotAria}
                            style={style}
                          >
                            {inner}
                          </Link>
                        );
                      }
                      return (
                        <div
                          key={tr.index}
                          className={cls}
                          data-focus-src-key={`ui-${tr.index}`}
                          data-hotspot-color={colorAttr}
                          title={hotspotAria}
                          style={style}
                        >
                          {inner}
                        </div>
                      );
                    }
                    return (
                      <Button
                        key={tr.index}
                        type="button"
                        className={cls}
                        data-focus-goto={tr.to}
                        data-focus-src-key={`ui-${tr.index}`}
                        data-hotspot-color={colorAttr}
                        title={hotspotAria}
                        aria-label={hotspotAria}
                        style={style}
                      >
                        {inner}
                      </Button>
                    );
                  })}
                </div>
                {imageListUi.length > 0 && (
                  <div className="flow-mock-rows">
                    <span className="flow-mock-rows-caption">
                      その他の画面操作（クリックで遷移）
                    </span>
                    {imageListUi.map((tr) => {
                      const numIndex = uiOutgoing.indexOf(tr);
                      const colorAttr = String(numIndex % 6);
                      const label = tr.action ?? tr.condition;
                      const inner = (
                        <>
                          <span
                            className="flow-hotspot-num"
                            data-hotspot-color={colorAttr}
                          >
                            {numIndex + 1}
                          </span>
                          <span className="flow-mock-row-label">{label}</span>
                          <span className="flow-mock-row-arrow">
                            {tr.isExternal ? "外部 ↗" : "クリック →"}
                          </span>
                        </>
                      );
                      if (tr.isExternal) {
                        if (tr.toHref) {
                          const isHttp = isHttpReference(tr.toHref);
                          return (
                            <Link
                              key={tr.index}
                              className="flow-mock-row-btn flow-mock-btn"
                              href={tr.toHref}
                              target={isHttp ? "_blank" : undefined}
                              rel={isHttp ? "noopener noreferrer" : undefined}
                              data-spec-ref={
                                tr.toRef?.startsWith("spec://")
                                  ? tr.toRef
                                  : undefined
                              }
                              data-focus-src-key={`ui-${tr.index}`}
                              data-hotspot-color={colorAttr}
                            >
                              {inner}
                            </Link>
                          );
                        }
                        return (
                          <div
                            key={tr.index}
                            className="flow-mock-row-btn"
                            data-focus-src-key={`ui-${tr.index}`}
                            data-hotspot-color={colorAttr}
                          >
                            {inner}
                          </div>
                        );
                      }
                      return (
                        <Button
                          key={tr.index}
                          type="button"
                          className="flow-mock-row-btn flow-mock-btn"
                          data-focus-goto={tr.to}
                          data-focus-src-key={`ui-${tr.index}`}
                          data-hotspot-color={colorAttr}
                        >
                          {inner}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flow-mock-wireframe">
                <div className="flow-mock-wire-head">
                  <div className="flow-mock-wire-title">
                    {initialScreen.areaTitle && (
                      <span className="flow-mock-wire-kicker">
                        {initialScreen.areaTitle}
                      </span>
                    )}
                    <h4 className="flow-focus-title">{initialScreen.title}</h4>
                    {(initialScreen.summary ||
                      initialScreen.preview?.heading) && (
                      <p className="flow-focus-summary">
                        {initialScreen.summary ??
                          initialScreen.preview?.heading}
                      </p>
                    )}
                  </div>
                  {wireHeaderUi.length > 0 && (
                    <div className="flow-mock-actions-stack">
                      {wireHeaderUi.map((tr, idx) => {
                        const colorAttr = String(idx % 6);
                        const label =
                          tr.hotspot?.label ?? tr.action ?? tr.condition;
                        const cls = `flow-mock-cta flow-mock-btn ${idx === 0 ? "is-primary" : "is-secondary"}`;
                        const inner = (
                          <>
                            <span
                              className="flow-hotspot-num"
                              data-hotspot-color={colorAttr}
                            >
                              {idx + 1}
                            </span>
                            <span>{label}</span>
                          </>
                        );
                        if (tr.isExternal) {
                          if (tr.toHref) {
                            const isHttp = isHttpReference(tr.toHref);
                            return (
                              <Link
                                key={tr.index}
                                className={cls}
                                href={tr.toHref}
                                target={isHttp ? "_blank" : undefined}
                                rel={isHttp ? "noopener noreferrer" : undefined}
                                data-spec-ref={
                                  tr.toRef?.startsWith("spec://")
                                    ? tr.toRef
                                    : undefined
                                }
                                data-focus-src-key={`ui-${tr.index}`}
                                data-hotspot-color={colorAttr}
                              >
                                {inner}
                              </Link>
                            );
                          }
                          return (
                            <div
                              key={tr.index}
                              className={cls}
                              data-focus-src-key={`ui-${tr.index}`}
                              data-hotspot-color={colorAttr}
                            >
                              {inner}
                            </div>
                          );
                        }
                        return (
                          <Button
                            key={tr.index}
                            type="button"
                            className={cls}
                            data-focus-goto={tr.to}
                            data-focus-src-key={`ui-${tr.index}`}
                            data-hotspot-color={colorAttr}
                          >
                            {inner}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {initialScreen.preview && (
                  <div className="flow-focus-preview">
                    <strong>{initialScreen.preview.heading}</strong>
                    <p>{initialScreen.preview.body}</p>
                  </div>
                )}

                {wireBodyUi.length > 0 && (
                  <div className="flow-mock-rows">
                    <span className="flow-mock-rows-caption">
                      画面内の操作要素（クリックで遷移）
                    </span>
                    {wireBodyUi.map((tr, idx) => {
                      const numIndex = idx + wireHeaderUi.length;
                      const colorAttr = String(numIndex % 6);
                      const label =
                        tr.hotspot?.label ?? tr.action ?? tr.condition;
                      const inner = (
                        <>
                          <span
                            className="flow-hotspot-num"
                            data-hotspot-color={colorAttr}
                          >
                            {numIndex + 1}
                          </span>
                          <span className="flow-mock-row-label">{label}</span>
                          <span className="flow-mock-row-arrow">
                            {tr.isExternal ? "外部 ↗" : "クリック →"}
                          </span>
                        </>
                      );
                      if (tr.isExternal) {
                        if (tr.toHref) {
                          const isHttp = isHttpReference(tr.toHref);
                          return (
                            <Link
                              key={tr.index}
                              className="flow-mock-row-btn flow-mock-btn"
                              href={tr.toHref}
                              target={isHttp ? "_blank" : undefined}
                              rel={isHttp ? "noopener noreferrer" : undefined}
                              data-spec-ref={
                                tr.toRef?.startsWith("spec://")
                                  ? tr.toRef
                                  : undefined
                              }
                              data-focus-src-key={`ui-${tr.index}`}
                              data-hotspot-color={colorAttr}
                            >
                              {inner}
                            </Link>
                          );
                        }
                        return (
                          <div
                            key={tr.index}
                            className="flow-mock-row-btn"
                            data-focus-src-key={`ui-${tr.index}`}
                            data-hotspot-color={colorAttr}
                          >
                            {inner}
                          </div>
                        );
                      }
                      return (
                        <Button
                          key={tr.index}
                          type="button"
                          className="flow-mock-row-btn flow-mock-btn"
                          data-focus-goto={tr.to}
                          data-focus-src-key={`ui-${tr.index}`}
                          data-hotspot-color={colorAttr}
                        >
                          {inner}
                        </Button>
                      );
                    })}
                  </div>
                )}

                {(() => {
                  const coveredTargets = new Set(
                    uiOutgoing.map((t) => t.to).filter(Boolean),
                  );
                  const extraMocks = initialScreen.mockActions.filter(
                    (ma) => !coveredTargets.has(ma.goto),
                  );
                  if (extraMocks.length === 0) return null;
                  return (
                    <div className="flow-mock-rows">
                      <span className="flow-mock-rows-caption">
                        モック操作（クリックで遷移）
                      </span>
                      {extraMocks.map((ma, idx) => (
                        <Button
                          key={`${ma.goto}-${idx}`}
                          type="button"
                          className="flow-mock-row-btn flow-mock-btn"
                          data-focus-goto={ma.goto}
                        >
                          <span className="flow-mock-row-label">
                            {ma.label}
                          </span>
                          <span className="flow-mock-row-arrow">
                            クリック →
                          </span>
                        </Button>
                      ))}
                    </div>
                  );
                })()}

                {uiOutgoing.length === 0 &&
                  initialScreen.mockActions.length === 0 && (
                    <div className="flow-mock-wire-empty">
                      画面内の操作による直接遷移は定義されていません
                    </div>
                  )}
              </div>
            )}
          </div>

          {nonUiOutgoing.length > 0 && (
            <section
              className="flow-nonui-panel"
              aria-label="画面外トリガーによる遷移"
            >
              <div className="flow-nonui-head">
                <strong>画面外トリガー（画面クリック以外の遷移）</strong>
                <span>自動・タイマー・システム・外部・ブラウザ</span>
              </div>
              <div className="flow-nonui-list">
                {nonUiOutgoing.map((tr) => {
                  const inner = (
                    <>
                      <span
                        className="flow-trigger-badge"
                        data-trigger={tr.trigger}
                      >
                        {tr.triggerLabel}
                      </span>
                      <span className="flow-nonui-cond">{tr.condition}</span>
                      <span className="flow-nonui-arrow" aria-hidden="true">
                        {tr.isExternal ? "↗" : "→"}
                      </span>
                    </>
                  );
                  if (tr.isExternal) {
                    if (tr.toHref) {
                      const isHttp = isHttpReference(tr.toHref);
                      return (
                        <Link
                          key={tr.index}
                          className="flow-nonui-chip"
                          href={tr.toHref}
                          target={isHttp ? "_blank" : undefined}
                          rel={isHttp ? "noopener noreferrer" : undefined}
                          data-spec-ref={
                            tr.toRef?.startsWith("spec://")
                              ? tr.toRef
                              : undefined
                          }
                          data-focus-src-key={`nonui-${tr.index}`}
                          data-trigger={tr.trigger}
                        >
                          {inner}
                        </Link>
                      );
                    }
                    return (
                      <div
                        key={tr.index}
                        className="flow-nonui-chip"
                        data-focus-src-key={`nonui-${tr.index}`}
                        data-trigger={tr.trigger}
                      >
                        {inner}
                      </div>
                    );
                  }
                  return (
                    <Button
                      key={tr.index}
                      type="button"
                      className="flow-nonui-chip"
                      data-focus-goto={tr.to}
                      data-focus-src-key={`nonui-${tr.index}`}
                      data-trigger={tr.trigger}
                    >
                      {inner}
                    </Button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="flow-focus-footer-actions">
            <Button
              type="button"
              className="filter-pill"
              data-focus-show-map={initialScreen.id}
            >
              マップで表示
            </Button>
            <Button
              type="button"
              className="filter-pill"
              data-focus-open-drawer={initialScreen.id}
            >
              右ドロワー詳細
            </Button>
            {initialScreen.refHref ? (
              (() => {
                const isHttpRef = isHttpReference(initialScreen.refHref);
                return (
                  <Link
                    className="flow-focus-spec-link"
                    href={initialScreen.refHref}
                    target={isHttpRef ? "_blank" : undefined}
                    rel={isHttpRef ? "noopener noreferrer" : undefined}
                    data-spec-ref={
                      initialScreen.ref?.startsWith("spec://")
                        ? initialScreen.ref
                        : undefined
                    }
                  >
                    {isHttpRef ? "外部リンク" : "詳細仕様"}:{" "}
                    {initialScreen.refLabel} ↗
                  </Link>
                );
              })()
            ) : initialScreen.refLabel ? (
              <span className="flow-focus-code-ref">
                実装参照: <code>{initialScreen.refLabel}</code>
              </span>
            ) : null}
          </div>
        </article>

        <section
          className="flow-focus-col flow-focus-out-col"
          aria-label="遷移先の画面"
        >
          {outgoing.length === 0 ? (
            <>
              <h4 className="flow-focus-col-title">遷移先（0件）</h4>
              <p className="flow-focus-empty">
                この画面からの遷移先はありません。
              </p>
            </>
          ) : (
            <>
              {uiOutgoing.length > 0 && (
                <div className="flow-focus-out-group">
                  <h4 className="flow-focus-col-title">
                    画面操作による遷移先（{uiOutgoing.length}件）
                  </h4>
                  <div className="flow-focus-cards">
                    {uiOutgoing.map((tr, idx) =>
                      renderOutgoingCard(tr, `ui-${tr.index}`, idx),
                    )}
                  </div>
                </div>
              )}
              {nonUiOutgoing.length > 0 && (
                <div className="flow-focus-out-group">
                  <h4 className="flow-focus-col-title">
                    画面外トリガーによる遷移先（{nonUiOutgoing.length}件）
                  </h4>
                  <div className="flow-focus-cards">
                    {nonUiOutgoing.map((tr) =>
                      renderOutgoingCard(tr, `nonui-${tr.index}`, null),
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function ScreenFlowMatrixView({
  block,
  areaModel,
  titles,
  href,
  resolveLink,
  resolveImage,
  hidden,
}: {
  block: Flow;
  areaModel: ScreenFlowAreaModel;
  titles: ReadonlyMap<string, string>;
  href: (id: string) => string;
  resolveLink: ResolveLink;
  resolveImage?: (asset: string) => string;
  hidden: boolean;
}) {
  const hasAreas = areaModel.areas.length > 0;
  const hasAsset = Boolean(
    resolveImage &&
      block.screens.some(
        (s) => s.asset && specAssetContentTypeForFilename(s.asset) !== null,
      ),
  );
  const hasRef = block.screens.some((s) => s.ref);
  return (
    <div
      className="flow-matrix-view"
      data-flow-matrix=""
      hidden={hidden || undefined}
    >
      <div className="scroll">
        <table aria-label={`${block.title}（画面一覧）`}>
          <thead>
            <tr>
              <th scope="col">画面</th>
              {hasAreas && <th scope="col">領域</th>}
              <th scope="col">概要・パス</th>
              {hasAsset && <th scope="col">プレビュー</th>}
              {hasRef && <th scope="col">詳細仕様</th>}
            </tr>
          </thead>
          <tbody>
            {block.screens.map((screen) => {
              const areaId = areaModel.areaByScreenId.get(screen.id);
              const areaTitle = areaId
                ? areaModel.areaTitleById.get(areaId)
                : undefined;
              return (
                <tr
                  key={screen.id}
                  data-matrix-screen={screen.id}
                  data-screen-area={areaId}
                  data-screen-kind={screen.kind}
                  data-screen-scope={screen.scope ?? "local"}
                  data-roles={screen.roles?.join(",")}
                >
                  <th scope="row" className="row-key">
                    <Link href={href(screen.id)}>{screen.title}</Link>
                    <div>
                      <code>{screen.id}</code>
                      {screen.scope === "shared" && (
                        <>
                          {" "}
                          <span className="flow-hub-tag">
                            {screenScopeLabels.shared}
                          </span>
                        </>
                      )}
                      {screen.kind && (
                        <>
                          {" "}
                          <span className="spec-badge subtle">
                            {screenKindLabels[screen.kind]}
                          </span>
                        </>
                      )}
                      {screen.progress && (
                        <>
                          {" "}
                          <span
                            className={`spec-badge progress-${screen.progress}`}
                          >
                            {screenProgressLabels[screen.progress]}
                          </span>
                        </>
                      )}
                    </div>
                  </th>
                  {hasAreas && <td>{areaTitle ?? "未分類"}</td>}
                  <td>
                    {screen.path && (
                      <div>
                        <code>{screen.path}</code>
                      </div>
                    )}
                    {screen.summary ?? screen.preview?.body ?? "—"}
                  </td>
                  {hasAsset && (
                    <td>
                      {screen.asset &&
                      resolveImage &&
                      specAssetContentTypeForFilename(screen.asset) !== null ? (
                        <img
                          className="attachment flow-matrix-thumb"
                          src={resolveImage(screen.asset)}
                          alt={screen.preview?.heading ?? screen.title}
                          loading="lazy"
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                  {hasRef && (
                    <td>
                      {screen.ref ? (
                        <ReferenceLink
                          icon="specs"
                          href={screen.ref}
                          resolveLink={resolveLink}
                          label="画面詳細仕様を確認"
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="scroll">
        <table aria-label={`${block.title}（遷移一覧表）`}>
          <thead>
            <tr>
              <th scope="col">遷移元</th>
              <th scope="col">操作・条件</th>
              <th scope="col">遷移先</th>
              <th scope="col">種別</th>
            </tr>
          </thead>
          <tbody>
            {block.transitions.map((t, idx) => (
              <tr
                key={idx}
                data-matrix-edge={String(idx)}
                data-from={t.from}
                data-to={t.to ?? ""}
                data-tone={t.tone ?? "normal"}
              >
                <td>
                  <Link href={href(t.from)}>
                    {titles.get(t.from) ?? t.from}
                  </Link>
                </td>
                <td>
                  {t.trigger && t.trigger !== "ui" && (
                    <>
                      <span
                        className="flow-trigger-badge"
                        data-trigger={t.trigger}
                      >
                        {screenTransitionTriggerLabels[t.trigger]}
                      </span>{" "}
                    </>
                  )}
                  {t.action ? (
                    <>
                      <strong>{t.action}</strong> — {t.condition}
                    </>
                  ) : (
                    t.condition
                  )}
                </td>
                <td>
                  {t.to ? (
                    <Link href={href(t.to)}>{titles.get(t.to) ?? t.to}</Link>
                  ) : t.to_ref ? (
                    <ReferenceLink
                      icon="specs"
                      href={t.to_ref}
                      resolveLink={resolveLink}
                      label={formatExternalTargetLabel(t.to_ref, t.to_title)}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <span
                    className={`spec-badge ${t.tone === "error" ? "warning" : "subtle"}`}
                  >
                    {transitionToneLabels[t.tone ?? "normal"] ?? "通常遷移"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ScreenFlowBlock({
  block,
  resolveLink,
  resolveImage,
  scope,
}: {
  block: Flow;
  resolveLink: ResolveLink;
  resolveImage?: (asset: string) => string;
  scope?: string;
}) {
  const prefix = scopedBlockPrefix(block.id, scope);
  const anchor = (id: string) => scopedAnchorId("screen", block.id, id, scope);
  const anchorPrefix = `screen:${prefix}:`;
  const href = (id: string) => resolveLink(`#${anchor(id)}`);

  const areaModel = useMemo(() => resolveScreenFlowAreas(block), [block]);
  const hasMultiArea = areaModel.areas.length >= 2;
  const defaultView = resolveDefaultScreenFlowView(
    block,
    areaModel.areas.length,
  );
  const initialScreenId = block.initial ?? block.screens[0]?.id ?? "";
  const initialAreaId =
    (initialScreenId && areaModel.areaByScreenId.get(initialScreenId)) ||
    areaModel.areas[0]?.id ||
    "";

  const flatLayout = useMemo(
    () => (hasMultiArea ? null : arrangeFlatScreenFlow(block, resolveLink)),
    [block, hasMultiArea, resolveLink],
  );
  const multiLayouts = useMemo(
    () =>
      hasMultiArea
        ? buildMultiAreaScreenFlowLayouts(block, areaModel, resolveLink)
        : null,
    [block, areaModel, hasMultiArea, resolveLink],
  );

  const titles = new Map(block.screens.map((s) => [s.id, s.title]));
  const hasErrorTone = block.transitions.some((t) => t.tone === "error");
  const hasOverlay = block.screens.some(
    (s) => s.kind === "modal" || s.kind === "drawer" || s.kind === "dialog",
  );
  const hasHubs = block.screens.some((s) => s.scope === "shared");
  const showSearch = block.screens.length >= SCREEN_FLOW_SEARCH_MIN_SCREENS;

  const { inspectorPayload, areaEdgeInspectors, clientRecords, journeys } =
    useMemo(() => {
      const localHref = (id: string) =>
        resolveLink(`#${scopedAnchorId("screen", block.id, id, scope)}`);
      return {
        inspectorPayload: buildScreenFlowInspectorPayload(
          block,
          resolveLink,
          localHref,
          resolveImage,
        ),
        areaEdgeInspectors: hasMultiArea
          ? buildScreenFlowAreaEdgeInspectors(block, areaModel, localHref)
          : {},
        clientRecords: buildScreenFlowClientRecords(
          block,
          areaModel,
          resolveLink,
          localHref,
          resolveImage,
        ),
        journeys: (block.journeys ?? []).map((j) => ({
          id: j.id,
          title: j.title,
          steps: resolveJourneySteps(block, j.id),
        })),
      };
    }, [block, scope, hasMultiArea, areaModel, resolveLink, resolveImage]);

  const flowElementKey = useMemo(() => {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    const feed = (val: unknown): void => {
      if (val === null || val === undefined) {
        h1 = Math.imul(h1 ^ 0x7f, 0x01000193);
        return;
      }
      const t = typeof val;
      if (t === "string") {
        const s = val as string;
        for (let i = 0; i < s.length; i++) {
          const c = s.charCodeAt(i);
          h1 = Math.imul(h1 ^ c, 0x01000193);
          h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
        }
        h1 = Math.imul(h1 ^ 0x1f, 0x01000193);
        return;
      }
      if (t === "number" || t === "boolean") {
        feed(String(val));
        return;
      }
      if (Array.isArray(val)) {
        h1 = Math.imul(h1 ^ val.length, 0x01000193);
        for (let i = 0; i < val.length; i++) feed(val[i]);
        return;
      }
      if (t === "object") {
        const obj = val as Record<string, unknown>;
        for (const k in obj) {
          if (!Object.hasOwn(obj, k)) continue;
          feed(k);
          feed(obj[k]);
        }
      }
    };
    feed(scope ?? "");
    feed(block);
    return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
  }, [scope, block]);

  const viewOptions: readonly (readonly [ScreenFlowView, string])[] =
    hasMultiArea
      ? [
          ["overview", screenFlowViewLabels.overview],
          ["interactive", screenFlowViewLabels.interactive],
          ["focus", screenFlowViewLabels.focus],
          ["matrix", screenFlowViewLabels.matrix],
        ]
      : [
          ["interactive", "画面遷移マップ"],
          ["focus", screenFlowViewLabels.focus],
          ["matrix", screenFlowViewLabels.matrix],
        ];

  const initialAreaLayout =
    hasMultiArea && multiLayouts
      ? (multiLayouts.byArea[initialAreaId] ??
        Object.values(multiLayouts.byArea)[0])
      : undefined;

  const printScreenById = useMemo(
    () => new Map(block.screens.map((s) => [s.id, s])),
    [block.screens],
  );
  const printJourneyById = useMemo(
    () => new Map((block.journeys ?? []).map((j) => [j.id, j])),
    [block.journeys],
  );

  return createElement(
    "jiku-screen-flow",
    {
      key: flowElementKey,
      "data-history-key": `flow:${prefix}`,
      "data-prefix": prefix,
      "data-initial": initialScreenId,
      "data-default-view": defaultView,
      "data-view": defaultView,
      "data-has-areas": hasMultiArea ? "true" : "false",
      "data-initial-area": hasMultiArea ? initialAreaId : "",
      "data-print-compact-flow":
        block.screens.length <= PRINT_COMPACT_FLOW_MAX_SCREENS
          ? "true"
          : "false",
    },
    <>
      <script
        type="application/json"
        data-screen-flow-data=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript({
            blockId: block.id,
            prefix,
            anchorPrefix,
            initial: initialScreenId,
            hasAreas: hasMultiArea,
            initialArea: initialAreaId,
            areas: areaModel.areas,
            areaEdges: areaModel.areaEdges,
            screens: clientRecords.screens,
            screenOrder: clientRecords.screenOrder,
            transitions: clientRecords.transitions,
            journeys,
            inspector: inspectorPayload,
            areaEdgeInspectors,
            layouts: multiLayouts,
          }),
        }}
      />
      <div
        className="interactive-toolbar flow-toolbar"
        data-flow-toolbar=""
        hidden
      >
        <fieldset className="filter-group">
          <legend className="visually-hidden">表示切替</legend>
          <div className="filter-pills">
            {viewOptions.map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-flow-view={mode}
                aria-pressed={defaultView === mode ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>
        {showSearch && (
          <div className="flow-search-wrap" data-flow-search-wrap="">
            <Input
              type="search"
              className="flow-search-input"
              data-flow-search=""
              placeholder="画面を検索（名前・ID・パス・領域）"
              aria-label="画面を検索"
            />
            <section
              className="flow-search-results"
              data-flow-search-results=""
              aria-label="検索候補"
              hidden
            />
          </div>
        )}
        {hasHubs && (
          <label className="filter-toggle">
            <Input type="checkbox" data-flow-hide-hubs="" />
            <span>共通ハブを隠す</span>
          </label>
        )}
        {hasErrorTone && (
          <label className="filter-toggle">
            <Input type="checkbox" data-flow-hide-errors="" />
            <span>エラー遷移を隠す</span>
          </label>
        )}
        {hasOverlay && (
          <label className="filter-toggle">
            <Input type="checkbox" data-flow-hide-overlays="" />
            <span>モーダル等を隠す</span>
          </label>
        )}
      </div>
      {journeys.length > 0 && (
        <div className="flow-journey-bar" data-flow-journey-bar="" hidden>
          <span className="flow-journey-label">代表ジャーニー</span>
          <div className="filter-pills">
            {journeys.map((j, idx) => (
              <Button
                key={j.id}
                type="button"
                className="filter-pill"
                data-journey-select={j.id}
                aria-pressed={idx === 0 ? "true" : "false"}
              >
                {j.title}
              </Button>
            ))}
          </div>
          <div className="flow-journey-controls">
            <Button type="button" className="filter-pill" data-journey-play="">
              ▶ 再生
            </Button>
            <Button type="button" className="filter-pill" data-journey-step="">
              次へ
            </Button>
            <Button type="button" className="filter-pill" data-journey-stop="">
              停止
            </Button>
          </div>
          <span
            className="flow-journey-status"
            data-journey-status=""
            role="status"
            aria-live="polite"
          />
        </div>
      )}
      {hasMultiArea && multiLayouts && (
        <ScreenFlowOverviewCanvas
          block={block}
          areaModel={areaModel}
          overview={multiLayouts.overview}
          prefix={prefix}
          hidden={defaultView !== "overview"}
        />
      )}
      {hasMultiArea && (
        <div
          className="flow-map-scope-bar"
          data-flow-map-chrome=""
          hidden={defaultView !== "interactive" || undefined}
        >
          <fieldset className="flow-scope-group">
            <legend className="visually-hidden">表示する領域</legend>
            <div className="flow-scope-pills">
              <Button
                type="button"
                className="filter-pill"
                data-flow-area="__all__"
                aria-pressed="false"
              >
                全領域（{block.screens.length}画面）
              </Button>
              {areaModel.areas.map((area) => (
                <Button
                  key={area.id}
                  type="button"
                  className="filter-pill"
                  data-flow-area={area.id}
                  data-area-color={String(area.colorIndex)}
                  aria-pressed={area.id === initialAreaId ? "true" : "false"}
                >
                  {area.title} ({area.screenCount})
                </Button>
              ))}
            </div>
          </fieldset>
          <div className="flow-zoom-controls" data-flow-zoom-controls="">
            <label
              className="filter-toggle flow-cross-toggle"
              data-flow-cross-toggle-wrap=""
              hidden
            >
              <Input type="checkbox" data-flow-show-cross="" defaultChecked />
              <span>領域間の線</span>
            </label>
            <Button
              type="button"
              className="filter-pill"
              data-flow-zoom="out"
              aria-label="縮小"
            >
              −
            </Button>
            <span className="flow-zoom-label" data-flow-zoom-label="">
              100%
            </span>
            <Button
              type="button"
              className="filter-pill"
              data-flow-zoom="in"
              aria-label="拡大"
            >
              ＋
            </Button>
            <Button type="button" className="filter-pill" data-flow-zoom="fit">
              全体表示
            </Button>
          </div>
        </div>
      )}
      <div
        className="flow-legend"
        data-flow-map-chrome=""
        hidden={defaultView !== "interactive" || undefined}
      >
        <span>遷移元</span>
        <span>遷移先</span>
        {hasErrorTone && <span className="flow-legend-error">エラー遷移</span>}
        {hasMultiArea && (
          <span className="flow-legend-portal">他領域・外部ポータル</span>
        )}
        <span className="flow-legend-hint">
          画面クリックで右ドロワー詳細を表示
        </span>
      </div>
      {hasMultiArea && initialAreaLayout ? (
        <ScreenFlowAreaCanvas
          areaLayout={initialAreaLayout}
          screensById={clientRecords.screens}
          prefix={prefix}
          anchor={anchor}
          href={href}
          hidden={defaultView !== "interactive"}
        />
      ) : flatLayout ? (
        <ScreenFlowFlatCanvas
          block={block}
          layoutData={flatLayout}
          prefix={prefix}
          anchor={anchor}
          href={href}
          hidden={defaultView !== "interactive"}
        />
      ) : null}
      <ScreenFlowFocusPanel
        initialScreen={clientRecords.screens[initialScreenId]}
        screensById={clientRecords.screens}
        transitions={clientRecords.transitions}
        hasAreas={hasMultiArea}
        hidden={defaultView !== "focus"}
      />
      <ScreenFlowMatrixView
        block={block}
        areaModel={areaModel}
        titles={titles}
        href={href}
        resolveLink={resolveLink}
        resolveImage={resolveImage}
        hidden={defaultView !== "matrix"}
      />
      {journeys.length > 0 && (
        <div
          className="jiku-print-expansion"
          data-print-expansion="screen-flow-journeys"
        >
          <div className="jiku-print-expansion-head">
            <span className="jiku-print-expansion-badge">
              代表ジャーニー展開
            </span>
            <strong>
              主要ユースケースの画面遷移ステップ（全 {journeys.length} 経路）
            </strong>
          </div>
          <div className="jiku-print-journey-list">
            {journeys.map((journey) => {
              const sourceJourney = printJourneyById.get(journey.id);
              return (
                <div
                  key={journey.id}
                  className="jiku-print-journey-card"
                  data-print-journey-id={journey.id}
                >
                  <div className="jiku-print-journey-title">
                    <span>{journey.title}</span>
                    {sourceJourney?.description && (
                      <span className="jiku-print-journey-desc">
                        {sourceJourney.description}
                      </span>
                    )}
                  </div>
                  <ol className="jiku-print-journey-steps">
                    {journey.steps.map((step, idx) => {
                      const screen = printScreenById.get(step.screenId);
                      const nextStep = journey.steps[idx + 1];
                      const tr =
                        nextStep?.edgeIndex !== null &&
                        nextStep?.edgeIndex !== undefined
                          ? block.transitions[nextStep.edgeIndex]
                          : undefined;
                      const triggerLabel = tr?.trigger
                        ? screenTransitionTriggerLabels[tr.trigger]
                        : undefined;
                      const arrowLabel = tr
                        ? tr.action || tr.condition || triggerLabel || ""
                        : "";
                      const isError = tr?.tone === "error";
                      return (
                        <li
                          key={`${journey.id}-${idx}`}
                          className="jiku-print-journey-step-wrap"
                        >
                          <div className="jiku-print-journey-node">
                            <span className="jiku-print-step-num">
                              {idx + 1}
                            </span>
                            <div className="jiku-print-journey-node-text">
                              <strong>{step.screenTitle}</strong>
                              {screen?.path && <code>{screen.path}</code>}
                            </div>
                          </div>
                          {nextStep && (
                            <div
                              className={`jiku-print-journey-arrow${isError ? " is-error" : ""}`}
                            >
                              <span aria-hidden="true">→</span>
                              {arrowLabel && <span>{arrowLabel}</span>}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>,
  );
}
