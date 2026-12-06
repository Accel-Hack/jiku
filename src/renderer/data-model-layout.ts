import type { BlockOf } from "@jiku-lang/jiku/document";
import { Graph, layout, type Point } from "@dagrejs/dagre";
import {
  type LabelPlacementTarget,
  type RectObstacle,
  resolveNonOverlappingLabels,
} from "./diagram-renderer/label-placement";
import { pointAtMidpoint } from "./diagram-renderer/svg-primitives";

type DataModel = Extract<BlockOf<"data_model">, { mode: "physical" }>;

export const DATA_MODEL_OVERVIEW_AUTO_THRESHOLD = 12;
export const UNASSIGNED_DOMAIN_ID = "__unassigned__";

export type DataModelDomainSummary = {
  id: string;
  title: string;
  description?: string;
  colorIndex: number;
  tableNames: string[];
  tableCount: number;
  sharedCount: number;
  internalFkCount: number;
  outgoingFkCount: number;
  incomingFkCount: number;
};

export type CrossDomainFkPair = {
  fromTable: string;
  toTable: string;
  columns: string[];
  references: string[];
  onDelete?: string;
};

export type CrossDomainFkEdge = {
  key: string;
  fromDomain: string;
  toDomain: string;
  count: number;
  cascadeCount: number;
  restrictCount: number;
  pairs: CrossDomainFkPair[];
};

export type DomainOverviewNodePos = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DomainOverviewEdgeLayout = CrossDomainFkEdge & {
  points: Point[];
  labelX: number;
  labelY: number;
};

export type DomainOverviewLayout = {
  width: number;
  height: number;
  nodes: Record<string, DomainOverviewNodePos>;
  edges: DomainOverviewEdgeLayout[];
};

export type DataModelViewMode =
  | "overview"
  | "diagram"
  | "tables"
  | "ddl"
  | "types";

export type DataModelDomainModel = {
  isGrouped: boolean;
  hasSharedTables: boolean;
  effectiveDefaultView: DataModelViewMode;
  domains: DataModelDomainSummary[];
  tableDomainMap: Map<string, string>;
  domainTitles: Map<string, string>;
  crossDomainEdges: CrossDomainFkEdge[];
  overviewLayout: DomainOverviewLayout | null;
};

const OVERVIEW_CARD_WIDTH = 224;
const OVERVIEW_CARD_HEIGHT = 128;

function layoutDomainOverview(
  domains: readonly DataModelDomainSummary[],
  edges: readonly CrossDomainFkEdge[],
): DomainOverviewLayout {
  const graph = new Graph({ multigraph: false });
  graph.setGraph({
    rankdir: "LR",
    marginx: 48,
    marginy: 36,
    nodesep: 38,
    ranksep: 86,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const d of domains) {
    graph.setNode(d.id, {
      width: OVERVIEW_CARD_WIDTH,
      height: OVERVIEW_CARD_HEIGHT,
    });
  }
  for (const e of edges) {
    graph.setEdge(e.fromDomain, e.toDomain, {
      width: 68,
      height: 26,
      labelpos: "c",
    });
  }

  layout(graph);

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const expand = (x0: number, y0: number, x1: number, y1: number) => {
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    maxX = Math.max(maxX, x1);
    maxY = Math.max(maxY, y1);
  };

  const cardObstacles: RectObstacle[] = [];
  for (const d of domains) {
    const pos = graph.node(d.id);
    if (!pos) continue;
    const left = pos.x - OVERVIEW_CARD_WIDTH / 2;
    const right = pos.x + OVERVIEW_CARD_WIDTH / 2;
    const top = pos.y - OVERVIEW_CARD_HEIGHT / 2;
    const bottom = pos.y + OVERVIEW_CARD_HEIGHT / 2;
    expand(left, top, right, bottom);
    cardObstacles.push({ left, right, top, bottom });
  }

  const rawEdges: {
    edge: CrossDomainFkEdge;
    points: Point[];
    target: LabelPlacementTarget;
  }[] = [];

  for (const e of edges) {
    const layoutEdge = graph.edge(e.fromDomain, e.toDomain);
    if (!layoutEdge?.points?.length) continue;
    const pts = layoutEdge.points;
    for (const p of pts) expand(p.x - 10, p.y - 10, p.x + 10, p.y + 10);
    const mid =
      typeof layoutEdge.x === "number" && typeof layoutEdge.y === "number"
        ? { x: layoutEdge.x, y: layoutEdge.y }
        : pointAtMidpoint(pts);
    const badgeLabel = `${e.count} FK`;
    const badgeWidth = Math.max(54, badgeLabel.length * 9 + 20);
    const target: LabelPlacementTarget = {
      cx: mid.x,
      cy: mid.y,
      width: badgeWidth,
      height: 24,
      points: pts,
    };
    rawEdges.push({ edge: e, points: pts, target });
  }

  resolveNonOverlappingLabels(
    rawEdges.map((r) => r.target),
    cardObstacles,
    { padObstacle: 10, padLabel: 8 },
  );

  for (const item of rawEdges) {
    expand(
      item.target.cx - item.target.width / 2 - 4,
      item.target.cy - item.target.height / 2 - 4,
      item.target.cx + item.target.width / 2 + 4,
      item.target.cy + item.target.height / 2 + 4,
    );
  }

  const pad = 28;
  const shiftX = Number.isFinite(minX) ? pad - minX : 0;
  const shiftY = Number.isFinite(minY) ? pad - minY : 0;
  const width = Number.isFinite(maxX)
    ? Math.max(480, Math.ceil(maxX - minX + pad * 2))
    : 520;
  const height = Number.isFinite(maxY)
    ? Math.max(240, Math.ceil(maxY - minY + pad * 2))
    : 280;

  const nodes: Record<string, DomainOverviewNodePos> = {};
  for (const d of domains) {
    const pos = graph.node(d.id);
    if (!pos) continue;
    nodes[d.id] = {
      id: d.id,
      x: Math.round((pos.x + shiftX) * 10) / 10,
      y: Math.round((pos.y + shiftY) * 10) / 10,
      width: OVERVIEW_CARD_WIDTH,
      height: OVERVIEW_CARD_HEIGHT,
    };
  }

  const shiftedEdges: DomainOverviewEdgeLayout[] = rawEdges.map((item) => ({
    ...item.edge,
    points: item.points.map((p) => ({
      x: Math.round((p.x + shiftX) * 10) / 10,
      y: Math.round((p.y + shiftY) * 10) / 10,
    })),
    labelX: Math.round((item.target.cx + shiftX) * 10) / 10,
    labelY: Math.round((item.target.cy + shiftY) * 10) / 10,
  }));

  return { width, height, nodes, edges: shiftedEdges };
}

export function buildDataModelDomainModel(
  block: DataModel,
): DataModelDomainModel {
  const hasSharedTables = block.tables.some((t) => t.scope === "shared");
  const domainDefs: { id: string; title: string; description?: string }[] = [];
  const tableDomainMap = new Map<string, string>();

  if (block.groups?.length) {
    for (const d of block.groups) {
      domainDefs.push({
        id: d.id,
        title: d.title,
        description: d.description,
      });
    }
    let hasUnassigned = false;
    for (const t of block.tables) {
      if (t.group) {
        tableDomainMap.set(t.name, t.group);
      } else {
        tableDomainMap.set(t.name, UNASSIGNED_DOMAIN_ID);
        hasUnassigned = true;
      }
    }
    if (hasUnassigned) {
      domainDefs.push({
        id: UNASSIGNED_DOMAIN_ID,
        title: "未分類",
        description: "グループ未指定のテーブル",
      });
    }
  }

  const isGrouped = domainDefs.length >= 2;
  const domainTitles = new Map(domainDefs.map((d) => [d.id, d.title]));

  const summaryMap = new Map<string, DataModelDomainSummary>();
  domainDefs.forEach((d, idx) => {
    summaryMap.set(d.id, {
      id: d.id,
      title: d.title,
      description: d.description,
      colorIndex: idx % 8,
      tableNames: [],
      tableCount: 0,
      sharedCount: 0,
      internalFkCount: 0,
      outgoingFkCount: 0,
      incomingFkCount: 0,
    });
  });

  const edgeMap = new Map<string, CrossDomainFkEdge>();

  if (isGrouped) {
    for (const t of block.tables) {
      const domId = tableDomainMap.get(t.name);
      const summary = domId ? summaryMap.get(domId) : undefined;
      if (summary) {
        summary.tableNames.push(t.name);
        summary.tableCount += 1;
        if (t.scope === "shared") summary.sharedCount += 1;
      }
    }

    for (const t of block.tables) {
      const fromDom = tableDomainMap.get(t.name);
      if (!fromDom) continue;
      for (const fk of t.foreign_keys ?? []) {
        const toDom = tableDomainMap.get(fk.table);
        if (!toDom) continue;
        if (fromDom === toDom) {
          const s = summaryMap.get(fromDom);
          if (s) s.internalFkCount += 1;
          continue;
        }
        const fromSummary = summaryMap.get(fromDom);
        const toSummary = summaryMap.get(toDom);
        if (fromSummary) fromSummary.outgoingFkCount += 1;
        if (toSummary) toSummary.incomingFkCount += 1;
        const key = `${fromDom}->${toDom}`;
        let edge = edgeMap.get(key);
        if (!edge) {
          edge = {
            key,
            fromDomain: fromDom,
            toDomain: toDom,
            count: 0,
            cascadeCount: 0,
            restrictCount: 0,
            pairs: [],
          };
          edgeMap.set(key, edge);
        }
        edge.count += 1;
        if (fk.on_delete === "CASCADE") edge.cascadeCount += 1;
        else if (fk.on_delete === "RESTRICT" || fk.on_delete === "NO ACTION") {
          edge.restrictCount += 1;
        }
        edge.pairs.push({
          fromTable: t.name,
          toTable: fk.table,
          columns: [...fk.columns],
          references: [...fk.references],
          onDelete: fk.on_delete,
        });
      }
    }
  }

  const domains = [...summaryMap.values()];
  const crossDomainEdges = [...edgeMap.values()];
  const overviewLayout = isGrouped
    ? layoutDomainOverview(domains, crossDomainEdges)
    : null;

  let effectiveDefaultView: DataModelViewMode =
    block.display?.view ??
    (isGrouped && block.tables.length >= DATA_MODEL_OVERVIEW_AUTO_THRESHOLD
      ? "overview"
      : "diagram");
  if (effectiveDefaultView === "overview" && !isGrouped) {
    effectiveDefaultView = "diagram";
  }

  return {
    isGrouped,
    hasSharedTables,
    effectiveDefaultView,
    domains,
    tableDomainMap,
    domainTitles,
    crossDomainEdges,
    overviewLayout,
  };
}
