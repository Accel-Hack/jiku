import type { CloudServiceId, ConnectionTransport } from "@jiku-lang/jiku/document";
import { Graph, layout, type Point } from "@dagrejs/dagre";
import {
  getCloudServiceColor,
  isSafeSvgImageHref,
  renderCloudServiceSvgIcon,
  renderCustomAssetSvgIcon,
} from "./cloud-icons";
import type {
  FlowDirection,
  FlowNode,
  ParsedFlowchart,
} from "./flowchart-parser";
import {
  type LabelPlacementTarget,
  type RectObstacle,
  resolveNonOverlappingLabels,
} from "./label-placement";
import {
  buildConnectorPath,
  escapeXml,
  formatDataAttrs,
  measurePillLabel,
  measureTextWidth,
  pointAtMidpoint,
  renderClippedCard,
  renderDecisionShape,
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
  type StyleVisualSpec,
} from "./tokens";

type FlowchartRenderOptions = {
  /** Optional explicit node kind badge prefix for Blueprint mode */
  nodeTagPrefix?: ReadonlyMap<string, string>;
  /** Optional explicit node visual role overrides */
  nodeRoles?: ReadonlyMap<string, "start" | "terminal" | "ok" | "warn">;
  /** Optional explicit sub-labels shown inside cards (e.g. instance counts) */
  nodeBadges?: ReadonlyMap<string, string>;
  /** Optional muted subtitle rendered under the main node label */
  nodeSubtitles?: ReadonlyMap<string, string>;
  /** Optional built-in AWS/GCP/generic cloud service icon per node ID */
  nodeServices?: ReadonlyMap<string, CloudServiceId>;
  /** Optional built-in AWS/GCP/generic cloud service icon per group ID */
  groupServices?: ReadonlyMap<string, CloudServiceId>;
  /** Optional uploaded image URL (data:image/... or app asset path) per node ID */
  nodeAssetUrls?: ReadonlyMap<string, string>;
  /** Optional uploaded image URL per group ID */
  groupAssetUrls?: ReadonlyMap<string, string>;
  /** Optional semantic node kind (queue, topic, dlq, database, etc.) */
  nodeKinds?: ReadonlyMap<string, string>;
  /** Optional edge transport mode (sync, async, event, dlq) */
  edgeDeliveries?: ReadonlyMap<number, ConnectionTransport>;
  /** Draw UML-style initial bullet before start nodes */
  initialDot?: boolean;
  /** Optional explicit semantic tone per edge index (overrides label inference) */
  edgeTones?: ReadonlyMap<number, EdgeTone>;
  /** Optional unique salt appended to internal SVG defs IDs to prevent collisions */
  uidSalt?: string;
  /** Optional extra data-* attributes per node ID */
  nodeDataAttrs?: ReadonlyMap<string, Readonly<Record<string, string>>>;
  /** Optional extra data-* attributes per edge index */
  edgeDataAttrs?: ReadonlyMap<number, Readonly<Record<string, string>>>;
};

type MeasuredNode = {
  node: FlowNode;
  lines: string[];
  width: number;
  height: number;
  badge?: string;
  subtitle?: string;
  service?: CloudServiceId;
  assetUrl?: string;
  kind?: string;
};

const DELIVERY_STYLES: Record<
  Exclude<ConnectionTransport, "sync">,
  { stroke: string; dashAttr: string; markerSuffix: string }
> = {
  async: {
    stroke: "#d91b72",
    dashAttr: ' stroke-dasharray="6 4"',
    markerSuffix: "async",
  },
  event: {
    stroke: "#7c3aed",
    dashAttr: ' stroke-dasharray="3 3"',
    markerSuffix: "event",
  },
  dlq: {
    stroke: "#dc2626",
    dashAttr: ' stroke-dasharray="5 3"',
    markerSuffix: "dlq",
  },
};

function measureFlowNode(
  node: FlowNode,
  spec: StyleVisualSpec,
  extras?: {
    badge?: string;
    subtitle?: string;
    service?: CloudServiceId;
    assetUrl?: string;
    kind?: string;
  },
): MeasuredNode {
  const badge = extras?.badge;
  const subtitle = extras?.subtitle;
  const service = extras?.service;
  const assetUrl = isSafeSvgImageHref(extras?.assetUrl)
    ? extras?.assetUrl
    : undefined;
  const kind = extras?.kind;
  const hasIcon = Boolean(service || assetUrl);
  const isQueueCard = kind === "queue" || kind === "dlq";
  const fontSize = 14;
  const maxTextWidth = node.shape === "decision" ? 200 : 230;
  const lines = wrapLabel(node.label, maxTextWidth, fontSize);
  const textWidth = Math.max(
    ...lines.map((line) => measureTextWidth(line, fontSize)),
  );
  const subWidth = subtitle ? measureTextWidth(subtitle, 11) : 0;
  const contentWidth = Math.max(textWidth, subWidth);
  const badgeExtra = badge ? measureTextWidth(badge, 12) + 22 : 0;
  const iconExtra = hasIcon ? 36 : 0;
  const queueExtra = isQueueCard ? 18 : 0;

  if (node.shape === "decision") {
    const extraW =
      spec.decisionShape === "chamfer"
        ? 56
        : spec.decisionShape === "capsule"
          ? 70
          : 74;
    const width = Math.max(148, textWidth + extraW);
    const baseH = lines.length === 1 ? 48 : lines.length * 20 + 22;
    const height = spec.useBlueprintHeader ? Math.max(58, baseH + 12) : baseH;
    return { node, lines, width, height, badge };
  }

  if (node.shape === "circle") {
    const d = Math.max(58, textWidth + 28, lines.length * 20 + 24);
    return { node, lines, width: d, height: d, badge };
  }

  const padX = spec.id === "soft" ? 44 : 38;
  const minW = spec.useBlueprintHeader ? 152 : hasIcon ? 168 : 124;
  const width = Math.max(
    minW,
    contentWidth + padX + badgeExtra + iconExtra + queueExtra,
  );
  const baseTextH = lines.length === 1 ? 48 : lines.length * 20 + 24;
  const subExtraH = subtitle ? 16 : 0;
  const iconMinH = hasIcon ? 54 : 0;
  const height =
    Math.max(baseTextH + subExtraH, iconMinH) +
    (spec.useBlueprintHeader ? 14 : 0);
  return {
    node,
    lines,
    width,
    height,
    badge,
    subtitle,
    service,
    assetUrl,
    kind,
  };
}

function dagreRankDir(dir: FlowDirection): "TB" | "BT" | "LR" | "RL" {
  return dir === "TD" ? "TB" : dir;
}

function renderFlowNodeSvg(options: {
  measured: MeasuredNode;
  cx: number;
  cy: number;
  spec: StyleVisualSpec;
  uid: string;
  index: number;
  isStart: boolean;
  isTerminal: boolean;
  inferredTone: EdgeTone;
  tagOverride?: string;
  defsOut: string[];
}): string {
  const {
    measured,
    cx,
    cy,
    spec,
    uid,
    index,
    isStart,
    isTerminal,
    inferredTone,
    tagOverride,
    defsOut,
  } = options;
  const {
    node,
    lines,
    width,
    height,
    badge,
    subtitle,
    service,
    assetUrl,
    kind,
  } = measured;
  const x = cx - width / 2;
  const y = cy - height / 2;
  const filterId = spec.useShadow ? `sh-${uid}` : undefined;

  if (node.shape === "decision") {
    const tag = spec.useBlueprintHeader
      ? (tagOverride ?? `CHECK · ${node.id.slice(0, 8)}`)
      : undefined;
    return renderDecisionShape({
      cx,
      cy,
      width,
      height,
      spec,
      lines,
      tag,
      filterId,
    });
  }

  if (node.shape === "circle") {
    const r = width / 2;
    const filterAttr = filterId ? ` filter="url(#${filterId})"` : "";
    return (
      `<g${filterAttr}>` +
      `<circle cx="${round(cx)}" cy="${round(cy)}" r="${round(r)}" fill="${isStart ? spec.startCardFill : spec.cardFill}" stroke="${spec.cardStroke}" stroke-width="1.4" />` +
      renderMultilineText({
        x: cx,
        y: cy,
        lines,
        fontSize: 14,
        fontWeight: 600,
        fill: spec.textColor,
      }) +
      `</g>`
    );
  }

  // Cylinder (DB) shape
  if (node.shape === "cylinder") {
    const filterAttr = filterId ? ` filter="url(#${filterId})"` : "";
    const ry = 8;
    const bodyPath =
      `M ${round(x)} ${round(y + ry)} ` +
      `A ${round(width / 2)} ${ry} 0 0 1 ${round(x + width)} ${round(y + ry)} ` +
      `L ${round(x + width)} ${round(y + height - ry)} ` +
      `A ${round(width / 2)} ${ry} 0 0 1 ${round(x)} ${round(y + height - ry)} Z`;
    const topRim =
      `M ${round(x)} ${round(y + ry)} ` +
      `A ${round(width / 2)} ${ry} 0 0 0 ${round(x + width)} ${round(y + ry)}`;
    const hasSub = Boolean(subtitle);
    const labelCenterY = hasSub ? cy - 4 : cy + 3;
    const subSvg = subtitle
      ? `<text x="${round(cx)}" y="${round(y + height - ry - 6)}" text-anchor="middle" font-size="11" font-weight="500" fill="${spec.mutedTextColor}">${escapeXml(subtitle)}</text>`
      : "";
    let badgeSvg = "";
    if (badge) {
      const bw = Math.max(26, measureTextWidth(badge, 10) + 12);
      const bx = x + width - bw - 8;
      const by = y + ry + 6;
      badgeSvg =
        `<rect x="${round(bx)}" y="${round(by)}" width="${round(bw)}" height="18" rx="9" fill="${COLOR_TOKENS.surfaceTinted}" stroke="${COLOR_TOKENS.border}" stroke-width="1" />` +
        `<text x="${round(bx + bw / 2)}" y="${round(by + 12.5)}" text-anchor="middle" font-size="10" font-weight="600" fill="${COLOR_TOKENS.accent}">${escapeXml(badge)}</text>`;
    }
    return (
      `<g${filterAttr}>` +
      `<path d="${bodyPath}" fill="${spec.cardFill}" stroke="${spec.cardStroke}" stroke-width="1.3" />` +
      `<path d="${topRim}" fill="none" stroke="${spec.cardStroke}" stroke-width="1.1" opacity="0.6" />` +
      renderMultilineText({
        x: cx,
        y: labelCenterY,
        lines,
        fontSize: 14,
        fontWeight: 600,
        fill: spec.textColor,
      }) +
      subSvg +
      badgeSvg +
      `</g>`
    );
  }

  // Standard card (rect / rounded / stadium)
  const rx =
    node.shape === "stadium"
      ? Math.min(height / 2, 24)
      : node.shape === "rounded"
        ? Math.max(spec.cardRx, 12)
        : spec.cardRx;

  const fill = isStart ? spec.startCardFill : spec.cardFill;
  let stroke = spec.cardStroke;
  let leftAccent: string | undefined;
  let leadingIcon = "";
  let textOffsetX = 0;

  const hasCloudIcon = Boolean(assetUrl || service);
  const isQueueCard = kind === "queue" || kind === "dlq";
  if (kind === "dlq") {
    stroke = "#dc2626";
    leftAccent = "#dc2626";
  } else if (kind === "queue") {
    stroke = "#d91b72";
    leftAccent = "#d91b72";
  } else if (kind === "topic") {
    stroke = "#7c3aed";
    leftAccent = "#7c3aed";
  } else if (service && spec.id !== "blueprint") {
    leftAccent = getCloudServiceColor(service);
  }

  if (hasCloudIcon) {
    const iconSize = 26;
    const iconX = x + (leftAccent ? 12 : 10);
    const iconY = (spec.useBlueprintHeader ? cy + 8 : cy) - iconSize / 2;
    if (assetUrl) {
      leadingIcon = renderCustomAssetSvgIcon({
        href: assetUrl,
        x: iconX,
        y: iconY,
        size: iconSize,
        clipId: `ni-${uid}-${index}-${sanitizeId(node.id)}`,
        defsOut,
      });
    } else if (service) {
      leadingIcon = renderCloudServiceSvgIcon({
        service,
        x: iconX,
        y: iconY,
        size: iconSize,
      });
    }
  } else if (spec.id === "soft") {
    if (inferredTone === "ok") {
      stroke = SEMANTIC_COLORS.okBorder;
      leadingIcon =
        `<circle cx="${round(x + 22)}" cy="${round(cy)}" r="10" fill="${SEMANTIC_COLORS.okBg}" />` +
        `<path d="M ${round(x + 17.5)} ${round(cy)} L ${round(x + 20.5)} ${round(cy + 3)} L ${round(x + 26.5)} ${round(cy - 3.5)}" fill="none" stroke="${SEMANTIC_COLORS.okAccent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />`;
      textOffsetX = 11;
    } else if (inferredTone === "warn") {
      stroke = SEMANTIC_COLORS.warnBorder;
      leadingIcon =
        `<circle cx="${round(x + 22)}" cy="${round(cy)}" r="10" fill="${SEMANTIC_COLORS.warnBg}" />` +
        `<path d="M ${round(x + 22)} ${round(cy - 4.5)} L ${round(x + 22)} ${round(cy + 1)} M ${round(x + 22)} ${round(cy + 4.5)} L ${round(x + 22)} ${round(cy + 5)}" fill="none" stroke="${SEMANTIC_COLORS.warnAccent}" stroke-width="2" stroke-linecap="round" />`;
      textOffsetX = 11;
    } else if (isStart) {
      stroke = COLOR_TOKENS.borderAccent;
      leadingIcon =
        `<circle cx="${round(x + 22)}" cy="${round(cy)}" r="10" fill="${COLOR_TOKENS.surfaceSelected}" />` +
        `<path d="M ${round(x + 19.5)} ${round(cy - 3.5)} L ${round(x + 25.5)} ${round(cy)} L ${round(x + 19.5)} ${round(cy + 3.5)} Z" fill="${COLOR_TOKENS.accent}" />`;
      textOffsetX = 11;
    }
  } else if (spec.id === "warm_note") {
    leftAccent =
      leftAccent ??
      (inferredTone === "warn"
        ? SEMANTIC_COLORS.warnAccent
        : inferredTone === "ok"
          ? SEMANTIC_COLORS.okAccent
          : isStart
            ? COLOR_TOKENS.accent
            : COLOR_TOKENS.accentMuted);
    textOffsetX = 2;
  } else if (spec.id === "editorial") {
    if (isStart && !leftAccent) {
      leftAccent = COLOR_TOKENS.accent;
      textOffsetX = 2;
    } else if (isTerminal && inferredTone !== "neutral") {
      leadingIcon = `<circle cx="${round(x + 18)}" cy="${round(cy)}" r="4" fill="${inferredTone === "warn" ? SEMANTIC_COLORS.warnAccent : SEMANTIC_COLORS.okAccent}" />`;
      textOffsetX = 6;
    }
  } else if (spec.id === "blueprint") {
    if (inferredTone === "warn" && !kind) {
      stroke = COLOR_TOKENS.accentMuted;
    }
  }

  let queueSlotsSvg = "";
  if (isQueueCard) {
    const slotColor = kind === "dlq" ? "#dc2626" : "#d91b72";
    const slotTop = y + (spec.useBlueprintHeader ? 24 : 8);
    const slotBot = y + height - 8;
    const rightX = x + width;
    queueSlotsSvg =
      `<line x1="${round(rightX - 14)}" y1="${round(slotTop)}" x2="${round(rightX - 14)}" y2="${round(slotBot)}" stroke="${slotColor}" stroke-width="1.2" opacity="0.4" />` +
      `<line x1="${round(rightX - 8)}" y1="${round(slotTop)}" x2="${round(rightX - 8)}" y2="${round(slotBot)}" stroke="${slotColor}" stroke-width="1.2" opacity="0.4" />`;
  }

  let badgeSvg = "";
  if (badge) {
    const bw = measureTextWidth(badge, 11) + 14;
    const bx = x + width - bw - (isQueueCard ? 20 : 10);
    const by = (spec.useBlueprintHeader ? cy + 8 : cy) - 10;
    badgeSvg =
      `<rect x="${round(bx)}" y="${round(by)}" width="${round(bw)}" height="20" rx="10" fill="${COLOR_TOKENS.surfaceTinted}" stroke="${COLOR_TOKENS.border}" stroke-width="1" />` +
      `<text x="${round(bx + bw / 2)}" y="${round(by + 14)}" text-anchor="middle" font-size="11" font-weight="600" fill="${COLOR_TOKENS.accent}">${escapeXml(badge)}</text>`;
    if (!hasCloudIcon) textOffsetX -= bw / 2 + 4;
  }

  const blueprintTag = spec.useBlueprintHeader
    ? (tagOverride ??
      (isStart
        ? `START · ${node.id.slice(0, 8)}`
        : inferredTone === "warn"
          ? `ALT · ${node.id.slice(0, 8)}`
          : `STEP · ${node.id.slice(0, 8)}`))
    : undefined;

  const baseCenterY = spec.useBlueprintHeader ? cy + 10 : cy;
  const textY = subtitle ? baseCenterY - 7 : baseCenterY;
  const textX = hasCloudIcon ? x + (leftAccent ? 46 : 44) : cx + textOffsetX;
  const textAnchor: "start" | "middle" = hasCloudIcon ? "start" : "middle";
  const subtitleSvg = subtitle
    ? `<text x="${round(textX)}" y="${round(textY + lines.length * 10 + 13)}" text-anchor="${textAnchor}" font-size="11" font-weight="500" fill="${spec.mutedTextColor}">${escapeXml(subtitle)}</text>`
    : "";

  const innerSvg =
    leadingIcon +
    queueSlotsSvg +
    renderMultilineText({
      x: textX,
      y: textY,
      lines,
      fontSize: 14,
      fontWeight: isStart ? 700 : 600,
      fill: spec.textColor,
      anchor: textAnchor,
    }) +
    subtitleSvg +
    badgeSvg;

  return renderClippedCard({
    x,
    y,
    width,
    height,
    rx,
    clipId: `nc-${uid}-${index}-${sanitizeId(node.id)}`,
    fill,
    stroke,
    strokeWidth: isQueueCard || (isStart && spec.id !== "soft") ? 1.5 : 1.3,
    leftAccentColor: leftAccent,
    blueprintTag,
    blueprintHeaderFill:
      inferredTone === "warn"
        ? COLOR_TOKENS.surface
        : COLOR_TOKENS.surfaceTinted,
    filterId,
    innerSvg,
    defsOut,
  });
}

export function renderFlowchartSvg(
  parsed: ParsedFlowchart,
  style: ModernDiagramStyle,
  options: FlowchartRenderOptions = {},
): string {
  const spec = STYLE_SPECS[style];
  const uid = `fc_${style}_${parsed.nodes.length}_${parsed.edges.length}${options.uidSalt ? `_${sanitizeId(options.uidSalt)}` : ""}`;
  const isHorizontal = parsed.direction === "LR" || parsed.direction === "RL";

  const hasRichNodes =
    (options.nodeServices?.size ?? 0) > 0 ||
    (options.nodeAssetUrls?.size ?? 0) > 0 ||
    (options.nodeSubtitles?.size ?? 0) > 0;
  const hasLongLabels = parsed.edges.some((e) => (e.label?.length ?? 0) >= 12);

  const graph = new Graph({ compound: true, multigraph: true });
  graph.setGraph({
    rankdir: dagreRankDir(parsed.direction),
    marginx: options.initialDot && isHorizontal ? 44 : 28,
    marginy: 26,
    nodesep: isHorizontal ? (hasRichNodes ? 44 : 36) : 48,
    ranksep: isHorizontal ? (hasRichNodes || hasLongLabels ? 94 : 76) : 66,
    edgesep: hasRichNodes || hasLongLabels ? 28 : 22,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const measuredMap = new Map<string, MeasuredNode>();
  for (const node of parsed.nodes) {
    const measured = measureFlowNode(node, spec, {
      badge: options.nodeBadges?.get(node.id),
      subtitle: options.nodeSubtitles?.get(node.id),
      service: options.nodeServices?.get(node.id),
      assetUrl: options.nodeAssetUrls?.get(node.id),
      kind: options.nodeKinds?.get(node.id),
    });
    measuredMap.set(node.id, measured);
    graph.setNode(node.id, {
      width: measured.width,
      height: measured.height,
    });
  }

  const groupIds = new Set(parsed.groups.map((g) => g.id));
  for (const group of parsed.groups) {
    graph.setNode(`__grp:${group.id}`, {
      clusterLabelPos: "top",
    });
  }
  for (const group of parsed.groups) {
    if (
      group.parentId &&
      group.parentId !== group.id &&
      groupIds.has(group.parentId)
    ) {
      graph.setParent(`__grp:${group.id}`, `__grp:${group.parentId}`);
    }
  }
  for (const node of parsed.nodes) {
    if (node.groupId && groupIds.has(node.groupId)) {
      graph.setParent(node.id, `__grp:${node.groupId}`);
    }
  }

  for (let i = 0; i < parsed.edges.length; i++) {
    const edge = parsed.edges[i]!;
    if (!measuredMap.has(edge.from) || !measuredMap.has(edge.to)) continue;
    const labelW = edge.label
      ? Math.min(240, measureTextWidth(edge.label, 12) + 34)
      : 0;
    const labelH = edge.label ? 28 : 0;
    graph.setEdge(
      edge.from,
      edge.to,
      {
        width: labelW,
        height: labelH,
        labelpos: "c",
        minlen: edge.label && isHorizontal ? 2 : 1,
      },
      String(i),
    );
  }

  layout(graph);

  // Compute node degree & inferred semantic tones from incoming edges
  const inCount = new Map<string, number>();
  const outCount = new Map<string, number>();
  const incomingTones = new Map<string, EdgeTone[]>();
  for (let i = 0; i < parsed.edges.length; i++) {
    const edge = parsed.edges[i]!;
    inCount.set(edge.to, (inCount.get(edge.to) ?? 0) + 1);
    outCount.set(edge.from, (outCount.get(edge.from) ?? 0) + 1);
    const tone = options.edgeTones?.get(i) ?? inferEdgeTone(edge.label);
    const list = incomingTones.get(edge.to) ?? [];
    list.push(tone);
    incomingTones.set(edge.to, list);
  }

  const defsOut: string[] = [];

  // Compute bounding boxes of groups (compound clusters) with clean padding & header space
  const groupBoxes = new Map<
    string,
    { x: number; y: number; width: number; height: number; depth: number }
  >();
  const groupById = new Map(parsed.groups.map((item) => [item.id, item]));
  const depthCache = new Map<string, number>();
  const groupDepth = (groupId: string, visited = new Set<string>()): number => {
    const cached = depthCache.get(groupId);
    if (cached !== undefined) return cached;
    if (visited.has(groupId)) return 0;
    visited.add(groupId);
    const g = groupById.get(groupId);
    const depth = g?.parentId ? 1 + groupDepth(g.parentId, visited) : 0;
    depthCache.set(groupId, depth);
    return depth;
  };
  const nodesByGroup = new Map<string, FlowNode[]>();
  for (const node of parsed.nodes) {
    if (!node.groupId) continue;
    let bucket = nodesByGroup.get(node.groupId);
    if (!bucket) {
      bucket = [];
      nodesByGroup.set(node.groupId, bucket);
    }
    bucket.push(node);
  }
  const childGroupsByParent = new Map<string, string[]>();
  for (const g of parsed.groups) {
    if (!g.parentId) continue;
    let bucket = childGroupsByParent.get(g.parentId);
    if (!bucket) {
      bucket = [];
      childGroupsByParent.set(g.parentId, bucket);
    }
    bucket.push(g.id);
  }
  const groupsByDepthDesc = [...parsed.groups].sort(
    (a, b) => groupDepth(b.id) - groupDepth(a.id),
  );
  for (const group of groupsByDepthDesc) {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const directNodes = nodesByGroup.get(group.id);
    if (directNodes) {
      for (const node of directNodes) {
        const pos = graph.node(node.id);
        if (!pos) continue;
        minX = Math.min(minX, pos.x - pos.width / 2);
        minY = Math.min(minY, pos.y - pos.height / 2);
        maxX = Math.max(maxX, pos.x + pos.width / 2);
        maxY = Math.max(maxY, pos.y + pos.height / 2);
      }
    }
    const directChildren = childGroupsByParent.get(group.id);
    if (directChildren) {
      for (const childId of directChildren) {
        const box = groupBoxes.get(childId);
        if (!box) continue;
        minX = Math.min(minX, box.x);
        minY = Math.min(minY, box.y);
        maxX = Math.max(maxX, box.x + box.width);
        maxY = Math.max(maxY, box.y + box.height);
      }
    }
    if (!Number.isFinite(minX)) continue;
    const padX = 18;
    const padBottom = 16;
    const headerH = 30;
    const padTop = headerH + 14;
    const hasGroupIcon = Boolean(
      options.groupServices?.get(group.id) ||
        isSafeSvgImageHref(options.groupAssetUrls?.get(group.id)),
    );
    const minLabelW =
      measureTextWidth(group.label, 12) + 36 + (hasGroupIcon ? 24 : 0);
    const width = Math.max(maxX - minX + padX * 2, minLabelW);
    const height = maxY - minY + padTop + padBottom;
    groupBoxes.set(group.id, {
      x: minX - padX,
      y: minY - padTop,
      width,
      height,
      depth: groupDepth(group.id),
    });
  }

  // Gather bounding extents across nodes, groups, edges, and labels to normalize viewBox cleanly
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const expand = (x1: number, y1: number, x2: number, y2: number) => {
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  };

  const labelObstacles: RectObstacle[] = [];
  for (const node of parsed.nodes) {
    const pos = graph.node(node.id);
    if (!pos) continue;
    const left = pos.x - pos.width / 2;
    const right = pos.x + pos.width / 2;
    const top = pos.y - pos.height / 2;
    const bottom = pos.y + pos.height / 2;
    expand(left, top, right, bottom);
    labelObstacles.push({ left, right, top, bottom });
  }
  for (const box of groupBoxes.values()) {
    expand(box.x, box.y, box.x + box.width, box.y + box.height);
    // Keep edge pills off compound group header bars so group titles stay readable.
    labelObstacles.push({
      left: box.x,
      right: box.x + box.width,
      top: box.y,
      bottom: box.y + 32,
    });
  }

  type EdgeRenderItem = {
    index: number;
    from: string;
    to: string;
    points: Point[];
    label?: string;
    labelPos?: LabelPlacementTarget;
    tone: EdgeTone;
    delivery?: ConnectionTransport;
    dashed: boolean;
    thick: boolean;
    noArrow: boolean;
  };
  const edgeItems: EdgeRenderItem[] = [];
  const labelTargets: LabelPlacementTarget[] = [];

  for (let i = 0; i < parsed.edges.length; i++) {
    const edge = parsed.edges[i]!;
    const layoutEdge = graph.edge(edge.from, edge.to, String(i));
    if (!layoutEdge?.points?.length) continue;
    const pts: Point[] = layoutEdge.points;
    for (const p of pts) expand(p.x - 4, p.y - 4, p.x + 4, p.y + 4);
    const tone = options.edgeTones?.get(i) ?? inferEdgeTone(edge.label);
    const delivery = options.edgeDeliveries?.get(i);
    let labelPos: LabelPlacementTarget | undefined;
    if (edge.label) {
      const mid =
        typeof layoutEdge.x === "number" && typeof layoutEdge.y === "number"
          ? { x: layoutEdge.x, y: layoutEdge.y }
          : pointAtMidpoint(pts);
      const pillMetrics = measurePillLabel({
        label: edge.label,
        spec,
        tone,
        dashed:
          Boolean(edge.dashed) ||
          (delivery !== undefined && delivery !== "sync"),
      });
      labelPos = {
        cx: mid.x,
        cy: mid.y,
        width: pillMetrics.width,
        height: pillMetrics.height,
        points: pts,
      };
      labelTargets.push(labelPos);
    }
    edgeItems.push({
      index: i,
      from: edge.from,
      to: edge.to,
      points: pts,
      label: edge.label,
      labelPos,
      tone,
      delivery,
      dashed: Boolean(edge.dashed),
      thick: Boolean(edge.thick),
      noArrow: Boolean(edge.noArrow),
    });
  }

  resolveNonOverlappingLabels(labelTargets, labelObstacles, {
    padObstacle: 8,
    padLabel: 8,
  });
  for (const box of labelTargets) {
    expand(
      box.cx - box.width / 2 - 4,
      box.cy - box.height / 2 - 4,
      box.cx + box.width / 2 + 4,
      box.cy + box.height / 2 + 4,
    );
  }

  if (options.initialDot && isHorizontal) {
    minX -= 32;
  }

  const margin = 20;
  const shiftX = Number.isFinite(minX) ? margin - minX : 0;
  const shiftY = Number.isFinite(minY) ? margin - minY : 0;
  const totalWidth = Number.isFinite(maxX)
    ? Math.max(220, maxX - minX + margin * 2)
    : 320;
  const totalHeight = Number.isFinite(maxY)
    ? Math.max(120, maxY - minY + margin * 2)
    : 180;

  // 1. Groups (outer to inner)
  const groupsByDepthAsc = [...parsed.groups].sort(
    (a, b) => groupDepth(a.id) - groupDepth(b.id),
  );
  const groupSvgs: string[] = [];
  for (let i = 0; i < groupsByDepthAsc.length; i++) {
    const group = groupsByDepthAsc[i]!;
    const box = groupBoxes.get(group.id);
    if (!box) continue;
    const gx = box.x + shiftX;
    const gy = box.y + shiftY;
    const clipId = `gc-${uid}-${i}-${sanitizeId(group.id)}`;
    defsOut.push(
      `<clipPath id="${clipId}"><rect x="${round(gx)}" y="${round(gy)}" width="${round(box.width)}" height="${round(box.height)}" rx="${spec.frameRx}" /></clipPath>`,
    );
    const grpService = options.groupServices?.get(group.id);
    const grpAssetUrl = options.groupAssetUrls?.get(group.id);
    let grpIconSvg = "";
    let labelX = gx + 12;
    if (isSafeSvgImageHref(grpAssetUrl)) {
      grpIconSvg = renderCustomAssetSvgIcon({
        href: grpAssetUrl,
        x: gx + 8,
        y: gy + 5,
        size: 18,
        clipId: `gi-${uid}-${i}-${sanitizeId(group.id)}`,
        defsOut,
      });
      labelX = gx + 31;
    } else if (grpService) {
      grpIconSvg = renderCloudServiceSvgIcon({
        service: grpService,
        x: gx + 8,
        y: gy + 5,
        size: 18,
      });
      labelX = gx + 31;
    }
    groupSvgs.push(
      `<g${formatDataAttrs({ "data-diagram-group": group.id, "data-diagram-label": group.label, ...(grpService ? { "data-service": grpService } : {}) })}>` +
        `<g clip-path="url(#${clipId})">` +
        `<rect x="${round(gx)}" y="${round(gy)}" width="${round(box.width)}" height="${round(box.height)}" fill="${spec.groupFill}" />` +
        `<rect x="${round(gx)}" y="${round(gy)}" width="${round(box.width)}" height="28" fill="${spec.groupHeaderFill}" />` +
        `<line x1="${round(gx)}" y1="${round(gy + 28)}" x2="${round(gx + box.width)}" y2="${round(gy + 28)}" stroke="${spec.frameStroke}" stroke-width="1" />` +
        `</g>` +
        `<rect x="${round(gx)}" y="${round(gy)}" width="${round(box.width)}" height="${round(box.height)}" rx="${spec.frameRx}" fill="none" stroke="${spec.frameStroke}" stroke-width="1.2" ${box.depth > 0 ? 'stroke-dasharray="4 3"' : ""} />` +
        grpIconSvg +
        `<text x="${round(labelX)}" y="${round(gy + 19)}" font-size="12" font-weight="700" fill="${spec.textColor}">${escapeXml(group.label)}</text>` +
        `</g>`,
    );
  }

  // Emit delivery-specific arrow markers only when non-sync deliveries are used.
  const usedDeliveries = new Set<Exclude<ConnectionTransport, "sync">>();
  for (const item of edgeItems) {
    if (item.delivery && item.delivery !== "sync") {
      usedDeliveries.add(item.delivery);
    }
  }
  for (const delivery of usedDeliveries) {
    const ds = DELIVERY_STYLES[delivery];
    if (spec.arrow === "filled") {
      defsOut.push(
        `<marker id="arr-${ds.markerSuffix}-${uid}" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
          `<path d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.5 5 Z" fill="${ds.stroke}" />` +
          `</marker>`,
      );
    } else {
      defsOut.push(
        `<marker id="arr-${ds.markerSuffix}-${uid}" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="7" markerHeight="7" orient="auto">` +
          `<path d="M 1.5 1.5 L 8 5 L 1.5 8.5" fill="none" stroke="${ds.stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />` +
          `</marker>`,
      );
    }
  }

  // 2. Connectors
  const edgeSvgs: string[] = [];
  for (const item of edgeItems) {
    const shifted = item.points.map((p) => ({
      x: p.x + shiftX,
      y: p.y + shiftY,
    }));
    const d = buildConnectorPath(shifted, spec.connector);
    const est = resolveEdgeStyle(spec, item.tone, item.dashed);
    const deliveryStyle =
      item.delivery && item.delivery !== "sync"
        ? DELIVERY_STYLES[item.delivery]
        : undefined;
    const stroke = deliveryStyle ? deliveryStyle.stroke : est.stroke;
    const dashAttr = deliveryStyle ? deliveryStyle.dashAttr : est.dashAttr;
    const markerSuffix = deliveryStyle
      ? deliveryStyle.markerSuffix
      : est.markerIdSuffix;
    const sw = item.thick ? spec.lineWidth + 0.9 : spec.lineWidth;
    const markerAttr = item.noArrow
      ? ""
      : ` marker-end="url(#arr-${markerSuffix}-${uid})"`;
    const edgeAttrs = formatDataAttrs({
      "data-diagram-edge": String(item.index),
      "data-from": item.from,
      "data-to": item.to,
      "data-diagram-label": item.label,
      ...(item.delivery ? { "data-delivery": item.delivery } : {}),
      ...options.edgeDataAttrs?.get(item.index),
    });
    edgeSvgs.push(
      `<g${edgeAttrs}><path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dashAttr}${markerAttr} /></g>`,
    );
  }

  // Optional initial dot for state diagrams / horizontal flows
  const initialDotSvgs: string[] = [];

  // 3. Nodes
  const nodeSvgs: string[] = [];
  parsed.nodes.forEach((node, index) => {
    const pos = graph.node(node.id);
    const measured = measuredMap.get(node.id);
    if (!pos || !measured) return;
    const cx = pos.x + shiftX;
    const cy = pos.y + shiftY;
    const explicitRole = options.nodeRoles?.get(node.id);
    const isStart =
      explicitRole === "start" ||
      (!explicitRole && (inCount.get(node.id) ?? 0) === 0);
    const isTerminal =
      explicitRole === "terminal" ||
      (!explicitRole && (outCount.get(node.id) ?? 0) === 0 && !isStart);

    const tones = incomingTones.get(node.id) ?? [];
    let inferredTone: EdgeTone =
      explicitRole === "ok"
        ? "ok"
        : explicitRole === "warn"
          ? "warn"
          : "neutral";
    if (inferredTone === "neutral" && tones.length > 0) {
      const nonNeutral = tones.filter((t) => t !== "neutral");
      if (
        nonNeutral.length > 0 &&
        nonNeutral.every((t) => t === nonNeutral[0])
      ) {
        inferredTone = nonNeutral[0]!;
      }
    }
    if (inferredTone === "neutral" && isTerminal) {
      inferredTone = inferEdgeTone(node.label);
    }

    if (options.initialDot && isStart && isHorizontal) {
      const dotX = cx - measured.width / 2 - 26;
      initialDotSvgs.push(
        `<circle cx="${round(dotX)}" cy="${round(cy)}" r="5" fill="${spec.lineStroke}" />` +
          `<line x1="${round(dotX + 5)}" y1="${round(cy)}" x2="${round(cx - measured.width / 2 - 4)}" y2="${round(cy)}" stroke="${spec.lineStroke}" stroke-width="${spec.lineWidth}" marker-end="url(#arr-main-${uid})" />`,
      );
    }

    const nodeAttrs = formatDataAttrs({
      "data-diagram-node": node.id,
      "data-diagram-label": node.label,
      "data-diagram-group": node.groupId,
      ...options.nodeDataAttrs?.get(node.id),
    });
    nodeSvgs.push(
      `<g${nodeAttrs}>${renderFlowNodeSvg({
        measured,
        cx,
        cy,
        spec,
        uid,
        index,
        isStart,
        isTerminal,
        inferredTone,
        tagOverride: options.nodeTagPrefix?.get(node.id),
        defsOut,
      })}</g>`,
    );
  });

  // 4. Edge label pills (ALWAYS drawn last so lines never cut across text)
  const pillSvgs: string[] = [];
  for (const item of edgeItems) {
    if (!item.label || !item.labelPos) continue;
    const pillAttrs = formatDataAttrs({
      "data-diagram-edge-label": String(item.index),
      "data-from": item.from,
      "data-to": item.to,
      ...(item.delivery ? { "data-delivery": item.delivery } : {}),
      ...options.edgeDataAttrs?.get(item.index),
    });
    pillSvgs.push(
      `<g${pillAttrs}>${
        renderPillLabel({
          cx: item.labelPos.cx + shiftX,
          cy: item.labelPos.cy + shiftY,
          label: item.label,
          spec,
          tone: item.tone,
          dashed:
            item.dashed ||
            (item.delivery !== undefined && item.delivery !== "sync"),
        }).svg
      }</g>`,
    );
  }

  return wrapSvgDocument(
    totalWidth,
    totalHeight,
    renderSharedDefs(uid, spec, defsOut) +
      groupSvgs.join("") +
      initialDotSvgs.join("") +
      edgeSvgs.join("") +
      nodeSvgs.join("") +
      pillSvgs.join(""),
  );
}
