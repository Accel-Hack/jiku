import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  cloudServiceCatalog,
  jobKindLabels,
} from "@jiku-lang/jiku/presentation";
import { Graph, layout, type Point } from "@dagrejs/dagre";
import { formatJobExit, jobMatchLabels } from "./diagram-labels";
import {
  type LabelPlacementTarget,
  type RectObstacle,
  resolveNonOverlappingLabels,
} from "./diagram-renderer/label-placement";
import { pointAtMidpoint } from "./diagram-renderer/svg-primitives";
import type { ResolveInspectorHref } from "./inspector-model";

type JobFlow = BlockOf<"job_flow">;

export const JOB_FLOW_OVERVIEW_AUTO_THRESHOLD = 12;
export const UNASSIGNED_JOB_GROUP_ID = "__unassigned__";

export type JobFlowGroupSummary = {
  id: string;
  title: string;
  description?: string;
  schedule?: string;
  colorIndex: number;
  jobIds: string[];
  jobCount: number;
  queueCount: number;
  dlqCount: number;
  internalEdgeCount: number;
  outgoingEdgeCount: number;
  incomingEdgeCount: number;
};

export type CrossGroupJobPair = {
  fromJob: string;
  fromLabel: string;
  toJob: string;
  toLabel: string;
  exit: string;
  exitLabel: string;
  match: "all" | "any";
};

export type CrossGroupJobEdge = {
  key: string;
  fromGroup: string;
  toGroup: string;
  count: number;
  failureCount: number;
  pairs: CrossGroupJobPair[];
};

export type JobGroupOverviewNodePos = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type JobGroupOverviewEdgeLayout = CrossGroupJobEdge & {
  points: Point[];
  labelX: number;
  labelY: number;
};

export type JobGroupOverviewLayout = {
  width: number;
  height: number;
  nodes: Record<string, JobGroupOverviewNodePos>;
  edges: JobGroupOverviewEdgeLayout[];
};

export type JobTimelineBar = {
  id: string;
  label: string;
  groupId: string;
  groupTitle: string;
  kind?: string;
  kindLabel?: string;
  service?: string;
  serviceLabel?: string;
  startTime?: string;
  startMin?: number;
  durationMin?: number;
  continuous: boolean;
  cron?: string;
  schedule?: string;
  sla?: string;
  slaMin?: number;
  refHref?: string;
};

export type JobTimelineSlaMarker = {
  time: string;
  min: number;
  labels: string[];
};

export type JobTimelineLane = {
  groupId: string;
  title: string;
  schedule?: string;
  colorIndex: number;
  bars: JobTimelineBar[];
};

export type JobScheduleTimeline = {
  hasSchedule: boolean;
  windowStartMin: number;
  windowEndMin: number;
  lanes: JobTimelineLane[];
  slaMarkers: JobTimelineSlaMarker[];
  scheduledCount: number;
  continuousCount: number;
};

export type JobFocusRecord = {
  id: string;
  label: string;
  group?: string;
  groupTitle?: string;
  kind?: string;
  kindLabel?: string;
  service?: string;
  serviceLabel?: string;
  schedule?: string;
  startTime?: string;
  durationMin?: number;
  cron?: string;
  sla?: string;
  refHref?: string;
  upstreamMatch?: string;
  upstream: {
    job: string;
    label: string;
    exit: string;
    exitLabel: string;
    groupTitle?: string;
  }[];
  downstream: {
    job: string;
    label: string;
    exit: string;
    exitLabel: string;
    matchLabel: string;
    kind?: string;
    groupTitle?: string;
  }[];
};

export type JobFlowViewMode =
  | "overview"
  | "timeline"
  | "diagram"
  | "focus"
  | "table";

export type JobFlowGroupModel = {
  isGrouped: boolean;
  hasQueuesOrDlq: boolean;
  showViewSwitcher: boolean;
  effectiveDefaultView: JobFlowViewMode;
  groups: JobFlowGroupSummary[];
  jobGroupMap: Map<string, string>;
  groupTitles: Map<string, string>;
  crossGroupEdges: CrossGroupJobEdge[];
  overviewLayout: JobGroupOverviewLayout | null;
  timeline: JobScheduleTimeline;
  focusRecords: Record<string, JobFocusRecord>;
};

const OVERVIEW_CARD_WIDTH = 228;
const OVERVIEW_CARD_HEIGHT = 132;

function parseStrictTime(value: string): number | undefined {
  const m = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return undefined;
  return Number(m[1]) * 60 + Number(m[2]);
}

function extractTimeFromText(value?: string): number | undefined {
  if (!value) return undefined;
  const m = value.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (!m) return undefined;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatMinutesAsClock(totalMin: number): string {
  const clamped = Math.max(0, Math.round(totalMin));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function layoutJobGroupOverview(
  groups: readonly JobFlowGroupSummary[],
  edges: readonly CrossGroupJobEdge[],
): JobGroupOverviewLayout {
  const graph = new Graph({ multigraph: false });
  graph.setGraph({
    rankdir: "LR",
    marginx: 48,
    marginy: 36,
    nodesep: 38,
    ranksep: 88,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const g of groups) {
    graph.setNode(g.id, {
      width: OVERVIEW_CARD_WIDTH,
      height: OVERVIEW_CARD_HEIGHT,
    });
  }
  for (const e of edges) {
    graph.setEdge(e.fromGroup, e.toGroup, {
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
  for (const g of groups) {
    const pos = graph.node(g.id);
    if (!pos) continue;
    const left = pos.x - OVERVIEW_CARD_WIDTH / 2;
    const right = pos.x + OVERVIEW_CARD_WIDTH / 2;
    const top = pos.y - OVERVIEW_CARD_HEIGHT / 2;
    const bottom = pos.y + OVERVIEW_CARD_HEIGHT / 2;
    expand(left, top, right, bottom);
    cardObstacles.push({ left, right, top, bottom });
  }

  const rawEdges: {
    edge: CrossGroupJobEdge;
    points: Point[];
    target: LabelPlacementTarget;
  }[] = [];

  for (const e of edges) {
    const layoutEdge = graph.edge(e.fromGroup, e.toGroup);
    if (!layoutEdge?.points?.length) continue;
    const pts = layoutEdge.points;
    for (const p of pts) expand(p.x - 10, p.y - 10, p.x + 10, p.y + 10);
    const mid =
      typeof layoutEdge.x === "number" && typeof layoutEdge.y === "number"
        ? { x: layoutEdge.x, y: layoutEdge.y }
        : pointAtMidpoint(pts);
    const badgeText = `${e.count}本`;
    const badgeWidth = Math.max(54, badgeText.length * 10 + 20);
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

  const nodes: Record<string, JobGroupOverviewNodePos> = {};
  for (const g of groups) {
    const pos = graph.node(g.id);
    if (!pos) continue;
    nodes[g.id] = {
      id: g.id,
      x: Math.round((pos.x + shiftX) * 10) / 10,
      y: Math.round((pos.y + shiftY) * 10) / 10,
      width: OVERVIEW_CARD_WIDTH,
      height: OVERVIEW_CARD_HEIGHT,
    };
  }

  const shiftedEdges: JobGroupOverviewEdgeLayout[] = rawEdges.map((item) => ({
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

function buildJobScheduleTimeline(
  block: JobFlow,
  groups: readonly JobFlowGroupSummary[],
  jobGroupMap: ReadonlyMap<string, string>,
  groupTitles: ReadonlyMap<string, string>,
  resolveLink: ResolveInspectorHref,
): JobScheduleTimeline {
  const laneMap = new Map<string, JobTimelineLane>();
  if (groups.length > 0) {
    for (const g of groups) {
      laneMap.set(g.id, {
        groupId: g.id,
        title: g.title,
        schedule: g.schedule,
        colorIndex: g.colorIndex,
        bars: [],
      });
    }
  } else {
    laneMap.set("__all__", {
      groupId: "__all__",
      title: block.title,
      colorIndex: 0,
      bars: [],
    });
  }

  const slaByMin = new Map<number, { time: string; labels: string[] }>();
  let scheduledCount = 0;
  let continuousCount = 0;
  let minTime = Number.POSITIVE_INFINITY;
  let maxTime = Number.NEGATIVE_INFINITY;

  for (const job of block.jobs) {
    const gid =
      groups.length > 0
        ? (jobGroupMap.get(job.id) ?? groups[0]!.id)
        : "__all__";
    const lane = laneMap.get(gid);
    if (!lane) continue;
    const isStreamKind =
      job.kind === "queue" || job.kind === "dlq" || job.kind === "event";
    const explicitStart = job.start_time
      ? parseStrictTime(job.start_time)
      : undefined;
    const fallbackStart =
      explicitStart === undefined && !isStreamKind
        ? extractTimeFromText(job.schedule)
        : undefined;
    const startMin = explicitStart ?? fallbackStart;
    const isContinuous =
      startMin === undefined &&
      (isStreamKind ||
        (job.schedule
          ? /常時|リアルタイム|イベント|連続|24h|毎分/i.test(job.schedule)
          : false));
    const durationMin =
      startMin !== undefined ? (job.duration_min ?? 20) : undefined;
    const rawSlaMin = extractTimeFromText(job.sla);
    const slaMin =
      rawSlaMin !== undefined &&
      startMin !== undefined &&
      startMin >= 18 * 60 &&
      rawSlaMin < startMin
        ? rawSlaMin + 1440
        : rawSlaMin;

    if (startMin !== undefined && durationMin !== undefined) {
      scheduledCount += 1;
      minTime = Math.min(minTime, startMin);
      maxTime = Math.max(maxTime, startMin + durationMin);
    } else if (isContinuous) {
      continuousCount += 1;
    }

    if (slaMin !== undefined) {
      minTime = Math.min(minTime, slaMin);
      maxTime = Math.max(maxTime, slaMin);
      const timeStr = formatMinutesAsClock(slaMin);
      const entry = slaByMin.get(slaMin);
      if (entry) {
        if (entry.labels.length < 2) entry.labels.push(job.title);
      } else {
        slaByMin.set(slaMin, { time: timeStr, labels: [job.title] });
      }
    }

    if (startMin !== undefined || isContinuous || job.cron) {
      lane.bars.push({
        id: job.id,
        label: job.title,
        groupId: gid,
        groupTitle: groupTitles.get(gid) ?? lane.title,
        kind: job.kind,
        kindLabel: job.kind ? jobKindLabels[job.kind] : undefined,
        service: job.service,
        serviceLabel: job.service
          ? cloudServiceCatalog[job.service].name
          : undefined,
        startTime:
          job.start_time ??
          (startMin !== undefined ? formatMinutesAsClock(startMin) : undefined),
        startMin,
        durationMin,
        continuous: isContinuous,
        cron: job.cron,
        schedule: job.schedule,
        sla: job.sla,
        slaMin,
        refHref: job.ref ? resolveLink(job.ref) : undefined,
      });
    }
  }

  for (const lane of laneMap.values()) {
    lane.bars.sort((a, b) => {
      if (a.continuous !== b.continuous) return a.continuous ? 1 : -1;
      return (a.startMin ?? 9999) - (b.startMin ?? 9999);
    });
  }

  const lanes = [...laneMap.values()].filter((l) => l.bars.length > 0);
  const hasSchedule = scheduledCount > 0;

  let windowStartMin = 0;
  let windowEndMin = 360;
  if (Number.isFinite(minTime) && Number.isFinite(maxTime)) {
    windowStartMin = Math.max(0, Math.floor(minTime / 60) * 60);
    windowEndMin = Math.ceil((maxTime + 15) / 60) * 60;
    if (windowEndMin <= 1440 && windowEndMin - windowStartMin < 180) {
      windowEndMin = Math.min(1440, windowStartMin + 180);
    }
    if (windowEndMin - windowStartMin < 180) {
      windowStartMin = Math.max(0, windowEndMin - 180);
    }
  }

  const slaMarkers: JobTimelineSlaMarker[] = [...slaByMin.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([min, entry]) => ({
      time: entry.time,
      min,
      labels: entry.labels,
    }));

  return {
    hasSchedule,
    windowStartMin,
    windowEndMin,
    lanes,
    slaMarkers,
    scheduledCount,
    continuousCount,
  };
}

export function buildJobFlowGroupModel(
  block: JobFlow,
  resolveLink: ResolveInspectorHref = (href) => href,
): JobFlowGroupModel {
  const jobById = new Map(block.jobs.map((j) => [j.id, j]));
  const hasQueuesOrDlq = block.jobs.some(
    (j) => j.kind === "queue" || j.kind === "dlq" || j.kind === "event",
  );
  const groupDefs: {
    id: string;
    title: string;
    description?: string;
    schedule?: string;
  }[] = [];
  const jobGroupMap = new Map<string, string>();

  const triggers = block.triggers ?? [];

  if (block.groups?.length) {
    for (const g of block.groups) {
      groupDefs.push({
        id: g.id,
        title: g.title,
        description: g.description,
        schedule: g.schedule,
      });
    }
    let hasUnassigned = false;
    for (const j of block.jobs) {
      if (j.group) {
        jobGroupMap.set(j.id, j.group);
      } else {
        jobGroupMap.set(j.id, UNASSIGNED_JOB_GROUP_ID);
        hasUnassigned = true;
      }
    }
    if (hasUnassigned) {
      groupDefs.push({
        id: UNASSIGNED_JOB_GROUP_ID,
        title: "その他",
        description: "グループ未指定のジョブ",
      });
    }
  }

  const isGrouped = groupDefs.length >= 2;
  const groupTitles = new Map(groupDefs.map((g) => [g.id, g.title]));
  const summaryMap = new Map<string, JobFlowGroupSummary>();

  groupDefs.forEach((g, idx) => {
    summaryMap.set(g.id, {
      id: g.id,
      title: g.title,
      description: g.description,
      schedule: g.schedule,
      colorIndex: idx % 8,
      jobIds: [],
      jobCount: 0,
      queueCount: 0,
      dlqCount: 0,
      internalEdgeCount: 0,
      outgoingEdgeCount: 0,
      incomingEdgeCount: 0,
    });
  });

  const edgeMap = new Map<string, CrossGroupJobEdge>();

  if (isGrouped) {
    for (const j of block.jobs) {
      const gid = jobGroupMap.get(j.id);
      const summary = gid ? summaryMap.get(gid) : undefined;
      if (summary) {
        summary.jobIds.push(j.id);
        summary.jobCount += 1;
        if (j.kind === "queue" || j.kind === "event") summary.queueCount += 1;
        if (j.kind === "dlq") summary.dlqCount += 1;
      }
    }

    for (const trig of triggers) {
      const toGroup = jobGroupMap.get(trig.target);
      const targetJob = jobById.get(trig.target);
      if (!toGroup) continue;
      for (const cond of trig.after) {
        const fromGroup = jobGroupMap.get(cond.job);
        const fromJob = jobById.get(cond.job);
        if (!fromGroup) continue;
        if (fromGroup === toGroup) {
          const s = summaryMap.get(fromGroup);
          if (s) s.internalEdgeCount += 1;
          continue;
        }
        const fromSummary = summaryMap.get(fromGroup);
        const toSummary = summaryMap.get(toGroup);
        if (fromSummary) fromSummary.outgoingEdgeCount += 1;
        if (toSummary) toSummary.incomingEdgeCount += 1;
        const key = `${fromGroup}->${toGroup}`;
        let edge = edgeMap.get(key);
        if (!edge) {
          edge = {
            key,
            fromGroup,
            toGroup,
            count: 0,
            failureCount: 0,
            pairs: [],
          };
          edgeMap.set(key, edge);
        }
        edge.count += 1;
        if (cond.exit === "failure" || targetJob?.kind === "dlq") {
          edge.failureCount += 1;
        }
        edge.pairs.push({
          fromJob: cond.job,
          fromLabel: fromJob?.title ?? cond.job,
          toJob: trig.target,
          toLabel: targetJob?.title ?? trig.target,
          exit: cond.exit,
          exitLabel: formatJobExit(cond.exit),
          match: trig.match,
        });
      }
    }
  }

  const focusRecords: Record<string, JobFocusRecord> = {};
  for (const job of block.jobs) {
    const gid = jobGroupMap.get(job.id);
    const trigger = triggers.find((t) => t.target === job.id);
    const upstream = (trigger?.after ?? []).map((c) => {
      const upJob = jobById.get(c.job);
      const upGid = jobGroupMap.get(c.job);
      return {
        job: c.job,
        label: upJob?.title ?? c.job,
        exit: c.exit,
        exitLabel: formatJobExit(c.exit),
        groupTitle: upGid ? groupTitles.get(upGid) : undefined,
      };
    });
    const downstream: JobFocusRecord["downstream"] = [];
    for (const trig of triggers) {
      for (const c of trig.after) {
        if (c.job !== job.id) continue;
        const downJob = jobById.get(trig.target);
        const downGid = jobGroupMap.get(trig.target);
        downstream.push({
          job: trig.target,
          label: downJob?.title ?? trig.target,
          exit: c.exit,
          exitLabel: formatJobExit(c.exit),
          matchLabel: jobMatchLabels[trig.match],
          kind: downJob?.kind,
          groupTitle: downGid ? groupTitles.get(downGid) : undefined,
        });
      }
    }
    focusRecords[job.id] = {
      id: job.id,
      label: job.title,
      group: gid,
      groupTitle: gid ? groupTitles.get(gid) : undefined,
      kind: job.kind,
      kindLabel: job.kind ? jobKindLabels[job.kind] : undefined,
      service: job.service,
      serviceLabel: job.service
        ? cloudServiceCatalog[job.service].name
        : undefined,
      schedule: job.schedule,
      startTime: job.start_time,
      durationMin: job.duration_min,
      cron: job.cron,
      sla: job.sla,
      refHref: job.ref ? resolveLink(job.ref) : undefined,
      upstreamMatch: trigger ? jobMatchLabels[trigger.match] : undefined,
      upstream,
      downstream,
    };
  }

  const groups = [...summaryMap.values()];
  const crossGroupEdges = [...edgeMap.values()];
  const overviewLayout = isGrouped
    ? layoutJobGroupOverview(groups, crossGroupEdges)
    : null;
  const timeline = buildJobScheduleTimeline(
    block,
    groups,
    jobGroupMap,
    groupTitles,
    resolveLink,
  );
  const showViewSwitcher =
    isGrouped ||
    timeline.hasSchedule ||
    block.jobs.length >= 8 ||
    block.display?.view !== undefined;

  let effectiveDefaultView: JobFlowViewMode =
    block.display?.view ??
    (isGrouped && block.jobs.length >= JOB_FLOW_OVERVIEW_AUTO_THRESHOLD
      ? "overview"
      : "diagram");
  if (effectiveDefaultView === "overview" && !isGrouped) {
    effectiveDefaultView = "diagram";
  }
  if (effectiveDefaultView === "timeline" && !timeline.hasSchedule) {
    effectiveDefaultView = isGrouped ? "overview" : "diagram";
  }

  return {
    isGrouped,
    hasQueuesOrDlq,
    showViewSwitcher,
    effectiveDefaultView,
    groups,
    jobGroupMap,
    groupTitles,
    crossGroupEdges,
    overviewLayout,
    timeline,
    focusRecords,
  };
}
