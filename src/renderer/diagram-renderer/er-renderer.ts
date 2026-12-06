import { Graph, layout, type Point } from "@dagrejs/dagre";
import {
  type LabelPlacementTarget,
  type RectObstacle,
  resolveNonOverlappingLabels,
} from "./label-placement";
import {
  buildConnectorPath,
  escapeXml,
  formatDataAttrs,
  measureTextWidth,
  pointAtMidpoint,
  renderClippedCard,
  renderPillLabel,
  renderSharedDefs,
  round,
  sanitizeId,
  wrapSvgDocument,
} from "./svg-primitives";
import {
  COLOR_TOKENS,
  type ModernDiagramStyle,
  SEMANTIC_COLORS,
  STYLE_SPECS,
} from "./tokens";

export type ErCardinality = "1" | "0..1" | "0..*" | "1..*";

export type ErField = {
  name: string;
  type?: string;
  keys?: string[];
};

export type ErEntity = {
  id: string;
  label: string;
  fields: ErField[];
  badge?: string;
  portal?: boolean;
  dataAttrs?: Readonly<Record<string, string>>;
};

export type ErRelation = {
  from: string;
  to: string;
  fromCard: ErCardinality;
  toCard: ErCardinality;
  label: string;
  dashed?: boolean;
  onDelete?: string;
  onUpdate?: string;
};

export type ErModel = {
  entities: ErEntity[];
  relations: ErRelation[];
};

function parseErCardinality(token: string): ErCardinality | null {
  switch (token) {
    case "||":
      return "1";
    case "|o":
    case "o|":
      return "0..1";
    case "}o":
    case "o{":
      return "0..*";
    case "}|":
    case "|{":
      return "1..*";
    default:
      return null;
  }
}

export function parseErDiagram(source: string): ErModel | null {
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("%%"));
  if (!lines[0] || !/^erDiagram\b/.test(lines[0])) return null;

  const entityMap = new Map<string, ErEntity>();
  const ensureEntity = (id: string, label?: string): ErEntity => {
    const existing = entityMap.get(id);
    if (existing) {
      if (label) existing.label = label;
      return existing;
    }
    const created: ErEntity = { id, label: label ?? id, fields: [] };
    entityMap.set(id, created);
    return created;
  };

  const relations: ErRelation[] = [];
  let activeEntity: ErEntity | null = null;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (activeEntity) {
      if (line === "}") {
        activeEntity = null;
        continue;
      }
      const fieldMatch = line.match(
        /^([^\s]+)\s+([^\s]+)(?:\s+([A-Z,\s]+))?(?:\s+"[^"]*")?$/,
      );
      if (!fieldMatch) return null;
      const keys = fieldMatch[3]
        ? fieldMatch[3]
            .split(/[,\s]+/)
            .map((k) => k.trim())
            .filter(Boolean)
        : undefined;
      activeEntity.fields.push({
        type: fieldMatch[1]!,
        name: fieldMatch[2]!,
        keys,
      });
      continue;
    }

    const blockStart = line.match(/^([A-Za-z0-9_-]+)(?:\["([^"]+)"\])?\s*\{$/);
    if (blockStart) {
      activeEntity = ensureEntity(blockStart[1]!, blockStart[2]);
      continue;
    }

    const aliasOnly = line.match(/^([A-Za-z0-9_-]+)\["([^"]+)"\]$/);
    if (aliasOnly) {
      ensureEntity(aliasOnly[1]!, aliasOnly[2]);
      continue;
    }

    const relMatch = line.match(
      /^([A-Za-z0-9_-]+)\s+(\|\||\|o|\}o|\}\|)(--|\.\.)(\|\||o\||o\{|\|\{)\s+([A-Za-z0-9_-]+)\s*:\s*(.+)$/,
    );
    if (!relMatch) return null;
    const fromCard = parseErCardinality(relMatch[2]!);
    const toCard = parseErCardinality(relMatch[4]!);
    if (!fromCard || !toCard) return null;
    const rawLabel = relMatch[6]!.trim();
    const label =
      rawLabel.startsWith('"') && rawLabel.endsWith('"')
        ? rawLabel.slice(1, -1)
        : rawLabel;
    ensureEntity(relMatch[1]!);
    ensureEntity(relMatch[5]!);
    relations.push({
      from: relMatch[1]!,
      to: relMatch[5]!,
      fromCard,
      toCard,
      label,
      dashed: relMatch[3] === "..",
    });
  }

  if (activeEntity || entityMap.size === 0) return null;
  return { entities: [...entityMap.values()], relations };
}

function renderCardinalityBadge(
  point: Point,
  toward: Point,
  card: ErCardinality,
  stroke: string,
): string {
  const dx = toward.x - point.x;
  const dy = toward.y - point.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  // Perpendicular vector
  const px = -uy;
  const py = ux;
  const parts: string[] = [];

  // Draw crow's foot or mandatory tick near the entity edge
  if (card === "0..*" || card === "1..*") {
    const tipX = point.x + ux * 12;
    const tipY = point.y + uy * 12;
    parts.push(
      `<line x1="${round(tipX)}" y1="${round(tipY)}" x2="${round(point.x + px * 7)}" y2="${round(point.y + py * 7)}" stroke="${stroke}" stroke-width="1.4" />`,
      `<line x1="${round(tipX)}" y1="${round(tipY)}" x2="${round(point.x - px * 7)}" y2="${round(point.y - py * 7)}" stroke="${stroke}" stroke-width="1.4" />`,
    );
  }
  if (card === "1" || card === "1..*") {
    const ox = point.x + ux * (card === "1" ? 8 : 13);
    const oy = point.y + uy * (card === "1" ? 8 : 13);
    parts.push(
      `<line x1="${round(ox + px * 6)}" y1="${round(oy + py * 6)}" x2="${round(ox - px * 6)}" y2="${round(oy - py * 6)}" stroke="${stroke}" stroke-width="1.5" />`,
    );
  }
  if (card === "0..1" || card === "0..*") {
    const ox = point.x + ux * (card === "0..1" ? 13 : 17);
    const oy = point.y + uy * (card === "0..1" ? 13 : 17);
    parts.push(
      `<circle cx="${round(ox)}" cy="${round(oy)}" r="3.6" fill="${COLOR_TOKENS.cardBg}" stroke="${stroke}" stroke-width="1.4" />`,
    );
  }
  if (card === "1") {
    const ox2 = point.x + ux * 13;
    const oy2 = point.y + uy * 13;
    parts.push(
      `<line x1="${round(ox2 + px * 6)}" y1="${round(oy2 + py * 6)}" x2="${round(ox2 - px * 6)}" y2="${round(oy2 - py * 6)}" stroke="${stroke}" stroke-width="1.5" />`,
    );
  }
  return parts.join("");
}

export function renderErSvg(model: ErModel, style: ModernDiagramStyle): string {
  const spec = STYLE_SPECS[style];
  const uid = `er_${style}_${model.entities.length}_${model.relations.length}`;
  const defsOut: string[] = [];

  const HEADER_H = 38;
  const ROW_H = 26;
  const measured = new Map<string, { width: number; height: number }>();

  const graph = new Graph({ multigraph: true });
  graph.setGraph({
    rankdir: "LR",
    marginx: 32,
    marginy: 28,
    nodesep: 44,
    ranksep: 108,
    edgesep: 28,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const entity of model.entities) {
    const badgeW = entity.badge
      ? Math.min(148, measureTextWidth(entity.badge, 10) + 20)
      : 0;
    const titleW = measureTextWidth(entity.label, 14) + 34 + badgeW;
    let fieldMaxW = 0;
    for (const field of entity.fields) {
      const nameW = measureTextWidth(field.name, 12);
      const typeW = field.type ? measureTextWidth(field.type, 11) + 20 : 0;
      const keyW = field.keys?.length ? field.keys.length * 32 + 8 : 0;
      fieldMaxW = Math.max(fieldMaxW, nameW + typeW + keyW + 44);
    }
    const width = Math.max(156, Math.min(420, Math.max(titleW, fieldMaxW)));
    const height =
      entity.fields.length > 0
        ? HEADER_H + entity.fields.length * ROW_H + 8
        : 52;
    measured.set(entity.id, { width, height });
    graph.setNode(entity.id, { width, height });
  }

  model.relations.forEach((rel, index) => {
    if (!measured.has(rel.from) || !measured.has(rel.to)) return;
    const lw = measureTextWidth(rel.label, 12) + 36;
    graph.setEdge(
      rel.from,
      rel.to,
      { width: lw, height: 28, labelpos: "c", minlen: 2 },
      String(index),
    );
  });

  layout(graph);

  const filterId = spec.useShadow ? `sh-${uid}` : undefined;

  // Compute complete bounding box across entities, edge points, and relation pills
  // so negative coordinates from self-relations or long labels are never clipped.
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

  const entityObstacles: RectObstacle[] = [];
  for (const entity of model.entities) {
    const pos = graph.node(entity.id);
    const dim = measured.get(entity.id);
    if (!pos || !dim) continue;
    const left = pos.x - dim.width / 2;
    const right = pos.x + dim.width / 2;
    const top = pos.y - dim.height / 2;
    const bottom = pos.y + dim.height / 2;
    expand(left, top, right, bottom);
    entityObstacles.push({ left, right, top, bottom });
  }

  const relationItems: {
    rel: ErRelation;
    pts: Point[];
    labelTarget?: LabelPlacementTarget;
  }[] = [];
  const labelTargets: LabelPlacementTarget[] = [];

  model.relations.forEach((rel, index) => {
    const layoutEdge = graph.edge(rel.from, rel.to, String(index));
    if (!layoutEdge?.points?.length) return;
    const pts: Point[] = layoutEdge.points;
    for (const p of pts) {
      expand(p.x - 16, p.y - 16, p.x + 16, p.y + 16);
    }
    let labelTarget: LabelPlacementTarget | undefined;
    if (rel.label) {
      const labelMid =
        typeof layoutEdge.x === "number" && typeof layoutEdge.y === "number"
          ? { x: layoutEdge.x, y: layoutEdge.y }
          : pointAtMidpoint(pts);
      const pillMetrics = renderPillLabel({
        cx: labelMid.x,
        cy: labelMid.y,
        label: rel.label,
        spec,
        dashed: rel.dashed,
      });
      labelTarget = {
        cx: labelMid.x,
        cy: labelMid.y,
        width: pillMetrics.width,
        height: pillMetrics.height,
        points: pts,
      };
      labelTargets.push(labelTarget);
    }
    relationItems.push({ rel, pts, labelTarget });
  });

  resolveNonOverlappingLabels(labelTargets, entityObstacles, {
    padObstacle: 8,
    padLabel: 8,
  });

  for (const target of labelTargets) {
    expand(
      target.cx - target.width / 2 - 4,
      target.cy - target.height / 2 - 4,
      target.cx + target.width / 2 + 4,
      target.cy + target.height / 2 + 4,
    );
  }

  const margin = 20;
  const shiftX = Number.isFinite(minX) ? margin - minX : 0;
  const shiftY = Number.isFinite(minY) ? margin - minY : 0;
  const totalWidth = Number.isFinite(maxX)
    ? Math.max(280, Math.ceil(maxX - minX + margin * 2))
    : 320;
  const totalHeight = Number.isFinite(maxY)
    ? Math.max(120, Math.ceil(maxY - minY + margin * 2))
    : 140;

  const edgeSvgs: string[] = [];
  const pillSvgs: string[] = [];

  relationItems.forEach((item, relIndex) => {
    const { rel, pts, labelTarget } = item;
    const shiftedPts = pts.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
    const d = buildConnectorPath(shiftedPts, spec.connector);
    const dashAttr = rel.dashed ? ' stroke-dasharray="5 3"' : "";
    const relData = formatDataAttrs({
      "data-diagram-edge": String(relIndex),
      "data-from": rel.from,
      "data-to": rel.to,
      "data-from-card": rel.fromCard,
      "data-to-card": rel.toCard,
      "data-diagram-label": rel.label || undefined,
      "data-on-delete": rel.onDelete,
      "data-on-update": rel.onUpdate,
    });
    const badges =
      shiftedPts.length >= 2
        ? renderCardinalityBadge(
            shiftedPts[0]!,
            shiftedPts[1]!,
            rel.fromCard,
            spec.lineStroke,
          ) +
          renderCardinalityBadge(
            shiftedPts[shiftedPts.length - 1]!,
            shiftedPts[shiftedPts.length - 2]!,
            rel.toCard,
            spec.lineStroke,
          )
        : "";
    edgeSvgs.push(
      `<g${relData}><path d="${d}" fill="none" stroke="${spec.lineStroke}" stroke-width="${spec.lineWidth}"${dashAttr} />${badges}</g>`,
    );
    if (rel.label && labelTarget) {
      const pillData = formatDataAttrs({
        "data-diagram-edge-label": String(relIndex),
        "data-from": rel.from,
        "data-to": rel.to,
        "data-on-delete": rel.onDelete,
      });
      pillSvgs.push(
        `<g${pillData}>${
          renderPillLabel({
            cx: labelTarget.cx + shiftX,
            cy: labelTarget.cy + shiftY,
            label: rel.label,
            spec,
            dashed: rel.dashed,
          }).svg
        }</g>`,
      );
    }
  });

  const entitySvgs = model.entities.map((entity, idx) => {
    const pos = graph.node(entity.id);
    const dim = measured.get(entity.id);
    if (!pos || !dim) return "";
    const cx = pos.x + shiftX;
    const cy = pos.y + shiftY;
    const x = cx - dim.width / 2;
    const y = cy - dim.height / 2;
    const clipId = `erc-${uid}-${idx}-${sanitizeId(entity.id)}`;
    const entityAttrs = formatDataAttrs({
      "data-diagram-node": entity.id,
      "data-diagram-kind": entity.portal ? "entity-portal" : "entity",
      "data-diagram-label": entity.label,
      ...(entity.portal ? { "data-er-portal": "true" } : {}),
      ...entity.dataAttrs,
    });

    if (entity.fields.length === 0) {
      return `<g${entityAttrs}>${renderClippedCard({
        x,
        y,
        width: dim.width,
        height: dim.height,
        rx: spec.cardRx,
        clipId,
        fill: entity.portal ? COLOR_TOKENS.surfaceSubtle : COLOR_TOKENS.cardBg,
        stroke: spec.cardStroke,
        topAccentColor: spec.useBlueprintHeader
          ? undefined
          : COLOR_TOKENS.accent,
        blueprintTag: spec.useBlueprintHeader ? "ENTITY" : undefined,
        filterId,
        innerSvg: `<text x="${round(cx)}" y="${round(cy + (spec.useBlueprintHeader ? 10 : 5))}" text-anchor="middle" font-size="14" font-weight="700" fill="${spec.textColor}">${escapeXml(entity.label)}</text>`,
        defsOut,
      })}</g>`;
    }

    defsOut.push(
      `<clipPath id="${clipId}"><rect x="${round(x)}" y="${round(y)}" width="${round(dim.width)}" height="${round(dim.height)}" rx="${spec.cardRx}" /></clipPath>`,
    );
    const headerFill = entity.portal
      ? COLOR_TOKENS.surfaceSubtle
      : style === "warm_note"
        ? SEMANTIC_COLORS.warmSand
        : style === "soft"
          ? COLOR_TOKENS.surfaceSelected
          : COLOR_TOKENS.surfaceTinted;
    let headerBadgeSvg = "";
    if (entity.badge) {
      const bw = Math.min(130, measureTextWidth(entity.badge, 10) + 12);
      const bx = x + dim.width - bw - 8;
      const by = y + 10;
      headerBadgeSvg =
        `<rect x="${round(bx)}" y="${round(by)}" width="${round(bw)}" height="18" rx="9" fill="${COLOR_TOKENS.cardBg}" stroke="${COLOR_TOKENS.border}" stroke-width="1" />` +
        `<text x="${round(bx + bw / 2)}" y="${round(by + 12.5)}" text-anchor="middle" font-size="10" font-weight="600" fill="${COLOR_TOKENS.accent}">${escapeXml(entity.badge)}</text>`;
    }
    const rows = entity.fields
      .map((field, rowIdx) => {
        const ry = y + HEADER_H + rowIdx * ROW_H;
        const stripe =
          rowIdx % 2 === 1
            ? `<rect x="${round(x)}" y="${round(ry)}" width="${round(dim.width)}" height="${ROW_H}" fill="${COLOR_TOKENS.surfaceSubtle}" />`
            : "";
        let keyRight = x + 12;
        const keyBadges = (field.keys ?? [])
          .map((key) => {
            const kw = Math.max(24, measureTextWidth(key, 10) + 10);
            const badgeBg =
              key === "PK"
                ? COLOR_TOKENS.surfaceSelected
                : COLOR_TOKENS.surfaceTinted;
            const badge =
              `<rect x="${round(keyRight)}" y="${round(ry + 5)}" width="${round(kw)}" height="16" rx="4" fill="${badgeBg}" />` +
              `<text x="${round(keyRight + kw / 2)}" y="${round(ry + 17)}" text-anchor="middle" font-size="10" font-family="ui-monospace, monospace" font-weight="700" fill="${COLOR_TOKENS.accent}">${escapeXml(key)}</text>`;
            keyRight += kw + 6;
            return badge;
          })
          .join("");
        const typeSvg = field.type
          ? `<text x="${round(x + dim.width - 12)}" y="${round(ry + 17)}" text-anchor="end" font-size="11" font-family="ui-monospace, monospace" fill="${spec.mutedTextColor}">${escapeXml(field.type)}</text>`
          : "";
        const fieldAttrs = formatDataAttrs({
          "data-diagram-field": `${entity.id}.${field.name}`,
          "data-field-name": field.name,
        });
        return `<g${fieldAttrs}>${stripe}${keyBadges}<text x="${round(keyRight)}" y="${round(ry + 17)}" font-size="12" font-weight="600" fill="${spec.textColor}">${escapeXml(field.name)}</text>${typeSvg}</g>`;
      })
      .join("");

    const filterAttr = filterId ? ` filter="url(#${filterId})"` : "";
    const portalDash = entity.portal ? ' stroke-dasharray="5 3"' : "";
    return (
      `<g${entityAttrs}${filterAttr}>` +
      `<g clip-path="url(#${clipId})">` +
      `<rect x="${round(x)}" y="${round(y)}" width="${round(dim.width)}" height="${round(dim.height)}" fill="${entity.portal ? COLOR_TOKENS.surfaceSubtle : COLOR_TOKENS.cardBg}" />` +
      `<rect x="${round(x)}" y="${round(y)}" width="${round(dim.width)}" height="${HEADER_H}" fill="${headerFill}" />` +
      `<line x1="${round(x)}" y1="${round(y + HEADER_H)}" x2="${round(x + dim.width)}" y2="${round(y + HEADER_H)}" stroke="${spec.frameStroke}" stroke-width="1" />` +
      rows +
      `</g>` +
      `<rect x="${round(x)}" y="${round(y)}" width="${round(dim.width)}" height="${round(dim.height)}" rx="${spec.cardRx}" fill="none" stroke="${spec.cardStroke}" stroke-width="1.3"${portalDash} />` +
      `<text x="${round(x + 12)}" y="${round(y + 24)}" font-size="13" font-weight="700" fill="${spec.textColor}">${escapeXml(entity.label)}</text>` +
      headerBadgeSvg +
      `</g>`
    );
  });

  return wrapSvgDocument(
    totalWidth,
    totalHeight,
    renderSharedDefs(uid, spec, defsOut) +
      edgeSvgs.join("") +
      entitySvgs.join("") +
      pillSvgs.join(""),
  );
}
