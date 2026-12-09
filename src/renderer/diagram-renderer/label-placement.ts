import type { Point } from "@dagrejs/dagre";

export type RectObstacle = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type LabelPlacementTarget = {
  cx: number;
  cy: number;
  width: number;
  height: number;
  points?: readonly Point[];
};

function rectsOverlap(
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  box: RectObstacle,
  pad: number,
): boolean {
  return (
    cx + halfW > box.left - pad &&
    cx - halfW < box.right + pad &&
    cy + halfH > box.top - pad &&
    cy - halfH < box.bottom + pad
  );
}

const LABEL_FRACS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.24, 0.76, 0.16, 0.84];
const LABEL_PERP_OFFSETS = [0, 22, -22, 44, -44, 68, -68];
const LABEL_RADII = [28, 52, 78, 108, 144, 184, 228];
const RING_DIRECTIONS: readonly { cos: number; sin: number }[] = Array.from(
  { length: 16 },
  (_, i) => {
    const rad = (i * Math.PI * 2) / 16;
    return { cos: Math.cos(rad), sin: Math.sin(rad) };
  },
);

type SegmentMeta = { a: Point; b: Point; len: number; nx: number; ny: number };

function buildSegments(points: readonly Point[] | undefined): {
  segs: SegmentMeta[];
  total: number;
} {
  const segs: SegmentMeta[] = [];
  let total = 0;
  if (!points || points.length < 2) return { segs, total };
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
  return { segs, total };
}

function findFirstValidCandidate(
  segs: readonly SegmentMeta[],
  total: number,
  origCx: number,
  origCy: number,
  accept: (x: number, y: number) => boolean,
): Point | null {
  if (accept(origCx, origCy)) return { x: origCx, y: origCy };
  if (segs.length > 0) {
    const lastSeg = segs[segs.length - 1]!;
    for (const off of LABEL_PERP_OFFSETS) {
      for (const frac of LABEL_FRACS) {
        let rem = total * frac;
        for (const seg of segs) {
          if (rem <= seg.len || seg === lastSeg) {
            const t =
              seg.len > 0 ? Math.max(0, Math.min(1, rem / seg.len)) : 0.5;
            const cx = seg.a.x + (seg.b.x - seg.a.x) * t + seg.nx * off;
            const cy = seg.a.y + (seg.b.y - seg.a.y) * t + seg.ny * off;
            if (accept(cx, cy)) return { x: cx, y: cy };
            break;
          }
          rem -= seg.len;
        }
      }
    }
  }
  for (const r of LABEL_RADII) {
    for (const dir of RING_DIRECTIONS) {
      const cx = origCx + dir.cos * r;
      const cy = origCy + dir.sin * r;
      if (accept(cx, cy)) return { x: cx, y: cy };
    }
  }
  return null;
}

/**
 * Resolves edge label / overview badge positions so no label overlaps node cards,
 * cluster headers, or sibling labels. Mutates each target's cx / cy in place.
 */
export function resolveNonOverlappingLabels(
  targets: readonly LabelPlacementTarget[],
  obstacles: readonly RectObstacle[],
  options: { padObstacle?: number; padLabel?: number } = {},
): void {
  const padObstacle = options.padObstacle ?? 8;
  const padLabel = options.padLabel ?? 8;
  const placed: RectObstacle[] = [];

  const collides = (
    cx: number,
    cy: number,
    halfW: number,
    halfH: number,
    obsPad: number,
    lblPad: number,
  ): boolean => {
    for (let i = 0; i < obstacles.length; i++) {
      if (rectsOverlap(cx, cy, halfW, halfH, obstacles[i]!, obsPad)) return true;
    }
    for (let i = 0; i < placed.length; i++) {
      if (rectsOverlap(cx, cy, halfW, halfH, placed[i]!, lblPad)) return true;
    }
    return false;
  };

  for (const target of targets) {
    const halfW = target.width / 2;
    const halfH = target.height / 2;
    let bestX = target.cx;
    let bestY = target.cy;

    if (collides(bestX, bestY, halfW, halfH, padObstacle, padLabel)) {
      const { segs, total } = buildSegments(target.points);
      const strict = findFirstValidCandidate(
        segs,
        total,
        bestX,
        bestY,
        (x, y) => !collides(x, y, halfW, halfH, padObstacle, padLabel),
      );
      if (strict) {
        bestX = strict.x;
        bestY = strict.y;
      } else {
        const relaxed = findFirstValidCandidate(
          segs,
          total,
          bestX,
          bestY,
          (x, y) => !collides(x, y, halfW, halfH, 2, 2),
        );
        if (relaxed) {
          bestX = relaxed.x;
          bestY = relaxed.y;
        }
      }
    }

    target.cx = bestX;
    target.cy = bestY;
    placed.push({
      left: bestX - halfW,
      right: bestX + halfW,
      top: bestY - halfH,
      bottom: bestY + halfH,
    });
  }
}
