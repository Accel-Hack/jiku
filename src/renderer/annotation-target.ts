/** Positions use rendered text offsets or coordinates relative to the figure. */
export type AnnotationTarget =
  | { kind: "text"; label: string; element: number; offset: number }
  | { kind: "node"; label: string; figure: number; key: string }
  | { kind: "point"; label: string; figure: number; x: number; y: number };
export type Annotation = { blockId: string | null; target: AnnotationTarget };

export const annotationTextSelector =
  "[data-jiku-annotation], .document-cover h1, .document-cover .lead, .section-heading, p, li, th, td, pre, dt, dd, h3, h4, blockquote";
export const annotationFigureSelector =
  ".diagram-canvas,.cluster-overview-stage,.flow-graph,.flow-overview-graph,.flow-focus-img-stage,svg:not(svg svg), img.attachment, figure img";
export const annotationNodeAttributes = [
  "data-diagram-node",
  "data-screen",
  "data-er-ov-card",
  "data-er-ov-edge",
  "data-er-ov-badge",
  "data-job-ov-card",
  "data-job-ov-edge",
  "data-job-ov-badge",
  "data-overview-area",
  "data-area-edge",
  "data-area-edge-btn",
  "data-diagram-edge",
  "data-diagram-edge-label",
  "data-edge-index",
  "data-portal-key",
] as const;
export const annotationNodeSelector = annotationNodeAttributes
  .map((attr) => `[${attr}]`)
  .join(",");
export const annotationExcludedSelector =
  ".cover-actions,.cover-meta,.diagram-actions,.doc-lens-bar,.diagram-toolbar,.block-comments,[data-annotation-ui],input,textarea,select,[contenteditable=true]";
export const annotationFocusableSelector = [
  ".document-cover :is([data-jiku-annotation], h1, .lead)",
  "section[id][data-block-type] :is([data-jiku-annotation], .section-heading, p, li, th, td, pre, dt, dd, h3, h4, blockquote)",
  `section[id][data-block-type] :is(${annotationNodeSelector})`,
  "section[id][data-block-type] :is(.diagram-canvas,.cluster-overview-stage,.flow-graph,.flow-overview-graph,.flow-focus-img-stage,img.attachment,figure img)",
].join(", ");

const textSelector = annotationTextSelector;
const figureSelector = annotationFigureSelector;
const nodeAttributes = annotationNodeAttributes;
const nodeSelector = annotationNodeSelector;
const excluded = annotationExcludedSelector;

export function isAnnotationControl(el: Element): boolean {
  const button = el.closest("button");
  return Boolean(
    el.closest(excluded) || (button && !button.matches(nodeSelector)),
  );
}
const isControl = isAnnotationControl;
function within(scope: Element, selector: string) {
  return Array.from(scope.querySelectorAll(selector)).filter(
    (el) => !isControl(el),
  );
}
function scopeOf(el: Element, sheet: Element) {
  const scope = el.closest("section[id][data-block-type],.document-cover");
  return scope && sheet.contains(scope) ? scope : null;
}
function readText(
  el: Element,
  scope: Element,
  range?: Range,
): Annotation | null {
  const element = within(scope, textSelector).indexOf(el);
  const name = range?.toString() ?? el.textContent ?? "";
  if (element < 0 || !name.trim()) return null;
  let offset = 0;
  if (range) {
    const prefix = range.cloneRange();
    prefix.selectNodeContents(el);
    prefix.setEnd(range.startContainer, range.startOffset);
    offset = prefix.toString().length;
  }
  return {
    blockId: scope.id || null,
    target: { kind: "text", label: name.slice(0, 1000), element, offset },
  };
}
export function selectedAnnotation(sheet: Element): Annotation | null {
  const sel = sheet.ownerDocument.getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0),
    common = range.commonAncestorContainer;
  const el = (
    common instanceof Element ? common : common.parentElement
  )?.closest(textSelector);
  if (!el || isControl(el)) return null;
  const scope = scopeOf(el, sheet);
  return scope ? readText(el, scope, range) : null;
}
function diagramLabel(el: Element) {
  const index = el.getAttribute("data-diagram-edge-label");
  const edge =
    index === null
      ? el
      : el
          .closest("svg")
          ?.querySelector(`[data-diagram-edge="${CSS.escape(index)}"]`);
  return (
    el.getAttribute("data-diagram-label") ??
    edge?.getAttribute("data-diagram-label") ??
    null
  );
}
function nodeKey(el: Element) {
  const from = el.getAttribute("data-from"),
    to = el.getAttribute("data-to") || el.getAttribute("data-ext-to");
  if (from || to)
    return JSON.stringify([
      el.hasAttribute("data-diagram-edge-label") ? "edge-label" : "edge",
      from,
      to,
      diagramLabel(el),
      el.getAttribute("data-portal-key"),
    ]);
  const attr = nodeAttributes.find((a) => el.hasAttribute(a));
  return attr ? attr + ":" + el.getAttribute(attr) : "";
}
export function clickedAnnotation(
  sheet: Element,
  el: Element,
  x: number,
  y: number,
): Annotation | null {
  const scope = scopeOf(el, sheet);
  if (!scope || isControl(el)) return null;
  // HTML cards and SVG edges can share one rendered diagram surface.
  const figure =
    el.closest(".cluster-overview-stage,.flow-graph,.flow-overview-graph") ??
    el.closest(figureSelector);
  const blockId = scope.id || null;
  if (figure) {
    const index = within(scope, figureSelector).indexOf(figure);
    if (index < 0 || blockId === null) return null;
    const node = el.closest(nodeSelector);
    if (node) {
      const key = nodeKey(node);
      const label =
        diagramLabel(node) ||
        node.getAttribute("aria-label") ||
        node.getAttribute("title") ||
        node
          .querySelector("strong,.flow-area-card-title")
          ?.textContent?.trim() ||
        node.getAttribute("data-diagram-node") ||
        [node.getAttribute("data-from"), node.getAttribute("data-to")]
          .filter(Boolean)
          .join(" → ") ||
        key;
      return {
        blockId,
        target: {
          kind: "node",
          key,
          figure: index,
          label: label.slice(0, 1000),
        },
      };
    }
    const box = figure.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    const fx = clamp((x - box.left) / box.width),
      fy = clamp((y - box.top) / box.height);
    return {
      blockId,
      target: {
        kind: "point",
        figure: index,
        x: fx,
        y: fy,
        label: `図 ${index + 1}（左から ${Math.round(fx * 100)}%、上から ${Math.round(fy * 100)}%）`,
      },
    };
  }
  const text = el.closest(textSelector);
  return text ? readText(text, scope) : null;
}
export function locateAnnotation(
  sheet: Element,
  { blockId, target }: Annotation,
) {
  const scope =
    blockId === null
      ? sheet.querySelector(".document-cover")
      : sheet.querySelector(
          `section[data-block-type][id="${CSS.escape(blockId)}"]`,
        );
  if (!scope) return null;
  if (target.kind === "text") {
    const el = within(scope, textSelector)[target.element];
    if (
      !el ||
      el.textContent?.slice(
        target.offset,
        target.offset + target.label.length,
      ) !== target.label
    )
      return null;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let offset = 0,
      started = false;
    while (walker.nextNode()) {
      const n = walker.currentNode,
        end = offset + (n.textContent?.length ?? 0);
      if (!started && end > target.offset) {
        range.setStart(n, target.offset - offset);
        started = true;
      }
      const last = target.offset + target.label.length;
      if (started && end >= last) {
        range.setEnd(n, last - offset);
        return range.getClientRects()[0] ?? null;
      }
      offset = end;
    }
    return null;
  }
  const fig = within(scope, figureSelector)[target.figure];
  if (!fig) return null;
  if (target.kind === "node")
    return (
      Array.from(fig.querySelectorAll(nodeSelector))
        .find((el) => nodeKey(el) === target.key)
        ?.getBoundingClientRect() ?? null
    );
  const box = fig.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  return new DOMRect(
    box.left + target.x * box.width,
    box.top + target.y * box.height,
    1,
    1,
  );
}
