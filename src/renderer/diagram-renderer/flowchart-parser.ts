export type FlowDirection = "TD" | "TB" | "BT" | "LR" | "RL";
type FlowNodeShape =
  | "rect"
  | "rounded"
  | "stadium"
  | "decision"
  | "circle"
  | "cylinder";

export type FlowNode = {
  id: string;
  label: string;
  shape: FlowNodeShape;
  groupId?: string;
};

export type FlowEdge = {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
  thick?: boolean;
  noArrow?: boolean;
};

export type FlowGroup = {
  id: string;
  label: string;
  parentId?: string;
};

export type ParsedFlowchart = {
  direction: FlowDirection;
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups: FlowGroup[];
};

const UNSUPPORTED_DIRECTIVE =
  /^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/;

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function decodeNumericEntities(value: string): string {
  return value.replace(/#(\d{1,3});/g, (raw, code) => {
    const n = Number(code);
    if (n < 32 && n !== 9 && n !== 10 && n !== 13) return raw;
    return String.fromCharCode(n);
  });
}

function decodeFlowLabel(value: string): string {
  return decodeNumericEntities(unquote(value)).replace(/<br\s*\/?>/gi, "\n");
}

function isQuotedWhole(value: string): boolean {
  const t = value.trim();
  if (t.length < 2 || !t.startsWith('"') || !t.endsWith('"')) return false;
  for (let i = 1; i < t.length - 1; i++) {
    if (t[i] === '"' && t[i - 1] !== "\\") return false;
  }
  return true;
}

function hasUnbalancedClose(
  inner: string,
  openChar: string,
  closeChar: string,
): boolean {
  if (isQuotedWhole(inner)) return false;
  let inQuote = false;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (inQuote) {
      if (ch === '"' && inner[i - 1] !== "\\") inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      if (depth === 0) return true;
      depth--;
    }
  }
  return false;
}

function hasTopLevelChar(line: string, target: string): boolean {
  let inQuote = false;
  let bracketDepth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuote) {
      if (ch === '"' && line[i - 1] !== "\\") inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (ch === "[" || ch === "(" || ch === "{") {
      bracketDepth++;
      continue;
    }
    if (ch === "]" || ch === ")" || ch === "}") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (bracketDepth === 0 && ch === target) return true;
  }
  return false;
}

function parseNodeToken(
  token: string,
): { id: string; label?: string; shape?: FlowNodeShape } | null {
  const trimmed = token.trim();
  if (!trimmed || trimmed.includes(":::")) return null;
  const idMatch = trimmed.match(/^([A-Za-z0-9_.-]+)(.*)$/);
  if (!idMatch) return null;
  const id = idMatch[1]!;
  const rest = idMatch[2]!.trim();
  if (!rest) return { id };

  const patterns: [RegExp, FlowNodeShape, string, string][] = [
    [/^\(\[([\s\S]+)\]\)$/, "stadium", "[", "]"],
    [/^\(\(([\s\S]+)\)\)$/, "circle", "(", ")"],
    [/^\[\(([\s\S]+)\)\]$/, "cylinder", "(", ")"],
    [/^\[([\s\S]+)\]$/, "rect", "[", "]"],
    [/^\(([\s\S]+)\)$/, "rounded", "(", ")"],
    [/^\{([\s\S]+)\}$/, "decision", "{", "}"],
  ];
  for (const [pattern, shape, openChar, closeChar] of patterns) {
    const match = rest.match(pattern);
    if (match) {
      const inner = match[1]!;
      // Bail out on Mermaid extended shapes like {{...}}, [/.../], [[...]]
      if (
        (shape === "decision" &&
          inner.startsWith("{") &&
          inner.endsWith("}")) ||
        (shape === "rect" &&
          (inner.startsWith("[") ||
            inner.startsWith("/") ||
            inner.startsWith("\\")))
      ) {
        return null;
      }
      // Reject unparsed multi-token lines (e.g. `A[a] -.- B[b]`, `A[a] o--o B[b]`)
      if (hasUnbalancedClose(inner, openChar, closeChar)) {
        return null;
      }
      return {
        id,
        label: decodeFlowLabel(inner),
        shape,
      };
    }
  }
  return null;
}

type EdgeOperatorMatch = {
  index: number;
  length: number;
  label?: string;
  dashed: boolean;
  thick: boolean;
  noArrow: boolean;
};

/**
 * Finds the next edge connector operator outside brackets/quotes.
 */
function findNextEdgeOperator(
  line: string,
  fromIndex: number,
): EdgeOperatorMatch | null {
  let inQuote = false;
  let bracketDepth = 0;
  for (let i = fromIndex; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuote) {
      if (ch === '"' && line[i - 1] !== "\\") inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (ch === "[" || ch === "(" || ch === "{") {
      bracketDepth++;
      continue;
    }
    if (ch === "]" || ch === ")" || ch === "}") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (bracketDepth > 0) continue;

    const slice = line.slice(i);
    // 1) Arrow with |label| : -->|"label"|, -.->|label|, ==>|label|, ---|label|
    const pipeMatch = slice.match(/^(--+>|-\.-+>|==+>|---+)\s*\|([^|]+)\|/);
    if (pipeMatch) {
      const op = pipeMatch[1]!;
      return {
        index: i,
        length: pipeMatch[0].length,
        label: decodeFlowLabel(pipeMatch[2]!),
        dashed: op.startsWith("-."),
        thick: op.startsWith("=="),
        noArrow: !op.endsWith(">"),
      };
    }
    // 2) Inline label : -- label --> or -. label .->
    const inlineMatch = slice.match(/^--\s+([^->\n]+?)\s+--+>/);
    if (inlineMatch) {
      return {
        index: i,
        length: inlineMatch[0].length,
        label: decodeFlowLabel(inlineMatch[1]!),
        dashed: false,
        thick: false,
        noArrow: false,
      };
    }
    const dashedInline = slice.match(/^-\.\s+([^.\n]+?)\s+\.-+>/);
    if (dashedInline) {
      return {
        index: i,
        length: dashedInline[0].length,
        label: decodeFlowLabel(dashedInline[1]!),
        dashed: true,
        thick: false,
        noArrow: false,
      };
    }
    // 3) Plain arrows: -->, -.->, ==>, ---
    const plainMatch = slice.match(/^(--+>|-\.-+>|==+>|---+)(?=\s|$)/);
    if (plainMatch) {
      const op = plainMatch[1]!;
      return {
        index: i,
        length: op.length,
        dashed: op.startsWith("-."),
        thick: op.startsWith("=="),
        noArrow: !op.endsWith(">"),
      };
    }
  }
  return null;
}

export function parseFlowchart(source: string): ParsedFlowchart | null {
  const rawLines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("%%"));
  if (rawLines.length === 0) return null;

  const header = rawLines[0]!.match(
    /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/,
  );
  if (!header) return null;
  const direction = header[1] as FlowDirection;

  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const groups: FlowGroup[] = [];
  const seenGroupIds = new Set<string>();
  const groupStack: string[] = [];
  let autoGroupIdx = 0;

  const upsertNode = (parsed: {
    id: string;
    label?: string;
    shape?: FlowNodeShape;
  }): string => {
    const existing = nodeMap.get(parsed.id);
    const currentGroup = groupStack[groupStack.length - 1];
    if (existing) {
      if (parsed.label !== undefined) existing.label = parsed.label;
      if (parsed.shape !== undefined) existing.shape = parsed.shape;
      if (currentGroup && !existing.groupId) existing.groupId = currentGroup;
      return existing.id;
    }
    nodeMap.set(parsed.id, {
      id: parsed.id,
      label: parsed.label ?? parsed.id,
      shape: parsed.shape ?? "rect",
      groupId: currentGroup,
    });
    return parsed.id;
  };

  for (let lineIndex = 1; lineIndex < rawLines.length; lineIndex++) {
    const line = rawLines[lineIndex]!.replace(/;+$/, "").trim();
    if (!line || line.startsWith("%%")) continue;
    if (UNSUPPORTED_DIRECTIVE.test(line)) return null;
    if (hasTopLevelChar(line, ";")) return null;

    if (line === "end") {
      if (groupStack.length === 0) return null;
      groupStack.pop();
      continue;
    }
    if (line.startsWith("subgraph ")) {
      const body = line.slice("subgraph ".length).trim();
      const bracketed = body.match(/^([A-Za-z0-9_.-]+)\s*\[([\s\S]+)\]$/);
      const bareId = !bracketed && /^[A-Za-z0-9_.-]+$/.test(body);
      let id: string;
      if (bracketed) {
        id = bracketed[1]!;
        if (seenGroupIds.has(id)) return null;
      } else if (bareId) {
        id = body;
        if (seenGroupIds.has(id)) return null;
      } else {
        do {
          id = `__auto_sg_${++autoGroupIdx}`;
        } while (seenGroupIds.has(id));
      }
      seenGroupIds.add(id);
      const label = decodeFlowLabel(bracketed ? bracketed[2]! : body);
      const parentId = groupStack[groupStack.length - 1];
      if (parentId === id) return null;
      groups.push({ id, label, parentId });
      groupStack.push(id);
      continue;
    }

    // Parse chained nodes & edges: A[x] -->|y| B{z} --> C[w]
    const parts: string[] = [];
    const ops: EdgeOperatorMatch[] = [];
    let cursor = 0;
    while (cursor < line.length) {
      const op = findNextEdgeOperator(line, cursor);
      if (!op) {
        parts.push(line.slice(cursor).trim());
        break;
      }
      parts.push(line.slice(cursor, op.index).trim());
      ops.push(op);
      cursor = op.index + op.length;
    }

    if (ops.length === 0) {
      const single = parseNodeToken(parts[0] ?? "");
      if (!single) return null;
      upsertNode(single);
      continue;
    }

    if (parts.length !== ops.length + 1) return null;
    // Bail to Mermaid if top-level `&` fan-out / fan-in appears outside labels.
    const nodeIds: string[] = [];
    for (const part of parts) {
      if (!part || hasTopLevelChar(part, "&")) return null;
      const parsed = parseNodeToken(part);
      if (!parsed) return null;
      nodeIds.push(upsertNode(parsed));
    }
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i]!;
      edges.push({
        from: nodeIds[i]!,
        to: nodeIds[i + 1]!,
        label: op.label,
        dashed: op.dashed,
        thick: op.thick,
        noArrow: op.noArrow,
      });
    }
  }

  if (groupStack.length !== 0 || nodeMap.size === 0) return null;
  if (groups.some((g) => nodeMap.has(g.id))) return null;
  return {
    direction,
    nodes: [...nodeMap.values()],
    edges,
    groups,
  };
}
