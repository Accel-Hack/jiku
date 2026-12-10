import { formatJikuStatement, formatJikuValue, formatKeySegment } from "./formatter";
import type {
  JikuBlockNode,
  JikuDocumentAst,
  JikuPropertyStatement,
  JikuSectionNode,
  JikuStatement,
  JikuValue,
} from "./types";

/** Change to a section matched by its identity key. */
export type JikuDiffAction = "added" | "removed" | "modified" | "renamed";

export type JikuSectionDiff = {
  key: string;
  action: JikuDiffAction;
  fromTitle?: string;
  toTitle?: string;
  moved?: { fromIndex: number; toIndex: number };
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

/** Classifies a property statement into a named ordered diff group, if any. */
export type JikuOrderedPropertyClassifier = (
  context: { readonly blockType: string; readonly sectionKind?: string },
  stmt: JikuPropertyStatement,
) => string | undefined;

export type JikuDiffOptions = {
  readonly orderedPropertyGroup?: JikuOrderedPropertyClassifier;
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
  // Anonymous sections with inline attributes (for example `[fk] { ... }`)
  // are matched by their canonical attributes so that inserting or removing
  // an earlier section does not re-pair unrelated sections by position.
  if (section.attrs) return `${kind}${formatJikuValue(section.attrs, { inline: true })}`;
  return `${kind}@${index}`;
}

export function assignSectionKeys(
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

type TbdScopeTarget = {
  hasRoot: boolean;
  firstKeys: Set<string | number>;
  ids: Set<string>;
};

function collectAstTbdsAndValues(
  ast: JikuDocumentAst,
  options: {
    collectScopes?: boolean;
    targetScopes?: ReadonlyMap<string, TbdScopeTarget>;
  } = {},
) {
  const tbds = new Map<string, { path: string; note?: string }>();
  const values = new Map<string, string>();
  const scopes = new Map<string, TbdScopeTarget>();
  const collectScopes = options.collectScopes === true;
  const targetScopes = options.targetScopes;
  const segments: (string | number)[] = [];

  function visitValue(value: JikuValue, scope: string) {
    if (value.kind === "tbd") {
      // Keep object keys, sequence indices and the containing syntax node distinct.
      const identity = JSON.stringify([scope, ...segments]);
      let path = scope;
      for (const s of segments) {
        path += typeof s === "number" ? `[${s}]` : `.${formatKeySegment(s)}`;
      }
      tbds.set(identity, { path, note: value.note });
      if (collectScopes) {
        let entry = scopes.get(scope);
        if (!entry) {
          entry = { hasRoot: false, firstKeys: new Set(), ids: new Set() };
          scopes.set(scope, entry);
        }
        entry.ids.add(identity);
        if (segments.length === 0) entry.hasRoot = true;
        else entry.firstKeys.add(segments[0]!);
      }
      const target = targetScopes?.get(scope);
      if (target?.ids.has(identity)) {
        values.set(identity, formatJikuValue(value, { inline: true }));
      }
      return;
    }
    const target = targetScopes?.get(scope);
    if (
      target &&
      (segments.length === 0
        ? target.hasRoot
        : target.firstKeys.has(segments[0]!))
    ) {
      const identity = JSON.stringify([scope, ...segments]);
      if (target.ids.has(identity)) {
        values.set(identity, formatJikuValue(value, { inline: true }));
      }
    }
    if (value.kind === "list" || value.kind === "tuple") {
      const prevLen = segments.length;
      for (let i = 0; i < value.items.length; i += 1) {
        segments.push(i);
        visitValue(value.items[i]!, scope);
        segments.length = prevLen;
      }
    } else if (value.kind === "object") {
      const prevLen = segments.length;
      for (const entry of value.entries) {
        for (const k of entry.key) segments.push(k);
        visitValue(entry.value, scope);
        segments.length = prevLen;
      }
    }
  }

  const visitStmt = (stmt: JikuStatement, prefix: string, stmtIdx: number) => {
    if (stmt.kind === "property") {
      const prevLen = segments.length;
      for (const k of stmt.key) segments.push(k);
      visitValue(stmt.value, prefix);
      segments.length = prevLen;
      return;
    }
    const stmtPrefix = `${prefix}.${stmt.kind}[${stmtIdx}]`;
    if (stmt.kind === "pipe_row") {
      for (const [ci, cell] of stmt.cells.entries()) {
        const p =
          stmt.outcomes !== undefined
            ? `${stmtPrefix}.conditions[${ci}]`
            : `${stmtPrefix}[${ci}]`;
        visitValue(cell, p);
      }
      if (stmt.outcomes) {
        for (const [oi, out] of stmt.outcomes.entries()) {
          const p = `${stmtPrefix}.outcomes[${oi}]`;
          visitValue(out, p);
        }
      }
    }
    if ("attrs" in stmt && stmt.attrs) {
      visitValue(stmt.attrs, stmtPrefix);
    }
  };

  for (const [idx, prop] of documentProperties(ast).entries()) {
    visitStmt(prop, "document", idx);
  }
  for (const block of ast.blocks) {
    const bPrefix = `#${block.id}`;
    if (block.attrs) {
      visitValue(block.attrs, bPrefix);
    }
    for (const [idx, stmt] of block.statements.entries()) {
      visitStmt(stmt, bPrefix, idx);
    }
    for (const { key, section: sec } of assignSectionKeys(block.sections)) {
      const sPrefix = `${bPrefix}.${key}`;
      if (sec.attrs) {
        visitValue(sec.attrs, sPrefix);
      }
      for (const [idx, stmt] of sec.statements.entries()) {
        visitStmt(stmt, sPrefix, idx);
      }
    }
  }
  return { tbds, values, scopes };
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
    if (stmt.kind === "pipe_row") {
      for (const cell of stmt.cells) collectRefsInValue(cell, refs);
      if (stmt.outcomes) {
        for (const out of stmt.outcomes) collectRefsInValue(out, refs);
      }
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

type DiffNodeContext = {
  readonly blockType: string;
  readonly sectionKind?: string;
};

const coreOrderedGroups = ["rows", "wildcard_edge", "edge"] as const;
type CoreOrderedGroup = (typeof coreOrderedGroups)[number];

function coreOrderedGroup(stmt: JikuStatement): CoreOrderedGroup | undefined {
  switch (stmt.kind) {
    case "pipe_row":
    case "pipe_sep":
      return "rows";
    case "edge":
      return stmt.from.kind === "wildcard" ? "wildcard_edge" : "edge";
    case "property":
      return undefined;
  }
}

function pushGroupLine<K>(map: Map<K, string[]>, key: K, line: string): void {
  const lines = map.get(key);
  if (lines) lines.push(line);
  else map.set(key, [line]);
}

function statementLines(
  node: JikuSectionNode | JikuBlockNode,
  context: DiffNodeContext,
  options?: JikuDiffOptions,
) {
  const other = node.attrs
    ? [`@attrs = ${formatJikuValue(node.attrs, { inline: true })}`]
    : [];
  const coreOrdered = new Map<CoreOrderedGroup, string[]>();
  const customOrdered = new Map<string, string[]>();
  for (const stmt of node.statements) {
    const line = formatJikuStatement(stmt);
    const coreGroup = coreOrderedGroup(stmt);
    if (coreGroup !== undefined) {
      pushGroupLine(coreOrdered, coreGroup, line);
      continue;
    }
    const customGroup =
      stmt.kind === "property"
        ? options?.orderedPropertyGroup?.(context, stmt)
        : undefined;
    if (customGroup !== undefined) {
      pushGroupLine(customOrdered, customGroup, line);
    } else {
      other.push(line);
    }
  }
  return { other, coreOrdered, customOrdered };
}

function diffOrderedLines(before: readonly string[], after: readonly string[]): string[] {
  const changes: string[] = [];
  // Trim equal ends so an insertion does not report each following line.
  let start = 0;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) {
    start++;
  }
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  for (let i = start; i < oldEnd; i++) {
    if (oldEnd !== newEnd || before[i] !== after[i]) {
      changes.push(`- ${before[i]}`);
    }
  }
  for (let i = start; i < newEnd; i++) {
    if (oldEnd !== newEnd || before[i] !== after[i]) {
      changes.push(`+ ${after[i]}`);
    }
  }
  return changes;
}

function diffStatements(
  before: JikuSectionNode | JikuBlockNode,
  after: JikuSectionNode | JikuBlockNode,
  beforeContext: DiffNodeContext,
  afterContext: DiffNodeContext,
  options?: JikuDiffOptions,
): string[] {
  const prev = statementLines(before, beforeContext, options);
  const next = statementLines(after, afterContext, options);
  const customGroups = [
    ...new Set([...prev.customOrdered.keys(), ...next.customOrdered.keys()]),
  ].sort();
  return [
    ...diffLineSets(prev.other, next.other),
    ...coreOrderedGroups.flatMap((group) =>
      diffOrderedLines(
        prev.coreOrdered.get(group) ?? [],
        next.coreOrdered.get(group) ?? [],
      ),
    ),
    ...customGroups.flatMap((group) =>
      diffOrderedLines(
        prev.customOrdered.get(group) ?? [],
        next.customOrdered.get(group) ?? [],
      ),
    ),
  ];
}

function diffBlockSections(
  before: readonly JikuSectionNode[],
  after: readonly JikuSectionNode[],
  beforeBlockType: string,
  afterBlockType: string,
  options?: JikuDiffOptions,
): JikuSectionDiff[] {
  const diffs: JikuSectionDiff[] = [];
  const indexSections = (sections: readonly JikuSectionNode[]) =>
    new Map(assignSectionKeys(sections).map(({ key, section }, index) =>
      [key, { section, index }] as const,
    ));
  const beforeMap = indexSections(before);
  const afterMap = indexSections(after);

  for (const key of new Set([...beforeMap.keys(), ...afterMap.keys()])) {
    const previous = beforeMap.get(key);
    const current = afterMap.get(key);
    if (!previous && current) {
      const next = current.section;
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
    if (previous && !current) {
      const prev = previous.section;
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
    if (!previous || !current) continue;

    const prev = previous.section;
    const next = current.section;

    const moved = previous.index !== current.index
      ? { fromIndex: previous.index, toIndex: current.index }
      : undefined;
    const stmtDiff = diffStatements(
      prev,
      next,
      {
        blockType: beforeBlockType,
        ...(prev.kind !== undefined ? { sectionKind: prev.kind } : {}),
      },
      {
        blockType: afterBlockType,
        ...(next.kind !== undefined ? { sectionKind: next.kind } : {}),
      },
      options,
    );
    const titleChanged = prev.title !== next.title;
    if (!moved && !titleChanged && stmtDiff.length === 0) continue;

    diffs.push({
      key,
      action: !moved && titleChanged && stmtDiff.length === 0 ? "renamed" : "modified",
      ...(moved ? { moved } : {}),
      ...(titleChanged ? { fromTitle: prev.title, toTitle: next.title } : {}),
      statementChanges: stmtDiff,
    });
  }

  return diffs;
}

export function diffJikuAst(
  before: JikuDocumentAst,
  after: JikuDocumentAst,
  options?: JikuDiffOptions,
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
        sectionChanges: diffBlockSections(
          [],
          next.block.sections,
          next.block.type,
          next.block.type,
          options,
        ),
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
        sectionChanges: diffBlockSections(
          prev.block.sections,
          [],
          prev.block.type,
          prev.block.type,
          options,
        ),
      });
      for (const r of collectBlockRefs(prev.block)) impactedRefSet.add(r);
      continue;
    }

    if (!prev || !next) continue;

    const statementChanges = diffStatements(
      prev.block,
      next.block,
      { blockType: prev.block.type },
      { blockType: next.block.type },
      options,
    );
    const sectionChanges = diffBlockSections(
      prev.block.sections,
      next.block.sections,
      prev.block.type,
      next.block.type,
      options,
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

  const prevMeta = collectAstTbdsAndValues(before, { collectScopes: true });
  const nextMeta = collectAstTbdsAndValues(after, {
    targetScopes: prevMeta.tbds.size > 0 ? prevMeta.scopes : undefined,
  });
  const tbdChanges: JikuTbdChange[] = [];

  for (const identity of new Set([
    ...prevMeta.tbds.keys(),
    ...nextMeta.tbds.keys(),
  ])) {
    const prevTbd = prevMeta.tbds.get(identity);
    const nextTbd = nextMeta.tbds.get(identity);
    if (!prevTbd && nextTbd) {
      tbdChanges.push({ path: nextTbd.path, action: "added", toNote: nextTbd.note });
    } else if (prevTbd && !nextTbd) {
      tbdChanges.push({
        path: prevTbd.path,
        action: "resolved",
        fromNote: prevTbd.note,
        resolvedValue: nextMeta.values.get(identity),
      });
    } else if (prevTbd && nextTbd && prevTbd.note !== nextTbd.note) {
      tbdChanges.push({
        path: nextTbd.path,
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
      const moveNote = sec.moved
        ? ` (順序移動: #${sec.moved.fromIndex + 1} -> #${sec.moved.toIndex + 1})`
        : "";
      lines.push(`  [${sm}] ${sec.key}${sNote}${moveNote}`);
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
