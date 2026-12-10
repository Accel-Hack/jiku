import type { SpecDocument } from "@jiku-lang/jiku/document";
import { Button, Link } from "@jiku-lang/jiku/ui";
import { memo, useMemo } from "react";
import {
  buildDocumentLensMetadata,
  type DocumentOverlayExternalMetrics,
} from "../document-lenses-model";
import { serializeJsonForScript } from "../inspector-model";

const readerLensOptions = [
  ["all", "すべて"],
  ["pm", "PM・企画"],
  ["qa", "QA・検証"],
  ["dev", "開発・実装"],
] as const;

export const DocumentLensBar = memo(function DocumentLensBar({
  spec,
  overlayMetrics,
}: {
  spec: SpecDocument;
  overlayMetrics?: DocumentOverlayExternalMetrics;
}) {
  const meta = useMemo(
    () =>
      spec.blocks.length === 0
        ? null
        : buildDocumentLensMetadata(spec, overlayMetrics),
    [spec, overlayMetrics],
  );
  if (!meta) return null;
  const hasProgressOverlay =
    meta.totals.screensWithProgress > 0 || meta.totals.todoTotal > 0;
  const hasAnyOverlay =
    hasProgressOverlay ||
    meta.totals.missingFields > 0 ||
    meta.totals.openComments > 0 ||
    meta.totals.openQuestions > 0;
  if (
    spec.blocks.length < 2 &&
    meta.roles.length === 0 &&
    !hasAnyOverlay &&
    meta.lineage.length < 2
  ) {
    return null;
  }

  return (
    <div className="doc-lens-bar" data-doc-lenses="" hidden>
      <script
        type="application/json"
        data-doc-lens-meta=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(meta),
        }}
      />
      <div className="doc-lens-row">
        <fieldset className="filter-group doc-lens-group">
          <legend className="doc-lens-label">読む視点</legend>
          <div className="filter-pills">
            {readerLensOptions.map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                className="filter-pill"
                data-doc-lens-btn={mode}
                aria-pressed={mode === "all" ? "true" : "false"}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>

        {meta.roles.length > 0 && (
          <fieldset className="filter-group doc-lens-group">
            <legend className="doc-lens-label">ロール視点</legend>
            <div className="filter-pills">
              <Button
                type="button"
                className="filter-pill"
                data-doc-role-btn=""
                aria-pressed="true"
              >
                全ロール
              </Button>
              {meta.roles.map((role) => (
                <Button
                  key={role.id}
                  type="button"
                  className="filter-pill"
                  data-doc-role-btn={role.id}
                  aria-pressed="false"
                >
                  {role.label}
                </Button>
              ))}
            </div>
          </fieldset>
        )}

        {hasAnyOverlay && (
          <fieldset className="filter-group doc-lens-group">
            <legend className="doc-lens-label">オーバーレイ</legend>
            <div className="filter-pills">
              <Button
                type="button"
                className="filter-pill"
                data-doc-overlay-btn="none"
                aria-pressed="true"
              >
                なし
              </Button>
              {hasProgressOverlay && (
                <Button
                  type="button"
                  className="filter-pill"
                  data-doc-overlay-btn="progress"
                  aria-pressed="false"
                >
                  進捗
                </Button>
              )}
              {meta.totals.missingFields > 0 && (
                <Button
                  type="button"
                  className="filter-pill"
                  data-doc-overlay-btn="missing"
                  aria-pressed="false"
                >
                  未記載 ({meta.totals.missingFields})
                </Button>
              )}
              {meta.totals.openComments > 0 && (
                <Button
                  type="button"
                  className="filter-pill"
                  data-doc-overlay-btn="comments"
                  aria-pressed="false"
                >
                  指摘 ({meta.totals.openComments})
                </Button>
              )}
              {meta.totals.openQuestions > 0 && (
                <Button
                  type="button"
                  className="filter-pill"
                  data-doc-overlay-btn="questions"
                  aria-pressed="false"
                >
                  未決 ({meta.totals.openQuestions})
                </Button>
              )}
            </div>
          </fieldset>
        )}
        {(meta.lineage.length >= 2 || spec.blocks.length >= 2) && (
          <div className="doc-lens-group doc-lens-actions">
            {meta.lineage.length >= 2 && (
              <Button
                type="button"
                className="filter-pill"
                data-doc-lineage-toggle=""
                aria-expanded="false"
              >
                データの一生（{meta.lineage.length}段階）
              </Button>
            )}
            {spec.blocks.length >= 2 && (
              <Button
                type="button"
                className="filter-pill"
                data-doc-present-toggle=""
                aria-pressed="false"
              >
                プレゼン表示
              </Button>
            )}
          </div>
        )}
      </div>
      {meta.lineage.length >= 2 && (
        <div className="doc-lineage-panel" data-doc-lineage-panel="" hidden>
          <ol
            className="doc-lineage-track"
            aria-label="この仕様書におけるデータの一生"
          >
            {meta.lineage.map((stage) => (
              <li key={stage.key} className="doc-lineage-stage">
                <span className="doc-lineage-stage-label">{stage.label}</span>
                <div className="doc-lineage-chips">
                  {stage.blocks.map((b) => (
                    <Link
                      key={b.id}
                      href={`#${b.id}`}
                      className="doc-lineage-chip"
                      data-lineage-jump={b.id}
                    >
                      {b.title}
                    </Link>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div
        className="doc-lens-status"
        data-doc-lens-status=""
        role="status"
        aria-live="polite"
        hidden
      />
    </div>
  );
});
