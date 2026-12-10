import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  defaultDiagramTonePrefix,
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
} from "@jiku-lang/jiku/catalog-helpers";
import type { FieldNumberingPlan } from "@jiku-lang/jiku/field-numbering";
import { parseSpecReference } from "@jiku-lang/jiku/spec-link";
import { Button, Link } from "@jiku-lang/jiku/ui";
import { renderMermaidSourceToSvgTemplate } from "../../diagram-renderer";
import { useDiagramStyle } from "../../diagram-style-context";
import {
  injectHtmlFieldBadges,
  sanitizeHtmlMockSource,
} from "../../html-mock";
import {
  buildDiagramInspectorPayload,
  type DiagramInspectorPayload,
  serializeJsonForScript,
} from "../../inspector-model";
import { extractHtmlMockActions } from "../../screen-flow-model";
import { useMemo } from "react";
import {
  externalLinkProps,
  type ResolveLink,
  resolveExtendedRef,
} from "../reader-links";

const identityResolveLink: ResolveLink = (href) => href;

export function ImageBlock({
  block,
  src,
  resolveLink,
}: {
  block: BlockOf<"image">;
  src: string;
  resolveLink: ResolveLink;
}) {
  const image = (
    <img
      className="attachment"
      src={src}
      alt={block.alt}
      loading="lazy"
      decoding="async"
    />
  );
  return (
    <figure>
      {block.annotations ? (
        <div className="annotated-image-frame">
          <div className="annotated-image">
            {image}
            {block.annotations.map((a) => {
              const resolved = resolveExtendedRef(a.ref, resolveLink);
              if (
                resolved.kind === "code" ||
                resolved.kind === "unsafe" ||
                resolved.kind === "ref-plain"
              ) {
                const suffix =
                  resolved.kind === "code"
                    ? ` (${resolved.formatted})`
                    : resolved.kind === "ref-plain"
                      ? ` (${a.ref})`
                      : "";
                return (
                  <span
                    key={a.number}
                    role="img"
                    className={
                      resolved.kind === "ref-plain"
                        ? "annotation-code external-ref-plain"
                        : "annotation-code"
                    }
                    style={{ left: `${a.x}%`, top: `${a.y}%` }}
                    title={`${a.title}${suffix}`}
                    aria-label={`${a.number} ${a.title}${suffix}`}
                    data-annot-num={String(a.number)}
                    data-external-ref={
                      resolved.kind === "ref-plain" ? a.ref : undefined
                    }
                  >
                    {a.number}
                  </span>
                );
              }
              const external = resolved.kind === "http";
              const isExternalRef = resolved.kind === "ref";
              const specRef =
                !external && !isExternalRef && parseSpecReference(a.ref)
                  ? a.ref
                  : undefined;
              return (
                <Link
                  key={a.number}
                  data-annot-num={String(a.number)}
                  data-spec-ref={specRef}
                  data-external-ref={isExternalRef ? a.ref : undefined}
                  href={resolved.href}
                  style={{ left: `${a.x}%`, top: `${a.y}%` }}
                  title={
                    external || isExternalRef
                      ? `${a.title} (${a.ref})`
                      : a.title
                  }
                  aria-label={`${a.number} ${a.title}`}
                  {...externalLinkProps(external)}
                >
                  {a.number}
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        image
      )}
      {block.caption && <figcaption>{block.caption}</figcaption>}
    </figure>
  );
}
const defaultMermaidLabelPattern = /["#%&;<>`\\|]/g;

function hashDiagramFigureKey(parts: readonly string[]): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      const code = part.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 0x01000193);
      h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b);
    }
    h1 = Math.imul(h1 ^ 0x1f, 0x01000193);
    h2 = Math.imul(h2 ^ 0x1f, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

// Numeric entity escapes are swapped for single PUA glyphs before Mermaid parses
// a generated diagram (when `generatedLabels` is enabled) and restored into SVG
// text nodes afterward, preserving exact authored punctuation without triggering
// Mermaid grammar, markdown strings, or HTML tag stripping.
export function encodeMermaidLabel(
  value: string,
  pattern: RegExp = defaultMermaidLabelPattern,
) {
  return value
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(pattern, (c) => `#${c.charCodeAt(0)};`)
    .replace(/(direction)\s+(?=(?:TB|TD|BT|RL|LR))/gi, "$1#32;");
}

export function DiagramBlock({
  block,
  generatedLabels = false,
  svgTemplate,
  inspector,
  resolveLink,
  tonePrefix,
}: {
  block: BlockOf<"diagram">;
  generatedLabels?: boolean;
  svgTemplate?: string;
  inspector?: DiagramInspectorPayload;
  resolveLink?: ResolveLink;
  tonePrefix?: string;
}) {
  const diagramStyle = useDiagramStyle();
  const rawTonePrefix = block.display?.tone_prefix ?? tonePrefix;
  const resolvedTonePrefix =
    rawTonePrefix &&
    rawTonePrefix.length <= diagramTonePrefixMaxLength &&
    diagramTonePrefixPattern.test(rawTonePrefix)
      ? rawTonePrefix
      : undefined;
  const resolvedSvgTemplate = useMemo(
    () =>
      svgTemplate !== undefined
        ? svgTemplate
        : renderMermaidSourceToSvgTemplate(block.source, diagramStyle),
    [svgTemplate, block.source, diagramStyle],
  );
  const resolvedInspector = useMemo(
    () =>
      inspector ??
      (block.nodes || block.edges
        ? buildDiagramInspectorPayload(block, resolveLink ?? identityResolveLink)
        : undefined),
    [inspector, block, resolveLink],
  );
  return (
    <figure
      key={hashDiagramFigureKey([
        diagramStyle,
        block.source,
        block.description ?? block.title,
        resolvedTonePrefix ?? defaultDiagramTonePrefix,
      ])}
      className="diagram"
      data-diagram-style={diagramStyle}
      data-diagram-kind={block.source.trimStart().split(/\s+/, 1)[0]}
      data-tone-prefix={resolvedTonePrefix}
    >
      <section className="diagram-canvas" aria-label={block.title}>
        <pre
          data-mermaid=""
          data-diagram-svg={resolvedSvgTemplate || undefined}
          data-generated-labels={generatedLabels ? "" : undefined}
          data-alt={block.description ?? block.title}
        >
          {block.source}
        </pre>
      </section>
      {resolvedInspector && (
        <script
          type="application/json"
          data-diagram-inspector=""
          // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
          dangerouslySetInnerHTML={{
            __html: serializeJsonForScript(resolvedInspector),
          }}
        />
      )}
      <figcaption>
        {block.description && <span>{block.description}</span>}
        <div className="diagram-actions">
          <Button
            icon="palette"
            type="button"
            className="diagram-theme"
            hidden
            aria-pressed="false"
            aria-label="図のダーク表示を切り替え"
          >
            ダーク表示
          </Button>
          <Button
            icon="expand"
            type="button"
            className="diagram-size"
            hidden
            aria-pressed="false"
          >
            原寸表示
          </Button>
        </div>
      </figcaption>
    </figure>
  );
}

const HTML_MOCK_CSP_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";

function wrapSanitizedHtmlMockSrcDoc(
  safeSource: string,
  fieldNumbering?: Pick<FieldNumberingPlan, "labels" | "names">,
): string {
  const badgedSource =
    fieldNumbering && fieldNumbering.labels.size > 0
      ? injectHtmlFieldBadges(
          safeSource,
          fieldNumbering.labels,
          fieldNumbering.names,
        )
      : safeSource;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_MOCK_CSP_POLICY}">${badgedSource}`;
}

export function buildHtmlMockSrcDoc(
  source: string,
  fieldNumbering?: Pick<FieldNumberingPlan, "labels" | "names">,
): string {
  return wrapSanitizedHtmlMockSrcDoc(
    sanitizeHtmlMockSource(source),
    fieldNumbering,
  );
}

export function HtmlBlock({
  block,
  resolveLink,
  fieldNumbering,
  fieldsTargetBlockId,
}: {
  block: BlockOf<"html">;
  resolveLink?: ResolveLink;
  fieldNumbering?: FieldNumberingPlan;
  fieldsTargetBlockId?: string;
}) {
  const { safeSource, actions } = useMemo(() => {
    const safe = sanitizeHtmlMockSource(block.source);
    return { safeSource: safe, actions: extractHtmlMockActions(safe) };
  }, [block.source]);
  const srcDoc = useMemo(
    () => wrapSanitizedHtmlMockSrcDoc(safeSource, fieldNumbering),
    [safeSource, fieldNumbering],
  );
  const fieldEntries = fieldNumbering?.entries ?? [];
  const targetBlockId = fieldsTargetBlockId ?? fieldNumbering?.fieldsBlockId;
  return (
    <figure className="html-mock-figure">
      <iframe
        title={block.title}
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
      />
      {fieldEntries.length > 0 && targetBlockId && (
        <nav
          className="html-mock-fields"
          aria-label="モック内の項目番号"
        >
          <span className="html-mock-actions-label">項目番号</span>
          {fieldEntries.map((entry) => {
            const href = `#${targetBlockId}.${entry.id}`;
            return (
              <Link
                key={entry.id}
                className="html-mock-field-chip"
                data-annot-num={entry.label}
                data-field-id={entry.id}
                href={resolveLink ? resolveLink(href) : href}
                title={`${entry.label} ${entry.name}`}
              >
                <span className="field-annot-badge" aria-hidden="true">
                  {entry.label}
                </span>
                <span>{entry.name}</span>
              </Link>
            );
          })}
        </nav>
      )}
      {actions.length > 0 && (
        <nav
          className="html-mock-actions"
          aria-label="モック内の宣言的アクション"
        >
          <span className="html-mock-actions-label">モック操作</span>
          {actions.map((action, idx) =>
            action.goto ? (
              <Button
                key={`goto-${idx}-${action.goto}`}
                icon="next"
                type="button"
                className="filter-pill"
                data-mock-goto={action.goto}
              >
                {action.label}
              </Button>
            ) : action.specRef ? (
              <Link
                key={`ref-${idx}-${action.specRef}`}
                icon="specs"
                className="filter-pill"
                data-mock-spec-ref={action.specRef}
                data-spec-ref={action.specRef}
                href={
                  resolveLink ? resolveLink(action.specRef) : action.specRef
                }
              >
                {action.label}
              </Link>
            ) : null,
          )}
        </nav>
      )}
      {block.description && <figcaption>{block.description}</figcaption>}
    </figure>
  );
}
