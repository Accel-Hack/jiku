import {
  COLOR_TOKENS,
  type EdgeTone,
  SEMANTIC_COLORS,
  type StyleVisualSpec,
} from "./tokens";

export type Point = { x: number; y: number };

// biome-ignore lint/suspicious/noControlCharactersInRegex: XML 1.0 forbids these control chars in SVG documents.
const XML_ILLEGAL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g;

export function escapeXml(value: string): string {
  return value
    .replace(XML_ILLEGAL_CHARS, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const DATA_ATTR_NAME = /^data-[a-z][a-z0-9-]*$/;

export function formatDataAttrs(
  attrs?: Readonly<Record<string, string | undefined>>,
): string {
  if (!attrs) return "";
  let out = "";
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || !DATA_ATTR_NAME.test(key)) continue;
    out += ` ${key}="${escapeXml(value)}"`;
  }
  return out;
}

function charWidthRatio(code: number): number {
  if (
    (code >= 0x3000 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0xac00 && code <= 0xd7af)
  ) {
    return 1.02;
  }
  if (code === 0x20 || code === 0x69 || code === 0x6c || code === 0x49) {
    return 0.34;
  }
  if (code >= 0x41 && code <= 0x5a) return 0.68;
  if (code >= 0x30 && code <= 0x39) return 0.6;
  if (code === 0x6d || code === 0x77 || code === 0x4d || code === 0x57) {
    return 0.84;
  }
  return 0.56;
}

export function measureTextWidth(text: string, fontSize = 14): number {
  let sum = 0;
  for (const ch of text) {
    sum += charWidthRatio(ch.codePointAt(0) ?? 0x41) * fontSize;
  }
  return Math.ceil(sum);
}

/**
 * Wraps long labels cleanly without splitting short Japanese labels awkwardly.
 * Short labels stay on a single line; long labels wrap near `maxWidth`.
 */
export function wrapLabel(
  text: string,
  maxWidth: number,
  fontSize = 14,
): string[] {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [""];
  const explicitLines = normalized.split("\n");
  const lines: string[] = [];
  for (const raw of explicitLines) {
    if (measureTextWidth(raw, fontSize) <= maxWidth) {
      lines.push(raw);
      continue;
    }
    let current = "";
    let currentWidth = 0;
    const chars = Array.from(raw);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i] ?? "";
      const w = charWidthRatio(ch.codePointAt(0) ?? 0x41) * fontSize;
      if (current && currentWidth + w > maxWidth) {
        // Avoid stranding a single trailing character on the last line.
        const remaining = chars.slice(i).join("");
        if (
          chars.length - i === 1 &&
          measureTextWidth(current + remaining, fontSize) <=
            maxWidth + fontSize * 1.1
        ) {
          current += remaining;
          break;
        }
        lines.push(current);
        current = ch;
        currentWidth = w;
      } else {
        current += ch;
        currentWidth += w;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [""];
}

export function renderMultilineText(options: {
  x: number;
  y: number;
  lines: readonly string[];
  fontSize?: number;
  lineHeight?: number;
  fontWeight?: number | string;
  fill: string;
  anchor?: "start" | "middle" | "end";
  fontFamily?: string;
}): string {
  const {
    x,
    y,
    lines,
    fontSize = 14,
    lineHeight = Math.round(fontSize * 1.38),
    fontWeight = 600,
    fill,
    anchor = "middle",
    fontFamily,
  } = options;
  const familyAttr = fontFamily
    ? ` font-family="${escapeXml(fontFamily)}"`
    : "";
  if (lines.length === 1) {
    return `<text x="${round(x)}" y="${round(y + fontSize * 0.35)}" text-anchor="${anchor}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}"${familyAttr}>${escapeXml(lines[0] ?? "")}</text>`;
  }
  const totalHeight = (lines.length - 1) * lineHeight;
  const firstY = y - totalHeight / 2 + fontSize * 0.35;
  const tspans = lines
    .map(
      (line, index) =>
        `<tspan x="${round(x)}"${index === 0 ? ` y="${round(firstY)}"` : ` dy="${lineHeight}"`}>${escapeXml(line)}</tspan>`,
    )
    .join("");
  return `<text x="${round(x)}" y="${round(firstY)}" text-anchor="${anchor}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}"${familyAttr}>${tspans}</text>`;
}

export function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function renderSharedDefs(
  uid: string,
  spec: StyleVisualSpec,
  extraDefs: readonly string[] = [],
): string {
  const defs: string[] = [];
  if (spec.useShadow) {
    defs.push(
      `<filter id="sh-${uid}" x="-10%" y="-16%" width="120%" height="146%">` +
        `<feDropShadow dx="0" dy="${spec.shadowDy}" stdDeviation="${spec.shadowBlur}" flood-color="${COLOR_TOKENS.ink}" flood-opacity="${spec.shadowOpacity}" />` +
        `</filter>`,
    );
  }
  const marker = (idSuffix: string, color: string) => {
    if (spec.arrow === "filled") {
      return (
        `<marker id="arr-${idSuffix}-${uid}" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
        `<path d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.5 5 Z" fill="${color}" />` +
        `</marker>`
      );
    }
    return (
      `<marker id="arr-${idSuffix}-${uid}" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
      `<path d="M 1.5 1.5 L 8 5 L 1.5 8.5" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />` +
      `</marker>`
    );
  };
  defs.push(marker("main", spec.lineStroke));
  defs.push(marker("muted", spec.lineReturnStroke));
  defs.push(marker("ok", SEMANTIC_COLORS.okAccent));
  defs.push(marker("warn", SEMANTIC_COLORS.warnAccent));
  defs.push(...extraDefs);
  return `<defs>${defs.join("")}</defs>`;
}

export function resolveEdgeStyle(
  spec: StyleVisualSpec,
  tone: EdgeTone,
  dashed = false,
): {
  stroke: string;
  markerIdSuffix: "main" | "muted" | "ok" | "warn";
  pillFill: string;
  pillStroke: string;
  pillText: string;
  dotColor?: string;
  dashAttr: string;
} {
  if (spec.id === "soft" && tone === "ok") {
    return {
      stroke: SEMANTIC_COLORS.okAccent,
      markerIdSuffix: "ok",
      pillFill: SEMANTIC_COLORS.okBg,
      pillStroke: SEMANTIC_COLORS.okBorder,
      pillText: SEMANTIC_COLORS.okText,
      dashAttr: dashed ? ' stroke-dasharray="5 3"' : "",
    };
  }
  if (spec.id === "soft" && tone === "warn") {
    return {
      stroke: SEMANTIC_COLORS.warnAccent,
      markerIdSuffix: "warn",
      pillFill: SEMANTIC_COLORS.warnBg,
      pillStroke: SEMANTIC_COLORS.warnBorder,
      pillText: SEMANTIC_COLORS.warnText,
      dashAttr: dashed ? ' stroke-dasharray="5 3"' : "",
    };
  }
  if (spec.id === "warm_note" && tone === "warn") {
    return {
      stroke: spec.lineStroke,
      markerIdSuffix: "main",
      pillFill: SEMANTIC_COLORS.warmWarnPill,
      pillStroke: spec.pillStroke,
      pillText: spec.pillTextColor,
      dashAttr: ' stroke-dasharray="5 3"',
    };
  }
  if (spec.id === "editorial" && tone !== "neutral") {
    return {
      stroke: dashed ? spec.lineReturnStroke : spec.lineStroke,
      markerIdSuffix: dashed ? "muted" : "main",
      pillFill: spec.pillFill,
      pillStroke: spec.pillStroke,
      pillText: spec.pillTextColor,
      dotColor:
        tone === "warn" ? SEMANTIC_COLORS.warnAccent : COLOR_TOKENS.accent,
      dashAttr: dashed ? ' stroke-dasharray="5 3"' : "",
    };
  }
  if (spec.id === "blueprint" && tone === "warn") {
    return {
      stroke: spec.lineReturnStroke,
      markerIdSuffix: "muted",
      pillFill: spec.pillFill,
      pillStroke: COLOR_TOKENS.accentMuted,
      pillText: COLOR_TOKENS.muted,
      dashAttr: ' stroke-dasharray="5 3"',
    };
  }
  return {
    stroke: dashed ? spec.lineReturnStroke : spec.lineStroke,
    markerIdSuffix: dashed ? "muted" : "main",
    pillFill: spec.pillFill,
    pillStroke: spec.pillStroke,
    pillText: spec.pillTextColor,
    dashAttr: dashed ? ' stroke-dasharray="5 3"' : "",
  };
}

export function renderClippedCard(options: {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  clipId: string;
  fill: string;
  stroke: string;
  strokeWidth?: number;
  leftAccentColor?: string;
  topAccentColor?: string;
  blueprintTag?: string;
  blueprintHeaderFill?: string;
  filterId?: string;
  innerSvg: string;
  defsOut: string[];
}): string {
  const {
    x,
    y,
    width,
    height,
    rx,
    clipId,
    fill,
    stroke,
    strokeWidth = 1.3,
    leftAccentColor,
    topAccentColor,
    blueprintTag,
    blueprintHeaderFill,
    filterId,
    innerSvg,
    defsOut,
  } = options;
  defsOut.push(
    `<clipPath id="${clipId}"><rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${rx}" /></clipPath>`,
  );
  const fills: string[] = [
    `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" fill="${fill}" />`,
  ];
  if (blueprintTag) {
    fills.push(
      `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="20" fill="${blueprintHeaderFill ?? COLOR_TOKENS.surfaceTinted}" />`,
      `<line x1="${round(x)}" y1="${round(y + 20)}" x2="${round(x + width)}" y2="${round(y + 20)}" stroke="${COLOR_TOKENS.border}" stroke-width="1" />`,
    );
  } else {
    if (leftAccentColor) {
      fills.push(
        `<rect x="${round(x)}" y="${round(y)}" width="5" height="${round(height)}" fill="${leftAccentColor}" />`,
      );
    }
    if (topAccentColor) {
      fills.push(
        `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="4" fill="${topAccentColor}" />`,
      );
    }
  }
  const filterAttr = filterId ? ` filter="url(#${filterId})"` : "";
  const tagText = blueprintTag
    ? `<text x="${round(x + 10)}" y="${round(y + 14)}" font-size="11" font-family="ui-monospace, monospace" fill="${COLOR_TOKENS.muted}">${escapeXml(blueprintTag)}</text>`
    : "";
  return (
    `<g${filterAttr}>` +
    `<g clip-path="url(#${clipId})">${fills.join("")}</g>` +
    `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${rx}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" />` +
    tagText +
    innerSvg +
    `</g>`
  );
}

export function renderDecisionShape(options: {
  cx: number;
  cy: number;
  width: number;
  height: number;
  spec: StyleVisualSpec;
  lines: readonly string[];
  tag?: string;
  filterId?: string;
}): string {
  const { cx, cy, width, height, spec, lines, tag, filterId } = options;
  const x = cx - width / 2;
  const y = cy - height / 2;
  const filterAttr = filterId ? ` filter="url(#${filterId})"` : "";
  if (spec.decisionShape === "capsule") {
    const r = Math.min(height / 2, 28);
    const diamondX = x + 22;
    const textX = cx + 10;
    return (
      `<g${filterAttr}>` +
      `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${round(r)}" fill="${spec.decisionFill}" stroke="${spec.decisionStroke}" stroke-width="1.5" />` +
      `<rect x="${round(diamondX - 6)}" y="${round(cy - 6)}" width="12" height="12" rx="2.5" transform="rotate(45 ${round(diamondX)} ${round(cy)})" fill="${COLOR_TOKENS.accent}" />` +
      renderMultilineText({
        x: textX,
        y: cy,
        lines,
        fontSize: 14,
        fontWeight: 700,
        fill: spec.textColor,
      }) +
      `</g>`
    );
  }
  if (spec.decisionShape === "chamfer") {
    const c = 12;
    const pts = (
      [
        [x + c, y],
        [x + width - c, y],
        [x + width, y + c],
        [x + width, y + height - c],
        [x + width - c, y + height],
        [x + c, y + height],
        [x, y + height - c],
        [x, y + c],
      ] as const
    )
      .map(([px, py]) => `${round(px)},${round(py)}`)
      .join(" ");
    const tagSvg = tag
      ? `<text x="${round(cx)}" y="${round(y + 18)}" text-anchor="middle" font-size="11" font-family="ui-monospace, monospace" fill="${COLOR_TOKENS.accent}">${escapeXml(tag)}</text>`
      : "";
    return (
      `<g${filterAttr}>` +
      `<polygon points="${pts}" fill="${spec.decisionFill}" stroke="${spec.decisionStroke}" stroke-width="1.6" />` +
      tagSvg +
      renderMultilineText({
        x: cx,
        y: tag ? cy + 8 : cy,
        lines,
        fontSize: 14,
        fontWeight: 700,
        fill: spec.textColor,
      }) +
      `</g>`
    );
  }
  // Sleek horizontal hexagon (Editorial & Warm Note)
  const tip = 15;
  const d =
    `M ${round(x + tip)} ${round(y)} ` +
    `L ${round(x + width - tip)} ${round(y)} ` +
    `L ${round(x + width)} ${round(cy)} ` +
    `L ${round(x + width - tip)} ${round(y + height)} ` +
    `L ${round(x + tip)} ${round(y + height)} ` +
    `L ${round(x)} ${round(cy)} Z`;
  const diamondX = x + tip + 12;
  const diamondFill =
    spec.id === "warm_note" ? COLOR_TOKENS.cardBg : COLOR_TOKENS.surfaceTinted;
  return (
    `<g${filterAttr}>` +
    `<path d="${d}" fill="${spec.decisionFill}" stroke="${spec.decisionStroke}" stroke-width="1.4" stroke-linejoin="round" />` +
    `<rect x="${round(diamondX - 5)}" y="${round(cy - 5)}" width="10" height="10" rx="2" transform="rotate(45 ${round(diamondX)} ${round(cy)})" fill="${diamondFill}" stroke="${spec.decisionStroke}" stroke-width="1.2" />` +
    renderMultilineText({
      x: cx + 9,
      y: cy,
      lines,
      fontSize: 14,
      fontWeight: 600,
      fill: spec.textColor,
    }) +
    `</g>`
  );
}

export function measurePillLabel(options: {
  label: string;
  spec: StyleVisualSpec;
  tone?: EdgeTone;
  dashed?: boolean;
}): { width: number; height: number } {
  const { label, spec, tone = "neutral", dashed = false } = options;
  const style = resolveEdgeStyle(spec, tone, dashed);
  const fontSize = 12;
  const lines = wrapLabel(label, 220, fontSize);
  const maxLineWidth = Math.max(
    ...lines.map((line) => measureTextWidth(line, fontSize)),
  );
  const hasDot = Boolean(style.dotColor) && lines.length === 1;
  const padX = hasDot ? 16 : 12;
  const width = Math.max(44, maxLineWidth + padX * 2 + (hasDot ? 8 : 0));
  const height = lines.length === 1 ? 24 : lines.length * 16 + 10;
  return { width, height };
}

export function renderPillLabel(options: {
  cx: number;
  cy: number;
  label: string;
  spec: StyleVisualSpec;
  tone?: EdgeTone;
  dashed?: boolean;
}): { svg: string; width: number; height: number } {
  const { cx, cy, label, spec, tone = "neutral", dashed = false } = options;
  const style = resolveEdgeStyle(spec, tone, dashed);
  const fontSize = 12;
  const lines = wrapLabel(label, 220, fontSize);
  const maxLineWidth = Math.max(
    ...lines.map((line) => measureTextWidth(line, fontSize)),
  );
  const hasDot = Boolean(style.dotColor) && lines.length === 1;
  const padX = hasDot ? 16 : 12;
  const width = Math.max(44, maxLineWidth + padX * 2 + (hasDot ? 8 : 0));
  const height = lines.length === 1 ? 24 : lines.length * 16 + 10;
  const x = cx - width / 2;
  const y = cy - height / 2;
  const rx = spec.id === "blueprint" ? 3 : Math.min(height / 2, 13);
  const dotSvg = hasDot
    ? `<circle cx="${round(x + 12)}" cy="${round(cy)}" r="3" fill="${style.dotColor}" />`
    : "";
  const textX = hasDot ? cx + 5 : cx;
  const fontFamily =
    spec.id === "blueprint" ? "ui-monospace, monospace" : undefined;
  const svg =
    `<g>` +
    `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${round(rx)}" fill="${style.pillFill}" stroke="${style.pillStroke}" stroke-width="1" />` +
    dotSvg +
    renderMultilineText({
      x: textX,
      y: cy,
      lines,
      fontSize,
      lineHeight: 16,
      fontWeight: 600,
      fill: style.pillText,
      fontFamily,
    }) +
    `</g>`;
  return { svg, width, height };
}

/**
 * Generates either a smooth cubic Bezier curve or a rounded orthogonal-ish polyline
 * through Dagre-computed waypoints so arrows look intentional and crisp.
 */
export function buildConnectorPath(
  points: readonly Point[],
  mode: "ortho" | "bezier",
): string {
  if (points.length === 0) return "";
  if (points.length === 1)
    return `M ${round(points[0]!.x)} ${round(points[0]!.y)}`;
  if (points.length === 2) {
    const [a, b] = points;
    return `M ${round(a!.x)} ${round(a!.y)} L ${round(b!.x)} ${round(b!.y)}`;
  }
  if (mode === "bezier") {
    let d = `M ${round(points[0]!.x)} ${round(points[0]!.y)}`;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i]!;
      const next = points[i + 1]!;
      const mx = (p.x + next.x) / 2;
      const my = (p.y + next.y) / 2;
      d += ` Q ${round(p.x)} ${round(p.y)} ${round(mx)} ${round(my)}`;
    }
    const last = points[points.length - 1]!;
    d += ` L ${round(last.x)} ${round(last.y)}`;
    return d;
  }
  // Rounded corner polyline for Editorial / Blueprint / Warm Note
  let d = `M ${round(points[0]!.x)} ${round(points[0]!.y)}`;
  const cornerRadius = 10;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1 || len2 < 1) {
      d += ` L ${round(curr.x)} ${round(curr.y)}`;
      continue;
    }
    const r = Math.min(cornerRadius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;
    d += ` L ${round(p1x)} ${round(p1y)} Q ${round(curr.x)} ${round(curr.y)} ${round(p2x)} ${round(p2y)}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${round(last.x)} ${round(last.y)}`;
  return d;
}

export function pointAtMidpoint(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  let total = 0;
  const lengths: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(
      points[i + 1]!.x - points[i]!.x,
      points[i + 1]!.y - points[i]!.y,
    );
    lengths.push(len);
    total += len;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!;
    if (acc + len >= half && len > 0) {
      const ratio = (half - acc) / len;
      return {
        x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * ratio,
        y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * ratio,
      };
    }
    acc += len;
  }
  return points[Math.floor(points.length / 2)]!;
}

export function wrapSvgDocument(
  width: number,
  height: number,
  body: string,
): string {
  const w = Math.ceil(width);
  const h = Math.ceil(height);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ` +
    `style="font-family:${COLOR_TOKENS.font};">` +
    body +
    `</svg>`
  );
}
