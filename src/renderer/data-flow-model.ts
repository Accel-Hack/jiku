import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import { dataFlowStageKindLabels } from "@jiku-lang/jiku/presentation";
import {
  escapeXml,
  measureTextWidth,
  round,
  sanitizeId,
} from "./diagram-renderer/svg-primitives";

type DataFlowBlock = Extract<BlockOf<"data_flow">, { mode: "pipeline" }>;
type DataFlowStage = DataFlowBlock["stages"][number];
type BatchScheduleBlock = {
  title: string;
  schedule?: string;
  timezone?: string;
};
type EventContractBlock = BlockOf<"event_contract">;

export type PayloadKeyDiff = {
  key: string;
  status: "added" | "modified" | "removed" | "unchanged";
  before?: string;
  after?: string;
};

export type StageTransitionDiff = {
  stageId: string;
  stageLabel: string;
  stageKind: DataFlowStage["kind"];
  stageKindLabel: string;
  format?: string;
  summary?: string;
  pii: boolean;
  encrypted: boolean;
  ref?: string;
  prevStageId?: string;
  prevStageLabel?: string;
  flowLabel?: string;
  protocol?: string;
  condition?: string;
  tone?: "normal" | "error" | "async";
  fields: string[];
  transforms: string[];
  addedFields: string[];
  removedFields: string[];
  keptFields: string[];
  sampleDiffs: PayloadKeyDiff[];
  sampleJson?: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatCompactValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Compute field-level and sample-level payload mutations between two consecutive data_flow stages.
 */
export function computeStagePayloadDiff(
  prevStage: DataFlowStage | undefined,
  currStage: DataFlowStage,
): {
  addedFields: string[];
  removedFields: string[];
  keptFields: string[];
  sampleDiffs: PayloadKeyDiff[];
} {
  const prevFields = prevStage?.fields ?? [];
  const currFields = currStage.fields ?? [];
  const prevSet = new Set(prevFields);
  const currSet = new Set(currFields);

  const addedFields = prevStage
    ? currFields.filter((f) => !prevSet.has(f))
    : [...currFields];
  const removedFields = prevStage
    ? prevFields.filter((f) => !currSet.has(f))
    : [];
  const keptFields = prevStage ? currFields.filter((f) => prevSet.has(f)) : [];

  const sampleDiffs: PayloadKeyDiff[] = [];
  const prevObj = isPlainObject(prevStage?.sample)
    ? prevStage.sample
    : undefined;
  const currObj = isPlainObject(currStage.sample)
    ? currStage.sample
    : undefined;

  if (currObj) {
    const keys = [
      ...new Set([
        ...(prevObj ? Object.keys(prevObj) : []),
        ...Object.keys(currObj),
      ]),
    ];
    for (const key of keys) {
      const hasPrev = prevObj ? Object.hasOwn(prevObj, key) : false;
      const hasCurr = Object.hasOwn(currObj, key);
      if (!prevObj) {
        sampleDiffs.push({
          key,
          status: "added",
          after: formatCompactValue(currObj[key]),
        });
      } else if (!hasPrev && hasCurr) {
        sampleDiffs.push({
          key,
          status: "added",
          after: formatCompactValue(currObj[key]),
        });
      } else if (hasPrev && !hasCurr) {
        sampleDiffs.push({
          key,
          status: "removed",
          before: formatCompactValue(prevObj[key]),
        });
      } else {
        const beforeStr = formatCompactValue(prevObj[key]);
        const afterStr = formatCompactValue(currObj[key]);
        sampleDiffs.push({
          key,
          status: beforeStr === afterStr ? "unchanged" : "modified",
          before: beforeStr,
          after: afterStr,
        });
      }
    }
  }

  return { addedFields, removedFields, keptFields, sampleDiffs };
}

/**
 * Build ordered stage transition steps with predecessor diffs for interactive playback.
 */
export function buildDataFlowSteps(
  block: DataFlowBlock,
): StageTransitionDiff[] {
  const stageMap = new Map(block.stages.map((s) => [s.id, s]));
  const incomingMap = new Map<string, DataFlowBlock["flows"][number]>();
  for (const flow of block.flows) {
    if (!incomingMap.has(flow.to)) {
      incomingMap.set(flow.to, flow);
    }
  }

  return block.stages.map((stage) => {
    const incoming = incomingMap.get(stage.id);
    const prevStage = incoming ? stageMap.get(incoming.from) : undefined;
    const diff = computeStagePayloadDiff(prevStage, stage);
    return {
      stageId: stage.id,
      stageLabel: stage.title,
      stageKind: stage.kind,
      stageKindLabel: dataFlowStageKindLabels[stage.kind],
      format: stage.format,
      summary: stage.summary,
      pii: Boolean(stage.pii),
      encrypted: Boolean(stage.encrypted),
      ref: stage.ref,
      prevStageId: prevStage?.id,
      prevStageLabel: prevStage?.title,
      flowLabel: incoming?.title,
      protocol: incoming?.protocol,
      condition: incoming?.condition,
      tone: incoming?.tone,
      fields: stage.fields ? [...stage.fields] : [],
      transforms: stage.transforms ? [...stage.transforms] : [],
      addedFields: diff.addedFields,
      removedFields: diff.removedFields,
      keptFields: diff.keptFields,
      sampleDiffs: diff.sampleDiffs,
      sampleJson:
        stage.sample !== undefined
          ? JSON.stringify(stage.sample, null, 2)
          : undefined,
    };
  });
}

function truncateSvgLabel(
  text: string,
  maxWidth: number,
  fontSize: number,
): string {
  if (measureTextWidth(text, fontSize) <= maxWidth) return text;
  const ellipsis = "…";
  const chars = [...text];
  let out = "";
  for (const ch of chars) {
    if (measureTextWidth(out + ch + ellipsis, fontSize) > maxWidth) break;
    out += ch;
  }
  return out + ellipsis;
}

type InlineDiagramVisuals = {
  style: DiagramStyle;
  cardRx: number;
  chipRx: number;
  cardFill: string;
  cardStroke: string;
  cardStrokeWidth: number;
  busFill: string;
  trackFill: string;
  pillFill: string;
  ink: string;
  muted: string;
  accent: string;
  edgeNormal: string;
  edgeAsync: string;
  edgeError: string;
  useShadow: boolean;
  shadowDy: number;
  shadowBlur: number;
  shadowOpacity: number;
  useBlueprintHeader: boolean;
  headerTint: string;
  connector: "ortho" | "bezier";
};

function resolveInlineDiagramVisuals(
  style: DiagramStyle = defaultDiagramStyle,
): InlineDiagramVisuals {
  const cardBg = "var(--theme-surface-elevated, var(--diagram-bg, #ffffff))";
  const ink = "var(--ink, #17241e)";
  const muted = "var(--quiet, #52665c)";
  const accent = "var(--accent, #206347)";
  const borderStrong = "var(--theme-border-strong, var(--line, #c8d6ce))";
  const border = "var(--line, #d6dfd7)";
  const surfaceTinted =
    "var(--theme-surface-tinted, var(--diagram-node, #eef3ef))";
  const edgeNormal = "var(--diagram-stroke, var(--accent, #4a6357))";
  const edgeAsync = "var(--diagram-tone-info-border, #5a5fa8)";
  const edgeError = "var(--diagram-tone-danger-border, #b83232)";

  switch (style) {
    case "blueprint":
      return {
        style,
        cardRx: 3,
        chipRx: 2,
        cardFill: cardBg,
        cardStroke: accent,
        cardStrokeWidth: 1.35,
        busFill: surfaceTinted,
        trackFill: surfaceTinted,
        pillFill: cardBg,
        ink,
        muted,
        accent,
        edgeNormal: accent,
        edgeAsync,
        edgeError,
        useShadow: false,
        shadowDy: 0,
        shadowBlur: 0,
        shadowOpacity: 0,
        useBlueprintHeader: true,
        headerTint: surfaceTinted,
        connector: "ortho",
      };
    case "soft":
      return {
        style,
        cardRx: 14,
        chipRx: 6,
        cardFill: cardBg,
        cardStroke: border,
        cardStrokeWidth: 1.25,
        busFill: surfaceTinted,
        trackFill: surfaceTinted,
        pillFill: cardBg,
        ink,
        muted,
        accent,
        edgeNormal: accent,
        edgeAsync,
        edgeError,
        useShadow: true,
        shadowDy: 4,
        shadowBlur: 5,
        shadowOpacity: 0.08,
        useBlueprintHeader: false,
        headerTint: surfaceTinted,
        connector: "bezier",
      };
    case "warm_note":
      return {
        style,
        cardRx: 8,
        chipRx: 4,
        cardFill: "#fffdf8",
        cardStroke: "#b89c78",
        cardStrokeWidth: 1.3,
        busFill: "#f5ece0",
        trackFill: "#f5ece0",
        pillFill: "#faf5eb",
        ink: "#3b2a19",
        muted: "#6e563a",
        accent: "#8f6f46",
        edgeNormal: "#8f6f46",
        edgeAsync: "#6d5d8c",
        edgeError: "#a93b3b",
        useShadow: true,
        shadowDy: 2,
        shadowBlur: 3,
        shadowOpacity: 0.07,
        useBlueprintHeader: false,
        headerTint: "#f5ece0",
        connector: "ortho",
      };
    case "classic":
      return {
        style,
        cardRx: 4,
        chipRx: 3,
        cardFill: cardBg,
        cardStroke: borderStrong,
        cardStrokeWidth: 1.15,
        busFill: surfaceTinted,
        trackFill: surfaceTinted,
        pillFill: cardBg,
        ink,
        muted,
        accent,
        edgeNormal,
        edgeAsync,
        edgeError,
        useShadow: false,
        shadowDy: 0,
        shadowBlur: 0,
        shadowOpacity: 0,
        useBlueprintHeader: false,
        headerTint: surfaceTinted,
        connector: "ortho",
      };
    default:
      return {
        style: "editorial",
        cardRx: 10,
        chipRx: 4,
        cardFill: cardBg,
        cardStroke: borderStrong,
        cardStrokeWidth: 1.25,
        busFill: surfaceTinted,
        trackFill: surfaceTinted,
        pillFill: cardBg,
        ink,
        muted,
        accent,
        edgeNormal,
        edgeAsync,
        edgeError,
        useShadow: true,
        shadowDy: 2,
        shadowBlur: 3,
        shadowOpacity: 0.06,
        useBlueprintHeader: false,
        headerTint: surfaceTinted,
        connector: "bezier",
      };
  }
}

function stageAccentColorFor(
  kind: DataFlowStage["kind"],
  visuals: InlineDiagramVisuals,
): string {
  switch (kind) {
    case "input":
    case "output":
      return visuals.accent;
    case "api":
      return "var(--diagram-tone-info-border, #2b5d8a)";
    case "transform":
      return "#6b4c9a";
    case "store":
      return visuals.style === "warm_note"
        ? "#7b5c34"
        : "var(--diagram-stroke, #1f5f5b)";
    case "queue":
      return "var(--diagram-tone-warning-border, #8a5a19)";
    case "external":
      return visuals.muted;
  }
}

/**
 * Render a theme- & diagram-style-aware, strictly non-overlapping left-to-right SVG diagram for a `data_flow` block.
 */
export function buildDataFlowSvg(
  block: DataFlowBlock,
  diagramStyle: DiagramStyle = defaultDiagramStyle,
): string {
  const visuals = resolveInlineDiagramVisuals(diagramStyle);
  const uid = `df_${sanitizeId(block.id)}`;
  const shadowId = `df-sh-${uid}`;
  const stages = block.stages;
  const flows = block.flows;

  // Assign topological columns safely (cycles fall back to authoring order)
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const s of stages) {
    inDegree.set(s.id, 0);
    outgoing.set(s.id, []);
  }
  for (const f of flows) {
    if (f.from === f.to) continue;
    outgoing.get(f.from)?.push(f.to);
    inDegree.set(f.to, (inDegree.get(f.to) ?? 0) + 1);
  }

  const colOf = new Map<string, number>();
  const queue: string[] = [];
  for (const s of stages) {
    if ((inDegree.get(s.id) ?? 0) === 0) {
      colOf.set(s.id, 0);
      queue.push(s.id);
    }
  }
  const visited = new Set<string>();
  while (queue.length > 0) {
    const curr = queue.shift();
    if (!curr || visited.has(curr)) continue;
    visited.add(curr);
    const currCol = colOf.get(curr) ?? 0;
    for (const next of outgoing.get(curr) ?? []) {
      const prevBest = colOf.get(next) ?? 0;
      if (currCol + 1 > prevBest) colOf.set(next, currCol + 1);
      const rem = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, rem);
      if (rem <= 0) queue.push(next);
    }
  }
  for (const [idx, s] of stages.entries()) {
    if (!colOf.has(s.id)) colOf.set(s.id, idx);
  }

  // Group stages into columns while preserving authored order within each column
  const columns = new Map<number, DataFlowStage[]>();
  let maxCol = 0;
  for (const s of stages) {
    const col = colOf.get(s.id) ?? 0;
    if (col > maxCol) maxCol = col;
    const list = columns.get(col) ?? [];
    list.push(s);
    columns.set(col, list);
  }

  const padX = 28;
  const padY = 26;
  const cardW = 212;
  const cardH = 104;
  const colGap = 112;
  const rowGap = 34;

  let maxRows = 1;
  for (const list of columns.values()) {
    if (list.length > maxRows) maxRows = list.length;
  }

  const totalW = padX * 2 + (maxCol + 1) * cardW + Math.max(0, maxCol) * colGap;
  const contentH = maxRows * cardH + Math.max(0, maxRows - 1) * rowGap;
  const totalH = padY * 2 + contentH;

  const pos = new Map<string, { x: number; y: number }>();
  for (let c = 0; c <= maxCol; c++) {
    const list = columns.get(c) ?? [];
    const colH = list.length * cardH + Math.max(0, list.length - 1) * rowGap;
    const startY = padY + (contentH - colH) / 2;
    const x = padX + c * (cardW + colGap);
    list.forEach((stage, r) => {
      pos.set(stage.id, { x, y: startY + r * (cardH + rowGap) });
    });
  }

  // Count outgoing flows per source so fan-out edge pills never overlap vertically
  const outIndexMap = new Map<string, number>();
  const outCountMap = new Map<string, number>();
  for (const f of flows) {
    outCountMap.set(f.from, (outCountMap.get(f.from) ?? 0) + 1);
  }

  const edgeSvgs: string[] = [];
  flows.forEach((flow, idx) => {
    const fromPos = pos.get(flow.from);
    const toPos = pos.get(flow.to);
    if (!fromPos || !toPos) return;

    const fanCount = outCountMap.get(flow.from) ?? 1;
    const fanIdx = outIndexMap.get(flow.from) ?? 0;
    outIndexMap.set(flow.from, fanIdx + 1);

    const tone = flow.tone ?? "normal";
    const stroke =
      tone === "error"
        ? visuals.edgeError
        : tone === "async"
          ? visuals.edgeAsync
          : visuals.edgeNormal;
    const markerId =
      tone === "error"
        ? `arr-err-${uid}`
        : tone === "async"
          ? `arr-async-${uid}`
          : `arr-ok-${uid}`;
    const dash = tone === "async" ? ' stroke-dasharray="5 3"' : "";

    const x1 = fromPos.x + cardW;
    const y1 =
      fromPos.y +
      cardH / 2 +
      (fanCount > 1 ? (fanIdx - (fanCount - 1) / 2) * 16 : 0);
    const x2 = toPos.x;
    const y2 = toPos.y + cardH / 2;

    const dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
    const midX = (x1 + x2) / 2;
    const d =
      x2 >= x1
        ? visuals.connector === "ortho"
          ? `M ${round(x1)} ${round(y1)} L ${round(midX)} ${round(y1)} L ${round(midX)} ${round(y2)} L ${round(x2 - 2)} ${round(y2)}`
          : `M ${round(x1)} ${round(y1)} C ${round(x1 + dx)} ${round(y1)}, ${round(x2 - dx)} ${round(y2)}, ${round(x2 - 2)} ${round(y2)}`
        : `M ${round(fromPos.x + cardW / 2)} ${round(fromPos.y + cardH)} C ${round(fromPos.x + cardW / 2)} ${round(fromPos.y + cardH + 34)}, ${round(toPos.x + cardW / 2)} ${round(toPos.y + cardH + 34)}, ${round(toPos.x + cardW / 2)} ${round(toPos.y + cardH + 2)}`;

    const pillText = flow.title || flow.protocol || "";
    let pillSvg = "";
    if (pillText) {
      const display = truncateSvgLabel(pillText, Math.max(82, colGap - 16), 11);
      const pw = Math.min(colGap - 10, measureTextWidth(display, 11) + 16);
      const mx = x2 >= x1 ? (x1 + x2) / 2 : (fromPos.x + toPos.x + cardW) / 2;
      const my =
        x2 >= x1
          ? (y1 + y2) / 2 +
            (fanCount > 1 ? (fanIdx - (fanCount - 1) / 2) * 10 : -14)
          : Math.max(fromPos.y, toPos.y) + cardH + 20;
      const pillRx = visuals.style === "blueprint" ? 3 : 10;
      pillSvg =
        `<rect x="${round(mx - pw / 2)}" y="${round(my - 10)}" width="${round(pw)}" height="20" rx="${pillRx}" fill="${visuals.pillFill}" stroke="${stroke}" stroke-opacity="0.42" stroke-width="1" />` +
        `<text x="${round(mx)}" y="${round(my + 4)}" text-anchor="middle" font-size="11" font-weight="600" fill="${stroke}">${escapeXml(display)}</text>`;
    }

    edgeSvgs.push(
      `<g class="df-edge" data-diagram-edge="${idx}" data-df-edge="${idx}" data-from="${escapeXml(flow.from)}" data-to="${escapeXml(flow.to)}" data-df-tone="${tone}">` +
        `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.65"${dash} marker-end="url(#${markerId})" />` +
        pillSvg +
        `</g>`,
    );
  });

  const defsOut: string[] = [
    `<marker id="arr-ok-${uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 8 5 L 0 9 z" fill="${visuals.edgeNormal}" /></marker>`,
    `<marker id="arr-async-${uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 8 5 L 0 9 z" fill="${visuals.edgeAsync}" /></marker>`,
    `<marker id="arr-err-${uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 8 5 L 0 9 z" fill="${visuals.edgeError}" /></marker>`,
  ];
  if (visuals.useShadow) {
    defsOut.push(
      `<filter id="${shadowId}" x="-6%" y="-6%" width="112%" height="120%"><feDropShadow dx="0" dy="${visuals.shadowDy}" stdDeviation="${visuals.shadowBlur}" flood-color="#0f172a" flood-opacity="${visuals.shadowOpacity}" /></filter>`,
    );
  }

  const nodeSvgs: string[] = stages.map((stage, idx) => {
    const p = pos.get(stage.id) ?? { x: padX, y: padY };
    const accent = stageAccentColorFor(stage.kind, visuals);
    const clipId = `df-clip-${uid}-${idx}`;
    defsOut.push(
      `<clipPath id="${clipId}"><rect x="${round(p.x)}" y="${round(p.y)}" width="${cardW}" height="${cardH}" rx="${visuals.cardRx}" /></clipPath>`,
    );

    const kindLabel = dataFlowStageKindLabels[stage.kind];
    const titleText = truncateSvgLabel(stage.title, cardW - 28, 13.5);
    const fmtText = stage.format
      ? truncateSvgLabel(stage.format, cardW - 28, 11)
      : "";

    // Compact non-overlapping bottom chips
    const chips: { label: string; bg: string; fg: string }[] = [];
    if (stage.fields?.length) {
      chips.push({
        label: `${stage.fields.length}項目`,
        bg: visuals.trackFill,
        fg: visuals.ink,
      });
    }
    if (stage.pii) {
      chips.push({
        label: "PII",
        bg: "var(--diagram-tone-danger-bg, #fdecec)",
        fg: "var(--diagram-tone-danger-ink, #a92d2d)",
      });
    }
    if (stage.encrypted) {
      chips.push({
        label: "暗号化",
        bg: "var(--diagram-tone-info-bg, #edf2fb)",
        fg: "var(--diagram-tone-info-ink, #284d82)",
      });
    }

    let chipX = p.x + 14;
    const chipY = p.y + cardH - 26;
    const chipParts: string[] = [];
    for (const ch of chips) {
      const cw = measureTextWidth(ch.label, 10.5) + 14;
      if (chipX + cw > p.x + cardW - 10) break;
      chipParts.push(
        `<rect x="${round(chipX)}" y="${round(chipY)}" width="${round(cw)}" height="18" rx="${visuals.chipRx}" fill="${ch.bg}" />` +
          `<text x="${round(chipX + cw / 2)}" y="${round(chipY + 12.5)}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${ch.fg}">${escapeXml(ch.label)}</text>`,
      );
      chipX += cw + 6;
    }

    const stepBadge = `${idx + 1}. ${kindLabel}`;
    const shadowAttr = visuals.useShadow ? ` filter="url(#${shadowId})"` : "";
    const headerBand = visuals.useBlueprintHeader
      ? `<rect x="${round(p.x)}" y="${round(p.y)}" width="${cardW}" height="29" fill="${visuals.headerTint}" />` +
        `<line x1="${round(p.x)}" y1="${round(p.y + 29)}" x2="${round(p.x + cardW)}" y2="${round(p.y + 29)}" stroke="${visuals.cardStroke}" stroke-opacity="0.45" stroke-width="1" />`
      : `<rect x="${round(p.x)}" y="${round(p.y)}" width="${cardW}" height="4" fill="${accent}" />`;

    return (
      `<g class="df-node" tabindex="0" role="button" aria-label="${escapeXml(`${idx + 1}. ${stage.title}（${kindLabel}）`)}" ` +
      `data-diagram-node="${escapeXml(stage.id)}" data-df-stage="${escapeXml(stage.id)}" ` +
      `data-df-idx="${idx}" data-df-pii="${stage.pii ? "true" : "false"}" data-df-encrypted="${stage.encrypted ? "true" : "false"}" ` +
      `data-diagram-label="${escapeXml(stage.title)}">` +
      `<rect x="${round(p.x)}" y="${round(p.y)}" width="${cardW}" height="${cardH}" rx="${visuals.cardRx}" fill="${visuals.cardFill}"${shadowAttr} />` +
      `<g clip-path="url(#${clipId})">` +
      headerBand +
      `<text x="${round(p.x + 14)}" y="${round(p.y + 21)}" font-size="10.5" font-weight="700" fill="${accent}">${escapeXml(stepBadge)}</text>` +
      `<text x="${round(p.x + 14)}" y="${round(p.y + 45)}" font-size="13.5" font-weight="700" fill="${visuals.ink}">${escapeXml(titleText)}</text>` +
      (fmtText
        ? `<text x="${round(p.x + 14)}" y="${round(p.y + 62)}" font-size="11" fill="${visuals.muted}">${escapeXml(fmtText)}</text>`
        : "") +
      chipParts.join("") +
      `</g>` +
      `<rect class="df-node-frame" x="${round(p.x)}" y="${round(p.y)}" width="${cardW}" height="${cardH}" rx="${visuals.cardRx}" fill="none" stroke="${visuals.cardStroke}" stroke-width="${visuals.cardStrokeWidth}" />` +
      `</g>`
    );
  });

  const ariaLabel = block.entity
    ? `${block.title}（${block.entity}のデータ遷移図）`
    : `${block.title}（データ遷移図）`;

  return (
    `<svg class="df-svg" data-diagram-style="${visuals.style}" role="img" aria-label="${escapeXml(ariaLabel)}" ` +
    `viewBox="0 0 ${round(totalW)} ${round(totalH)}" width="${round(totalW)}" height="${round(totalH)}" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<defs>${defsOut.join("")}</defs>` +
    edgeSvgs.join("") +
    nodeSvgs.join("") +
    `</svg>`
  );
}

// ---------------------------------------------------------------------------
// Batch 24h Schedule Timeline SVG
// ---------------------------------------------------------------------------

export type ParsedBatchSchedule = {
  hours: number[];
  isHourly: boolean;
  label: string;
};

/**
 * Parse Japanese schedule prose or 5-field cron into 24-hour execution slot markers.
 */
export function parseBatchScheduleHours(
  schedule?: string,
): ParsedBatchSchedule | null {
  if (!schedule) return null;
  const text = schedule.trim();
  if (!text) return null;

  // Hourly Japanese expressions (e.g. "毎時00分", "毎時15分", "1時間ごと")
  if (/毎時|1\s*時間(?:毎|ごと|おき)/.test(text)) {
    const minMatch = text.match(/(\d{1,2})\s*分/);
    const offset = minMatch ? Math.min(59, Number(minMatch[1])) / 60 : 0;
    const hours = Array.from({ length: 24 }, (_, h) =>
      Number((h + offset).toFixed(2)),
    );
    return { hours, isHourly: true, label: text };
  }

  // Sub-hourly Japanese expressions (e.g. "5分毎", "15分ごと")
  if (/(\d+)\s*分(?:毎|ごと|おき)/.test(text)) {
    const hours = Array.from({ length: 24 }, (_, h) => h);
    return { hours, isHourly: true, label: text };
  }

  // Explicit HH:MM times (e.g. "毎日 02:00", "平日 09:00・18:30")
  const timeMatches = [...text.matchAll(/\b(\d{1,2}):(\d{2})\b/g)];
  if (timeMatches.length > 0) {
    const hours: number[] = [];
    for (const m of timeMatches) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        hours.push(Number((hh + mm / 60).toFixed(2)));
      }
    }
    if (hours.length > 0) {
      return {
        hours: [...new Set(hours)].sort((a, b) => a - b),
        isHourly: false,
        label: text,
      };
    }
  }

  // Standard 5-field cron: "M H * * *"
  const cron = text.match(
    /^([0-9*/,-]+)\s+([0-9*/,-]+)\s+[0-9*/,-]+\s+[0-9*/,-]+\s+[0-9*/,-]+$/,
  );
  if (cron) {
    const minField = cron[1] ?? "0";
    const hourField = cron[2] ?? "*";
    const minNum = /^\d+$/.test(minField) ? Math.min(59, Number(minField)) : 0;
    if (hourField === "*") {
      const hours = Array.from({ length: 24 }, (_, h) =>
        Number((h + minNum / 60).toFixed(2)),
      );
      return { hours, isHourly: true, label: text };
    }
    const stepMatch = hourField.match(/^\*\/(\d+)$/);
    if (stepMatch) {
      const step = Math.max(1, Number(stepMatch[1]));
      const hours: number[] = [];
      for (let h = 0; h < 24; h += step) {
        hours.push(Number((h + minNum / 60).toFixed(2)));
      }
      return { hours, isHourly: step === 1, label: text };
    }
    const parts = hourField.split(",");
    const hours: number[] = [];
    for (const p of parts) {
      if (/^\d+$/.test(p)) {
        const hh = Number(p);
        if (hh >= 0 && hh <= 23) {
          hours.push(Number((hh + minNum / 60).toFixed(2)));
        }
      }
    }
    if (hours.length > 0) {
      return {
        hours: [...new Set(hours)].sort((a, b) => a - b),
        isHourly: false,
        label: text,
      };
    }
  }

  return null;
}

/**
 * Render a compact, theme-aware, zero-overlap 24-hour execution timeline strip SVG for a scheduled job.
 */
export function buildBatchTimelineSvg(
  block: BatchScheduleBlock,
  diagramStyle: DiagramStyle = defaultDiagramStyle,
): string | null {
  const parsed = parseBatchScheduleHours(block.schedule);
  if (!parsed) return null;

  const visuals = resolveInlineDiagramVisuals(diagramStyle);
  const width = 660;
  const height = 74;
  const trackX = 24;
  const trackW = width - 48;
  const trackY = 26;
  const trackH = 18;
  const trackRx = visuals.style === "blueprint" ? 2 : 6;
  const slotRx = visuals.style === "blueprint" ? 1 : 3;

  const ticks: string[] = [];
  for (let h = 0; h <= 24; h += 3) {
    const x = trackX + (h / 24) * trackW;
    ticks.push(
      `<line x1="${round(x)}" y1="${trackY + trackH}" x2="${round(x)}" y2="${trackY + trackH + 5}" stroke="${visuals.cardStroke}" stroke-width="1" />` +
        `<text x="${round(x)}" y="${trackY + trackH + 18}" text-anchor="middle" font-size="10.5" fill="${visuals.muted}">${String(h).padStart(2, "0")}:00</text>`,
    );
  }

  const slots = parsed.hours.map((h) => {
    const x = trackX + (h / 24) * trackW;
    const slotW = parsed.isHourly ? 6 : 12;
    const clampedX = Math.max(trackX, Math.min(trackX + trackW - slotW, x));
    return `<rect x="${round(clampedX)}" y="${trackY + 2}" width="${slotW}" height="${trackH - 4}" rx="${slotRx}" fill="${visuals.accent}" fill-opacity="${parsed.isHourly ? "0.8" : "0.94"}" />`;
  });

  const caption = truncateSvgLabel(
    `${parsed.label}${block.timezone ? `（${block.timezone}）` : ""}`,
    trackW,
    11.5,
  );

  return (
    `<svg class="batch-timeline-svg" data-diagram-style="${visuals.style}" role="img" aria-label="${escapeXml(`${block.title} 24時間実行スケジュール: ${parsed.label}`)}" ` +
    `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">` +
    `<text x="${trackX}" y="16" font-size="11.5" font-weight="600" fill="${visuals.ink}">24時間実行タイムライン · ${escapeXml(caption)}</text>` +
    `<rect x="${trackX}" y="${trackY}" width="${trackW}" height="${trackH}" rx="${trackRx}" fill="${visuals.trackFill}" stroke="${visuals.cardStroke}" stroke-width="1" />` +
    slots.join("") +
    ticks.join("") +
    `</svg>`
  );
}

// ---------------------------------------------------------------------------
// Event Contract Pub/Sub Topology SVG
// ---------------------------------------------------------------------------

const deliveryBadgeText: Record<
  NonNullable<EventContractBlock["delivery_guarantee"]>,
  string
> = {
  at_least_once: "少なくとも1回",
  at_most_once: "最大1回",
  exactly_once: "厳密に1回",
};

const orderingBadgeText: Record<
  NonNullable<EventContractBlock["ordering"]>,
  string
> = {
  ordered: "順序保証あり",
  unordered: "順序保証なし",
  per_key: "キー別順序保証",
};

/**
 * Render a theme- & style-aware 3-card Pub/Sub topology SVG for an `event_contract` block.
 */
export function buildEventTopologySvg(
  block: EventContractBlock,
  diagramStyle: DiagramStyle = defaultDiagramStyle,
): string {
  const visuals = resolveInlineDiagramVisuals(diagramStyle);
  const uid = `ev_${sanitizeId(block.id)}`;
  const shadowId = `ev-sh-${uid}`;
  const width = 680;
  const height = 106;
  const cardY = 16;
  const cardH = 74;
  const leftX = 16;
  const sideW = 178;
  const busX = 248;
  const busW = 184;
  const rightX = 486;

  const prodLabel = truncateSvgLabel(block.producer, sideW - 24, 13);
  const evLabel = truncateSvgLabel(block.event_name, busW - 24, 12.5);
  const consLabel = truncateSvgLabel(block.consumer, sideW - 24, 13);
  const busSub = truncateSvgLabel(
    [
      block.delivery_guarantee
        ? deliveryBadgeText[block.delivery_guarantee]
        : undefined,
      block.ordering ? orderingBadgeText[block.ordering] : undefined,
    ]
      .filter(Boolean)
      .join(" · ") || "Event Bus",
    busW - 20,
    10.5,
  );

  const midY = cardY + cardH / 2;
  const shadowDef = visuals.useShadow
    ? `<filter id="${shadowId}" x="-6%" y="-6%" width="112%" height="120%"><feDropShadow dx="0" dy="${visuals.shadowDy}" stdDeviation="${visuals.shadowBlur}" flood-color="#0f172a" flood-opacity="${visuals.shadowOpacity}" /></filter>`
    : "";
  const shadowAttr = visuals.useShadow ? ` filter="url(#${shadowId})"` : "";
  const consumerAccent =
    visuals.style === "warm_note"
      ? "#6d5d8c"
      : "var(--diagram-tone-info-border, #2b5d8a)";

  return (
    `<svg class="event-topology-svg" data-diagram-style="${visuals.style}" role="img" aria-label="${escapeXml(`${block.event_name}: ${block.producer} から ${block.consumer} へのイベント配信図`)}" ` +
    `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><marker id="ev-arr-${uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 8 5 L 0 9 z" fill="${visuals.edgeNormal}" /></marker>${shadowDef}</defs>` +
    // Producer card
    `<rect x="${leftX}" y="${cardY}" width="${sideW}" height="${cardH}" rx="${visuals.cardRx}" fill="${visuals.cardFill}" stroke="${visuals.cardStroke}" stroke-width="${visuals.cardStrokeWidth}"${shadowAttr} />` +
    `<text x="${leftX + 14}" y="${cardY + 24}" font-size="10.5" font-weight="700" fill="${visuals.accent}">発行元 (Producer)</text>` +
    `<text x="${leftX + 14}" y="${cardY + 48}" font-size="13" font-weight="700" fill="${visuals.ink}">${escapeXml(prodLabel)}</text>` +
    // Arrow 1
    `<line x1="${leftX + sideW}" y1="${midY}" x2="${busX - 4}" y2="${midY}" stroke="${visuals.edgeNormal}" stroke-width="1.6" marker-end="url(#ev-arr-${uid})" />` +
    // Event Bus card
    `<rect x="${busX}" y="${cardY}" width="${busW}" height="${cardH}" rx="${visuals.cardRx}" fill="${visuals.busFill}" stroke="${visuals.accent}" stroke-width="1.4"${shadowAttr} />` +
    `<text x="${busX + busW / 2}" y="${cardY + 23}" text-anchor="middle" font-size="10" font-weight="700" fill="${visuals.accent}">EVENT</text>` +
    `<text x="${busX + busW / 2}" y="${cardY + 43}" text-anchor="middle" font-size="12.5" font-weight="700" fill="${visuals.ink}">${escapeXml(evLabel)}</text>` +
    `<text x="${busX + busW / 2}" y="${cardY + 61}" text-anchor="middle" font-size="10.5" fill="${visuals.muted}">${escapeXml(busSub)}</text>` +
    // Arrow 2
    `<line x1="${busX + busW}" y1="${midY}" x2="${rightX - 4}" y2="${midY}" stroke="${visuals.edgeNormal}" stroke-width="1.6" stroke-dasharray="5 3" marker-end="url(#ev-arr-${uid})" />` +
    // Consumer card
    `<rect x="${rightX}" y="${cardY}" width="${sideW}" height="${cardH}" rx="${visuals.cardRx}" fill="${visuals.cardFill}" stroke="${visuals.cardStroke}" stroke-width="${visuals.cardStrokeWidth}"${shadowAttr} />` +
    `<text x="${rightX + 14}" y="${cardY + 24}" font-size="10.5" font-weight="700" fill="${consumerAccent}">消費先 (Consumer)</text>` +
    `<text x="${rightX + 14}" y="${cardY + 48}" font-size="13" font-weight="700" fill="${visuals.ink}">${escapeXml(consLabel)}</text>` +
    `</svg>`
  );
}
