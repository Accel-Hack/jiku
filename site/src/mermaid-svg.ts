/**
 * Zero-dependency pure-TypeScript Mermaid SVG renderer for documentation diagrams.
 * Supports the Mermaid subset allowed by AGENTS.md:
 * `flowchart TD/TB/LR/RL/BT`, `sequenceDiagram`, `erDiagram`, `gantt`.
 */

const PALETTE = {
  bg: "#f8faff",
  card: "#ffffff",
  cardHeader: "#eef3fb",
  border: "#93b4f5",
  accent: "#2449b9",
  accentDark: "#1b3896",
  text: "#0e172a",
  muted: "#566582",
  edge: "#64748b",
  subgraphBg: "#eef3fb",
  subgraphBorder: "#c3d0e4",
};

function escXml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function shortHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function charWidth(ch: string, charPx: number): number {
  const code = ch.charCodeAt(0);
  if (code > 0x7f) return charPx * 1.85;
  if ("ilI1.,:;|!'` ".includes(ch)) return charPx * 0.55;
  if ("MW@%&".includes(ch)) return charPx * 1.3;
  return charPx;
}

function estWidth(text: string, charPx = 7.8): number {
  let w = 0;
  for (const ch of text) {
    w += charWidth(ch, charPx);
  }
  return w;
}

/**
 * Wraps a single label line so it fits comfortably inside a node box without
 * overflowing its border or colliding with neighboring nodes.
 */
function wrapLine(line: string, maxPx: number, charPx: number): string[] {
  if (estWidth(line, charPx) <= maxPx) return [line];
  const out: string[] = [];
  let rest = line.trim();
  while (rest.length > 0 && estWidth(rest, charPx) > maxPx) {
    let acc = 0;
    let cut = 0;
    let lastSoftBreak = -1;
    for (let i = 0; i < rest.length; i += 1) {
      const ch = rest[i]!;
      acc += charWidth(ch, charPx);
      if (acc > maxPx) break;
      cut = i + 1;
      if (
        ch === " " ||
        ch === "/" ||
        ch === "・" ||
        ch === "、" ||
        ch === "," ||
        ch === "→" ||
        ch === "（" ||
        ch === "("
      ) {
        lastSoftBreak = ch === "(" || ch === "（" ? i : i + 1;
      }
    }
    const splitAt = lastSoftBreak >= 4 ? lastSoftBreak : Math.max(4, cut);
    const head = rest.slice(0, splitAt).trim();
    const tail = rest.slice(splitAt).trim();
    if (!head || !tail) break;
    out.push(head);
    rest = tail;
  }
  if (rest.length > 0) out.push(rest);
  return out;
}

function splitAndWrapLabelLines(raw: string, maxPx = 250): string[] {
  const explicitLines = raw
    .replace(/^["']|["']$/g, "")
    .split(/<br\s*\/?>|\\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const out: string[] = [];
  for (let i = 0; i < explicitLines.length; i += 1) {
    const line = explicitLines[i]!;
    const charPx = i === 0 ? 7.8 : 7.0;
    out.push(...wrapLine(line, maxPx, charPx));
  }
  return out.length > 0 ? out : [raw];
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
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60" width="240" height="60" style="max-width:100%;height:auto;display:block;margin:0 auto"><rect width="240" height="60" rx="8" fill="${PALETTE.bg}" stroke="${PALETTE.border}"/><text x="120" y="34" text-anchor="middle" font-size="12" fill="${PALETTE.muted}">Empty flowchart</text></svg>`;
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

  // Compute node sizes with automatic line wrapping — box is ALWAYS wider than text
  const sizes = new Map<string, { w: number; h: number; lines: string[]; titleCount: number }>();
  const maxWrapPx = horizontal ? 240 : 280;
  for (const n of nodeList) {
    const rawExplicit = n.label
      .replace(/^["']|["']$/g, "")
      .split(/<br\s*\/?>|\\n/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const titleLines = rawExplicit[0] ? wrapLine(rawExplicit[0], maxWrapPx, 7.8) : [n.id];
    const subLines = rawExplicit.slice(1).flatMap((l) => wrapLine(l, maxWrapPx, 7.0));
    const lblLines = [...titleLines, ...subLines];
    const maxLineW = Math.max(
      ...lblLines.map((l, idx) => estWidth(l, idx < titleLines.length ? 7.8 : 7.0)),
      72,
    );
    const w = Math.max(132, Math.ceil(maxLineW + 34));
    const h = Math.max(46, lblLines.length * 17 + 22);
    sizes.set(n.id, { w, h, lines: lblLines, titleCount: titleLines.length });
  }

  // Compute per-rank cross spans so each rank can be centered cleanly
  const gapMain = horizontal ? 72 : 56;
  const gapCross = 28;
  const rankCrossSpans = new Map<number, number>();
  let maxCrossSpan = 0;
  for (const r of sortedRanks) {
    const group = byRank.get(r) ?? [];
    const span =
      group.reduce((sum, n) => sum + (horizontal ? sizes.get(n.id)!.h : sizes.get(n.id)!.w), 0) +
      Math.max(0, group.length - 1) * gapCross;
    rankCrossSpans.set(r, span);
    maxCrossSpan = Math.max(maxCrossSpan, span);
  }

  // Position nodes (centered per rank)
  const pos = new Map<string, { x: number; y: number; w: number; h: number }>();
  let cursorMain = 0;
  for (const r of sortedRanks) {
    const group = byRank.get(r) ?? [];
    const mainSpan = Math.max(
      ...group.map((n) => (horizontal ? sizes.get(n.id)!.w : sizes.get(n.id)!.h)),
    );
    const crossSpan = rankCrossSpans.get(r) ?? 0;
    let cursorCross = (maxCrossSpan - crossSpan) / 2;
    for (const n of group) {
      const sz = sizes.get(n.id)!;
      if (horizontal) {
        pos.set(n.id, {
          x: cursorMain + (mainSpan - sz.w) / 2,
          y: cursorCross,
          w: sz.w,
          h: sz.h,
        });
        cursorCross += sz.h + gapCross;
      } else {
        pos.set(n.id, {
          x: cursorCross,
          y: cursorMain + (mainSpan - sz.h) / 2,
          w: sz.w,
          h: sz.h,
        });
        cursorCross += sz.w + gapCross;
      }
    }
    cursorMain += mainSpan + gapMain;
  }

  // Compute subgraph bounds and global bounds so nothing ever clips against viewBox
  const sgRects: Array<{ label: string; minX: number; minY: number; maxX: number; maxY: number }> = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const p of pos.values()) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.w);
    maxY = Math.max(maxY, p.y + p.h);
  }
  for (const sg of subgraphs) {
    const rects = sg.members.map((id) => pos.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    if (rects.length === 0) continue;
    const sx1 = Math.min(...rects.map((r) => r.x)) - 16;
    const sy1 = Math.min(...rects.map((r) => r.y)) - 30;
    const labelW = Math.ceil(estWidth(sg.label, 7.2) + 28);
    const sx2 = Math.max(Math.max(...rects.map((r) => r.x + r.w)) + 16, sx1 + labelW);
    const sy2 = Math.max(...rects.map((r) => r.y + r.h)) + 16;
    sgRects.push({ label: sg.label, minX: sx1, minY: sy1, maxX: sx2, maxY: sy2 });
    minX = Math.min(minX, sx1);
    minY = Math.min(minY, sy1);
    maxX = Math.max(maxX, sx2);
    maxY = Math.max(maxY, sy2);
  }

  const pad = 28;
  const shiftX = pad - minX;
  const shiftY = pad - minY;
  const totalW = Math.max(360, Math.ceil(maxX - minX + pad * 2));
  const totalH = Math.max(150, Math.ceil(maxY - minY + pad * 2));

  const uid = shortHash(source);
  const arrowId = `jiku-mm-arrow-${uid}`;
  const shadowId = `jiku-mm-shadow-${uid}`;
  const parts: string[] = [];

  // Render subgraphs behind nodes
  for (const sg of sgRects) {
    const x = Math.round(sg.minX + shiftX);
    const y = Math.round(sg.minY + shiftY);
    const w = Math.round(sg.maxX - sg.minX);
    const h = Math.round(sg.maxY - sg.minY);
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${PALETTE.subgraphBg}" stroke="${PALETTE.subgraphBorder}" stroke-width="1.2" stroke-dasharray="5 3"/>`,
      `<text x="${x + 12}" y="${y + 19}" font-size="11.5" font-weight="700" fill="${PALETTE.accentDark}">${escXml(sg.label)}</text>`,
    );
  }

  // Render edges
  for (const e of edges) {
    const a = pos.get(e.from);
    const b = pos.get(e.to);
    if (!a || !b) continue;
    const ax = a.x + shiftX;
    const ay = a.y + shiftY;
    const bx = b.x + shiftX;
    const by = b.y + shiftY;

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    if (horizontal) {
      const forward = bx >= ax;
      x1 = forward ? ax + a.w : ax;
      y1 = ay + a.h / 2;
      x2 = forward ? bx : bx + b.w;
      y2 = by + b.h / 2;
    } else {
      const forward = by >= ay;
      x1 = ax + a.w / 2;
      y1 = forward ? ay + a.h : ay;
      x2 = bx + b.w / 2;
      y2 = forward ? by : by + b.h;
    }

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const d = horizontal
      ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
    const dash = e.style === "dashed" ? ' stroke-dasharray="5 4"' : "";
    const sw = e.style === "thick" ? "2.4" : "1.6";
    const stroke = e.style === "thick" ? PALETTE.accent : PALETTE.edge;
    parts.push(
      `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}"${dash} marker-end="url(#${arrowId})"/>`,
    );
    if (e.label) {
      const lw = Math.ceil(estWidth(e.label, 6.8) + 14);
      parts.push(
        `<rect x="${Math.round(mx - lw / 2)}" y="${Math.round(my - 10)}" width="${lw}" height="20" rx="6" fill="${PALETTE.card}" stroke="${PALETTE.subgraphBorder}" stroke-width="1"/>`,
        `<text x="${Math.round(mx)}" y="${Math.round(my + 3.5)}" text-anchor="middle" font-size="10.5" font-weight="500" fill="${PALETTE.muted}">${escXml(e.label)}</text>`,
      );
    }
  }

  // Render nodes
  for (const n of nodeList) {
    const p = pos.get(n.id)!;
    const sz = sizes.get(n.id)!;
    const x = Math.round(p.x + shiftX);
    const y = Math.round(p.y + shiftY);
    const rx = n.shape === "stadium" ? Math.round(p.h / 2) : n.shape === "round" ? 12 : 9;
    parts.push(
      `<rect x="${x}" y="${y}" width="${p.w}" height="${p.h}" rx="${rx}" fill="${PALETTE.card}" stroke="${PALETTE.accent}" stroke-width="1.5" filter="url(#${shadowId})"/>`,
    );
    const lineH = 17;
    const startY = y + p.h / 2 - ((sz.lines.length - 1) * lineH) / 2 + 4.5;
    sz.lines.forEach((ln, idx) => {
      const isTitle = idx < sz.titleCount;
      parts.push(
        `<text x="${Math.round(x + p.w / 2)}" y="${Math.round(startY + idx * lineH)}" text-anchor="middle" font-size="${isTitle ? "12.5" : "11.5"}" font-weight="${isTitle ? "700" : "400"}" fill="${isTitle ? PALETTE.text : PALETTE.muted}">${escXml(ln)}</text>`,
      );
    });
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" style="max-width:100%;height:auto;display:block;margin:0 auto;font-family:'Noto Sans JP','Plus Jakarta Sans',system-ui,-apple-system,sans-serif">`,
    `<defs>`,
    `<marker id="${arrowId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${PALETTE.edge}"/></marker>`,
    `<filter id="${shadowId}" x="-6%" y="-10%" width="112%" height="128%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0e172a" flood-opacity="0.06"/></filter>`,
    `</defs>`,
    `<rect width="${totalW}" height="${totalH}" rx="12" fill="${PALETTE.bg}" stroke="#e2e8f0" stroke-width="1"/>`,
    ...parts,
    "</svg>",
  ].join("");
}

function renderSequenceDiagramSvg(source: string): string {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("%%"))
    .slice(1);

  const participants: Array<{ id: string; label: string }> = [];
  const pMap = new Map<string, { id: string; label: string }>();
  const ensureP = (id: string, label?: string) => {
    const existing = pMap.get(id);
    if (!existing) {
      const entry = { id, label: label ?? id };
      pMap.set(id, entry);
      participants.push(entry);
    } else if (label) {
      existing.label = label;
    }
  };

  type SeqMsg = { from: string; to: string; label: string; dashed: boolean };
  const messages: SeqMsg[] = [];
  for (const line of lines) {
    const pm = /^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (pm) {
      ensureP(pm[1]!, pm[2]?.trim());
      continue;
    }
    const mm = /^([A-Za-z0-9_-]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (mm) {
      ensureP(mm[1]!);
      ensureP(mm[3]!);
      messages.push({
        from: mm[1]!,
        to: mm[3]!,
        label: mm[4]!.trim(),
        dashed: mm[2]!.startsWith("--"),
      });
    }
  }

  if (participants.length === 0) {
    return renderFallbackDiagramSvg("sequenceDiagram", source);
  }

  const colW = Math.max(
    160,
    ...participants.map((p) => Math.ceil(estWidth(p.label, 7.6) + 34)),
  );
  const gap = 36;
  const pad = 28;
  const boxH = 38;
  const rowH = 44;
  const totalW = Math.max(360, pad * 2 + participants.length * colW + Math.max(0, participants.length - 1) * gap);
  const totalH = Math.max(160, pad * 2 + boxH + 24 + messages.length * rowH + 24);
  const uid = shortHash(source);
  const arrowId = `jiku-seq-arrow-${uid}`;

  const cx = new Map<string, number>();
  const parts: string[] = [];
  participants.forEach((p, idx) => {
    const x = pad + idx * (colW + gap);
    const center = x + colW / 2;
    cx.set(p.id, center);
    parts.push(
      `<line x1="${center}" y1="${pad + boxH}" x2="${center}" y2="${totalH - pad}" stroke="${PALETTE.subgraphBorder}" stroke-width="1.5" stroke-dasharray="5 4"/>`,
      `<rect x="${x}" y="${pad}" width="${colW}" height="${boxH}" rx="8" fill="${PALETTE.card}" stroke="${PALETTE.accent}" stroke-width="1.5"/>`,
      `<text x="${center}" y="${pad + 23}" text-anchor="middle" font-size="12" font-weight="700" fill="${PALETTE.text}">${escXml(p.label)}</text>`,
    );
  });

  messages.forEach((m, idx) => {
    const x1 = cx.get(m.from) ?? pad;
    const x2 = cx.get(m.to) ?? pad;
    const y = pad + boxH + 34 + idx * rowH;
    const dash = m.dashed ? ' stroke-dasharray="5 4"' : "";
    if (x1 === x2) {
      parts.push(
        `<path d="M ${x1} ${y - 8} H ${x1 + 42} V ${y + 8} H ${x1}" fill="none" stroke="${PALETTE.edge}" stroke-width="1.6"${dash} marker-end="url(#${arrowId})"/>`,
        `<text x="${x1 + 48}" y="${y + 4}" font-size="11" fill="${PALETTE.text}">${escXml(m.label)}</text>`,
      );
    } else {
      const mid = (x1 + x2) / 2;
      parts.push(
        `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${PALETTE.edge}" stroke-width="1.6"${dash} marker-end="url(#${arrowId})"/>`,
        `<text x="${mid}" y="${y - 7}" text-anchor="middle" font-size="11" font-weight="500" fill="${PALETTE.text}">${escXml(m.label)}</text>`,
      );
    }
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" style="max-width:100%;height:auto;display:block;margin:0 auto;font-family:'Noto Sans JP','Plus Jakarta Sans',system-ui,-apple-system,sans-serif">`,
    `<defs><marker id="${arrowId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${PALETTE.edge}"/></marker></defs>`,
    `<rect width="${totalW}" height="${totalH}" rx="12" fill="${PALETTE.bg}" stroke="#e2e8f0" stroke-width="1"/>`,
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
  const w = Math.max(460, ...lines.map((l) => Math.ceil(estWidth(l, 7.6) + 48)));
  const h = Math.max(96, 52 + lines.length * 22);
  const rows = lines
    .map(
      (line, idx) =>
        `<text x="20" y="${56 + idx * 22}" font-size="12" fill="${PALETTE.text}">${escXml(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" style="max-width:100%;height:auto;display:block;margin:0 auto;font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,monospace"><rect width="${w}" height="${h}" rx="12" fill="${PALETTE.bg}" stroke="${PALETTE.border}"/><text x="20" y="30" font-size="12" font-weight="700" fill="${PALETTE.accentDark}">${escXml(kind)}</text>${rows}</svg>`;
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
    return renderSequenceDiagramSvg(trimmed);
  }
  if (/^erDiagram\b/i.test(firstLine)) {
    return renderFallbackDiagramSvg("erDiagram", trimmed);
  }
  if (/^gantt\b/i.test(firstLine)) {
    return renderFallbackDiagramSvg("gantt", trimmed);
  }
  return "";
}

export { splitAndWrapLabelLines };
