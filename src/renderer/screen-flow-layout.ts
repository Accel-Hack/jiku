import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  isHttpReference,
  parseExternalReference,
  parseSpecReference,
} from "@jiku-lang/jiku/spec-link";
import { Graph, layout, type Point } from "@dagrejs/dagre";
import type { ResolveInspectorHref } from "./inspector-model";
import {
  formatExternalTargetLabel,
  type ScreenFlowAreaModel,
} from "./screen-flow-model";

type ScreenFlow = BlockOf<"screen_flow">;

const FLAT_LAYOUT = {
  rankdir: "LR",
  marginx: 20,
  marginy: 20,
  nodesep: 28,
  ranksep: 48,
} as const;

const AREA_INNER_LAYOUT = {
  rankdir: "LR",
  marginx: 16,
  marginy: 16,
  nodesep: 22,
  ranksep: 44,
} as const;

const OVERVIEW_LAYOUT = {
  rankdir: "TB",
  marginx: 48,
  marginy: 36,
  nodesep: 38,
  ranksep: 68,
} as const;

const SCREEN_NODE_WIDTH = 176;
const SCREEN_NODE_HEIGHT = 60;
const SCREEN_NODE_WIDTH_WIDE = 196;
const SCREEN_NODE_HEIGHT_WITH_PATH = 76;
const SCREEN_NODE_HEIGHT_FULL = 88;
const EXTERNAL_NODE_WIDTH = 172;
const EXTERNAL_NODE_HEIGHT = 62;

const OVERVIEW_NODE_WIDTH = 216;
const OVERVIEW_NODE_HEIGHT = 124;

const PORTAL_WIDTH = 176;
const PORTAL_HEIGHT = 56;
const PORTAL_V_GAP = 14;
const PORTAL_H_GAP = 54;
const PORTAL_PAD = 20;

const CLUSTER_HEADER_HEIGHT = 38;
const CLUSTER_PAD = 14;
const CLUSTER_GAP = 24;
const CLUSTER_MARGIN = 20;

type LayoutNodePos = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type ExternalRefNode = {
  key: string;
  ref: string;
  href?: string;
  label: string;
  isSpec: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

type FlatEdgeLayout = {
  index: number;
  from: string;
  to?: string;
  externalKey?: string;
  tone: "normal" | "error" | "secondary";
  points: Point[];
};

export type FlatScreenFlowLayout = {
  width: number;
  height: number;
  nodes: Record<string, LayoutNodePos>;
  externalNodes: ExternalRefNode[];
  edges: FlatEdgeLayout[];
};

type OverviewEdgeLayout = {
  key: string;
  fromArea: string;
  toArea: string;
  count: number;
  errorCount: number;
  hubCount: number;
  points: Point[];
  labelX: number;
  labelY: number;
};

export type OverviewGraphLayout = {
  width: number;
  height: number;
  nodes: Record<string, LayoutNodePos>;
  edges: OverviewEdgeLayout[];
};

type AreaPortalNode = {
  key: string;
  direction: "in" | "out";
  kind: "area" | "external";
  targetAreaId?: string;
  targetScreenId?: string;
  ref?: string;
  href?: string;
  title: string;
  count: number;
  colorIndex?: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type AreaSubgraphEdge = {
  index: number;
  from: string;
  to?: string;
  portalKey?: string;
  portalDirection?: "in" | "out";
  tone: "normal" | "error" | "secondary";
  points: Point[];
};

export type AreaSubgraphLayout = {
  areaId: string;
  width: number;
  height: number;
  nodes: LayoutNodePos[];
  portals: AreaPortalNode[];
  edges: AreaSubgraphEdge[];
};

type ClusterFrameLayout = {
  areaId: string;
  title: string;
  colorIndex: number;
  screenCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

type ClusteredCrossEdge = {
  index: number;
  from: string;
  to?: string;
  portalKey?: string;
  fromArea: string;
  toArea: string;
  tone: "normal" | "error" | "secondary";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

type ClusteredFullLayout = {
  width: number;
  height: number;
  clusters: ClusterFrameLayout[];
  nodes: LayoutNodePos[];
  portals: AreaPortalNode[];
  intraEdges: {
    index: number;
    from: string;
    to: string;
    tone: "normal" | "error" | "secondary";
    points: Point[];
  }[];
  crossEdges: ClusteredCrossEdge[];
};

type ScreenFlowMultiAreaLayouts = {
  overview: OverviewGraphLayout;
  byArea: Record<string, AreaSubgraphLayout>;
  clusteredFull: ClusteredFullLayout;
};

function computeScreenNodeDimensions(screens: ScreenFlow["screens"]): {
  width: number;
  height: number;
} {
  const hasPath = screens.some((s) => s.path !== undefined);
  const hasMeta = screens.some(
    (s) =>
      s.progress !== undefined ||
      s.scope === "shared" ||
      (s.roles && s.roles.length > 0),
  );
  return {
    width: hasPath || hasMeta ? SCREEN_NODE_WIDTH_WIDE : SCREEN_NODE_WIDTH,
    height:
      hasPath && hasMeta
        ? SCREEN_NODE_HEIGHT_FULL
        : hasPath || hasMeta
          ? SCREEN_NODE_HEIGHT_WITH_PATH
          : SCREEN_NODE_HEIGHT,
  };
}

function roundPt(p: Point): Point {
  return { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
}

function layoutWithEdgeBounds(graph: Graph) {
  layout(graph);
  const meta = graph.graph();
  const marginX = meta.marginx ?? 0;
  const marginY = meta.marginy ?? 0;
  let left = 0;
  let top = 0;
  let right = meta.width ?? 0;
  let bottom = meta.height ?? 0;
  // Dagre's reported bounds can exclude bends that route around the nodes.
  for (const id of graph.edges()) {
    for (const { x, y } of graph.edge(id).points) {
      left = Math.min(left, x - marginX);
      top = Math.min(top, y - marginY);
      right = Math.max(right, x + marginX);
      bottom = Math.max(bottom, y + marginY);
    }
  }
  if (left < 0 || top < 0) {
    for (const id of graph.nodes()) {
      const node = graph.node(id);
      node.x -= left;
      node.y -= top;
    }
    for (const id of graph.edges()) {
      const edge = graph.edge(id);
      edge.points = edge.points.map(({ x, y }: Point) => ({
        x: x - left,
        y: y - top,
      }));
    }
  }
  return { width: Math.ceil(right - left), height: Math.ceil(bottom - top) };
}

function resolveRefTarget(
  ref: string,
  resolveLink: ResolveInspectorHref,
): { href?: string; isSpec: boolean } {
  const parsed = parseSpecReference(ref);
  if (parsed) {
    return { href: resolveLink(ref), isSpec: true };
  }
  const external = parseExternalReference(ref);
  if (external) {
    const resolved = resolveLink(ref);
    return { href: resolved || undefined, isSpec: false };
  }
  return {
    href: isHttpReference(ref) ? ref : undefined,
    isSpec: false,
  };
}

export function arrangeFlatScreenFlow(
  block: ScreenFlow,
  resolveLink: ResolveInspectorHref,
): FlatScreenFlowLayout {
  const graph = new Graph({ multigraph: true });
  graph.setGraph(FLAT_LAYOUT);
  const { width: nodeWidth, height: nodeHeight } = computeScreenNodeDimensions(
    block.screens,
  );
  for (const screen of block.screens) {
    graph.setNode(`node:${screen.id}`, {
      width: nodeWidth,
      height: nodeHeight,
    });
  }

  const externalMap = new Map<
    string,
    { key: string; ref: string; href?: string; label: string; isSpec: boolean }
  >();
  for (const tr of block.transitions) {
    if (!tr.to_ref) continue;
    const label = formatExternalTargetLabel(tr.to_ref, tr.to_title);
    const key = `${tr.to_ref}\0${label}`;
    if (!externalMap.has(key)) {
      const extKey = `ext-${externalMap.size}`;
      const { href, isSpec } = resolveRefTarget(tr.to_ref, resolveLink);
      externalMap.set(key, {
        key: extKey,
        ref: tr.to_ref,
        href,
        label,
        isSpec,
      });
      graph.setNode(`ext:${extKey}`, {
        width: EXTERNAL_NODE_WIDTH,
        height: EXTERNAL_NODE_HEIGHT,
      });
    }
  }

  block.transitions.forEach((tr, i) => {
    if (tr.to) {
      graph.setEdge(`node:${tr.from}`, `node:${tr.to}`, {}, String(i));
    } else if (tr.to_ref) {
      const label = formatExternalTargetLabel(tr.to_ref, tr.to_title);
      const ext = externalMap.get(`${tr.to_ref}\0${label}`);
      if (ext) {
        graph.setEdge(`node:${tr.from}`, `ext:${ext.key}`, {}, String(i));
      }
    }
  });

  const { width, height } = layoutWithEdgeBounds(graph);

  const nodes: Record<string, LayoutNodePos> = {};
  for (const screen of block.screens) {
    const pos = graph.node(`node:${screen.id}`);
    nodes[screen.id] = {
      id: screen.id,
      x: Math.round(pos.x * 10) / 10,
      y: Math.round(pos.y * 10) / 10,
      width: pos.width,
      height: pos.height,
    };
  }

  const externalNodes: ExternalRefNode[] = [];
  for (const ext of externalMap.values()) {
    const pos = graph.node(`ext:${ext.key}`);
    externalNodes.push({
      ...ext,
      x: Math.round(pos.x * 10) / 10,
      y: Math.round(pos.y * 10) / 10,
      width: pos.width,
      height: pos.height,
    });
  }

  const edges: FlatEdgeLayout[] = [];
  block.transitions.forEach((tr, index) => {
    if (tr.to) {
      const e = graph.edge(`node:${tr.from}`, `node:${tr.to}`, String(index));
      edges.push({
        index,
        from: tr.from,
        to: tr.to,
        tone: tr.tone ?? "normal",
        points: e.points.map(roundPt),
      });
    } else if (tr.to_ref) {
      const label = formatExternalTargetLabel(tr.to_ref, tr.to_title);
      const ext = externalMap.get(`${tr.to_ref}\0${label}`);
      if (ext) {
        const e = graph.edge(
          `node:${tr.from}`,
          `ext:${ext.key}`,
          String(index),
        );
        edges.push({
          index,
          from: tr.from,
          externalKey: ext.key,
          tone: tr.tone ?? "normal",
          points: e.points.map(roundPt),
        });
      }
    }
  });

  return { width, height, nodes, externalNodes, edges };
}

function polylineMidpoint(points: readonly Point[]): Point {
  const first = points[0];
  if (!first) return { x: 0, y: 0 };
  if (points.length === 1) return first;
  let total = 0;
  const segs: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push(len);
    total += len;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const len = segs[i] ?? 0;
    const a = points[i];
    const b = points[i + 1];
    if (a && b && acc + len >= half && len > 0) {
      const t = (half - acc) / len;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    acc += len;
  }
  return points[Math.floor(points.length / 2)] ?? first;
}

function buildOverviewLayout(
  areaModel: ScreenFlowAreaModel,
): OverviewGraphLayout {
  const graph = new Graph({ multigraph: true });
  graph.setGraph(OVERVIEW_LAYOUT);

  for (const area of areaModel.areas) {
    graph.setNode(`area:${area.id}`, {
      width: OVERVIEW_NODE_WIDTH,
      height: OVERVIEW_NODE_HEIGHT,
    });
  }
  for (const edge of areaModel.areaEdges) {
    graph.setEdge(`area:${edge.fromArea}`, `area:${edge.toArea}`, {}, edge.key);
  }

  const { width, height } = layoutWithEdgeBounds(graph);

  const nodes: Record<string, LayoutNodePos> = {};
  for (const area of areaModel.areas) {
    const pos = graph.node(`area:${area.id}`);
    nodes[area.id] = {
      id: area.id,
      x: Math.round(pos.x * 10) / 10,
      y: Math.round(pos.y * 10) / 10,
      width: pos.width,
      height: pos.height,
    };
  }

  const edgeKeys = new Set(areaModel.areaEdges.map((e) => e.key));
  const cardBoxes = Object.values(nodes).map((n) => ({
    left: n.x - n.width / 2 - 8,
    right: n.x + n.width / 2 + 8,
    top: n.y - n.height / 2 - 8,
    bottom: n.y + n.height / 2 + 8,
  }));
  const placedBadges: { x: number; y: number }[] = [];

  const collides = (
    x: number,
    y: number,
    halfW: number,
    halfH: number,
    gap: number,
  ): boolean => {
    if (
      x < halfW + 4 ||
      x > width - halfW - 4 ||
      y < halfH + 4 ||
      y > height - halfH - 4
    ) {
      return true;
    }
    for (const box of cardBoxes) {
      if (
        x + halfW > box.left &&
        x - halfW < box.right &&
        y + halfH > box.top &&
        y - halfH < box.bottom
      ) {
        return true;
      }
    }
    for (const p of placedBadges) {
      if (
        Math.abs(p.x - x) < halfW * 2 + gap &&
        Math.abs(p.y - y) < halfH * 2 + gap
      ) {
        return true;
      }
    }
    return false;
  };

  const sampleCandidates = (
    points: readonly Point[],
    baseX: number,
    baseY: number,
  ): Point[] => {
    const candidates: Point[] = [{ x: baseX, y: baseY }];
    const segs: { a: Point; b: Point; len: number; nx: number; ny: number }[] =
      [];
    let total = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = len > 0 ? -(b.y - a.y) / len : 0;
      const ny = len > 0 ? (b.x - a.x) / len : -1;
      segs.push({ a, b, len, nx, ny });
      total += len;
    }
    for (const frac of [0.5, 0.42, 0.58, 0.34, 0.66, 0.24, 0.76, 0.16, 0.84]) {
      let rem = total * frac;
      for (const seg of segs) {
        if (rem <= seg.len || seg === segs[segs.length - 1]) {
          const t = seg.len > 0 ? Math.max(0, Math.min(1, rem / seg.len)) : 0.5;
          const px = seg.a.x + (seg.b.x - seg.a.x) * t;
          const py = seg.a.y + (seg.b.y - seg.a.y) * t;
          candidates.push({ x: px, y: py });
          for (const off of [24, -24, 46, -46]) {
            candidates.push({
              x: px + seg.nx * off,
              y: py + seg.ny * off,
            });
          }
          break;
        }
        rem -= seg.len;
      }
    }
    for (const r of [30, 54, 80, 108, 140, 176, 214]) {
      for (let i = 0; i < 16; i++) {
        const rad = (i * Math.PI * 2) / 16;
        candidates.push({
          x: baseX + Math.cos(rad) * r,
          y: baseY + Math.sin(rad) * r,
        });
      }
    }
    return candidates;
  };

  const edges: OverviewEdgeLayout[] = areaModel.areaEdges.map((edge) => {
    const rawPoints: Point[] = graph
      .edge(`area:${edge.fromArea}`, `area:${edge.toArea}`, edge.key)
      .points.map(roundPt);
    const hasReverse = edgeKeys.has(`${edge.toArea}->${edge.fromArea}`);
    const mid = polylineMidpoint(rawPoints);
    const labelOffsetY = hasReverse
      ? edge.fromArea < edge.toArea
        ? -14
        : 14
      : 0;
    const digits = String(edge.count).length;
    const baseHalfW = Math.max(28, 18 + digits * 7);
    const tightHalfW = Math.max(23, 14 + digits * 6);
    let labelX = mid.x;
    let labelY = mid.y + labelOffsetY;
    if (collides(labelX, labelY, baseHalfW, 15, 6)) {
      const cands = sampleCandidates(rawPoints, labelX, labelY);
      let placed = false;
      for (const cand of cands) {
        if (!collides(cand.x, cand.y, baseHalfW, 15, 6)) {
          labelX = cand.x;
          labelY = cand.y;
          placed = true;
          break;
        }
      }
      if (!placed) {
        for (const cand of cands) {
          if (!collides(cand.x, cand.y, tightHalfW, 12, 2)) {
            labelX = cand.x;
            labelY = cand.y;
            placed = true;
            break;
          }
        }
      }
      if (!placed) {
        labelX = Math.max(
          tightHalfW + 4,
          Math.min(width - tightHalfW - 4, labelX),
        );
        labelY = Math.max(16, Math.min(height - 16, labelY));
      }
    }
    placedBadges.push({ x: labelX, y: labelY });
    return {
      key: edge.key,
      fromArea: edge.fromArea,
      toArea: edge.toArea,
      count: edge.count,
      errorCount: edge.errorCount,
      hubCount: edge.hubCount,
      points: rawPoints,
      labelX: Math.round(labelX * 10) / 10,
      labelY: Math.round(labelY * 10) / 10,
    };
  });

  return { width, height, nodes, edges };
}

type AreaInnerResult = {
  areaId: string;
  width: number;
  height: number;
  nodes: LayoutNodePos[];
  nodeById: Map<string, LayoutNodePos>;
  intraEdges: {
    index: number;
    from: string;
    to: string;
    tone: "normal" | "error" | "secondary";
    points: Point[];
  }[];
};

function layoutAreaInner(
  areaId: string,
  screens: ScreenFlow["screens"],
  transitions: {
    index: number;
    from: string;
    to: string;
    tone: "normal" | "error" | "secondary";
  }[],
  nodeWidth: number,
  nodeHeight: number,
): AreaInnerResult {
  if (screens.length === 0) {
    return {
      areaId,
      width: nodeWidth + 32,
      height: nodeHeight + 32,
      nodes: [],
      nodeById: new Map(),
      intraEdges: [],
    };
  }
  const graph = new Graph({ multigraph: true });
  graph.setGraph(AREA_INNER_LAYOUT);
  for (const s of screens) {
    graph.setNode(`node:${s.id}`, { width: nodeWidth, height: nodeHeight });
  }
  for (const tr of transitions) {
    graph.setEdge(`node:${tr.from}`, `node:${tr.to}`, {}, String(tr.index));
  }
  const { width, height } = layoutWithEdgeBounds(graph);

  const nodes: LayoutNodePos[] = [];
  const nodeById = new Map<string, LayoutNodePos>();
  for (const s of screens) {
    const pos = graph.node(`node:${s.id}`);
    const item: LayoutNodePos = {
      id: s.id,
      x: Math.round(pos.x * 10) / 10,
      y: Math.round(pos.y * 10) / 10,
      width: pos.width,
      height: pos.height,
    };
    nodes.push(item);
    nodeById.set(s.id, item);
  }

  const intraEdges = transitions.map((tr) => {
    const e = graph.edge(`node:${tr.from}`, `node:${tr.to}`, String(tr.index));
    return {
      index: tr.index,
      from: tr.from,
      to: tr.to,
      tone: tr.tone,
      points: e.points.map(roundPt),
    };
  });

  return { areaId, width, height, nodes, nodeById, intraEdges };
}

export function buildMultiAreaScreenFlowLayouts(
  block: ScreenFlow,
  areaModel: ScreenFlowAreaModel,
  resolveLink: ResolveInspectorHref,
): ScreenFlowMultiAreaLayouts {
  const { width: nodeWidth, height: nodeHeight } = computeScreenNodeDimensions(
    block.screens,
  );
  const overview = buildOverviewLayout(areaModel);
  const areaColorById = new Map(
    areaModel.areas.map((a) => [a.id, a.colorIndex]),
  );
  const screensByArea = new Map<string, ScreenFlow["screens"]>();
  for (const area of areaModel.areas) {
    screensByArea.set(area.id, []);
  }
  for (const s of block.screens) {
    const aId = areaModel.areaByScreenId.get(s.id);
    if (aId) screensByArea.get(aId)?.push(s);
  }

  const intraByArea = new Map<
    string,
    {
      index: number;
      from: string;
      to: string;
      tone: "normal" | "error" | "secondary";
    }[]
  >();
  for (const area of areaModel.areas) intraByArea.set(area.id, []);

  block.transitions.forEach((tr, index) => {
    if (!tr.to) return;
    const fromArea = areaModel.areaByScreenId.get(tr.from);
    const toArea = areaModel.areaByScreenId.get(tr.to);
    if (fromArea && toArea && fromArea === toArea) {
      intraByArea.get(fromArea)?.push({
        index,
        from: tr.from,
        to: tr.to,
        tone: tr.tone ?? "normal",
      });
    }
  });

  const innerByArea = new Map<string, AreaInnerResult>();
  const byArea: Record<string, AreaSubgraphLayout> = {};

  for (const area of areaModel.areas) {
    const inner = layoutAreaInner(
      area.id,
      screensByArea.get(area.id) ?? [],
      intraByArea.get(area.id) ?? [],
      nodeWidth,
      nodeHeight,
    );
    innerByArea.set(area.id, inner);

    // Collect incoming external area portals and outgoing area / external ref portals
    const inAreaMap = new Map<
      string,
      {
        fromArea: string;
        count: number;
        firstTarget: string;
        transitions: {
          index: number;
          from: string;
          to: string;
          tone: "normal" | "error" | "secondary";
        }[];
      }
    >();
    const outAreaMap = new Map<
      string,
      {
        toArea: string;
        count: number;
        firstTarget: string;
        transitions: {
          index: number;
          from: string;
          to: string;
          tone: "normal" | "error" | "secondary";
        }[];
      }
    >();
    const outRefMap = new Map<
      string,
      {
        key: string;
        ref: string;
        href?: string;
        label: string;
        count: number;
        transitions: {
          index: number;
          from: string;
          tone: "normal" | "error" | "secondary";
        }[];
      }
    >();

    block.transitions.forEach((tr, index) => {
      const fromArea = areaModel.areaByScreenId.get(tr.from);
      const tone = tr.tone ?? "normal";
      if (tr.to_ref && fromArea === area.id) {
        const label = formatExternalTargetLabel(tr.to_ref, tr.to_title);
        const dedup = `${tr.to_ref}\0${label}`;
        let entry = outRefMap.get(dedup);
        if (!entry) {
          const { href } = resolveRefTarget(tr.to_ref, resolveLink);
          entry = {
            key: `ext-ref-${outRefMap.size}`,
            ref: tr.to_ref,
            href,
            label,
            count: 0,
            transitions: [],
          };
          outRefMap.set(dedup, entry);
        }
        entry.count += 1;
        entry.transitions.push({ index, from: tr.from, tone });
        return;
      }
      if (!tr.to) return;
      const toArea = areaModel.areaByScreenId.get(tr.to);
      if (!fromArea || !toArea || fromArea === toArea) return;

      if (toArea === area.id) {
        let entry = inAreaMap.get(fromArea);
        if (!entry) {
          entry = {
            fromArea,
            count: 0,
            firstTarget: tr.from,
            transitions: [],
          };
          inAreaMap.set(fromArea, entry);
        }
        entry.count += 1;
        entry.transitions.push({ index, from: tr.from, to: tr.to, tone });
      } else if (fromArea === area.id) {
        let entry = outAreaMap.get(toArea);
        if (!entry) {
          entry = {
            toArea,
            count: 0,
            firstTarget: tr.to,
            transitions: [],
          };
          outAreaMap.set(toArea, entry);
        }
        entry.count += 1;
        entry.transitions.push({ index, from: tr.from, to: tr.to, tone });
      }
    });

    const inList = [...inAreaMap.values()];
    const outList = [...outAreaMap.values()];
    const refList = [...outRefMap.values()];
    const rightPortalCount = outList.length + refList.length;

    const leftStripW =
      inList.length > 0 ? PORTAL_PAD + PORTAL_WIDTH + PORTAL_H_GAP : 0;
    const rightStripW =
      rightPortalCount > 0 ? PORTAL_H_GAP + PORTAL_WIDTH + PORTAL_PAD : 0;

    const leftColH =
      inList.length > 0
        ? inList.length * PORTAL_HEIGHT +
          (inList.length - 1) * PORTAL_V_GAP +
          PORTAL_PAD * 2
        : 0;
    const rightColH =
      rightPortalCount > 0
        ? rightPortalCount * PORTAL_HEIGHT +
          (rightPortalCount - 1) * PORTAL_V_GAP +
          PORTAL_PAD * 2
        : 0;

    const totalWidth = Math.ceil(leftStripW + inner.width + rightStripW);
    const totalHeight = Math.ceil(Math.max(inner.height, leftColH, rightColH));
    const offsetX = leftStripW;
    const offsetY = Math.round((totalHeight - inner.height) / 2);

    const shiftedNodes: LayoutNodePos[] = inner.nodes.map((n) => ({
      ...n,
      x: Math.round((n.x + offsetX) * 10) / 10,
      y: Math.round((n.y + offsetY) * 10) / 10,
    }));
    const shiftedNodeMap = new Map(shiftedNodes.map((n) => [n.id, n]));

    const edges: AreaSubgraphEdge[] = inner.intraEdges.map((e) => ({
      index: e.index,
      from: e.from,
      to: e.to,
      tone: e.tone,
      points: e.points.map((p) =>
        roundPt({ x: p.x + offsetX, y: p.y + offsetY }),
      ),
    }));

    const portals: AreaPortalNode[] = [];
    if (inList.length > 0) {
      const colContentH =
        inList.length * PORTAL_HEIGHT + (inList.length - 1) * PORTAL_V_GAP;
      const startY = (totalHeight - colContentH) / 2 + PORTAL_HEIGHT / 2;
      const cx = PORTAL_PAD + PORTAL_WIDTH / 2;
      inList.forEach((item, idx) => {
        const cy =
          Math.round((startY + idx * (PORTAL_HEIGHT + PORTAL_V_GAP)) * 10) / 10;
        const pKey = `in-area:${item.fromArea}`;
        portals.push({
          key: pKey,
          direction: "in",
          kind: "area",
          targetAreaId: item.fromArea,
          targetScreenId: item.firstTarget,
          title: areaModel.areaTitleById.get(item.fromArea) ?? item.fromArea,
          count: item.count,
          colorIndex: areaColorById.get(item.fromArea) ?? 0,
          x: cx,
          y: cy,
          width: PORTAL_WIDTH,
          height: PORTAL_HEIGHT,
        });
        for (const tr of item.transitions) {
          const targetNode = shiftedNodeMap.get(tr.to);
          if (!targetNode) continue;
          const x1 = cx + PORTAL_WIDTH / 2;
          const x2 = targetNode.x - targetNode.width / 2;
          const midX = (x1 + x2) / 2;
          edges.push({
            index: tr.index,
            from: tr.from,
            to: tr.to,
            portalKey: pKey,
            portalDirection: "in",
            tone: tr.tone,
            points: [
              roundPt({ x: x1, y: cy }),
              roundPt({ x: midX, y: cy }),
              roundPt({ x: midX, y: targetNode.y }),
              roundPt({ x: x2, y: targetNode.y }),
            ],
          });
        }
      });
    }

    if (rightPortalCount > 0) {
      const colContentH =
        rightPortalCount * PORTAL_HEIGHT +
        (rightPortalCount - 1) * PORTAL_V_GAP;
      const startY = (totalHeight - colContentH) / 2 + PORTAL_HEIGHT / 2;
      const cx = totalWidth - PORTAL_PAD - PORTAL_WIDTH / 2;
      let cursor = 0;

      for (const item of outList) {
        const cy =
          Math.round((startY + cursor * (PORTAL_HEIGHT + PORTAL_V_GAP)) * 10) /
          10;
        cursor += 1;
        const pKey = `out-area:${item.toArea}`;
        portals.push({
          key: pKey,
          direction: "out",
          kind: "area",
          targetAreaId: item.toArea,
          targetScreenId: item.firstTarget,
          title: areaModel.areaTitleById.get(item.toArea) ?? item.toArea,
          count: item.count,
          colorIndex: areaColorById.get(item.toArea) ?? 0,
          x: cx,
          y: cy,
          width: PORTAL_WIDTH,
          height: PORTAL_HEIGHT,
        });
        for (const tr of item.transitions) {
          const sourceNode = shiftedNodeMap.get(tr.from);
          if (!sourceNode) continue;
          const x1 = sourceNode.x + sourceNode.width / 2;
          const x2 = cx - PORTAL_WIDTH / 2;
          const midX = (x1 + x2) / 2;
          edges.push({
            index: tr.index,
            from: tr.from,
            to: tr.to,
            portalKey: pKey,
            portalDirection: "out",
            tone: tr.tone,
            points: [
              roundPt({ x: x1, y: sourceNode.y }),
              roundPt({ x: midX, y: sourceNode.y }),
              roundPt({ x: midX, y: cy }),
              roundPt({ x: x2, y: cy }),
            ],
          });
        }
      }

      for (const item of refList) {
        const cy =
          Math.round((startY + cursor * (PORTAL_HEIGHT + PORTAL_V_GAP)) * 10) /
          10;
        cursor += 1;
        portals.push({
          key: item.key,
          direction: "out",
          kind: "external",
          ref: item.ref,
          href: item.href,
          title: item.label,
          count: item.count,
          x: cx,
          y: cy,
          width: PORTAL_WIDTH,
          height: PORTAL_HEIGHT,
        });
        for (const tr of item.transitions) {
          const sourceNode = shiftedNodeMap.get(tr.from);
          if (!sourceNode) continue;
          const x1 = sourceNode.x + sourceNode.width / 2;
          const x2 = cx - PORTAL_WIDTH / 2;
          const midX = (x1 + x2) / 2;
          edges.push({
            index: tr.index,
            from: tr.from,
            portalKey: item.key,
            portalDirection: "out",
            tone: tr.tone,
            points: [
              roundPt({ x: x1, y: sourceNode.y }),
              roundPt({ x: midX, y: sourceNode.y }),
              roundPt({ x: midX, y: cy }),
              roundPt({ x: x2, y: cy }),
            ],
          });
        }
      }
    }

    byArea[area.id] = {
      areaId: area.id,
      width: totalWidth,
      height: totalHeight,
      nodes: shiftedNodes,
      portals,
      edges,
    };
  }

  // Assemble clustered full-map ("全部型") by packing pre-laid-out area boxes into balanced columns.
  const areaCount = areaModel.areas.length;
  const colCount = areaCount <= 2 ? areaCount : 2;
  const colAreas: {
    area: ScreenFlowAreaModel["areas"][number];
    inner: AreaInnerResult;
    boxW: number;
    boxH: number;
  }[][] = Array.from({ length: Math.max(1, colCount) }, () => []);
  const colHeights = new Array<number>(Math.max(1, colCount)).fill(0);

  for (const area of areaModel.areas) {
    const inner = innerByArea.get(area.id);
    if (!inner) continue;
    const boxW = Math.ceil(inner.width + CLUSTER_PAD * 2);
    const boxH = Math.ceil(inner.height + CLUSTER_HEADER_HEIGHT + CLUSTER_PAD);
    let minIdx = 0;
    for (let c = 1; c < colHeights.length; c++) {
      if ((colHeights[c] ?? 0) < (colHeights[minIdx] ?? 0)) minIdx = c;
    }
    colAreas[minIdx]?.push({ area, inner, boxW, boxH });
    colHeights[minIdx] = (colHeights[minIdx] ?? 0) + boxH + CLUSTER_GAP;
  }

  const colWidths = colAreas.map((col) =>
    col.reduce((max, item) => Math.max(max, item.boxW), 280),
  );

  const clusters: ClusterFrameLayout[] = [];
  const fullNodes: LayoutNodePos[] = [];
  const fullNodeMap = new Map<string, LayoutNodePos>();
  const intraEdges: ClusteredFullLayout["intraEdges"] = [];

  let curX = CLUSTER_MARGIN;
  let maxH = 0;
  colAreas.forEach((col, cIdx) => {
    const colW = colWidths[cIdx] ?? 280;
    let curY = CLUSTER_MARGIN;
    for (const item of col) {
      const frame: ClusterFrameLayout = {
        areaId: item.area.id,
        title: item.area.title,
        colorIndex: item.area.colorIndex,
        screenCount: item.area.screenCount,
        x: curX,
        y: curY,
        width: colW,
        height: item.boxH,
      };
      clusters.push(frame);
      const innerOffsetX = curX + Math.round((colW - item.inner.width) / 2);
      const innerOffsetY = curY + CLUSTER_HEADER_HEIGHT;

      for (const n of item.inner.nodes) {
        const shifted: LayoutNodePos = {
          ...n,
          x: Math.round((n.x + innerOffsetX) * 10) / 10,
          y: Math.round((n.y + innerOffsetY) * 10) / 10,
        };
        fullNodes.push(shifted);
        fullNodeMap.set(shifted.id, shifted);
      }
      for (const e of item.inner.intraEdges) {
        intraEdges.push({
          index: e.index,
          from: e.from,
          to: e.to,
          tone: e.tone,
          points: e.points.map((p) =>
            roundPt({ x: p.x + innerOffsetX, y: p.y + innerOffsetY }),
          ),
        });
      }
      curY += item.boxH + CLUSTER_GAP;
    }
    maxH = Math.max(maxH, curY - CLUSTER_GAP + CLUSTER_MARGIN);
    curX += colW + CLUSTER_GAP;
  });

  const fullWidth = Math.max(curX - CLUSTER_GAP + CLUSTER_MARGIN, 400);

  const clipToRectEdge = (
    rect: { x: number; y: number; width: number; height: number },
    targetX: number,
    targetY: number,
    pad = 2,
  ): Point => {
    const dx = targetX - rect.x;
    const dy = targetY - rect.y;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      return { x: rect.x, y: rect.y };
    }
    const hw = rect.width / 2 + pad;
    const hh = rect.height / 2 + pad;
    const sx =
      Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Number.POSITIVE_INFINITY;
    const sy =
      Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Number.POSITIVE_INFINITY;
    const t = Math.min(sx, sy);
    return roundPt({ x: rect.x + dx * t, y: rect.y + dy * t });
  };

  // Place any external to_ref transitions as portals in a compact bottom strip so "全部型" stays complete.
  const extPortalGroups = new Map<
    string,
    {
      ref: string;
      href?: string;
      title: string;
      transitions: {
        index: number;
        from: string;
        fromArea: string;
        tone: "normal" | "error" | "secondary";
      }[];
    }
  >();
  block.transitions.forEach((tr, index) => {
    if (!tr.to_ref) return;
    const fromArea = areaModel.areaByScreenId.get(tr.from);
    if (!fromArea || !fullNodeMap.has(tr.from)) return;
    const title = formatExternalTargetLabel(tr.to_ref, tr.to_title);
    const groupKey = `${tr.to_ref}\0${title}`;
    let group = extPortalGroups.get(groupKey);
    if (!group) {
      const target = resolveRefTarget(tr.to_ref, resolveLink);
      group = { ref: tr.to_ref, href: target.href, title, transitions: [] };
      extPortalGroups.set(groupKey, group);
    }
    group.transitions.push({
      index,
      from: tr.from,
      fromArea,
      tone: tr.tone ?? "normal",
    });
  });

  const fullPortals: AreaPortalNode[] = [];
  const fullPortalByGroupKey = new Map<string, AreaPortalNode>();
  let fullHeight = Math.max(maxH, 240);
  if (extPortalGroups.size > 0) {
    const extEntries = [...extPortalGroups.entries()];
    const perRow = Math.max(
      1,
      Math.floor((fullWidth - CLUSTER_MARGIN * 2 + 16) / (PORTAL_WIDTH + 16)),
    );
    const rows = Math.ceil(extEntries.length / perRow);
    const stripTop = fullHeight + 8;
    extEntries.forEach(([groupKey, group], idx) => {
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const itemsInRow = Math.min(perRow, extEntries.length - row * perRow);
      const rowW = itemsInRow * PORTAL_WIDTH + (itemsInRow - 1) * 16;
      const startX = Math.max(CLUSTER_MARGIN, (fullWidth - rowW) / 2);
      const cx = startX + col * (PORTAL_WIDTH + 16) + PORTAL_WIDTH / 2;
      const cy = stripTop + row * (PORTAL_HEIGHT + 16) + PORTAL_HEIGHT / 2;
      const portal: AreaPortalNode = {
        key: `cluster-ext-${idx}`,
        direction: "out",
        kind: "external",
        ref: group.ref,
        href: group.href,
        title: group.title,
        count: group.transitions.length,
        x: Math.round(cx * 10) / 10,
        y: Math.round(cy * 10) / 10,
        width: PORTAL_WIDTH,
        height: PORTAL_HEIGHT,
      };
      fullPortals.push(portal);
      fullPortalByGroupKey.set(groupKey, portal);
    });
    fullHeight =
      stripTop + rows * PORTAL_HEIGHT + (rows - 1) * 16 + CLUSTER_MARGIN;
  }

  const crossEdges: ClusteredCrossEdge[] = [];
  block.transitions.forEach((tr, index) => {
    if (tr.to_ref) {
      const fromArea = areaModel.areaByScreenId.get(tr.from);
      const fromNode = fullNodeMap.get(tr.from);
      if (!fromArea || !fromNode) return;
      const title = formatExternalTargetLabel(tr.to_ref, tr.to_title);
      const portal = fullPortalByGroupKey.get(`${tr.to_ref}\0${title}`);
      if (!portal) return;
      const start = clipToRectEdge(fromNode, portal.x, portal.y);
      const end = clipToRectEdge(portal, fromNode.x, fromNode.y);
      crossEdges.push({
        index,
        from: tr.from,
        portalKey: portal.key,
        fromArea,
        toArea: "__external__",
        tone: tr.tone ?? "normal",
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
      });
      return;
    }
    if (!tr.to) return;
    const fromArea = areaModel.areaByScreenId.get(tr.from);
    const toArea = areaModel.areaByScreenId.get(tr.to);
    if (!fromArea || !toArea || fromArea === toArea) return;
    const fromNode = fullNodeMap.get(tr.from);
    const toNode = fullNodeMap.get(tr.to);
    if (!fromNode || !toNode) return;
    const start = clipToRectEdge(fromNode, toNode.x, toNode.y);
    const end = clipToRectEdge(toNode, fromNode.x, fromNode.y);
    crossEdges.push({
      index,
      from: tr.from,
      to: tr.to,
      fromArea,
      toArea,
      tone: tr.tone ?? "normal",
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
    });
  });

  return {
    overview,
    byArea,
    clusteredFull: {
      width: fullWidth,
      height: fullHeight,
      clusters,
      nodes: fullNodes,
      portals: fullPortals,
      intraEdges,
      crossEdges,
    },
  };
}
