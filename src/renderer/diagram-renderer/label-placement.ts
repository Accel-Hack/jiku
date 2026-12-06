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

function buildCandidates(
  points: readonly Point[] | undefined,
  origCx: number,
  origCy: number,
): Point[] {
  const candidates: Point[] = [{ x: origCx, y: origCy }];
  if (points && points.length >= 2) {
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
    const fracs = [0.5, 0.42, 0.58, 0.34, 0.66, 0.24, 0.76, 0.16, 0.84];
    const perpOffsets = [0, 22, -22, 44, -44, 68, -68];
    for (const off of perpOffsets) {
      for (const frac of fracs) {
        let rem = total * frac;
        for (const seg of segs) {
          if (rem <= seg.len || seg === segs[segs.length - 1]) {
            const t =
              seg.len > 0 ? Math.max(0, Math.min(1, rem / seg.len)) : 0.5;
            const px = seg.a.x + (seg.b.x - seg.a.x) * t;
            const py = seg.a.y + (seg.b.y - seg.a.y) * t;
            candidates.push({
              x: px + seg.nx * off,
              y: py + seg.ny * off,
            });
            break;
          }
          rem -= seg.len;
        }
      }
    }
  }

  for (const r of [28, 52, 78, 108, 144, 184, 228]) {
    for (let i = 0; i < 16; i++) {
      const rad = (i * Math.PI * 2) / 16;
      candidates.push({
        x: origCx + Math.cos(rad) * r,
        y: origCy + Math.sin(rad) * r,
      });
    }
  }
  return candidates;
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
    for (const obs of obstacles) {
      if (rectsOverlap(cx, cy, halfW, halfH, obs, obsPad)) return true;
    }
    for (const prev of placed) {
      if (rectsOverlap(cx, cy, halfW, halfH, prev, lblPad)) return true;
    }
    return false;
  };

  for (const target of targets) {
    const halfW = target.width / 2;
    const halfH = target.height / 2;
    let bestX = target.cx;
    let bestY = target.cy;

    if (collides(bestX, bestY, halfW, halfH, padObstacle, padLabel)) {
      const cands = buildCandidates(target.points, bestX, bestY);
      let found = false;
      for (const cand of cands) {
        if (!collides(cand.x, cand.y, halfW, halfH, padObstacle, padLabel)) {
          bestX = cand.x;
          bestY = cand.y;
          found = true;
          break;
        }
      }
      if (!found) {
        for (const cand of cands) {
          if (!collides(cand.x, cand.y, halfW, halfH, 2, 2)) {
            bestX = cand.x;
            bestY = cand.y;
            break;
          }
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
