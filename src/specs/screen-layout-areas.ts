/**
 * Layer 3 `software` pack (`screen_layout` block) CSS Grid area parser and
 * visual-order region sorter. Kept Valibot-free so field numbering and
 * renderer consumers avoid pulling in Valibot schemas.
 */
export const maxScreenLayoutCols = 12;
export const maxScreenLayoutRows = 24;

export type ScreenLayoutAreaRect = {
  rowStart: number;
  rowEnd: number;
  colStart: number;
  colEnd: number;
};

export type ParsedScreenLayoutAreas = {
  rows: string[][];
  colCount: number;
  regionIds: Set<string>;
  rects: Map<string, ScreenLayoutAreaRect>;
};

const areaTokenPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
const cssReservedAreaTokens = new Set([
  "auto",
  "default",
  "inherit",
  "initial",
  "none",
  "revert",
  "revert-layer",
  "span",
  "unset",
]);

/**
 * Parses CSS Grid-style `areas` rows and verifies equal column widths (1..12),
 * absence of CSS reserved grid/global keywords, and contiguous rectangular
 * coverage for every non-`.` region token.
 */
export function parseScreenLayoutAreas(
  areas: readonly string[],
): ParsedScreenLayoutAreas | null {
  if (areas.length === 0 || areas.length > maxScreenLayoutRows) return null;
  const rows: string[][] = [];
  let colCount = -1;
  const bounds = new Map<
    string,
    { minRow: number; maxRow: number; minCol: number; maxCol: number; count: number }
  >();

  for (let r = 0; r < areas.length; r++) {
    const trimmed = areas[r]!.trim();
    if (!trimmed) return null;
    const tokens = trimmed.split(/\s+/);
    if (tokens.length === 0 || tokens.length > maxScreenLayoutCols) return null;
    if (colCount === -1) colCount = tokens.length;
    else if (tokens.length !== colCount) return null;

    for (let c = 0; c < tokens.length; c++) {
      const token = tokens[c]!;
      if (token === ".") continue;
      if (
        !areaTokenPattern.test(token) ||
        cssReservedAreaTokens.has(token.toLowerCase())
      ) {
        return null;
      }
      const box = bounds.get(token);
      if (!box) {
        bounds.set(token, {
          minRow: r,
          maxRow: r,
          minCol: c,
          maxCol: c,
          count: 1,
        });
      } else {
        if (r < box.minRow) box.minRow = r;
        if (r > box.maxRow) box.maxRow = r;
        if (c < box.minCol) box.minCol = c;
        if (c > box.maxCol) box.maxCol = c;
        box.count++;
      }
    }
    rows.push(tokens);
  }

  if (bounds.size === 0) return null;

  const rects = new Map<string, ScreenLayoutAreaRect>();
  for (const [token, box] of bounds) {
    const expectedCount =
      (box.maxRow - box.minRow + 1) * (box.maxCol - box.minCol + 1);
    // Every occurrence of `token` lies inside its bounding box and each cell holds one token.
    if (box.count !== expectedCount) return null;
    rects.set(token, {
      rowStart: box.minRow + 1,
      rowEnd: box.maxRow + 2,
      colStart: box.minCol + 1,
      colEnd: box.maxCol + 2,
    });
  }

  return {
    rows,
    colCount,
    regionIds: new Set(bounds.keys()),
    rects,
  };
}

/**
 * Orders `screen_layout` regions by their visual first-appearance position
 * `(rowStart, colStart)` in `areas`, falling back to declaration order.
 */
export function orderScreenLayoutRegions<T extends { readonly id: string }>(
  areas: readonly string[],
  regions: readonly T[],
): T[] {
  const parsed = parseScreenLayoutAreas(areas);
  if (!parsed) return [...regions];
  return regions
    .map((region, index) => ({
      region,
      index,
      rect: parsed.rects.get(region.id),
    }))
    .sort((a, b) => {
      if (a.rect && b.rect) {
        return (
          a.rect.rowStart - b.rect.rowStart ||
          a.rect.colStart - b.rect.colStart ||
          a.index - b.index
        );
      }
      if (a.rect) return -1;
      if (b.rect) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.region);
}
