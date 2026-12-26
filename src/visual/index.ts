import type { BlockOf, SpecDocument } from "@jiku-lang/jiku/document";
import { analyzeDecisionTableSymbolic } from "@jiku-lang/jiku/formal";
import {
  analyzeStateMachine,
  buildStateMachineModel,
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
  diffStateMachineBehavior,
  type StateMachineAxisModel,
  type StateMachineBehaviorDiff,
} from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import type { JikuPackRegistry } from "../specs/jiku/pack-registry";
import {
  comparisonLimit,
  diffSpecSources,
  formatSpecDiffMarkdown,
  type DiffSourceEntry,
  type SpecProjectDiffResult,
} from "../tools/diff";

export { renderCharts, type ChartOutput } from "./charts";

export type VisualTheme = "light" | "dark";

export type StateMachineSvgOptions = {
  theme?: VisualTheme;
  /** Highlight deadlocks and invariant violations discovered by model checking (default: true). */
  highlightIssues?: boolean;
};

export type DecisionTableSvgOptions = {
  theme?: VisualTheme;
};

export type VisualDiffHtmlOptions = {
  title?: string;
  theme?: VisualTheme;
  registry?: JikuPackRegistry;
};

type ThemePalette = {
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  text: string;
  textMuted: string;
  accent: string;
  accentBg: string;
  accentBorder: string;
  added: string;
  addedBg: string;
  removed: string;
  removedBg: string;
  deadlock: string;
  deadlockBg: string;
  invariant: string;
  invariantBg: string;
  outcomeBg: string;
  outcomeBorder: string;
  chipBg: string;
};

const LIGHT_PALETTE: ThemePalette = {
  bg: "#ffffff",
  surface: "#f8fafc",
  surfaceMuted: "#f1f5f9",
  border: "#cbd5e1",
  borderStrong: "#64748b",
  text: "#0f172a",
  textMuted: "#475569",
  accent: "#1d4ed8",
  accentBg: "#eff6ff",
  accentBorder: "#93c5fd",
  added: "#059669",
  addedBg: "#ecfdf5",
  removed: "#dc2626",
  removedBg: "#fef2f2",
  deadlock: "#d97706",
  deadlockBg: "#fffbeb",
  invariant: "#dc2626",
  invariantBg: "#fee2e2",
  outcomeBg: "#f0fdf4",
  outcomeBorder: "#86efac",
  chipBg: "#e2e8f0",
};

const DARK_PALETTE: ThemePalette = {
  bg: "#0f172a",
  surface: "#1e293b",
  surfaceMuted: "#172033",
  border: "#334155",
  borderStrong: "#94a3b8",
  text: "#f8fafc",
  textMuted: "#94a3b8",
  accent: "#60a5fa",
  accentBg: "#1e3a5f",
  accentBorder: "#3b82f6",
  added: "#34d399",
  addedBg: "#064e3b",
  removed: "#f87171",
  removedBg: "#7f1d1d",
  deadlock: "#fbbf24",
  deadlockBg: "#78350f",
  invariant: "#f87171",
  invariantBg: "#7f1d1d",
  outcomeBg: "#052e16",
  outcomeBorder: "#15803d",
  chipBg: "#334155",
};

function paletteFor(theme: VisualTheme = "light"): ThemePalette {
  return theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function estimateTextWidth(text: string, charPx = 7.4): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? charPx * 1.75 : charPx;
  }
  return Math.ceil(width);
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

type RenderEdgeKind = "normal" | "added" | "removed" | "violation";

type RenderEdge = {
  from: string | null;
  to: string;
  label: string;
  kind: RenderEdgeKind;
};

type RenderNode = {
  name: string;
  isInitial: boolean;
  isTerminal: boolean;
  diffKind: "normal" | "added" | "removed";
  isDeadlock: boolean;
  isInvariantViolation: boolean;
};

type AxisRenderSpec = {
  id: string;
  title: string;
  nodes: RenderNode[];
  edges: RenderEdge[];
};

function formatEdgeLabel(edge: {
  event: string;
  guard?: string;
  requires?: {
    axes?: Record<string, string[]>;
    flags?: Record<string, boolean>;
  };
  setFlags?: Record<string, boolean>;
  sync?: string;
  decisionOutcome?: string;
  allowedRoles?: string[];
}): string {
  const parts = [edge.event];
  if (edge.guard) {
    parts.push(`[${edge.guard}]`);
  } else if (edge.requires) {
    const reqs: string[] = [];
    for (const [axis, states] of Object.entries(edge.requires.axes ?? {})) {
      if (states.length > 0) reqs.push(`${axis}=${states.join("|")}`);
    }
    for (const [flag, val] of Object.entries(edge.requires.flags ?? {})) {
      reqs.push(val ? flag : `!${flag}`);
    }
    if (reqs.length > 0) parts.push(`[${reqs.join("&")}]`);
  }
  if (edge.decisionOutcome) parts.push(`?${edge.decisionOutcome}`);
  if (edge.allowedRoles && edge.allowedRoles.length > 0) {
    parts.push(`@${edge.allowedRoles.join(",")}`);
  }
  if (edge.setFlags && Object.keys(edge.setFlags).length > 0) {
    const flags = Object.entries(edge.setFlags)
      .map(([k, v]) => `${k}=${v}`)
      .join(",");
    parts.push(`{${flags}}`);
  }
  if (edge.sync) parts.push(`⇄${edge.sync}`);
  return parts.join(" ");
}

function layoutAxisNodes(
  nodes: readonly RenderNode[],
  edges: readonly RenderEdge[],
): {
  positions: Map<string, { x: number; y: number; w: number; h: number }>;
  hasCreation: boolean;
  startX: number;
  startY: number;
  width: number;
  height: number;
} {
  const nodeW = 148;
  const nodeH = 44;
  const colGap = 150;
  const rowGap = 78;
  const padX = 48;
  const padY = 44;

  const hasCreation = edges.some((e) => e.from === null);
  const startOffsetX = hasCreation ? 76 : 0;

  // Deterministic BFS rank assignment from initial / creation target states.
  const rank = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.name, []);
  for (const e of edges) {
    if (e.from !== null) {
      adj.get(e.from)?.push(e.to);
    }
  }

  const queue: string[] = [];
  for (const n of nodes) {
    if (n.isInitial || edges.some((e) => e.from === null && e.to === n.name)) {
      if (!rank.has(n.name)) {
        rank.set(n.name, 0);
        queue.push(n.name);
      }
    }
  }
  if (queue.length === 0 && nodes.length > 0) {
    rank.set(nodes[0]!.name, 0);
    queue.push(nodes[0]!.name);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curRank = rank.get(cur) ?? 0;
    for (const next of adj.get(cur) ?? []) {
      if (!rank.has(next)) {
        rank.set(next, curRank + 1);
        queue.push(next);
      }
    }
  }

  // Place any unreachable states in a trailing column.
  const maxRank = [...rank.values()].reduce((a, b) => Math.max(a, b), 0);
  for (const n of nodes) {
    if (!rank.has(n.name)) {
      rank.set(n.name, maxRank + 1);
    }
  }

  const byRank = new Map<number, RenderNode[]>();
  for (const n of nodes) {
    const r = rank.get(n.name) ?? 0;
    const list = byRank.get(r) ?? [];
    list.push(n);
    byRank.set(r, list);
  }

  const maxRows = [...byRank.values()].reduce(
    (m, list) => Math.max(m, list.length),
    1,
  );
  const rankCount = Math.max(1, byRank.size);
  const sortedRanks = [...byRank.keys()].sort((a, b) => a - b);

  const positions = new Map<
    string,
    { x: number; y: number; w: number; h: number }
  >();
  const totalHeight =
    padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap;

  for (let colIdx = 0; colIdx < sortedRanks.length; colIdx += 1) {
    const r = sortedRanks[colIdx]!;
    const colNodes = byRank.get(r) ?? [];
    const colSpan =
      colNodes.length * nodeH + Math.max(0, colNodes.length - 1) * rowGap;
    const topY = (totalHeight - colSpan) / 2;
    const x = padX + startOffsetX + colIdx * (nodeW + colGap);
    for (let rowIdx = 0; rowIdx < colNodes.length; rowIdx += 1) {
      const y = topY + rowIdx * (nodeH + rowGap);
      positions.set(colNodes[rowIdx]!.name, { x, y, w: nodeW, h: nodeH });
    }
  }

  const width =
    padX * 2 +
    startOffsetX +
    rankCount * nodeW +
    Math.max(0, rankCount - 1) * colGap;
  const startX = padX + 12;
  const startY = totalHeight / 2;

  return {
    positions,
    hasCreation,
    startX,
    startY,
    width: Math.max(360, width),
    height: Math.max(170, totalHeight + 28),
  };
}

function renderAxisGroup(
  axis: AxisRenderSpec,
  offsetY: number,
  multiAxis: boolean,
  palette: ThemePalette,
  markerPrefix: string,
): { svg: string; width: number; height: number } {
  const layout = layoutAxisNodes(axis.nodes, axis.edges);
  const headerH = multiAxis ? 34 : 0;
  const bandW = layout.width;
  const bandH = layout.height + headerH;
  const parts: string[] = [];

  parts.push(`<g transform="translate(0, ${offsetY})">`);
  if (multiAxis) {
    parts.push(
      `<rect x="8" y="4" width="${bandW - 16}" height="${bandH - 8}" rx="10" fill="${palette.surface}" stroke="${palette.border}" stroke-width="1.2"/>`,
    );
    parts.push(
      `<text x="24" y="25" font-size="13" font-weight="700" fill="${palette.text}">${escapeXml(axis.title)} <tspan font-weight="400" fill="${palette.textMuted}">(#${escapeXml(axis.id)})</tspan></text>`,
    );
  }

  parts.push(`<g transform="translate(0, ${headerH})">`);

  // Start pseudo-node for creation transitions (`* -> state`)
  if (layout.hasCreation) {
    parts.push(
      `<circle cx="${layout.startX}" cy="${layout.startY}" r="8" fill="${palette.accent}"/>`,
    );
  }

  // Group parallel edges between same (from, to) so labels don't overlap.
  const pairCounts = new Map<string, number>();
  const pairIndex = new Map<string, number>();
  const hasReverse = new Set<string>();
  for (const e of axis.edges) {
    const key = `${e.from ?? "*"}->${e.to}`;
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    if (e.from !== null) {
      hasReverse.add(`${e.from}->${e.to}`);
    }
  }

  const edgeLabelParts: string[] = [];

  for (const edge of axis.edges) {
    const toPos = layout.positions.get(edge.to);
    if (!toPos) continue;
    const key = `${edge.from ?? "*"}->${edge.to}`;
    const idx = pairIndex.get(key) ?? 0;
    pairIndex.set(key, idx + 1);
    const total = pairCounts.get(key) ?? 1;

    const stroke =
      edge.kind === "added"
        ? palette.added
        : edge.kind === "removed"
          ? palette.removed
          : edge.kind === "violation"
            ? palette.invariant
            : palette.borderStrong;
    const markerId =
      edge.kind === "added"
        ? `${markerPrefix}-arrow-added`
        : edge.kind === "removed"
          ? `${markerPrefix}-arrow-removed`
          : edge.kind === "violation"
            ? `${markerPrefix}-arrow-violation`
            : `${markerPrefix}-arrow`;
    const dash =
      edge.kind === "removed"
        ? ' stroke-dasharray="6 4"'
        : edge.kind === "violation"
          ? ' stroke-dasharray="6 3"'
          : "";
    const strokeW = edge.kind === "normal" ? "1.6" : "2.4";
    const prefix =
      edge.kind === "added" ? "+ " : edge.kind === "removed" ? "- " : "";
    const labelText = truncateText(`${prefix}${edge.label}`, 44);
    const dataAttr = edge.kind === "violation" ? ' data-violation="true"' : "";

    let pathD = "";
    let labelX = 0;
    let labelY = 0;

    if (edge.from === null) {
      const sx = layout.startX + 9;
      const sy = layout.startY;
      const tx = toPos.x - 4;
      const ty = toPos.y + toPos.h / 2 + (idx - (total - 1) / 2) * 14;
      const cx = (sx + tx) / 2;
      const cy = (sy + ty) / 2 + (idx - (total - 1) / 2) * 20;
      pathD = `M ${sx} ${sy} Q ${cx} ${cy} ${tx} ${ty}`;
      labelX = cx;
      labelY = Math.min(cy - 8, toPos.y - 12);
    } else if (edge.from === edge.to) {
      const cx = toPos.x + toPos.w / 2;
      const topY = toPos.y;
      const loopH = 34 + idx * 18;
      pathD = `M ${cx - 18} ${topY} C ${cx - 32} ${topY - loopH}, ${cx + 32} ${topY - loopH}, ${cx + 18} ${topY - 3}`;
      labelX = cx;
      labelY = topY - loopH - 4;
    } else {
      const fromPos = layout.positions.get(edge.from);
      if (!fromPos) continue;
      const fCx = fromPos.x + fromPos.w / 2;
      const fCy = fromPos.y + fromPos.h / 2;
      const tCx = toPos.x + toPos.w / 2;
      const tCy = toPos.y + toPos.h / 2;
      const dx = tCx - fCx;
      const dy = tCy - fCy;
      const horizontal = Math.abs(dx) >= Math.abs(dy);

      const sx = horizontal
        ? dx >= 0
          ? fromPos.x + fromPos.w
          : fromPos.x
        : fCx;
      const sy = horizontal
        ? fCy
        : dy >= 0
          ? fromPos.y + fromPos.h
          : fromPos.y;
      const tx = horizontal
        ? dx >= 0
          ? toPos.x - 4
          : toPos.x + toPos.w + 4
        : tCx;
      const ty = horizontal
        ? tCy
        : dy >= 0
          ? toPos.y - 4
          : toPos.y + toPos.h + 4;

      const reverse = hasReverse.has(`${edge.to}->${edge.from}`);
      const spread = (idx - (total - 1) / 2) * 32;
      const curveOffset = (reverse ? (dx >= 0 ? -24 : 24) : 0) + spread;
      const mx = (sx + tx) / 2;
      const my = (sy + ty) / 2;
      const cx = horizontal ? mx : mx + curveOffset;
      const cy = horizontal ? my + curveOffset : my;
      pathD = `M ${sx} ${sy} Q ${cx} ${cy} ${tx} ${ty}`;
      labelX = (sx + 2 * cx + tx) / 4;
      labelY = (sy + 2 * cy + ty) / 4 - 6;
    }

    parts.push(
      `<path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${strokeW}"${dash}${dataAttr} marker-end="url(#${markerId})"/>`,
    );

    const pillW = Math.max(46, estimateTextWidth(labelText, 6.2) + 14);
    const pillBg =
      edge.kind === "added"
        ? palette.addedBg
        : edge.kind === "removed"
          ? palette.removedBg
          : edge.kind === "violation"
            ? palette.invariantBg
            : palette.bg;
    const pillStroke =
      edge.kind === "added"
        ? palette.added
        : edge.kind === "removed"
          ? palette.removed
          : edge.kind === "violation"
            ? palette.invariant
            : palette.border;
    const pillX = Math.max(
      14,
      Math.min(bandW - pillW - 14, Math.round(labelX - pillW / 2)),
    );
    edgeLabelParts.push(
      `<rect x="${pillX}" y="${Math.round(labelY - 11)}" width="${pillW}" height="18" rx="9" fill="${pillBg}" stroke="${pillStroke}" stroke-width="1"/>`,
    );
    edgeLabelParts.push(
      `<text x="${Math.round(pillX + pillW / 2)}" y="${Math.round(labelY + 1)}" text-anchor="middle" font-size="10.5" font-weight="${edge.kind === "normal" ? "500" : "700"}" fill="${edge.kind === "normal" ? palette.text : stroke}">${escapeXml(labelText)}</text>`,
    );
  }

  // Draw state nodes on top of edges
  for (const node of axis.nodes) {
    const pos = layout.positions.get(node.name);
    if (!pos) continue;
    let fill = palette.surface;
    let stroke = palette.borderStrong;
    let strokeW = 1.6;
    let dash = "";

    if (node.diffKind === "added") {
      fill = palette.addedBg;
      stroke = palette.added;
      strokeW = 2.2;
    } else if (node.diffKind === "removed") {
      fill = palette.removedBg;
      stroke = palette.removed;
      dash = ' stroke-dasharray="5 3"';
      strokeW = 2;
    } else if (node.isInitial) {
      fill = palette.accentBg;
      stroke = palette.accent;
      strokeW = 2;
    }

    if (node.isDeadlock) {
      fill = palette.deadlockBg;
      stroke = palette.deadlock;
      strokeW = 2.6;
    }
    if (node.isInvariantViolation) {
      fill = palette.invariantBg;
      stroke = palette.invariant;
      strokeW = 2.8;
    }

    if (node.isTerminal) {
      parts.push(
        `<rect x="${pos.x - 4}" y="${pos.y - 4}" width="${pos.w + 8}" height="${pos.h + 8}" rx="12" fill="none" stroke="${stroke}" stroke-width="1.4"${dash}/>`,
      );
    }
    parts.push(
      `<rect x="${pos.x}" y="${pos.y}" width="${pos.w}" height="${pos.h}" rx="9" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${dash}/>`,
    );

    if (node.isInitial && !layout.hasCreation) {
      parts.push(
        `<circle cx="${pos.x + 14}" cy="${pos.y + pos.h / 2}" r="4.5" fill="${palette.accent}"/>`,
      );
    }

    const displayName = truncateText(node.name, 18);
    parts.push(
      `<text x="${pos.x + pos.w / 2 + (node.isInitial && !layout.hasCreation ? 5 : 0)}" y="${pos.y + pos.h / 2 + 4}" text-anchor="middle" font-size="12.5" font-weight="600" fill="${palette.text}">${escapeXml(displayName)}</text>`,
    );

    if (node.isInvariantViolation) {
      parts.push(
        `<rect x="${pos.x + pos.w - 68}" y="${pos.y - 10}" width="66" height="16" rx="8" fill="${palette.invariant}"/>`,
        `<text x="${pos.x + pos.w - 35}" y="${pos.y + 1}" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">INVARIANT</text>`,
      );
    } else if (node.isDeadlock) {
      parts.push(
        `<rect x="${pos.x + pos.w - 66}" y="${pos.y - 10}" width="64" height="16" rx="8" fill="${palette.deadlock}"/>`,
        `<text x="${pos.x + pos.w - 34}" y="${pos.y + 1}" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">DEADLOCK</text>`,
      );
    }
  }

  parts.push(...edgeLabelParts);
  parts.push("</g></g>");
  return { svg: parts.join(""), width: bandW, height: bandH };
}

function renderSvgShell(
  width: number,
  height: number,
  title: string,
  palette: ThemePalette,
  markerPrefix: string,
  body: string,
): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(title)}" style="max-width:100%;height:auto;display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:${palette.bg};border-radius:10px;">`,
    `<title>${escapeXml(title)}</title>`,
    `<defs>`,
    `<marker id="${markerPrefix}-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.borderStrong}"/></marker>`,
    `<marker id="${markerPrefix}-arrow-added" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.added}"/></marker>`,
    `<marker id="${markerPrefix}-arrow-removed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.removed}"/></marker>`,
    `<marker id="${markerPrefix}-arrow-violation" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${palette.invariant}"/></marker>`,
    `</defs>`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1"/>`,
    body,
    `</svg>`,
  ].join("");
}

/**
 * Renders a `state_transitions` block (single or multi-axis) as a standalone
 * React-free vector SVG diagram with optional deadlock and invariant highlights.
 */
export function renderStateMachineSvg(
  block: BlockOf<"state_transitions">,
  options: StateMachineSvgOptions = {},
): string {
  const palette = paletteFor(options.theme);
  const highlightIssues = options.highlightIssues !== false;
  const model = buildStateMachineModel(block);
  const analysis = highlightIssues ? analyzeStateMachine(block) : undefined;

  const deadlockByAxis = new Map<string, Set<string>>();
  const invariantByAxis = new Map<string, Set<string>>();
  const violationEdges = new Set<string>();
  if (analysis) {
    for (const snap of analysis.deadlockSnapshots) {
      for (const [axisId, state] of Object.entries(snap)) {
        if (!state) continue;
        const set = deadlockByAxis.get(axisId) ?? new Set<string>();
        set.add(state);
        deadlockByAxis.set(axisId, set);
      }
    }
    for (const inv of analysis.invariantViolations) {
      for (const [axisId, state] of Object.entries(inv.snapshot)) {
        if (!state) continue;
        const set = invariantByAxis.get(axisId) ?? new Set<string>();
        set.add(state);
        invariantByAxis.set(axisId, set);
      }
      for (const step of inv.trace) {
        violationEdges.add(
          transitionSignature(step.axisId, step.from, step.to, step.event),
        );
        const set = invariantByAxis.get(step.axisId) ?? new Set<string>();
        set.add(step.to);
        invariantByAxis.set(step.axisId, set);
      }
    }
  }

  const markerPrefix = `jiku-sm-${block.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const headerH = 44;
  let y = headerH;
  let maxWidth = Math.max(420, estimateTextWidth(block.title, 8.5) + 120);
  const groups: string[] = [];

  for (const axis of model.axes) {
    const dlSet = deadlockByAxis.get(axis.id) ?? new Set<string>();
    const invSet = invariantByAxis.get(axis.id) ?? new Set<string>();
    const terminalSet = new Set(axis.terminal);
    const spec: AxisRenderSpec = {
      id: axis.id,
      title: axis.title,
      nodes: axis.states.map((s) => ({
        name: s.name,
        isInitial: axis.initial === s.name,
        isTerminal: terminalSet.has(s.name),
        diffKind: "normal",
        isDeadlock: dlSet.has(s.name),
        isInvariantViolation: invSet.has(s.name),
      })),
      edges: [
        ...axis.creations.map((c) => {
          const sig = transitionSignature(axis.id, null, c.to, c.event);
          return {
            from: null,
            to: c.to,
            label: formatEdgeLabel(c),
            kind: violationEdges.has(sig)
              ? ("violation" as const)
              : ("normal" as const),
          };
        }),
        ...axis.transitions.map((t) => {
          const sig = transitionSignature(axis.id, t.from, t.to, t.event);
          return {
            from: t.from,
            to: t.to,
            label: formatEdgeLabel(t),
            kind: violationEdges.has(sig)
              ? ("violation" as const)
              : ("normal" as const),
          };
        }),
      ],
    };
    const rendered = renderAxisGroup(
      spec,
      y,
      model.multiAxis,
      palette,
      markerPrefix,
    );
    groups.push(rendered.svg);
    maxWidth = Math.max(maxWidth, rendered.width);
    y += rendered.height + 8;
  }

  const violCount = analysis?.invariantViolations.length ?? 0;
  const metaSuffix =
    violCount > 0 ? ` · ${violCount} violation${violCount === 1 ? "" : "s"}` : "";
  const metaText = `#${block.id} · ${model.multiAxis ? `${model.axes.length} axes` : "single-axis"}${metaSuffix}`;
  maxWidth = Math.max(
    maxWidth,
    Math.ceil(estimateTextWidth(block.title, 8.8) + estimateTextWidth(metaText, 6.8) + 64),
  );

  const headerSvg = [
    `<text x="18" y="27" font-size="14" font-weight="700" fill="${palette.text}">${escapeXml(block.title)}</text>`,
    `<text x="${maxWidth - 18}" y="27" text-anchor="end" font-size="11" font-weight="${violCount > 0 ? "700" : "400"}" fill="${violCount > 0 ? palette.invariant : palette.textMuted}">${escapeXml(metaText)}</text>`,
    `<line x1="12" y1="38" x2="${maxWidth - 12}" y2="38" stroke="${palette.border}" stroke-width="1"/>`,
  ].join("");

  return renderSvgShell(
    maxWidth,
    Math.max(120, y + 8),
    block.title,
    palette,
    markerPrefix,
    `${headerSvg}${groups.join("")}`,
  );
}

function transitionSignature(
  axisId: string,
  from: string | null,
  to: string,
  event: string,
): string {
  return `${axisId}\0${from ?? "*"}\0${to}\0${event}`;
}

/**
 * Renders a visual behavioral diff SVG between two `state_transitions` blocks:
 * emerald for added transitions, dashed crimson for removed transitions,
 * amber badges for newly deadlocked states, and red badges for new invariant violations.
 */
export function renderStateMachineDiffSvg(
  before: BlockOf<"state_transitions">,
  after: BlockOf<"state_transitions">,
  diff?: StateMachineBehaviorDiff,
  options: StateMachineSvgOptions = {},
): string {
  const palette = paletteFor(options.theme);
  const behaviorDiff = diff ?? diffStateMachineBehavior(before, after);
  const beforeModel = buildStateMachineModel(before);
  const afterModel = buildStateMachineModel(after);

  const beforeAxisById = new Map<string, StateMachineAxisModel>(
    beforeModel.axes.map((a) => [a.id, a]),
  );
  const afterAxisById = new Map<string, StateMachineAxisModel>(
    afterModel.axes.map((a) => [a.id, a]),
  );
  const allAxisIds = [
    ...new Set([...beforeAxisById.keys(), ...afterAxisById.keys()]),
  ];

  const addedEdgeSet = new Set(
    behaviorDiff.addedTransitions.map((t) =>
      transitionSignature(t.axisId, t.from, t.to, t.event),
    ),
  );
  const removedEdgeSet = new Set(
    behaviorDiff.removedTransitions.map((t) =>
      transitionSignature(t.axisId, t.from, t.to, t.event),
    ),
  );

  const newDeadlockByAxis = new Map<string, Set<string>>();
  for (const snap of behaviorDiff.newlyDeadlocked) {
    for (const [axisId, state] of Object.entries(snap)) {
      if (!state) continue;
      const set = newDeadlockByAxis.get(axisId) ?? new Set<string>();
      set.add(state);
      newDeadlockByAxis.set(axisId, set);
    }
  }
  const newInvariantByAxis = new Map<string, Set<string>>();
  const newViolationEdges = new Set<string>();
  for (const inv of behaviorDiff.newlyViolatedInvariants) {
    for (const [axisId, state] of Object.entries(inv.snapshot)) {
      if (!state) continue;
      const set = newInvariantByAxis.get(axisId) ?? new Set<string>();
      set.add(state);
      newInvariantByAxis.set(axisId, set);
    }
    for (const step of inv.trace) {
      newViolationEdges.add(
        transitionSignature(step.axisId, step.from, step.to, step.event),
      );
      const set = newInvariantByAxis.get(step.axisId) ?? new Set<string>();
      set.add(step.to);
      newInvariantByAxis.set(step.axisId, set);
    }
  }

  const markerPrefix = `jiku-diff-${after.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const headerH = 66;
  let y = headerH;
  let maxWidth = Math.max(520, estimateTextWidth(after.title, 8.5) + 180);
  const groups: string[] = [];
  const multiAxis = beforeModel.multiAxis || afterModel.multiAxis || allAxisIds.length > 1;

  for (const axisId of allAxisIds) {
    const bAxis = beforeAxisById.get(axisId);
    const aAxis = afterAxisById.get(axisId);
    const bStates = new Set((bAxis?.states ?? []).map((s) => s.name));
    const aStates = new Set((aAxis?.states ?? []).map((s) => s.name));
    const stateNames = [...new Set([...aStates, ...bStates])];
    const terminalSet = new Set(aAxis?.terminal ?? bAxis?.terminal ?? []);
    const dlSet = newDeadlockByAxis.get(axisId) ?? new Set<string>();
    const invSet = newInvariantByAxis.get(axisId) ?? new Set<string>();

    const nodes: RenderNode[] = stateNames.map((name) => ({
      name,
      isInitial: (aAxis?.initial ?? bAxis?.initial) === name,
      isTerminal: terminalSet.has(name),
      diffKind:
        aStates.has(name) && !bStates.has(name)
          ? "added"
          : !aStates.has(name) && bStates.has(name)
            ? "removed"
            : "normal",
      isDeadlock: dlSet.has(name),
      isInvariantViolation: invSet.has(name),
    }));

    const edges: RenderEdge[] = [];
    const seenEdgeSig = new Set<string>();
    const pushEdge = (
      from: string | null,
      to: string,
      label: string,
      sig: string,
      kind: RenderEdgeKind,
    ) => {
      const dedupe = `${sig}\0${kind}`;
      if (seenEdgeSig.has(dedupe)) return;
      seenEdgeSig.add(dedupe);
      edges.push({ from, to, label, kind });
    };

    for (const c of aAxis?.creations ?? []) {
      const sig = transitionSignature(axisId, null, c.to, c.event);
      pushEdge(
        null,
        c.to,
        formatEdgeLabel(c),
        sig,
        addedEdgeSet.has(sig)
          ? "added"
          : newViolationEdges.has(sig)
            ? "violation"
            : "normal",
      );
    }
    for (const t of aAxis?.transitions ?? []) {
      const sig = transitionSignature(axisId, t.from, t.to, t.event);
      pushEdge(
        t.from,
        t.to,
        formatEdgeLabel(t),
        sig,
        addedEdgeSet.has(sig)
          ? "added"
          : newViolationEdges.has(sig)
            ? "violation"
            : "normal",
      );
    }
    for (const c of bAxis?.creations ?? []) {
      const sig = transitionSignature(axisId, null, c.to, c.event);
      if (removedEdgeSet.has(sig)) {
        pushEdge(null, c.to, formatEdgeLabel(c), sig, "removed");
      }
    }
    for (const t of bAxis?.transitions ?? []) {
      const sig = transitionSignature(axisId, t.from, t.to, t.event);
      if (removedEdgeSet.has(sig)) {
        pushEdge(t.from, t.to, formatEdgeLabel(t), sig, "removed");
      }
    }

    const rendered = renderAxisGroup(
      {
        id: axisId,
        title: aAxis?.title ?? bAxis?.title ?? axisId,
        nodes,
        edges,
      },
      y,
      multiAxis,
      palette,
      markerPrefix,
    );
    groups.push(rendered.svg);
    maxWidth = Math.max(maxWidth, rendered.width);
    y += rendered.height + 8;
  }

  const diffTitleText = `${after.title} — Behavioral Diff`;
  const diffSummaryText = `+${behaviorDiff.addedTransitions.length} / -${behaviorDiff.removedTransitions.length} transitions · Deadlocks +${behaviorDiff.newlyDeadlocked.length} · Invariants +${behaviorDiff.newlyViolatedInvariants.length}`;
  maxWidth = Math.max(
    maxWidth,
    Math.ceil(
      estimateTextWidth(diffTitleText, 8.8) + estimateTextWidth(diffSummaryText, 6.6) + 64,
    ),
  );

  const legendSvg = [
    `<text x="18" y="25" font-size="14" font-weight="700" fill="${palette.text}">${escapeXml(diffTitleText)}</text>`,
    `<text x="${maxWidth - 18}" y="25" text-anchor="end" font-size="11" fill="${palette.textMuted}">${escapeXml(diffSummaryText)}</text>`,
    // Legend chips
    `<rect x="18" y="36" width="12" height="10" rx="3" fill="${palette.addedBg}" stroke="${palette.added}" stroke-width="1.5"/>`,
    `<text x="35" y="45" font-size="10.5" fill="${palette.textMuted}">Added</text>`,
    `<rect x="82" y="36" width="12" height="10" rx="3" fill="${palette.removedBg}" stroke="${palette.removed}" stroke-width="1.5" stroke-dasharray="3 2"/>`,
    `<text x="99" y="45" font-size="10.5" fill="${palette.textMuted}">Removed</text>`,
    `<rect x="160" y="36" width="12" height="10" rx="3" fill="${palette.deadlockBg}" stroke="${palette.deadlock}" stroke-width="1.5"/>`,
    `<text x="177" y="45" font-size="10.5" fill="${palette.textMuted}">New Deadlock</text>`,
    `<rect x="266" y="36" width="12" height="10" rx="3" fill="${palette.invariantBg}" stroke="${palette.invariant}" stroke-width="1.5"/>`,
    `<text x="283" y="45" font-size="10.5" fill="${palette.textMuted}">Invariant Violation</text>`,
    `<line x1="12" y1="56" x2="${maxWidth - 12}" y2="56" stroke="${palette.border}" stroke-width="1"/>`,
  ].join("");

  return renderSvgShell(
    maxWidth,
    Math.max(140, y + 8),
    `${after.title} Behavioral Diff`,
    palette,
    markerPrefix,
    `${legendSvg}${groups.join("")}`,
  );
}

function formatDecisionCell(cell: string | readonly string[]): string {
  return Array.isArray(cell) ? cell.join(", ") : String(cell);
}

function isPredicateOrRangeText(text: string): boolean {
  return /^(?:<=|>=|!=|<|>)|\.\.<?/.test(text.trim());
}

/**
 * Renders a `decision_table` block as a standalone React-free vector SVG matrix
 * with hit-policy pill, predicate/range chips, and conflict/gap/subsumed highlights.
 */
export function renderDecisionTableSvg(
  block: BlockOf<"decision_table">,
  options: DecisionTableSvgOptions = {},
): string {
  const palette = paletteFor(options.theme);
  const conflicts = detectDecisionTableConflicts(block);
  const gaps = detectDecisionTableGaps(block);
  const symbolic = analyzeDecisionTableSymbolic(block);
  const conflictingRows = new Set<number>();
  for (const c of conflicts) {
    conflictingRows.add(c.rowA);
    conflictingRows.add(c.rowB);
  }
  const subsumedRows = new Set<number>(
    symbolic.subsumedRules.map((s) => s.ruleIndex),
  );

  const condCount = block.conditions.length;
  const maxOutcomeLen = block.rules.reduce(
    (m, r) => Math.max(m, r.outcomes.length),
    0,
  );
  const outcomeHeaders =
    block.outcome_columns && block.outcome_columns.length > 0
      ? block.outcome_columns
      : Array.from(
          { length: Math.max(1, maxOutcomeLen) },
          (_, i) => (maxOutcomeLen <= 1 ? "Outcome" : `Outcome ${i + 1}`),
        );
  const allHeaders = [...block.conditions, ...outcomeHeaders];

  const rowNumW = 48;
  const colWidths = allHeaders.map((header, idx) => {
    let maxW = estimateTextWidth(header, 7.6) + 26;
    for (let r = 0; r < block.rules.length; r += 1) {
      const rule = block.rules[r]!;
      const cell =
        idx < condCount
          ? rule.values[idx]
          : rule.outcomes[idx - condCount];
      let text = cell !== undefined ? formatDecisionCell(cell) : "";
      if (subsumedRows.has(r) && idx === allHeaders.length - 1) {
        text = `${text} [subsumed]`;
      }
      maxW = Math.max(maxW, estimateTextWidth(truncateText(text, 34), 7.2) + 26);
    }
    return Math.min(260, Math.max(96, maxW));
  });

  const pad = 16;
  const dividerGap = 28;
  const policy = block.hit_policy ?? "first";
  const statusLabel =
    conflicts.length > 0
      ? `⚠ ${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}`
      : gaps.uncoveredCount > 0 && subsumedRows.size > 0
        ? `⚠ ${gaps.uncoveredCount} gap${gaps.uncoveredCount === 1 ? "" : "s"} · ${subsumedRows.size} subsumed`
        : gaps.uncoveredCount > 0
          ? `○ ${gaps.uncoveredCount} gap${gaps.uncoveredCount === 1 ? "" : "s"}`
          : subsumedRows.size > 0
            ? `⚠ ${subsumedRows.size} subsumed`
            : "✓ verified";
  const statusColor =
    conflicts.length > 0
      ? palette.removed
      : gaps.uncoveredCount > 0 || subsumedRows.size > 0
        ? palette.deadlock
        : palette.added;
  const statusBg =
    conflicts.length > 0
      ? palette.removedBg
      : gaps.uncoveredCount > 0 || subsumedRows.size > 0
        ? palette.deadlockBg
        : palette.addedBg;

  const statusW = estimateTextWidth(statusLabel, 6.8) + 22;
  const policyText = `hit_policy: ${policy}`;
  const policyW = estimateTextWidth(policyText, 6.6) + 20;
  const titleW = estimateTextWidth(block.title, 8.6);
  const minHeaderInnerW = titleW + policyW + statusW + 32;

  const baseTableW =
    rowNumW +
    colWidths.reduce((sum, w) => sum + w, 0) +
    dividerGap;
  const targetTableW = Math.max(420 - pad * 2, baseTableW, minHeaderInnerW);
  if (targetTableW > baseTableW && colWidths.length > 0) {
    const extraPerCol = (targetTableW - baseTableW) / colWidths.length;
    for (let i = 0; i < colWidths.length; i += 1) {
      colWidths[i] = Math.round(colWidths[i]! + extraPerCol);
    }
  }

  const condTotalW = colWidths
    .slice(0, condCount)
    .reduce((sum, w) => sum + w, 0);
  const outTotalW = colWidths
    .slice(condCount)
    .reduce((sum, w) => sum + w, 0);

  const tableW = rowNumW + condTotalW + dividerGap + outTotalW;
  const width = Math.max(420, tableW + pad * 2);
  const topBarH = 48;
  const headerH = 34;
  const rowH = 32;
  const height = topBarH + headerH + block.rules.length * rowH + pad + 12;

  const parts: string[] = [];
  // Title bar
  parts.push(
    `<text x="${pad}" y="29" font-size="14" font-weight="700" fill="${palette.text}">${escapeXml(block.title)}</text>`,
  );
  const statusX = width - pad - statusW;
  const policyX = statusX - policyW - 8;

  parts.push(
    `<rect x="${policyX}" y="13" width="${policyW}" height="22" rx="11" fill="${palette.accentBg}" stroke="${palette.accentBorder}" stroke-width="1"/>`,
    `<text x="${policyX + policyW / 2}" y="28" text-anchor="middle" font-size="10.5" font-weight="600" fill="${palette.accent}">${escapeXml(policyText)}</text>`,
    `<rect x="${statusX}" y="13" width="${statusW}" height="22" rx="11" fill="${statusBg}" stroke="${statusColor}" stroke-width="1"/>`,
    `<text x="${statusX + statusW / 2}" y="28" text-anchor="middle" font-size="10.5" font-weight="700" fill="${statusColor}">${escapeXml(statusLabel)}</text>`,
  );

  // Table header background
  const tableX = pad;
  const headerY = topBarH;
  parts.push(
    `<rect x="${tableX}" y="${headerY}" width="${rowNumW + condTotalW}" height="${headerH}" rx="4" fill="${palette.accentBg}" stroke="${palette.accentBorder}" stroke-width="1"/>`,
    `<rect x="${tableX + rowNumW + condTotalW + dividerGap}" y="${headerY}" width="${outTotalW}" height="${headerH}" rx="4" fill="${palette.outcomeBg}" stroke="${palette.outcomeBorder}" stroke-width="1"/>`,
    `<text x="${tableX + rowNumW / 2}" y="${headerY + 21}" text-anchor="middle" font-size="11" font-weight="700" fill="${palette.textMuted}">#</text>`,
    `<text x="${tableX + rowNumW + condTotalW + dividerGap / 2}" y="${headerY + 21}" text-anchor="middle" font-size="12" font-weight="700" fill="${palette.accent}">⇒</text>`,
  );

  let cx = tableX + rowNumW;
  for (let i = 0; i < allHeaders.length; i += 1) {
    if (i === condCount) cx += dividerGap;
    const w = colWidths[i]!;
    parts.push(
      `<text x="${cx + 10}" y="${headerY + 21}" font-size="11.5" font-weight="700" fill="${palette.text}">${escapeXml(truncateText(allHeaders[i]!, 26))}</text>`,
    );
    cx += w;
  }

  // Rule rows
  for (let r = 0; r < block.rules.length; r += 1) {
    const rule = block.rules[r]!;
    const ry = headerY + headerH + r * rowH;
    const isConflict = conflictingRows.has(r);
    const isSubsumed = !isConflict && subsumedRows.has(r);
    const rowFill = isConflict
      ? palette.removedBg
      : isSubsumed
        ? palette.surfaceMuted
        : r % 2 === 1
          ? palette.surface
          : palette.bg;
    const rowDataAttr = isConflict
      ? ' data-conflict="true"'
      : isSubsumed
        ? ' data-subsumed="true"'
        : "";
    const textFill = isSubsumed ? palette.textMuted : palette.text;
    const textDeco = isSubsumed ? ' text-decoration="line-through"' : "";

    parts.push(
      `<rect x="${tableX}" y="${ry}" width="${tableW}" height="${rowH}" fill="${rowFill}" stroke="${isConflict ? palette.removed : isSubsumed ? palette.deadlock : palette.border}" stroke-width="${isConflict ? "1.2" : isSubsumed ? "1" : "0.7"}"${rowDataAttr}/>`,
    );
    parts.push(
      `<text x="${tableX + rowNumW / 2}" y="${ry + 20}" text-anchor="middle" font-size="11" font-weight="${isConflict || isSubsumed ? "700" : "500"}" fill="${isConflict ? palette.removed : isSubsumed ? palette.deadlock : palette.textMuted}">${isConflict ? `⚠${r + 1}` : isSubsumed ? `⊘${r + 1}` : `${r + 1}`}</text>`,
    );

    let x = tableX + rowNumW;
    for (let i = 0; i < allHeaders.length; i += 1) {
      if (i === condCount) {
        parts.push(
          `<text x="${x + dividerGap / 2}" y="${ry + 20}" text-anchor="middle" font-size="11" fill="${palette.textMuted}">⇒</text>`,
        );
        x += dividerGap;
      }
      const w = colWidths[i]!;
      const rawCell =
        i < condCount ? rule.values[i] : rule.outcomes[i - condCount];
      const baseText = rawCell !== undefined ? formatDecisionCell(rawCell) : "";
      const text =
        isSubsumed && i === allHeaders.length - 1
          ? `${baseText} [subsumed]`
          : baseText;
      const shown = truncateText(text, 34);
      if (shown === "*") {
        parts.push(
          `<text x="${x + 12}" y="${ry + 20}" font-size="12" fill="${palette.textMuted}"${textDeco}>*</text>`,
        );
      } else if (i < condCount && isPredicateOrRangeText(shown)) {
        const chipW = Math.min(w - 14, estimateTextWidth(shown, 6.8) + 12);
        parts.push(
          `<rect x="${x + 8}" y="${ry + 7}" width="${chipW}" height="18" rx="4" fill="${palette.chipBg}"/>`,
          `<text x="${x + 14}" y="${ry + 20}" font-size="11" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" fill="${textFill}"${textDeco}>${escapeXml(shown)}</text>`,
        );
      } else {
        parts.push(
          `<text x="${x + 10}" y="${ry + 20}" font-size="11.5" font-weight="${i >= condCount ? "600" : "400"}" fill="${textFill}"${textDeco}>${escapeXml(shown)}</text>`,
        );
      }
      x += w;
    }
  }

  return renderSvgShell(
    width,
    height,
    block.title,
    palette,
    `jiku-dt-${block.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    parts.join(""),
  );
}

function parseDocMap(
  sources: readonly DiffSourceEntry[],
  registry?: JikuPackRegistry,
): Map<string, SpecDocument> {
  const out = new Map<string, SpecDocument>();
  for (const entry of sources) {
    const res = validateJikuInput(entry.source, {
      allowTbd: true,
      filePath: entry.file,
      specKey: entry.implicitSpecKey,
      ...(registry ? { registry } : {}),
    });
    if (res.document && !out.has(res.document.spec_key)) {
      out.set(res.document.spec_key, res.document);
    }
  }
  return out;
}

function formatWitnessInputs(
  labels: readonly string[],
  inputs: readonly string[],
): string {
  return inputs
    .map((val, i) => (labels[i] ? `${labels[i]}=${val}` : val))
    .join(", ");
}

function formatWitnessOutcomes(outcomes: readonly (readonly string[])[]): string {
  if (outcomes.length === 0) return "(undefined)";
  return outcomes.map((row) => row.join(" / ")).join(" ; ");
}

/**
 * Generates a self-contained, CSP-safe, zero-React HTML5 visual behavioral diff
 * report embedding inline vector SVGs for `state_transitions` diffs and
 * `decision_table` verification matrices alongside permission deltas.
 */
export function renderVisualDiffHtml(
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
  options: VisualDiffHtmlOptions = {},
): string {
  const theme = options.theme ?? "light";
  const palette = paletteFor(theme);
  const title = options.title ?? "Jiku Visual Behavioral Diff";
  const diff = diffSpecSources(beforeSources, afterSources);
  const beforeDocs = parseDocMap(beforeSources, options.registry);
  const afterDocs = parseDocMap(afterSources, options.registry);

  let totalTransitionsAdded = 0;
  let totalTransitionsRemoved = 0;
  let totalDecisionChanges = 0;
  let incompleteTables = 0;
  let totalNewDeadlocks = 0;
  let totalNewInvariants = 0;
  let totalPermChanges = 0;

  for (const page of diff.pages) {
    if (!page.behavior) continue;
    for (const st of page.behavior.stateMachines) {
      totalTransitionsAdded += st.addedTransitions.length;
      totalTransitionsRemoved += st.removedTransitions.length;
      totalNewDeadlocks += st.newlyDeadlocked.length;
      totalNewInvariants += st.newlyViolatedInvariants.length;
    }
    for (const dt of page.behavior.decisionTables) {
      if (!dt.comparable) incompleteTables++;
      totalDecisionChanges +=
        dt.changedOutcomes.length +
        dt.newlyCovered.length +
        dt.newlyUncovered.length;
    }
    for (const pm of page.behavior.permissionMatrices) {
      totalPermChanges += pm.changes.length;
    }
  }

  const sections: string[] = [];
  sections.push(`<section class="card"><h2>Review · ${diff.review.impact}</h2>
    <p>${diff.review.complete ? "Compared modeled rules" : "Incomplete comparison"} · Prose and implementation unchecked</p>
    <ul>${diff.review.findings.slice(0, 8).map(f =>
      `<li>${escapeXml(f.file)}:${f.line ?? "—"} · ${escapeXml(f.reason)} · ${escapeXml(f.example)} · ${escapeXml(f.test)}</li>`).join("")}</ul></section>`);
  if (!diff.hasChanges && diff.review.complete) {
    sections.push(
      `<section class="card"><p class="muted">No semantic or behavioral changes detected.</p></section>`,
    );
  }

  for (const page of diff.pages) {
    const beforeDoc = beforeDocs.get(page.specKey);
    const afterDoc = afterDocs.get(page.specKey);
    const badgeClass =
      page.action === "added"
        ? "badge-added"
        : page.action === "removed"
          ? "badge-removed"
          : "badge-modified";
    const pageHeading = `${page.specKey}${page.afterTitle || page.beforeTitle ? ` — ${page.afterTitle ?? page.beforeTitle}` : ""}`;
    const bodyParts: string[] = [];

    if (page.behavior) {
      for (const st of page.behavior.stateMachines) {
        const beforeBlock = beforeDoc?.blocks.find(
          (b): b is BlockOf<"state_transitions"> =>
            b.type === "state_transitions" && b.id === st.blockId,
        );
        const afterBlock = afterDoc?.blocks.find(
          (b): b is BlockOf<"state_transitions"> =>
            b.type === "state_transitions" && b.id === st.blockId,
        );
        const svg =
          beforeBlock && afterBlock
            ? renderStateMachineDiffSvg(beforeBlock, afterBlock, st, { theme })
            : afterBlock
              ? renderStateMachineSvg(afterBlock, { theme })
              : "";
        bodyParts.push(
          `<div class="block-diff"><h3><code>#${escapeXml(st.blockId)}</code> State Machine (+${st.addedTransitions.length} / -${st.removedTransitions.length})</h3>${st.truncated ? "<p>Partial results. State exploration reached its limit.</p>" : ""}<div class="svg-wrap">${svg}</div></div>`,
        );
      }

      for (const dt of page.behavior.decisionTables) {
        const afterBlock = afterDoc?.blocks.find(
          (b): b is BlockOf<"decision_table"> =>
            b.type === "decision_table" && b.id === dt.blockId,
        );
        const svg = afterBlock
          ? renderDecisionTableSvg(afterBlock, { theme })
          : "";
        const rowsHtml = [
          ...dt.changedOutcomes.slice(0, 10).map(
            (c) =>
              `<tr><td><code>${escapeXml(formatWitnessInputs(dt.conditionLabels, c.inputs))}</code></td><td>${escapeXml(formatWitnessOutcomes(c.beforeOutcomes))}</td><td class="added">${escapeXml(formatWitnessOutcomes(c.afterOutcomes))}</td></tr>`,
          ),
          ...dt.newlyCovered.slice(0, 10).map(
            (c) =>
              `<tr><td><code>${escapeXml(formatWitnessInputs(dt.conditionLabels, c.inputs))}</code></td><td class="muted">(undefined)</td><td class="added">${escapeXml(formatWitnessOutcomes(c.afterOutcomes))}</td></tr>`,
          ),
          ...dt.newlyUncovered.slice(0, 10).map(
            (c) =>
              `<tr><td><code>${escapeXml(formatWitnessInputs(dt.conditionLabels, c.inputs))}</code></td><td>${escapeXml(formatWitnessOutcomes(c.beforeOutcomes))}</td><td class="removed">(undefined)</td></tr>`,
          ),
        ].join("");
        const tableHtml = rowsHtml
          ? `<table><thead><tr><th>Witness Input</th><th>Before</th><th>After</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
          : "";
        bodyParts.push(
          `<div class="block-diff"><h3><code>#${escapeXml(dt.blockId)}</code> Decision Table</h3>${dt.comparable ? "" : `<p><strong>Not comparable</strong> · ${comparisonLimit(dt.reason, "en")}</p>`}<div class="svg-wrap">${svg}</div>${tableHtml}</div>`,
        );
      }

      for (const pm of page.behavior.permissionMatrices) {
        const rows = pm.changes
          .map((ch) => {
            const target = ch.resource
              ? `${ch.action} (${ch.resource})`
              : ch.action;
            return `<tr><td><code>${escapeXml(ch.roleId)}</code></td><td>${escapeXml(target)}</td><td>${escapeXml(ch.beforeLevel ?? "—")}</td><td class="added"><strong>${escapeXml(ch.afterLevel ?? "—")}</strong></td></tr>`;
          })
          .join("");
        bodyParts.push(
          `<div class="block-diff"><h3><code>#${escapeXml(pm.blockId)}</code> Permission Matrix (${pm.changes.length} changes)</h3><table><thead><tr><th>Role</th><th>Action</th><th>Before</th><th>After</th></tr></thead><tbody>${rows}</tbody></table></div>`,
        );
      }
    }

    if (bodyParts.length === 0 && page.semantic) {
      const blkItems = page.semantic.blockChanges
        .map(
          (b) =>
            `<li><code>#${escapeXml(b.id)}</code> (${escapeXml(b.type)}): <strong>${escapeXml(b.action)}</strong></li>`,
        )
        .join("");
      if (blkItems) bodyParts.push(`<ul>${blkItems}</ul>`);
    }

    sections.push(
      `<section class="card"><div class="card-head"><h2>${escapeXml(pageHeading)}</h2><span class="badge ${badgeClass}">${escapeXml(page.action)}</span></div>${bodyParts.join("")}</section>`,
    );
  }

  if (diff.impactedReferences.length > 0) {
    const refRows = diff.impactedReferences
      .map(
        (imp) =>
          `<tr><td><code>${escapeXml(imp.fromSpecKey)}</code></td><td><code>${escapeXml(imp.fromFile)}</code></td><td><code>${escapeXml(imp.href)}</code></td></tr>`,
      )
      .join("");
    sections.push(
      `<section class="card"><h2>Impacted Cross-Page References (${diff.impactedReferences.length})</h2><table><thead><tr><th>From Spec</th><th>File</th><th>Reference</th></tr></thead><tbody>${refRows}</tbody></table></section>`,
    );
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"/>
<title>${escapeXml(title)}</title>
<style>
:root{color-scheme:${theme};}
*{box-sizing:border-box;}
body{margin:0;padding:28px 24px 48px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:${palette.surfaceMuted};color:${palette.text};line-height:1.5;}
.container{max-width:1120px;margin:0 auto;}
header{margin-bottom:20px;}
h1{margin:0 0 6px;font-size:22px;}
h2{margin:0;font-size:17px;}
h3{margin:0 0 10px;font-size:14px;color:${palette.textMuted};}
.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin-bottom:20px;}
.kpi{background:${palette.bg};border:1px solid ${palette.border};border-radius:10px;padding:12px 14px;}
.kpi .label{font-size:11px;color:${palette.textMuted};text-transform:uppercase;letter-spacing:.04em;}
.kpi .val{font-size:22px;font-weight:700;margin-top:4px;}
.card{background:${palette.bg};border:1px solid ${palette.border};border-radius:12px;padding:18px 20px;margin-bottom:16px;}
.card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;}
.badge{padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;text-transform:uppercase;}
.badge-added{background:${palette.addedBg};color:${palette.added};border:1px solid ${palette.added};}
.badge-removed{background:${palette.removedBg};color:${palette.removed};border:1px solid ${palette.removed};}
.badge-modified{background:${palette.accentBg};color:${palette.accent};border:1px solid ${palette.accentBorder};}
.block-diff{margin-top:16px;padding-top:14px;border-top:1px solid ${palette.border};}
.svg-wrap{overflow-x:auto;margin-bottom:12px;}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:8px;}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid ${palette.border};}
th{background:${palette.surface};font-weight:600;}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:${palette.surfaceMuted};padding:1px 5px;border-radius:4px;}
.added{color:${palette.added};font-weight:600;}
.removed{color:${palette.removed};font-weight:600;}
.warn{color:${palette.deadlock};font-weight:600;}
.muted{color:${palette.textMuted};}
</style>
</head>
<body>
<div class="container">
<header>
  <h1>${escapeXml(title)}</h1>
  <div class="muted">Self-contained behavioral diff report · zero runtime JS</div>
</header>
<div class="kpi-grid">
  <div class="kpi"><div class="label">Changed Specs</div><div class="val">${diff.pages.length}</div></div>
  <div class="kpi"><div class="label">Transitions Δ</div><div class="val"><span class="added">+${totalTransitionsAdded}</span> / <span class="removed">-${totalTransitionsRemoved}</span></div></div>
  <div class="kpi"><div class="label">Decision Cases Δ</div><div class="val">${incompleteTables ? `Incomplete (${incompleteTables} not compared)` : totalDecisionChanges}</div></div>
  <div class="kpi"><div class="label">New Deadlocks</div><div class="val${totalNewDeadlocks > 0 ? " warn" : ""}">${totalNewDeadlocks}</div></div>
  <div class="kpi"><div class="label">Invariant Violations</div><div class="val${totalNewInvariants > 0 ? " removed" : ""}">${totalNewInvariants}</div></div>
  <div class="kpi"><div class="label">Permissions Δ</div><div class="val">${totalPermChanges}</div></div>
</div>
${sections.join("\n")}
</div>
</body>
</html>
`;
}

/** Formats a project behavioral diff as PR-ready GitHub Flavored Markdown. */
export function renderVisualDiffMarkdown(diff: SpecProjectDiffResult): string {
  return formatSpecDiffMarkdown(diff);
}
