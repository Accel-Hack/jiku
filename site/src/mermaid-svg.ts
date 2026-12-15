/**
 * Zero-dependency pure-TypeScript Mermaid SVG renderer for documentation diagrams.
 * Supports the Mermaid subset allowed by AGENTS.md:
 * `flowchart TD/TB/LR/RL/BT`, `sequenceDiagram`, `erDiagram`, `gantt`.
 */

const PALETTE = {
  bg: "#f8fafc",
  card: "#ffffff",
  cardAlt: "#eff6ff",
  border: "#93c5fd",
  accent: "#2563eb",
  accentDark: "#1d4ed8",
  text: "#0f172a",
  muted: "#475569",
  edge: "#64748b",
  subgraphBg: "#f1f5f9",
  subgraphBorder: "#cbd5e1",
};

function escXml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function splitLabelLines(raw: string): string[] {
  return raw
    .replace(/^["']|["']$/g, "")
    .split(/<br\s*\/?>|\\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function estWidth(text: string, charPx = 7.5): number {
  let w = 0;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 0x7f ? charPx * 1.75 : charPx;
  }
  return w;
}

type FlowNode = {
  id: string;
  label: string;
  shape: "rect" | "round" | "stadium" | "diamond" | "db";
  subgraph?: string;
};

type FlowEdge = {
  from: string;
  to: string;
  label?: string;
  style: "solid" | "dashed" | "thick";
};

function parseNodeToken(token: string): { id: string; label?: string; shape?: FlowNode["shape"] } {
  const t = token.trim();
  const patterns: Array<[RegExp, FlowNode["shape"]]> = [
    [/^([A-Za-z0-9_-]+)\s*\(\[([\s\S]+)\]\)$/, "stadium"],
    [/^([A-Za-z0-9_-]+)\s*\[\(([\s\S]+)\)\]$/, "db"],
    [/^([A-Za-z0-9_-]+)\s*\[([\s\S]+)\]$/, "rect"],
    [/^([A-Za-z0-9_-]+)\s*\(([\s\S]+)\)$/, "round"],
    [/^([A-Za-z0-9_-]+)\s*\{([\s\S]+)\}$/, "diamond"],
  ];
  for (const [re, shape] of patterns) {
    const m = re.exec(t);
    if (m) return { id: m[1]!, label: m[2]!.trim().replace(/^"|"$/g, ""), shape };
  }
  const bare = /^([A-Za-z0-9_-]+)/.exec(t);
  return { id: bare ? bare[1]! : t };
}

function renderFlowchartSvg(source: string): string {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"));
  const header = lines[0] ?? "flowchart TD";
  const dirMatch = /(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)/i.exec(header);
  const dir = (dirMatch?.[1] ?? "TD").toUpperCase();
  const horizontal = dir === "LR" || dir === "RL";

  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const subgraphs: Array<{ id: string; label: string; members: string[] }> = [];
  let activeSubgraph: { id: string; label: string; members: string[] } | undefined;

  const ensureNode = (tok: string): string => {
    const parsed = parseNodeToken(tok);
    const existing = nodes.get(parsed.id);
    if (!existing) {
      nodes.set(parsed.id, {
        id: parsed.id,
        label: parsed.label ?? parsed.id,
        shape: parsed.shape ?? "rect",
        ...(activeSubgraph ? { subgraph: activeSubgraph.id } : {}),
      });
    } else {
      if (parsed.label) existing.label = parsed.label;
      if (parsed.shape) existing.shape = parsed.shape;
      if (activeSubgraph && !existing.subgraph) existing.subgraph = activeSubgraph.id;
    }
    if (activeSubgraph && !activeSubgraph.members.includes(parsed.id)) {
      activeSubgraph.members.push(parsed.id);
    }
    return parsed.id;
  };

  for (const line of lines.slice(1)) {
    if (/^subgraph\b/i.test(line)) {
      const m = /^subgraph\s+([A-Za-z0-9_-]+)(?:\s*\["?([^"\]]+)"?\])?/i.exec(line);
      const id = m?.[1] ?? `sg_${subgraphs.length}`;
      const label = m?.[2] ?? id;
      activeSubgraph = { id, label, members: [] };
      subgraphs.push(activeSubgraph);
      continue;
    }
    if (line === "end") {
      activeSubgraph = undefined;
      continue;
    }
    const edgeRe = /^(.+?)\s*(-->|-.->|==>|--\s+([^->]+?)\s+-->)\s*(?:\|([^|]+)\|\s*)?(.+)$/;
    const em = edgeRe.exec(line);
    if (em) {
      const fromId = ensureNode(em[1]!);
      const toId = ensureNode(em[5]!);
      const op = em[2]!;
      const label = (em[4] ?? em[3])?.trim();
      const style: FlowEdge["style"] = op.includes("-.->")
        ? "dashed"
        : op.includes("==>")
          ? "thick"
          : "solid";
      edges.push({ from: fromId, to: toId, ...(label ? { label } : {}), style });
      continue;
    }
    ensureNode(line);
  }

  const nodeList = [...nodes.values()];
  if (nodeList.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60" width="240" height="60"><rect width="240" height="60" rx="8" fill="${PALETTE.bg}" stroke="${PALETTE.border}"/><text x="120" y="34" text-anchor="middle" font-size="12" fill="${PALETTE.muted}">Empty flowchart</text></svg>`;
  }

  // Topological layer assignment (BFS from sources)
  const inDegree = new Map<string, number>();
  const outAdj = new Map<string, string[]>();
  for (const n of nodeList) {
    inDegree.set(n.id, 0);
    outAdj.set(n.id, []);
  }
  for (const e of edges) {
    outAdj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }
  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodeList) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0 && nodeList[0]) {
    rank.set(nodeList[0].id, 0);
    queue.push(nodeList[0].id);
  }
  const seen = new Set<string>(queue);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const r = rank.get(cur) ?? 0;
    for (const next of outAdj.get(cur) ?? []) {
      const nextRank = Math.max(rank.get(next) ?? 0, r + 1);
      rank.set(next, nextRank);
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  for (const n of nodeList) {
    if (!rank.has(n.id)) rank.set(n.id, 0);
  }

  // Group nodes by rank
  const byRank = new Map<number, FlowNode[]>();
  for (const n of nodeList) {
    const r = rank.get(n.id) ?? 0;
    const list = byRank.get(r) ?? [];
    list.push(n);
    byRank.set(r, list);
  }
  const sortedRanks = [...byRank.keys()].sort((a, b) => a - b);

  // Compute node sizes
  const sizes = new Map<string, { w: number; h: number; lines: string[] }>();
  for (const n of nodeList) {
    const lblLines = splitLabelLines(n.label);
    const maxLineW = Math.max(...lblLines.map((l) => estWidth(l, 7.2)), 60);
    const w = Math.min(260, Math.max(110, Math.ceil(maxLineW + 28)));
    const h = Math.max(42, lblLines.length * 16 + 20);
    sizes.set(n.id, { w, h, lines: lblLines });
  }

  // Position nodes
  const pos = new Map<string, { x: number; y: number; w: number; h: number }>();
  const pad = 28;
  const gapMain = horizontal ? 64 : 52;
  const gapCross = 24;

  let cursorMain = pad;
  let maxCross = 0;
  for (const r of sortedRanks) {
    const group = byRank.get(r) ?? [];
    const mainSpan = Math.max(
      ...group.map((n) => (horizontal ? sizes.get(n.id)!.w : sizes.get(n.id)!.h)),
    );
    let cursorCross = pad;
    for (const n of group) {
      const sz = sizes.get(n.id)!;
      if (horizontal) {
        pos.set(n.id, { x: cursorMain + (mainSpan - sz.w) / 2, y: cursorCross, w: sz.w, h: sz.h });
        cursorCross += sz.h + gapCross;
      } else {
        pos.set(n.id, { x: cursorCross, y: cursorMain + (mainSpan - sz.h) / 2, w: sz.w, h: sz.h });
        cursorCross += sz.w + gapCross;
      }
    }
    maxCross = Math.max(maxCross, cursorCross - gapCross + pad);
    cursorMain += mainSpan + gapMain;
  }

  const totalW = Math.max(320, Math.ceil(horizontal ? cursorMain - gapMain + pad : maxCross));
  const totalH = Math.max(140, Math.ceil(horizontal ? maxCross : cursorMain - gapMain + pad));

  const parts: string[] = [];

  // Render subgraphs behind nodes
  for (const sg of subgraphs) {
    const rects = sg.members.map((id) => pos.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    if (rects.length === 0) continue;
    const minX = Math.min(...rects.map((r) => r.x)) - 12;
    const minY = Math.min(...rects.map((r) => r.y)) - 26;
    const maxX = Math.max(...rects.map((r) => r.x + r.w)) + 12;
    const maxY = Math.max(...rects.map((r) => r.y + r.h)) + 12;
    parts.push(
      `<rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}" rx="10" fill="${PALETTE.subgraphBg}" stroke="${PALETTE.subgraphBorder}" stroke-dasharray="4 3"/>`,
      `<text x="${minX + 10}" y="${minY + 16}" font-size="11" font-weight="600" fill="${PALETTE.muted}">${escXml(sg.label)}</text>`,
    );
  }

  // Render edges
  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    const x1 = horizontal ? a.x + a.w : a.x + a.w / 2;
    const y1 = horizontal ? a.y + a.h / 2 : a.y + a.h;
    const x2 = horizontal ? b.x : b.x + b.w / 2;
    const y2 = horizontal ? b.y + b.h / 2 : b.y;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const d = horizontal
      ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
    const dash = e.style === "dashed" ? ' stroke-dasharray="5 4"' : "";
    const sw = e.style === "thick" ? "2.4" : "1.5";
    parts.push(
      `<path d="${d}" fill="none" stroke="${PALETTE.edge}" stroke-width="${sw}"${dash} marker-end="url(#jiku-mm-arrow)"/>`,
    );
    if (e.label) {
      const lw = Math.ceil(estWidth(e.label, 6.4) + 12);
      parts.push(
        `<rect x="${mx - lw / 2}" y="${my - 10}" width="${lw}" height="18" rx="4" fill="${PALETTE.card}" stroke="${PALETTE.subgraphBorder}"/>`,
        `<text x="${mx}" y="${my + 3}" text-anchor="middle" font-size="10.5" fill="${PALETTE.muted}">${escXml(e.label)}</text>`,
      );
    }
  }

  // Render nodes
  for (const n of nodeList) {
    const p = pos.get(n.id)!;
    const sz = sizes.get(n.id)!;
    const rx = n.shape === "stadium" ? p.h / 2 : n.shape === "round" ? 12 : 8;
    parts.push(
      `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${rx}" fill="${PALETTE.card}" stroke="${PALETTE.accent}" stroke-width="1.5"/>`,
    );
    const startY = p.y + p.h / 2 - ((sz.lines.length - 1) * 16) / 2 + 4;
    sz.lines.forEach((ln, idx) => {
      parts.push(
        `<text x="${p.x + p.w / 2}" y="${startY + idx * 16}" text-anchor="middle" font-size="12" font-weight="${idx === 0 ? "600" : "400"}" fill="${idx === 0 ? PALETTE.text : PALETTE.muted}">${escXml(ln)}</text>`,
      );
    });
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" style="max-width:100%;height:auto;font-family:system-ui,-apple-system,sans-serif">`,
    `<defs><marker id="jiku-mm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${PALETTE.edge}"/></marker></defs>`,
    `<rect width="${totalW}" height="${totalH}" rx="10" fill="${PALETTE.bg}"/>`,
    ...parts,
    "</svg>",
  ].join("");
}

function renderFallbackDiagramSvg(kind: string, source: string): string {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"))
    .slice(1, 14);
  const w = 520;
  const h = Math.max(96, 48 + lines.length * 22);
  const rows = lines
    .map(
      (line, idx) =>
        `<text x="20" y="${54 + idx * 22}" font-size="12" fill="${PALETTE.text}">${escXml(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" style="max-width:100%;height:auto;font-family:ui-monospace,SFMono-Regular,monospace"><rect width="${w}" height="${h}" rx="10" fill="${PALETTE.bg}" stroke="${PALETTE.border}"/><text x="20" y="28" font-size="12" font-weight="700" fill="${PALETTE.accentDark}">${escXml(kind)}</text>${rows}</svg>`;
}

/**
 * Renders a Mermaid diagram source block to a standalone inline SVG string.
 */
export function renderMermaidSourceToSvgTemplate(
  source: string,
  _theme?: string,
): string {
  const trimmed = source.trim();
  const firstLine = trimmed.split(/\r?\n/)[0]?.trim() ?? "";
  if (/^(?:flowchart|graph)\b/i.test(firstLine)) {
    return renderFlowchartSvg(trimmed);
  }
  if (/^sequenceDiagram\b/i.test(firstLine)) {
    return renderFallbackDiagramSvg("sequenceDiagram", trimmed);
  }
  if (/^erDiagram\b/i.test(firstLine)) {
    return renderFallbackDiagramSvg("erDiagram", trimmed);
  }
  if (/^gantt\b/i.test(firstLine)) {
    return renderFallbackDiagramSvg("gantt", trimmed);
  }
  return "";
}
