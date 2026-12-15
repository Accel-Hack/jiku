import { cloudServiceCatalog } from "@jiku-lang/jiku/cloud-services";
import type {
  BlockOf,
  CloudServiceId,
  ConnectionTransport,
} from "@jiku-lang/jiku/document";
import { unconditionalUniqueKeys } from "@jiku-lang/jiku/catalog-helpers";
import {
  formatJobExit,
  formatSystemComponentLabel,
  jobMatchLabels,
} from "../diagram-labels";
import { type ErCardinality, type ErModel, renderErSvg } from "./er-renderer";
import type {
  FlowEdge,
  FlowGroup,
  FlowNode,
  ParsedFlowchart,
} from "./flowchart-parser";
import { renderFlowchartSvg } from "./flowchart-renderer";
import {
  buildConnectorPath,
  formatDataAttrs,
  measureTextWidth,
  renderClippedCard,
  renderMultilineText,
  renderPillLabel,
  renderSharedDefs,
  resolveEdgeStyle,
  round,
  sanitizeId,
  wrapLabel,
  wrapSvgDocument,
} from "./svg-primitives";
import {
  COLOR_TOKENS,
  type EdgeTone,
  inferEdgeTone,
  type ModernDiagramStyle,
  SEMANTIC_COLORS,
  STYLE_SPECS,
} from "./tokens";

// ============================================================================
// 1. SWIMLANE (True horizontal lane bands with crisp clipped outer corners)
// ============================================================================

export function renderSwimlaneSvg(
  block: BlockOf<"swimlane">,
  style: ModernDiagramStyle,
): string {
  const spec = STYLE_SPECS[style];
  const uid = `sw_${style}_${block.steps.length}_${block.handoffs.length}`;
  const defsOut: string[] = [];

  const actors = [...new Set(block.steps.map((s) => s.actor))];
  const actorIndex = new Map(actors.map((a, idx) => [a, idx]));

  // Assign topological column index so flow progresses cleanly left-to-right
  const colByStep = new Map<string, number>();
  for (const step of block.steps) colByStep.set(step.id, 0);
  for (let pass = 0; pass < block.steps.length; pass++) {
    let changed = false;
    for (const h of block.handoffs) {
      const fromCol = colByStep.get(h.from) ?? 0;
      const toCol = colByStep.get(h.to) ?? 0;
      if (toCol <= fromCol && h.from !== h.to) {
        colByStep.set(h.to, fromCol + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Prevent two steps in the same lane from sharing a column
  const usedCell = new Set<string>();
  for (const step of block.steps) {
    const lane = actorIndex.get(step.actor) ?? 0;
    let col = colByStep.get(step.id) ?? 0;
    while (usedCell.has(`${lane}:${col}`)) col++;
    usedCell.add(`${lane}:${col}`);
    colByStep.set(step.id, col);
  }

  const maxCol = Math.max(0, ...colByStep.values());
  const numCols = maxCol + 1;

  // Measure cards and lane header column
  const headerColW = Math.max(
    96,
    Math.min(148, Math.max(...actors.map((a) => measureTextWidth(a, 13))) + 30),
  );
  const stepMeta = new Map<
    string,
    { lines: string[]; width: number; height: number }
  >();
  let maxCardW = 136;
  let maxCardH = 52;
  for (const step of block.steps) {
    const lines = wrapLabel(step.title, 170, 14);
    const tw = Math.max(...lines.map((l) => measureTextWidth(l, 14)));
    const width = Math.max(132, tw + 36);
    const height = lines.length === 1 ? 52 : lines.length * 20 + 24;
    stepMeta.set(step.id, { lines, width, height });
    maxCardW = Math.max(maxCardW, width);
    maxCardH = Math.max(maxCardH, height);
  }

  const colGap = 54;
  const colW = maxCardW + colGap;
  const hasSelfHandoff = block.handoffs.some((h) => h.from === h.to);
  const laneH = Math.max(
    hasSelfHandoff ? 140 : 110,
    maxCardH + (hasSelfHandoff ? 92 : 58),
  );
  const marginX = 16;
  const marginY = 16;
  const frameW = headerColW + numCols * colW + 24;
  const frameH = actors.length * laneH;
  const totalWidth = frameW + marginX * 2;
  const totalHeight = frameH + marginY * 2;

  const frameClipId = `swframe-${uid}`;
  defsOut.push(
    `<clipPath id="${frameClipId}"><rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" rx="${spec.frameRx}" /></clipPath>`,
  );

  // Step centers
  const posByStep = new Map<
    string,
    { cx: number; cy: number; lane: number; col: number }
  >();
  for (const step of block.steps) {
    const lane = actorIndex.get(step.actor) ?? 0;
    const col = colByStep.get(step.id) ?? 0;
    const cx = marginX + headerColW + 12 + col * colW + colW / 2;
    const cy = marginY + lane * laneH + laneH / 2;
    posByStep.set(step.id, { cx, cy, lane, col });
  }

  // Lane frame fills (all clipped strictly to outer rounded frame)
  const laneFillParts: string[] = [
    `<rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" fill="${COLOR_TOKENS.cardBg}" />`,
  ];
  const laneHeaderTexts: string[] = [];
  const lane2Bg =
    style === "warm_note"
      ? SEMANTIC_COLORS.warmPaper
      : COLOR_TOKENS.surfaceSubtle;
  const laneHeaderBg = spec.groupHeaderFill;

  actors.forEach((actor, idx) => {
    const ly = marginY + idx * laneH;
    if (idx % 2 === 1) {
      laneFillParts.push(
        `<rect x="${marginX}" y="${round(ly)}" width="${round(frameW)}" height="${laneH}" fill="${lane2Bg}" />`,
      );
    }
    laneFillParts.push(
      `<rect x="${marginX}" y="${round(ly)}" width="${headerColW}" height="${laneH}" fill="${laneHeaderBg}"${idx % 2 === 1 ? ' opacity="0.76"' : ""} />`,
    );
    if (idx > 0) {
      laneFillParts.push(
        `<line x1="${marginX}" y1="${round(ly)}" x2="${round(marginX + frameW)}" y2="${round(ly)}" stroke="${spec.frameStroke}" stroke-width="1.1"${style === "blueprint" ? "" : ' stroke-dasharray="4 3"'} />`,
      );
    }
    const actorLines = wrapLabel(actor, headerColW - 18, 13);
    laneHeaderTexts.push(
      `<g${formatDataAttrs({ "data-diagram-lane": actor })}>` +
        renderMultilineText({
          x: marginX + headerColW / 2,
          y: ly + laneH / 2,
          lines: actorLines,
          fontSize: 13,
          lineHeight: 17,
          fontWeight: 700,
          fill: spec.textColor,
        }) +
        `</g>`,
    );
  });
  laneFillParts.push(
    `<line x1="${marginX + headerColW}" y1="${marginY}" x2="${marginX + headerColW}" y2="${round(marginY + frameH)}" stroke="${spec.frameStroke}" stroke-width="1.1" />`,
  );

  // Handoff connectors + pills
  const connectorSvgs: string[] = [];
  const pillSvgs: string[] = [];
  const incomingTone = new Map<string, "neutral" | "ok" | "warn">();
  const actorByStep = new Map(block.steps.map((s) => [s.id, s.actor]));

  block.handoffs.forEach((h, hIdx) => {
    const a = posByStep.get(h.from);
    const b = posByStep.get(h.to);
    const dimA = stepMeta.get(h.from);
    const dimB = stepMeta.get(h.to);
    if (!a || !b || !dimA || !dimB) return;

    const label = [h.condition, h.deliverable].filter(Boolean).join("・");
    const tone = inferEdgeTone(h.condition ?? h.deliverable);
    incomingTone.set(h.to, tone);
    const est = resolveEdgeStyle(spec, tone, false);

    let pts: { x: number; y: number }[];
    let pillPos: { x: number; y: number };
    if (h.from === h.to) {
      const loopDx = Math.min(28, dimA.width * 0.25);
      const topY = a.cy - dimA.height / 2;
      const loopY = topY - 22;
      pts = [
        { x: a.cx + loopDx, y: topY },
        { x: a.cx + loopDx, y: loopY },
        { x: a.cx - loopDx, y: loopY },
        { x: a.cx - loopDx, y: topY - 4 },
      ];
      pillPos = { x: a.cx, y: loopY - 4 };
    } else if (a.lane === b.lane) {
      const dir = b.cx >= a.cx ? 1 : -1;
      const sx = a.cx + dir * (dimA.width / 2);
      const tx = b.cx - dir * (dimB.width / 2 + 4);
      pts = [
        { x: sx, y: a.cy },
        { x: tx, y: b.cy },
      ];
      pillPos = { x: (sx + tx) / 2, y: a.cy - 22 };
    } else if (b.col > a.col) {
      // Cross-lane rightward: exit bottom/top of source or right side cleanly
      const goingDown = b.lane > a.lane;
      const exitY = a.cy + (goingDown ? dimA.height / 2 : -dimA.height / 2);
      const entryX = b.cx - dimB.width / 2 - 4;
      if (goingDown) {
        pts = [
          { x: a.cx, y: exitY },
          { x: a.cx, y: b.cy },
          { x: entryX, y: b.cy },
        ];
        const boundaryY = marginY + Math.max(a.lane, b.lane) * laneH;
        pillPos = { x: a.cx, y: boundaryY };
      } else {
        const entryY = b.cy + dimB.height / 2 + 4;
        pts = [
          { x: a.cx + dimA.width / 2, y: a.cy },
          { x: b.cx, y: a.cy },
          { x: b.cx, y: entryY },
        ];
        const boundaryY = marginY + Math.max(a.lane, b.lane) * laneH;
        pillPos = { x: b.cx, y: boundaryY };
      }
    } else {
      // Same column or backward lane jump
      const goingDown = b.lane > a.lane;
      const exitY = a.cy + (goingDown ? dimA.height / 2 : -dimA.height / 2);
      const entryY =
        b.cy + (goingDown ? -dimB.height / 2 - 4 : dimB.height / 2 + 4);
      pts = [
        { x: a.cx, y: exitY },
        { x: b.cx, y: entryY },
      ];
      pillPos = { x: (a.cx + b.cx) / 2, y: (exitY + entryY) / 2 };
    }

    const d = buildConnectorPath(pts, spec.connector);
    const edgeAttrs = formatDataAttrs({
      "data-diagram-edge": String(hIdx),
      "data-from": h.from,
      "data-to": h.to,
      "data-from-lane": actorByStep.get(h.from),
      "data-to-lane": actorByStep.get(h.to),
      "data-diagram-label": label || undefined,
    });
    connectorSvgs.push(
      `<g${edgeAttrs}><path d="${d}" fill="none" stroke="${est.stroke}" stroke-width="${spec.lineWidth}"${est.dashAttr} marker-end="url(#arr-${est.markerIdSuffix}-${uid})" /></g>`,
    );
    if (label) {
      const pillAttrs = formatDataAttrs({
        "data-diagram-edge-label": String(hIdx),
        "data-from": h.from,
        "data-to": h.to,
        "data-from-lane": actorByStep.get(h.from),
        "data-to-lane": actorByStep.get(h.to),
      });
      pillSvgs.push(
        `<g${pillAttrs}>${
          renderPillLabel({
            cx: pillPos.x,
            cy: pillPos.y,
            label,
            spec,
            tone,
          }).svg
        }</g>`,
      );
    }
  });

  // Step cards (with clipPath left accent bars so corners stay crisp)
  const filterId = spec.useShadow ? `sh-${uid}` : undefined;
  const cardSvgs = block.steps.map((step, idx) => {
    const pos = posByStep.get(step.id);
    const dim = stepMeta.get(step.id);
    if (!pos || !dim) return "";
    const x = pos.cx - dim.width / 2;
    const y = pos.cy - dim.height / 2;
    const tone = incomingTone.get(step.id) ?? "neutral";
    const isWarnSoft = style === "soft" && tone === "warn";
    const fill = isWarnSoft ? SEMANTIC_COLORS.warnBg : COLOR_TOKENS.cardBg;
    const stroke = isWarnSoft ? SEMANTIC_COLORS.warnBorder : spec.cardStroke;
    const leftAccent = isWarnSoft
      ? undefined
      : idx === 0
        ? COLOR_TOKENS.accent
        : COLOR_TOKENS.accentMuted;

    const cardAttrs = formatDataAttrs({
      "data-diagram-node": step.id,
      "data-diagram-label": step.title,
      "data-diagram-lane": step.actor,
    });
    return `<g${cardAttrs}>${renderClippedCard({
      x,
      y,
      width: dim.width,
      height: dim.height,
      rx: spec.cardRx,
      clipId: `swc-${uid}-${idx}-${sanitizeId(step.id)}`,
      fill,
      stroke,
      leftAccentColor: spec.useBlueprintHeader ? undefined : leftAccent,
      blueprintTag: spec.useBlueprintHeader ? `STEP · ${idx + 1}` : undefined,
      filterId,
      innerSvg: renderMultilineText({
        x: pos.cx + (leftAccent ? 2 : 0),
        y: pos.cy + (spec.useBlueprintHeader ? 8 : 0),
        lines: dim.lines,
        fontSize: 14,
        fontWeight: 600,
        fill: spec.textColor,
      }),
      defsOut,
    })}</g>`;
  });

  return wrapSvgDocument(
    totalWidth,
    totalHeight,
    renderSharedDefs(uid, spec, defsOut) +
      `<g clip-path="url(#${frameClipId})">${laneFillParts.join("")}</g>` +
      `<rect x="${marginX}" y="${marginY}" width="${round(frameW)}" height="${round(frameH)}" rx="${spec.frameRx}" fill="none" stroke="${spec.frameStroke}" stroke-width="1.2" />` +
      laneHeaderTexts.join("") +
      connectorSvgs.join("") +
      cardSvgs.join("") +
      pillSvgs.join(""),
  );
}

// ============================================================================
// 2. STATE TRANSITIONS
// ============================================================================

export type StateTransitionAxis = Extract<
  BlockOf<"state_transitions">,
  { mode: "multi" }
>["axes"][number];

type StateTransitionGraphInput = {
  initial?: string;
  terminal?: readonly string[];
  creation_transitions?: readonly {
    event: string;
    to: string;
    guard?: string;
  }[];
  transitions: readonly {
    from: string;
    event: string;
    to: string;
    guard?: string;
  }[];
};

function renderStateTransitionGraphSvg(
  graph: StateTransitionGraphInput,
  style: ModernDiagramStyle,
): string {
  const states = new Map<string, string>();
  const register = (name: string): string => {
    let id = states.get(name);
    if (!id) {
      id = `S${states.size}`;
      states.set(name, id);
    }
    return id;
  };
  for (const edge of graph.transitions) {
    register(edge.from);
    register(edge.to);
  }
  for (const edge of graph.creation_transitions ?? []) {
    register(edge.to);
  }
  if (graph.initial) register(graph.initial);
  for (const term of graph.terminal ?? []) register(term);

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const nodeRoles = new Map<string, "start" | "terminal" | "ok" | "warn">();
  const nodeTags = new Map<string, string>();
  const nodeDataAttrs = new Map<string, Record<string, string>>();
  const edgeDataAttrs = new Map<number, Record<string, string>>();
  const terminals = new Set(graph.terminal ?? []);

  for (const [label, id] of states) {
    nodes.push({ id, label, shape: "rounded" });
    nodeDataAttrs.set(id, {
      "data-state-name": label,
      "data-state-role":
        label === graph.initial
          ? "initial"
          : terminals.has(label)
            ? "terminal"
            : "normal",
    });
    if (label === graph.initial) {
      nodeRoles.set(id, "start");
      nodeTags.set(id, "STATE · INITIAL");
    } else if (terminals.has(label)) {
      nodeRoles.set(id, "terminal");
      nodeTags.set(id, "STATE · FINAL");
    } else {
      nodeTags.set(id, "STATE");
    }
  }

  for (const edge of graph.creation_transitions ?? []) {
    const to = states.get(edge.to);
    if (!to) continue;
    const startId = "__init__";
    if (!nodes.some((n) => n.id === startId)) {
      nodes.unshift({ id: startId, label: "開始", shape: "circle" });
      nodeRoles.set(startId, "start");
    }
    const edgeIdx = edges.length;
    edges.push({
      from: startId,
      to,
      label: edge.guard ? `${edge.event} [${edge.guard}]` : edge.event,
    });
    edgeDataAttrs.set(edgeIdx, {
      "data-event": edge.event,
      "data-to-state": edge.to,
    });
  }
  for (const edge of graph.transitions) {
    const from = states.get(edge.from);
    const to = states.get(edge.to);
    if (!from || !to) continue;
    const edgeIdx = edges.length;
    edges.push({
      from,
      to,
      label: edge.guard ? `${edge.event} [${edge.guard}]` : edge.event,
    });
    edgeDataAttrs.set(edgeIdx, {
      "data-event": edge.event,
      "data-from-state": edge.from,
      "data-to-state": edge.to,
    });
  }

  const parsed: ParsedFlowchart = {
    direction: "LR",
    nodes,
    edges,
    groups: [],
  };
  return renderFlowchartSvg(parsed, style, {
    nodeRoles,
    nodeTagPrefix: nodeTags,
    nodeDataAttrs,
    edgeDataAttrs,
    initialDot:
      Boolean(graph.initial) && !(graph.creation_transitions?.length ?? 0),
  });
}

export function renderStateTransitionsSvg(
  block: BlockOf<"state_transitions">,
  style: ModernDiagramStyle,
): string | undefined {
  if (block.mode !== "single") return undefined;
  return renderStateTransitionGraphSvg(
    {
      initial: block.initial,
      terminal: block.terminal,
      creation_transitions: block.creation_transitions,
      transitions: block.transitions,
    },
    style,
  );
}

export function renderStateTransitionAxisSvg(
  axis: StateTransitionAxis,
  style: ModernDiagramStyle,
): string {
  return renderStateTransitionGraphSvg(axis, style);
}

export type StateTransitionDiffGraphInput = {
  initial?: string;
  terminal?: readonly string[];
  creation_transitions?: readonly {
    event: string;
    to: string;
    guard?: string;
    requires?: {
      axes?: Readonly<Record<string, readonly string[]>>;
      flags?: Readonly<Record<string, boolean>>;
    };
  }[];
  transitions: readonly {
    from: string;
    event: string;
    to: string;
    guard?: string;
    requires?: {
      axes?: Readonly<Record<string, readonly string[]>>;
      flags?: Readonly<Record<string, boolean>>;
    };
  }[];
};

export type StateTransitionDiffSvgHighlights = {
  newlyDeadlockedStates?: ReadonlySet<string>;
  resolvedDeadlockStates?: ReadonlySet<string>;
  newlyViolatedStates?: ReadonlySet<string>;
  resolvedInvariantStates?: ReadonlySet<string>;
  uidSalt?: string;
};

function formatTransitionCondition(edge: {
  guard?: string;
  requires?: {
    axes?: Readonly<Record<string, readonly string[]>>;
    flags?: Readonly<Record<string, boolean>>;
  };
}): string {
  const parts: string[] = [];
  if (edge.guard) parts.push(edge.guard);
  if (edge.requires?.axes) {
    for (const key of Object.keys(edge.requires.axes).sort()) {
      const vals = edge.requires.axes[key] ?? [];
      parts.push(`${key}=${vals.join("|")}`);
    }
  }
  if (edge.requires?.flags) {
    for (const key of Object.keys(edge.requires.flags).sort()) {
      parts.push(`${key}=${edge.requires.flags[key] ? "on" : "off"}`);
    }
  }
  return parts.join(", ");
}

/**
 * Renders a unified visual SVG diff of a single-axis or per-axis state machine:
 * added transitions render thick emerald (`+`), removed transitions render
 * dashed crimson (`−`), guard/requires changes render emerald (`~`), and
 * deadlocked / invariant-violating / resolved states carry explicit diff badges.
 */
export function renderStateTransitionDiffSvg(
  before: StateTransitionDiffGraphInput | null,
  after: StateTransitionDiffGraphInput | null,
  highlights: StateTransitionDiffSvgHighlights,
  style: ModernDiagramStyle,
): string {
  const beforeStates = new Set<string>();
  const afterStates = new Set<string>();
  const collectStates = (
    g: StateTransitionDiffGraphInput | null,
    out: Set<string>,
  ) => {
    if (!g) return;
    if (g.initial) out.add(g.initial);
    for (const t of g.terminal ?? []) out.add(t);
    for (const c of g.creation_transitions ?? []) out.add(c.to);
    for (const tr of g.transitions) {
      out.add(tr.from);
      out.add(tr.to);
    }
  };
  collectStates(before, beforeStates);
  collectStates(after, afterStates);

  const states = new Map<string, string>();
  const register = (name: string): string => {
    let id = states.get(name);
    if (!id) {
      id = `S${states.size}`;
      states.set(name, id);
    }
    return id;
  };
  // Register after-states first for stable layout, then removed states
  for (const name of afterStates) register(name);
  for (const name of beforeStates) register(name);

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const nodeRoles = new Map<string, "start" | "terminal" | "ok" | "warn">();
  const nodeTags = new Map<string, string>();
  const nodeBadges = new Map<string, string>();
  const nodeDataAttrs = new Map<string, Record<string, string>>();
  const edgeDataAttrs = new Map<number, Record<string, string>>();
  const edgeTones = new Map<number, EdgeTone>();
  const activeInitial = after?.initial ?? before?.initial;
  const activeTerminals = new Set(after?.terminal ?? before?.terminal ?? []);

  for (const [label, id] of states) {
    nodes.push({ id, label, shape: "rounded" });
    const inBefore = beforeStates.has(label);
    const inAfter = afterStates.has(label);
    let diffStatus = "unchanged";
    if (!inBefore && inAfter) {
      diffStatus = "added";
      nodeRoles.set(id, "ok");
      nodeTags.set(id, "ADDED STATE");
      nodeBadges.set(id, "+追加");
    } else if (inBefore && !inAfter) {
      diffStatus = "removed";
      nodeRoles.set(id, "warn");
      nodeTags.set(id, "REMOVED STATE");
      nodeBadges.set(id, "−削除");
    } else if (highlights.newlyViolatedStates?.has(label)) {
      diffStatus = "invariant-new";
      nodeRoles.set(id, "warn");
      nodeTags.set(id, "INVARIANT!");
      nodeBadges.set(id, "!不変条件違反");
    } else if (highlights.newlyDeadlockedStates?.has(label)) {
      diffStatus = "deadlock-new";
      nodeRoles.set(id, "warn");
      nodeTags.set(id, "DEADLOCK!");
      nodeBadges.set(id, "!デッドロック");
    } else if (highlights.resolvedInvariantStates?.has(label)) {
      diffStatus = "invariant-resolved";
      nodeRoles.set(id, "ok");
      nodeTags.set(id, "SAFE ✓");
      nodeBadges.set(id, "✓不変条件解消");
    } else if (highlights.resolvedDeadlockStates?.has(label)) {
      diffStatus = "deadlock-resolved";
      nodeRoles.set(id, "ok");
      nodeTags.set(id, "FIXED ✓");
      nodeBadges.set(id, "✓デッドロック解消");
    } else if (label === activeInitial) {
      nodeRoles.set(id, "start");
      nodeTags.set(id, "STATE · INITIAL");
    } else if (activeTerminals.has(label)) {
      nodeRoles.set(id, "terminal");
      nodeTags.set(id, "STATE · FINAL");
    } else {
      nodeTags.set(id, "STATE");
    }

    nodeDataAttrs.set(id, {
      "data-state-name": label,
      "data-diff-status": diffStatus,
      "data-state-role":
        label === activeInitial
          ? "initial"
          : activeTerminals.has(label)
            ? "terminal"
            : "normal",
    });
  }

  type NormalizedEdge = {
    kind: "create" | "transition";
    from: string | null;
    to: string;
    event: string;
    cond: string;
  };
  const edgeIdentity = (e: NormalizedEdge) =>
    `${e.kind}\0${e.from ?? ""}\0${e.to}\0${e.event}`;
  const collectEdges = (
    g: StateTransitionDiffGraphInput | null,
  ): Map<string, NormalizedEdge> => {
    const map = new Map<string, NormalizedEdge>();
    if (!g) return map;
    for (const c of g.creation_transitions ?? []) {
      const item: NormalizedEdge = {
        kind: "create",
        from: null,
        to: c.to,
        event: c.event,
        cond: formatTransitionCondition(c),
      };
      map.set(edgeIdentity(item), item);
    }
    for (const t of g.transitions) {
      const item: NormalizedEdge = {
        kind: "transition",
        from: t.from,
        to: t.to,
        event: t.event,
        cond: formatTransitionCondition(t),
      };
      map.set(edgeIdentity(item), item);
    }
    return map;
  };

  const beforeEdges = collectEdges(before);
  const afterEdges = collectEdges(after);
  const allEdgeKeys = new Set([...afterEdges.keys(), ...beforeEdges.keys()]);

  const ensureStartNode = () => {
    const startId = "__init__";
    if (!nodes.some((n) => n.id === startId)) {
      nodes.unshift({ id: startId, label: "開始", shape: "circle" });
      nodeRoles.set(startId, "start");
    }
    return startId;
  };

  for (const key of allEdgeKeys) {
    const bEdge = beforeEdges.get(key);
    const aEdge = afterEdges.get(key);
    const edge = aEdge ?? bEdge!;
    const fromId =
      edge.kind === "create"
        ? ensureStartNode()
        : (states.get(edge.from!) ?? null);
    const toId = states.get(edge.to);
    if (!fromId || !toId) continue;

    let status: "added" | "removed" | "modified" | "unchanged" = "unchanged";
    if (!bEdge && aEdge) status = "added";
    else if (bEdge && !aEdge) status = "removed";
    else if (bEdge && aEdge && bEdge.cond !== aEdge.cond) status = "modified";

    const baseLabel = edge.cond ? `${edge.event} [${edge.cond}]` : edge.event;
    const displayLabel =
      status === "added"
        ? `+ ${baseLabel}`
        : status === "removed"
          ? `− ${baseLabel}`
          : status === "modified"
            ? `~ ${baseLabel}`
            : baseLabel;

    const idx = edges.length;
    edges.push({
      from: fromId,
      to: toId,
      label: displayLabel,
      thick: status === "added" || status === "modified",
      dashed: status === "removed",
    });
    edgeTones.set(
      idx,
      status === "added" || status === "modified"
        ? "ok"
        : status === "removed"
          ? "warn"
          : "neutral",
    );
    edgeDataAttrs.set(idx, {
      "data-event": edge.event,
      ...(edge.from ? { "data-from-state": edge.from } : {}),
      "data-to-state": edge.to,
      "data-diff-status": status,
    });
  }

  const parsed: ParsedFlowchart = {
    direction: "LR",
    nodes,
    edges,
    groups: [],
  };
  return renderFlowchartSvg(parsed, style, {
    nodeRoles,
    nodeTagPrefix: nodeTags,
    nodeBadges,
    nodeDataAttrs,
    edgeDataAttrs,
    edgeTones,
    uidSalt: highlights.uidSalt,
    initialDot:
      Boolean(activeInitial) &&
      !((after?.creation_transitions?.length ?? 0) > 0 ||
        (before?.creation_transitions?.length ?? 0) > 0),
  });
}

// ============================================================================
// 3. ARCHITECTURE (LOGICAL)
// ============================================================================

export type DiagramAssetOptions = {
  resolveImage?: (asset: string) => string;
};

export function renderSystemStructureSvg(
  block: Extract<BlockOf<"architecture">, { mode: "logical" }>,
  style: ModernDiagramStyle,
  options?: DiagramAssetOptions,
): string | undefined {
  const groups: FlowGroup[] = [];
  const nodes: FlowNode[] = [];
  const nodeBadges = new Map<string, string>();
  const nodeTags = new Map<string, string>();
  const nodeServices = new Map<string, CloudServiceId>();
  const groupServices = new Map<string, CloudServiceId>();
  const nodeAssetUrls = new Map<string, string>();
  const groupAssetUrls = new Map<string, string>();
  const nodeKinds = new Map<string, string>();
  const nodeSubtitles = new Map<string, string>();
  const nodeDataAttrs = new Map<string, Record<string, string>>();
  const edgeDataAttrs = new Map<number, Record<string, string>>();
  const edgeDeliveries = new Map<number, ConnectionTransport>();

  const hasChildren = new Set(
    block.nodes.map((c) => c.parent).filter((p): p is string => Boolean(p)),
  );
  if (
    block.connections.some(
      (conn) => hasChildren.has(conn.from) || hasChildren.has(conn.to),
    )
  ) {
    return undefined;
  }
  const zones = [
    ...new Set(
      block.nodes
        .filter((c) => !c.parent && c.zone)
        .map((c) => c.zone as string),
    ),
  ];
  const zoneIds = new Map<string, string>();
  zones.forEach((zone, idx) => {
    const gid = `b_${idx}`;
    zoneIds.set(zone, gid);
    groups.push({ id: gid, label: zone });
  });

  for (const c of block.nodes) {
    const parentGroup = c.parent
      ? `c_${c.parent}`
      : c.zone
        ? zoneIds.get(c.zone)
        : undefined;
    const assetUrl =
      c.asset && options?.resolveImage
        ? options.resolveImage(c.asset)
        : undefined;
    if (hasChildren.has(c.id)) {
      const gid = `c_${c.id}`;
      groups.push({
        id: gid,
        label: formatSystemComponentLabel(c),
        parentId: parentGroup,
      });
      if (c.service) groupServices.set(gid, c.service);
      if (assetUrl) groupAssetUrls.set(gid, assetUrl);
    } else {
      const effectiveKind = inferInfraNodeKind(c.kind, c.service);
      nodes.push({
        id: c.id,
        label: formatSystemComponentLabel(c),
        shape:
          effectiveKind === "database" && !c.service && !assetUrl
            ? "cylinder"
            : "rect",
        groupId: parentGroup,
      });
      if (c.instances) nodeBadges.set(c.id, `×${c.instances}`);
      if (c.service) {
        nodeServices.set(c.id, c.service);
      }
      const sub = [
        c.service ? cloudServiceCatalog[c.service].shortLabel : undefined,
        c.spec,
      ]
        .filter(Boolean)
        .join(" · ");
      if (sub) nodeSubtitles.set(c.id, sub);
      if (assetUrl) nodeAssetUrls.set(c.id, assetUrl);
      if (effectiveKind) nodeKinds.set(c.id, effectiveKind);
      nodeTags.set(c.id, `COMP · ${c.id.slice(0, 8)}`);
      nodeDataAttrs.set(c.id, {
        "data-component-status": c.status ?? "current",
        ...(c.zone ? { "data-boundary": c.zone } : {}),
        ...(effectiveKind ? { "data-node-kind": effectiveKind } : {}),
        ...(c.service ? { "data-service": c.service } : {}),
      });
    }
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  if (
    nodes.length === 0 ||
    block.connections.some(
      (conn) => !nodeIds.has(conn.from) || !nodeIds.has(conn.to),
    )
  ) {
    return undefined;
  }
  const edges: FlowEdge[] = block.connections.map((conn, idx) => {
    const fromComp = block.nodes.find((c) => c.id === conn.from);
    const toComp = block.nodes.find((c) => c.id === conn.to);
    const edgeAttrs: Record<string, string> = {
      "data-from-status": fromComp?.status ?? "current",
      "data-to-status": toComp?.status ?? "current",
    };
    if (conn.order !== undefined) edgeAttrs["data-order"] = String(conn.order);
    if (conn.transport) {
      edgeAttrs["data-delivery"] = conn.transport;
      edgeDeliveries.set(idx, conn.transport);
    }
    edgeDataAttrs.set(idx, edgeAttrs);
    return {
      from: conn.from,
      to: conn.to,
      label:
        conn.order !== undefined ? `${conn.order}. ${conn.title}` : conn.title,
    };
  });

  return renderFlowchartSvg({ direction: "LR", nodes, edges, groups }, style, {
    nodeBadges,
    nodeTagPrefix: nodeTags,
    nodeServices,
    groupServices,
    nodeAssetUrls,
    groupAssetUrls,
    nodeKinds,
    nodeSubtitles,
    edgeDeliveries,
    nodeDataAttrs,
    edgeDataAttrs,
  });
}

function inferInfraNodeKind(
  explicitKind: string | undefined,
  service: CloudServiceId | undefined,
): string | undefined {
  if (explicitKind) return explicitKind;
  if (service === "generic.dlq") return "dlq";
  if (
    service === "aws.sqs" ||
    service === "gcp.tasks" ||
    service === "generic.queue" ||
    service === "generic.rabbitmq"
  ) {
    return "queue";
  }
  if (
    service === "aws.sns" ||
    service === "gcp.pubsub" ||
    service === "generic.topic" ||
    service === "aws.eventbridge" ||
    service === "gcp.eventarc"
  ) {
    return "topic";
  }
  return undefined;
}

// ============================================================================
// 4. ARCHITECTURE (ENVIRONMENTS)
// ============================================================================

export function renderDeploymentEnvSvg(
  env: Extract<
    BlockOf<"architecture">,
    { mode: "environments" }
  >["environments"][number],
  style: ModernDiagramStyle,
  options?: DiagramAssetOptions,
): string | undefined {
  const hasChildren = new Set(
    env.nodes.map((n) => n.parent).filter((p): p is string => Boolean(p)),
  );
  if (
    env.connections.some(
      (c) => hasChildren.has(c.from) || hasChildren.has(c.to),
    )
  ) {
    return undefined;
  }
  const groups: FlowGroup[] = [];
  const nodes: FlowNode[] = [];
  const nodeBadges = new Map<string, string>();
  const nodeTags = new Map<string, string>();
  const nodeServices = new Map<string, CloudServiceId>();
  const groupServices = new Map<string, CloudServiceId>();
  const nodeAssetUrls = new Map<string, string>();
  const groupAssetUrls = new Map<string, string>();
  const nodeKinds = new Map<string, string>();
  const nodeSubtitles = new Map<string, string>();
  const nodeDataAttrs = new Map<string, Record<string, string>>();
  const edgeDataAttrs = new Map<number, Record<string, string>>();
  const edgeDeliveries = new Map<number, ConnectionTransport>();

  for (const n of env.nodes) {
    const assetUrl =
      n.asset && options?.resolveImage
        ? options.resolveImage(n.asset)
        : undefined;
    const groupMeta = [n.zone, n.spec].filter(Boolean).join(" · ");
    const title = `${n.title}${n.instances && hasChildren.has(n.id) ? ` ×${n.instances}` : ""}${groupMeta && hasChildren.has(n.id) ? ` (${groupMeta})` : ""}`;
    if (hasChildren.has(n.id)) {
      const gid = `d_${n.id}`;
      groups.push({
        id: gid,
        label: title,
        parentId: n.parent ? `d_${n.parent}` : undefined,
      });
      if (n.service) groupServices.set(gid, n.service);
      if (assetUrl) groupAssetUrls.set(gid, assetUrl);
    } else {
      const effectiveKind = inferInfraNodeKind(n.kind, n.service);
      nodes.push({
        id: n.id,
        label: n.title,
        shape:
          effectiveKind === "database" && !n.service && !assetUrl
            ? "cylinder"
            : "rect",
        groupId: n.parent ? `d_${n.parent}` : undefined,
      });
      if (n.instances) nodeBadges.set(n.id, `×${n.instances}`);
      if (n.service) nodeServices.set(n.id, n.service);
      if (assetUrl) nodeAssetUrls.set(n.id, assetUrl);
      if (effectiveKind) nodeKinds.set(n.id, effectiveKind);
      const subtitle = [
        n.service ? cloudServiceCatalog[n.service].shortLabel : undefined,
        n.spec,
        n.zone,
      ]
        .filter(Boolean)
        .join(" · ");
      if (subtitle) nodeSubtitles.set(n.id, subtitle);
      nodeTags.set(n.id, `NODE · ${n.id.slice(0, 8)}`);
      nodeDataAttrs.set(n.id, {
        "data-env-name": env.title,
        ...(n.instances ? { "data-instances": String(n.instances) } : {}),
        ...(effectiveKind ? { "data-node-kind": effectiveKind } : {}),
        ...(n.service ? { "data-service": n.service } : {}),
        ...(n.zone ? { "data-zone": n.zone } : {}),
      });
    }
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  if (
    nodes.length === 0 ||
    env.connections.some((c) => !nodeIds.has(c.from) || !nodeIds.has(c.to))
  ) {
    return undefined;
  }
  const edges: FlowEdge[] = env.connections.map((c, idx) => {
    edgeDataAttrs.set(idx, {
      "data-protocol": c.protocol,
      ...(c.port ? { "data-port": c.port } : {}),
      ...(c.transport ? { "data-delivery": c.transport } : {}),
    });
    if (c.transport) edgeDeliveries.set(idx, c.transport);
    return {
      from: c.from,
      to: c.to,
      label: [c.protocol, c.port].filter(Boolean).join(" / "),
    };
  });

  return renderFlowchartSvg({ direction: "LR", nodes, edges, groups }, style, {
    nodeBadges,
    nodeTagPrefix: nodeTags,
    nodeServices,
    groupServices,
    nodeAssetUrls,
    groupAssetUrls,
    nodeKinds,
    nodeSubtitles,
    edgeDeliveries,
    nodeDataAttrs,
    edgeDataAttrs,
  });
}

// ============================================================================
// 5. JOB FLOW
// ============================================================================

export type JobFlowSvgOptions = {
  /** Optional group ID filter to render a single phase + cross-phase portals */
  groupId?: string;
  /** Group title map (groupId -> display title) for group containers and portals */
  groupTitles?: ReadonlyMap<string, string>;
  /** Resolved group ID per job ID (handling unassigned fallback) */
  jobGroupMap?: ReadonlyMap<string, string>;
};

export function renderJobFlowSvg(
  block: BlockOf<"job_flow">,
  style: ModernDiagramStyle,
  options?: JobFlowSvgOptions,
): string {
  const filterGroup = options?.groupId;
  const jobGroupMap = options?.jobGroupMap;
  const groupTitles = options?.groupTitles;
  const jobById = new Map(block.jobs.map((j) => [j.id, j]));

  const primaryJobIds = new Set(
    filterGroup
      ? block.jobs
          .filter((j) => (jobGroupMap?.get(j.id) ?? j.group) === filterGroup)
          .map((j) => j.id)
      : block.jobs.map((j) => j.id),
  );

  // Include direct cross-group neighbors as clickable portal nodes in group-scoped view
  const portalJobIds = new Set<string>();
  const triggers = block.triggers ?? [];
  const relevantTriggers: {
    trigger: NonNullable<BlockOf<"job_flow">["triggers"]>[number];
    origIndex: number;
  }[] = [];

  triggers.forEach((t, origIndex) => {
    const targetIn = primaryJobIds.has(t.target);
    const matchingAfter = t.after.filter((c) => primaryJobIds.has(c.job));
    if (targetIn) {
      relevantTriggers.push({ trigger: t, origIndex });
      for (const c of t.after) {
        if (!primaryJobIds.has(c.job)) portalJobIds.add(c.job);
      }
    } else if (filterGroup && matchingAfter.length > 0) {
      portalJobIds.add(t.target);
      relevantTriggers.push({
        trigger: { ...t, after: matchingAfter },
        origIndex,
      });
    }
  });

  const groups: FlowGroup[] = [];
  if (!filterGroup && groupTitles && groupTitles.size >= 2) {
    for (const [gid, title] of groupTitles) {
      if (block.jobs.some((j) => (jobGroupMap?.get(j.id) ?? j.group) === gid)) {
        groups.push({ id: `jg_${gid}`, label: title });
      }
    }
  }

  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const nodeTags = new Map<string, string>();
  const nodeServices = new Map<string, CloudServiceId>();
  const nodeKinds = new Map<string, string>();
  const nodeSubtitles = new Map<string, string>();
  const nodeBadges = new Map<string, string>();
  const nodeDataAttrs = new Map<string, Record<string, string>>();
  const edgeDataAttrs = new Map<number, Record<string, string>>();
  const edgeDeliveries = new Map<number, ConnectionTransport>();

  const includedJobIds = [
    ...block.jobs.filter((j) => primaryJobIds.has(j.id)).map((j) => j.id),
    ...portalJobIds,
  ];

  for (const jobId of includedJobIds) {
    const j = jobById.get(jobId);
    if (!j) continue;
    const isPortal = portalJobIds.has(jobId);
    const resolvedGroup = jobGroupMap?.get(j.id) ?? j.group;
    const resolvedGroupTitle = resolvedGroup
      ? (groupTitles?.get(resolvedGroup) ?? resolvedGroup)
      : undefined;
    nodes.push({
      id: j.id,
      label: isPortal ? `↗ ${j.title}` : j.title,
      shape: isPortal ? "rounded" : "rect",
      groupId:
        !filterGroup && groups.length > 0 && resolvedGroup
          ? `jg_${resolvedGroup}`
          : undefined,
    });
    if (j.service) nodeServices.set(j.id, j.service);
    if (j.kind) nodeKinds.set(j.id, j.kind);
    const subParts: string[] = [];
    if (isPortal && resolvedGroupTitle) {
      subParts.push(`${resolvedGroupTitle} へ移動`);
    } else {
      if (j.service) subParts.push(cloudServiceCatalog[j.service].shortLabel);
      if (j.start_time) {
        subParts.push(
          j.duration_min
            ? `${j.start_time} (${j.duration_min}m)`
            : j.start_time,
        );
      } else if (j.schedule) {
        subParts.push(j.schedule);
      }
      if (j.sla) subParts.push(`SLA ${j.sla}`);
    }
    if (subParts.length) nodeSubtitles.set(j.id, subParts.join(" · "));
    if (j.kind === "dlq") nodeBadges.set(j.id, "DLQ");
    else if (j.kind === "queue") nodeBadges.set(j.id, "Queue");
    nodeTags.set(j.id, `JOB · ${j.id.slice(0, 8)}`);
    nodeDataAttrs.set(j.id, {
      "data-job-id": j.id,
      "data-diagram-kind": isPortal ? "job-portal" : "job",
      ...(resolvedGroup ? { "data-job-group": resolvedGroup } : {}),
      ...(j.kind ? { "data-job-kind": j.kind } : {}),
      ...(j.service ? { "data-service": j.service } : {}),
      ...(isPortal && resolvedGroup
        ? { "data-job-portal-group": resolvedGroup }
        : {}),
    });
  }

  for (const { trigger: t, origIndex } of relevantTriggers) {
    const gateId = `gate_${origIndex}`;
    const targetJob = jobById.get(t.target);
    const targetGroup = jobGroupMap?.get(t.target) ?? targetJob?.group;
    nodes.push({
      id: gateId,
      label: jobMatchLabels[t.match],
      shape: "decision",
      groupId:
        !filterGroup && groups.length > 0 && targetGroup
          ? `jg_${targetGroup}`
          : undefined,
    });
    nodeTags.set(gateId, t.match === "all" ? "GATE · AND" : "GATE · OR");
    nodeDataAttrs.set(gateId, {
      "data-diagram-kind": "gate",
      "data-gate-match": t.match,
      "data-gate-target": t.target,
    });
    for (const c of t.after) {
      const edgeIdx = edges.length;
      const srcJob = jobById.get(c.job);
      edges.push({
        from: c.job,
        to: gateId,
        label: formatJobExit(c.exit),
      });
      edgeDataAttrs.set(edgeIdx, { "data-exit": c.exit });
      if (targetJob?.kind === "dlq" || c.exit === "failure") {
        edgeDeliveries.set(edgeIdx, "dlq");
      } else if (srcJob?.kind === "queue" || targetJob?.kind === "queue") {
        edgeDeliveries.set(edgeIdx, "async");
      } else if (srcJob?.kind === "event" || targetJob?.kind === "event") {
        edgeDeliveries.set(edgeIdx, "event");
      }
    }
    const outEdgeIdx = edges.length;
    edges.push({ from: gateId, to: t.target });
    if (targetJob?.kind === "dlq") {
      edgeDeliveries.set(outEdgeIdx, "dlq");
    } else if (targetJob?.kind === "queue") {
      edgeDeliveries.set(outEdgeIdx, "async");
    } else if (targetJob?.kind === "event") {
      edgeDeliveries.set(outEdgeIdx, "event");
    }
  }

  return renderFlowchartSvg({ direction: "LR", nodes, edges, groups }, style, {
    nodeTagPrefix: nodeTags,
    nodeServices,
    nodeKinds,
    nodeSubtitles,
    nodeBadges,
    edgeDeliveries,
    nodeDataAttrs,
    edgeDataAttrs,
  });
}

// ============================================================================
// 6. LOGICAL & PHYSICAL DATA MODEL
// ============================================================================

const LOGICAL_ER_MAX_DISPLAY_FIELDS = 6;
const DATA_MODEL_MAX_DISPLAY_COLUMNS = 8;

export function renderLogicalErSvg(
  block: Extract<BlockOf<"data_model">, { mode: "logical" }>,
  style: ModernDiagramStyle,
): string {
  const model: ErModel = {
    entities: block.entities.map((e) => ({
      id: e.id,
      label: e.title,
      fields: (e.attributes ?? [])
        .slice(0, LOGICAL_ER_MAX_DISPLAY_FIELDS)
        .map((attr) => ({ name: attr })),
    })),
    relations: block.relations.map((r) => ({
      from: r.from,
      to: r.to,
      fromCard: r.from_count as ErCardinality,
      toCard: r.to_count as ErCardinality,
      label: r.title,
      dashed: true,
    })),
  };
  return renderErSvg(model, style);
}

export type DataModelSvgOptions = {
  /** Optional group ID filter to render a single group + cross-group FK portals */
  domainId?: string;
  /** Resolved group ID per table name */
  tableDomainMap?: ReadonlyMap<string, string>;
  /** Group title map (groupId -> display title) */
  domainTitles?: ReadonlyMap<string, string>;
};

export function renderDataModelSvg(
  block: Extract<BlockOf<"data_model">, { mode: "physical" }>,
  style: ModernDiagramStyle,
  options?: DataModelSvgOptions,
): string {
  const filterDomain = options?.domainId;
  const tableDomainMap = options?.tableDomainMap;
  const domainTitles = options?.domainTitles;
  const tableByName = new Map(block.tables.map((t) => [t.name, t]));

  const primaryNames = new Set(
    filterDomain
      ? block.tables
          .filter(
            (t) => (tableDomainMap?.get(t.name) ?? t.group) === filterDomain,
          )
          .map((t) => t.name)
      : block.tables.map((t) => t.name),
  );

  // When scoped to a single group, include external tables participating in FKs as clickable portal cards.
  const portalNames = new Set<string>();
  const relations: ErModel["relations"] = [];

  for (const table of block.tables) {
    for (const fk of table.foreign_keys ?? []) {
      const childIn = primaryNames.has(table.name);
      const parentIn = primaryNames.has(fk.table);
      if (filterDomain && !childIn && !parentIn) continue;
      if (filterDomain && !childIn) portalNames.add(table.name);
      if (filterDomain && !parentIn) portalNames.add(fk.table);

      const optional = table.columns.some(
        (c) => fk.columns.includes(c.name) && c.nullable,
      );
      const one = unconditionalUniqueKeys(table).some((key) =>
        key.every((k) => fk.columns.includes(k)),
      );
      const identifying = fk.columns.every((k) =>
        table.primary_key.includes(k),
      );
      relations.push({
        from: fk.table,
        to: table.name,
        fromCard: optional ? "0..1" : "1",
        toCard: one ? "0..1" : "0..*",
        label: fk.columns.join(", "),
        dashed: !identifying || !childIn || !parentIn,
        onDelete: fk.on_delete,
        onUpdate: fk.on_update,
      });
    }
  }

  const includedTables = [
    ...block.tables.filter((t) => primaryNames.has(t.name)),
    ...[...portalNames]
      .map((name) => tableByName.get(name))
      .filter((t): t is NonNullable<typeof t> => Boolean(t)),
  ];

  const entities = includedTables.map((table) => {
    const isPortal = portalNames.has(table.name);
    const resolvedDomain = tableDomainMap?.get(table.name) ?? table.group;
    const domainTitle = resolvedDomain
      ? (domainTitles?.get(resolvedDomain) ?? resolvedDomain)
      : undefined;
    const pkSet = new Set(table.primary_key);
    const fkSet = new Set(
      (table.foreign_keys ?? []).flatMap((fk) => fk.columns),
    );
    const maxCols = isPortal ? 3 : DATA_MODEL_MAX_DISPLAY_COLUMNS;
    return {
      id: table.name,
      label: table.name,
      portal: isPortal,
      badge: isPortal
        ? `↗ ${domainTitle ?? "別グループ"}`
        : table.scope === "shared"
          ? "共通"
          : undefined,
      dataAttrs: {
        ...(resolvedDomain ? { "data-er-domain": resolvedDomain } : {}),
        ...(table.scope ? { "data-er-scope": table.scope } : {}),
        ...(isPortal && resolvedDomain
          ? { "data-er-portal-domain": resolvedDomain }
          : {}),
      },
      fields: table.columns.slice(0, maxCols).map((c) => {
        const keys: string[] = [];
        if (pkSet.has(c.name)) keys.push("PK");
        if (fkSet.has(c.name)) keys.push("FK");
        return {
          name: c.name,
          type: c.type,
          keys: keys.length ? keys : undefined,
        };
      }),
    };
  });

  return renderErSvg({ entities, relations }, style);
}
