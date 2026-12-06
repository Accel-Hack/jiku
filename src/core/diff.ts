import { formatJikuStatement, formatJikuValue } from "./formatter";
import type {
  JikuBlockNode,
  JikuDocumentAst,
  JikuPropertyStatement,
  JikuSectionNode,
  JikuStatement,
  JikuValue,
} from "./types";

/** Section-level change kind. Block moves and TBD changes are reported in their own fields. */
export type JikuDiffAction = "added" | "removed" | "modified" | "renamed";

export type JikuSectionDiff = {
  key: string;
  action: JikuDiffAction;
  fromTitle?: string;
  toTitle?: string;
  statementChanges: string[];
};

export type JikuBlockDiff = {
  id: string;
  type: string;
  action: "added" | "removed" | "modified";
  renamed?: { from: string; to: string };
  typeChanged?: { from: string; to: string };
  moved?: { fromIndex: number; toIndex: number };
  statementChanges: string[];
  sectionChanges: JikuSectionDiff[];
};

export type JikuTbdChange = {
  path: string;
  action: "added" | "resolved" | "updated";
  fromNote?: string;
  toNote?: string;
  resolvedValue?: string;
};

export type JikuSemanticDiff = {
  headerChanged: boolean;
  headerChanges: string[];
  blockOrderChanged: boolean;
  blockChanges: JikuBlockDiff[];
  tbdChanges: JikuTbdChange[];
  impactedRefs: string[];
};

function canonicalStatements(statements: readonly JikuStatement[]): string[] {
  return statements.map(formatJikuStatement);
}

function documentProperties(ast: JikuDocumentAst): JikuPropertyStatement[] {
  const attrs = ast.header?.attrs?.entries ?? [];
  return [
    ...attrs.map((entry): JikuPropertyStatement => ({ kind: "property", ...entry })),
    ...ast.properties,
  ];
}

function sectionIdentity(section: JikuSectionNode, index: number): string {
  const kind = section.kind ?? "item";
  if (section.id) return `${kind}#${section.id}`;
  if (section.key !== undefined) return `${kind}[${section.key}]`;
  if (section.title !== undefined) return `${kind}:"${section.title}"`;
  return `${kind}@${index}`;
}

function assignSectionKeys(
  sections: readonly JikuSectionNode[],
): Array<{ key: string; section: JikuSectionNode }> {
  const counts = new Map<string, number>();
  return sections.map((section, idx) => {
    const base = sectionIdentity(section, idx);
    const count = (counts.get(base) ?? 0) + 1;
    counts.set(base, count);
    const key = count === 1 ? base : `${base}#${count}`;
    return { key, section };
  });
}

function collectTbdsInValue(
  val: JikuValue,
  path: string,
  out: Map<string, { note?: string }>,
): void {
  if (val.kind === "tbd") {
    out.set(path, { note: val.note });
    return;
  }
  if (val.kind === "list" || val.kind === "tuple") {
    for (const [idx, item] of val.items.entries()) {
      collectTbdsInValue(item, `${path}[${idx}]`, out);
    }
    return;
  }
  if (val.kind === "object") {
    for (const entry of val.entries) {
      collectTbdsInValue(entry.value, `${path}.${entry.key.join(".")}`, out);
    }
  }
}

function collectValuesInValue(
  val: JikuValue,
  path: string,
  out: Map<string, string>,
): void {
  out.set(path, formatJikuValue(val, { inline: true }));
  if (val.kind === "list" || val.kind === "tuple") {
    for (const [idx, item] of val.items.entries()) {
      collectValuesInValue(item, `${path}[${idx}]`, out);
    }
    return;
  }
  if (val.kind === "object") {
    for (const entry of val.entries) {
      collectValuesInValue(entry.value, `${path}.${entry.key.join(".")}`, out);
    }
  }
}

function collectAstTbdsAndValues(ast: JikuDocumentAst): {
  tbds: Map<string, { note?: string }>;
  values: Map<string, string>;
} {
  const tbds = new Map<string, { note?: string }>();
  const values = new Map<string, string>();

  const visitStmt = (stmt: JikuStatement, prefix: string, stmtIdx: number) => {
    if (stmt.kind === "property") {
      const p = `${prefix}.${stmt.key.join(".")}`;
      collectTbdsInValue(stmt.value, p, tbds);
      collectValuesInValue(stmt.value, p, values);
      return;
    }
    const stmtPrefix = `${prefix}.${stmt.kind}[${stmtIdx}]`;
    if (stmt.kind === "row") {
      for (const [ci, cell] of stmt.cells.entries()) {
        const p = `${stmtPrefix}[${ci}]`;
        collectTbdsInValue(cell, p, tbds);
        collectValuesInValue(cell, p, values);
      }
    } else if (stmt.kind === "pipe_row") {
      for (const [ci, cell] of stmt.cells.entries()) {
        const p =
          stmt.outcomes !== undefined
            ? `${stmtPrefix}.conditions[${ci}]`
            : `${stmtPrefix}[${ci}]`;
        collectTbdsInValue(cell, p, tbds);
        collectValuesInValue(cell, p, values);
      }
      if (stmt.outcomes) {
        for (const [oi, out] of stmt.outcomes.entries()) {
          const p = `${stmtPrefix}.outcomes[${oi}]`;
          collectTbdsInValue(out, p, tbds);
          collectValuesInValue(out, p, values);
        }
      }
    } else if (stmt.kind === "rule") {
      for (const [ci, cond] of stmt.conditions.entries()) {
        const p = `${stmtPrefix}.conditions[${ci}]`;
        collectTbdsInValue(cond, p, tbds);
        collectValuesInValue(cond, p, values);
      }
      for (const [oi, out] of stmt.outcomes.entries()) {
        const p = `${stmtPrefix}.outcomes[${oi}]`;
        collectTbdsInValue(out, p, tbds);
        collectValuesInValue(out, p, values);
      }
    }
    if ("attrs" in stmt && stmt.attrs) {
      collectTbdsInValue(stmt.attrs, stmtPrefix, tbds);
      collectValuesInValue(stmt.attrs, stmtPrefix, values);
    }
  };

  for (const [idx, prop] of documentProperties(ast).entries()) {
    visitStmt(prop, "document", idx);
  }
  for (const block of ast.blocks) {
    const bPrefix = `#${block.id}`;
    if (block.attrs) {
      collectTbdsInValue(block.attrs, bPrefix, tbds);
      collectValuesInValue(block.attrs, bPrefix, values);
    }
    for (const [idx, stmt] of block.statements.entries()) {
      visitStmt(stmt, bPrefix, idx);
    }
    for (const { key, section: sec } of assignSectionKeys(block.sections)) {
      const sPrefix = `${bPrefix}.${key}`;
      if (sec.attrs) {
        collectTbdsInValue(sec.attrs, sPrefix, tbds);
        collectValuesInValue(sec.attrs, sPrefix, values);
      }
      for (const [idx, stmt] of sec.statements.entries()) {
        visitStmt(stmt, sPrefix, idx);
      }
    }
  }
  return { tbds, values };
}

function collectRefsInValue(val: JikuValue, refs: Set<string>): void {
  if (val.kind === "ref") {
    refs.add(val.value);
    return;
  }
  if (val.kind === "list" || val.kind === "tuple") {
    for (const item of val.items) collectRefsInValue(item, refs);
    return;
  }
  if (val.kind === "object") {
    for (const entry of val.entries) collectRefsInValue(entry.value, refs);
  }
}

function collectBlockRefs(block: JikuBlockNode): Set<string> {
  const refs = new Set<string>();
  const visitStmt = (stmt: JikuStatement) => {
    if (stmt.kind === "property") collectRefsInValue(stmt.value, refs);
    if (stmt.kind === "row") {
      for (const cell of stmt.cells) collectRefsInValue(cell, refs);
    }
    if (stmt.kind === "pipe_row") {
      for (const cell of stmt.cells) collectRefsInValue(cell, refs);
      if (stmt.outcomes) {
        for (const out of stmt.outcomes) collectRefsInValue(out, refs);
      }
    }
    if (stmt.kind === "rule") {
      for (const cond of stmt.conditions) collectRefsInValue(cond, refs);
      for (const out of stmt.outcomes) collectRefsInValue(out, refs);
    }
    if (stmt.kind === "edge") {
      if (stmt.from.kind === "ref") refs.add(stmt.from.value);
      if (stmt.to.kind === "ref") refs.add(stmt.to.value);
    }
    if ("attrs" in stmt && stmt.attrs) collectRefsInValue(stmt.attrs, refs);
  };
  if (block.attrs) collectRefsInValue(block.attrs, refs);
  for (const stmt of block.statements) visitStmt(stmt);
  for (const sec of block.sections) {
    if (sec.attrs) collectRefsInValue(sec.attrs, refs);
    for (const stmt of sec.statements) visitStmt(stmt);
  }
  return refs;
}

function diffLineSets(
  before: readonly string[],
  after: readonly string[],
): string[] {
  const changes: string[] = [];
  const beforeCounts = new Map<string, number>();
  const afterCounts = new Map<string, number>();
  for (const line of before) {
    beforeCounts.set(line, (beforeCounts.get(line) ?? 0) + 1);
  }
  for (const line of after) {
    afterCounts.set(line, (afterCounts.get(line) ?? 0) + 1);
  }
  for (const line of before) {
    const rem = afterCounts.get(line) ?? 0;
    if (rem > 0) {
      afterCounts.set(line, rem - 1);
    } else {
      changes.push(`- ${line}`);
    }
  }
  for (const line of after) {
    const rem = beforeCounts.get(line) ?? 0;
    if (rem > 0) {
      beforeCounts.set(line, rem - 1);
    } else {
      changes.push(`+ ${line}`);
    }
  }
  return changes;
}

function statementLines(node: JikuSectionNode | JikuBlockNode) {
  const other = node.attrs
    ? [`@attrs = ${formatJikuValue(node.attrs, { inline: true })}`]
    : [];
  const rows: string[] = [];
  for (const stmt of node.statements) {
    const isRow =
      stmt.kind === "rule" || stmt.kind === "row" ||
      stmt.kind === "pipe_row" || stmt.kind === "pipe_sep";
    (isRow ? rows : other).push(formatJikuStatement(stmt));
  }
  return { other, rows };
}

function diffStatements(
  before: JikuSectionNode | JikuBlockNode,
  after: JikuSectionNode | JikuBlockNode,
): string[] {
  const prev = statementLines(before);
  const next = statementLines(after);
  const changes = diffLineSets(prev.other, next.other);
  // Rows are positional. Exclude the common prefix and suffix so a single
  // insertion or deletion does not report every row below it as modified.
  let start = 0;
  let oldEnd = prev.rows.length;
  let newEnd = next.rows.length;
  while (start < oldEnd && start < newEnd && prev.rows[start] === next.rows[start]) {
    start++;
  }
  while (oldEnd > start && newEnd > start && prev.rows[oldEnd - 1] === next.rows[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  for (let i = start; i < oldEnd; i++) {
    if (oldEnd !== newEnd || prev.rows[i] !== next.rows[i]) {
      changes.push(`- ${prev.rows[i]}`);
    }
  }
  for (let i = start; i < newEnd; i++) {
    if (oldEnd !== newEnd || prev.rows[i] !== next.rows[i]) {
      changes.push(`+ ${next.rows[i]}`);
    }
  }
  return changes;
}

function diffBlockSections(
  before: readonly JikuSectionNode[],
  after: readonly JikuSectionNode[],
): JikuSectionDiff[] {
  const diffs: JikuSectionDiff[] = [];
  const beforeMap = new Map<string, JikuSectionNode>();
  const afterMap = new Map<string, JikuSectionNode>();
  const order: string[] = [];

  for (const { key, section } of assignSectionKeys(before)) {
    beforeMap.set(key, section);
    order.push(key);
  }
  for (const { key, section } of assignSectionKeys(after)) {
    afterMap.set(key, section);
    if (!beforeMap.has(key)) order.push(key);
  }

  for (const key of order) {
    const prev = beforeMap.get(key);
    const next = afterMap.get(key);
    if (!prev && next) {
      diffs.push({
        key,
        action: "added",
        toTitle: next.title,
        statementChanges: canonicalStatements(next.statements).map(
          (l) => `+ ${l}`,
        ),
      });
      continue;
    }
    if (prev && !next) {
      diffs.push({
        key,
        action: "removed",
        fromTitle: prev.title,
        statementChanges: canonicalStatements(prev.statements).map(
          (l) => `- ${l}`,
        ),
      });
      continue;
    }
    if (!prev || !next) continue;

    const stmtDiff = diffStatements(prev, next);
    const titleChanged = prev.title !== next.title;
    if (!titleChanged && stmtDiff.length === 0) continue;

    diffs.push({
      key,
      action: titleChanged && stmtDiff.length === 0 ? "renamed" : "modified",
      ...(titleChanged ? { fromTitle: prev.title, toTitle: next.title } : {}),
      statementChanges: stmtDiff,
    });
  }

  return diffs;
}

export function diffJikuAst(
  before: JikuDocumentAst,
  after: JikuDocumentAst,
): JikuSemanticDiff {
  const headerChanges: string[] = [];
  if (before.header?.specKey !== after.header?.specKey) {
    headerChanges.push(
      `spec_key: ${before.header?.specKey ?? "(none)"} -> ${after.header?.specKey ?? "(none)"}`,
    );
  }
  if (before.header?.title !== after.header?.title) {
    headerChanges.push(
      `title: ${JSON.stringify(before.header?.title ?? "")} -> ${JSON.stringify(after.header?.title ?? "")}`,
    );
  }
  headerChanges.push(
    ...diffLineSets(
      canonicalStatements(documentProperties(before)),
      canonicalStatements(documentProperties(after)),
    ),
  );

  const beforeBlocks = new Map(
    before.blocks.map((b, i) => [b.id, { block: b, index: i }]),
  );
  const afterBlocks = new Map(
    after.blocks.map((b, i) => [b.id, { block: b, index: i }]),
  );

  const oldIds = before.blocks.map((b) => b.id);
  const newIds = after.blocks.map((b) => b.id);
  const blockOrderChanged =
    oldIds.length !== newIds.length || oldIds.some((id, i) => newIds[i] !== id);

  const blockChanges: JikuBlockDiff[] = [];
  const impactedRefSet = new Set<string>();

  for (const id of new Set([...newIds, ...oldIds])) {
    const prev = beforeBlocks.get(id);
    const next = afterBlocks.get(id);

    if (!prev && next) {
      blockChanges.push({
        id,
        type: next.block.type,
        action: "added",
        statementChanges: canonicalStatements(next.block.statements).map(
          (l) => `+ ${l}`,
        ),
        sectionChanges: diffBlockSections([], next.block.sections),
      });
      for (const r of collectBlockRefs(next.block)) impactedRefSet.add(r);
      continue;
    }

    if (prev && !next) {
      blockChanges.push({
        id,
        type: prev.block.type,
        action: "removed",
        statementChanges: canonicalStatements(prev.block.statements).map(
          (l) => `- ${l}`,
        ),
        sectionChanges: diffBlockSections(prev.block.sections, []),
      });
      for (const r of collectBlockRefs(prev.block)) impactedRefSet.add(r);
      continue;
    }

    if (!prev || !next) continue;

    const statementChanges = diffStatements(prev.block, next.block);
    const sectionChanges = diffBlockSections(
      prev.block.sections,
      next.block.sections,
    );
    const renamed =
      prev.block.title !== next.block.title
        ? { from: prev.block.title, to: next.block.title }
        : undefined;
    const typeChanged =
      prev.block.type !== next.block.type
        ? { from: prev.block.type, to: next.block.type }
        : undefined;
    const moved =
      prev.index !== next.index
        ? { fromIndex: prev.index, toIndex: next.index }
        : undefined;

    if (
      !renamed &&
      !typeChanged &&
      !moved &&
      statementChanges.length === 0 &&
      sectionChanges.length === 0
    ) {
      continue;
    }

    blockChanges.push({
      id,
      type: next.block.type,
      action: "modified",
      ...(renamed ? { renamed } : {}),
      ...(typeChanged ? { typeChanged } : {}),
      ...(moved ? { moved } : {}),
      statementChanges,
      sectionChanges,
    });
    for (const r of collectBlockRefs(prev.block)) impactedRefSet.add(r);
    for (const r of collectBlockRefs(next.block)) impactedRefSet.add(r);
  }

  const prevMeta = collectAstTbdsAndValues(before);
  const nextMeta = collectAstTbdsAndValues(after);
  const tbdChanges: JikuTbdChange[] = [];

  for (const path of new Set([
    ...prevMeta.tbds.keys(),
    ...nextMeta.tbds.keys(),
  ])) {
    const prevTbd = prevMeta.tbds.get(path);
    const nextTbd = nextMeta.tbds.get(path);
    if (!prevTbd && nextTbd) {
      tbdChanges.push({ path, action: "added", toNote: nextTbd.note });
    } else if (prevTbd && !nextTbd) {
      tbdChanges.push({
        path,
        action: "resolved",
        fromNote: prevTbd.note,
        resolvedValue: nextMeta.values.get(path),
      });
    } else if (prevTbd && nextTbd && prevTbd.note !== nextTbd.note) {
      tbdChanges.push({
        path,
        action: "updated",
        fromNote: prevTbd.note,
        toNote: nextTbd.note,
      });
    }
  }

  return {
    headerChanged: headerChanges.length > 0,
    headerChanges,
    blockOrderChanged,
    blockChanges,
    tbdChanges,
    impactedRefs: [...impactedRefSet].sort(),
  };
}

export function formatJikuDiffSummary(diff: JikuSemanticDiff): string {
  const lines: string[] = [];
  if (diff.headerChanged) {
    lines.push("[~] document header:");
    for (const ch of diff.headerChanges) lines.push(`  ${ch}`);
  }
  for (const block of diff.blockChanges) {
    const marker =
      block.action === "added" ? "+" : block.action === "removed" ? "-" : "~";
    const notes: string[] = [];
    if (block.renamed) {
      notes.push(`改題: "${block.renamed.from}" -> "${block.renamed.to}"`);
    }
    if (block.typeChanged) {
      notes.push(
        `種別変更: ${block.typeChanged.from} -> ${block.typeChanged.to}`,
      );
    }
    if (block.moved) {
      notes.push(
        `順序移動: #${block.moved.fromIndex + 1} -> #${block.moved.toIndex + 1}`,
      );
    }
    const suffix = notes.length > 0 ? ` (${notes.join(" / ")})` : "";
    lines.push(`[${marker}] [[${block.type} #${block.id}]]${suffix}`);
    for (const stmt of block.statementChanges) {
      lines.push(`  ${stmt}`);
    }
    for (const sec of block.sectionChanges) {
      const sm =
        sec.action === "added" ? "+" : sec.action === "removed" ? "-" : "~";
      const sNote =
        sec.fromTitle !== undefined && sec.toTitle !== undefined
          ? ` ("${sec.fromTitle}" -> "${sec.toTitle}")`
          : "";
      lines.push(`  [${sm}] ${sec.key}${sNote}`);
      for (const line of sec.statementChanges) {
        lines.push(`    ${line}`);
      }
    }
  }
  for (const tbd of diff.tbdChanges) {
    if (tbd.action === "resolved") {
      lines.push(
        `[✓] 未決解決 ${tbd.path}: ${tbd.resolvedValue ?? "(removed)"}`,
      );
    } else if (tbd.action === "added") {
      lines.push(
        `[?] 未決追加 ${tbd.path}${tbd.toNote ? ` (${tbd.toNote})` : ""}`,
      );
    } else {
      lines.push(`[?] 未決メモ更新 ${tbd.path}`);
    }
  }
  return lines.join("\n");
}
