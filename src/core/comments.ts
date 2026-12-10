import { assignSectionKeys } from "./diff";
import { formatJikuStatement } from "./formatter";
import type { JikuComment } from "./lexer";
import type {
  JikuBlockNode,
  JikuComments,
  JikuDocumentAst,
  JikuSpan,
  JikuStatement,
} from "./types";

function findLastAnchor(
  anchors: readonly Anchor[],
  predicate: (anchor: Anchor) => boolean,
): Anchor | undefined {
  for (let i = anchors.length - 1; i >= 0; i -= 1) {
    const anchor = anchors[i]!;
    if (predicate(anchor)) return anchor;
  }
  return undefined;
}

type Anchor = {
  node: { comments?: JikuComments };
  start: number;
  end: number;
};

function anchorOf(
  node: { comments?: JikuComments; span?: JikuSpan },
): Anchor | null {
  if (!node.span) return null;
  return { node, start: node.span.start.line, end: node.span.end.line };
}

/** Header, properties, blocks, sections and statements in source order. */
function documentAnchors(ast: JikuDocumentAst): Anchor[] {
  const anchors: Array<Anchor | null> = [];
  if (ast.header) anchors.push(anchorOf(ast.header));
  for (const prop of ast.properties) anchors.push(anchorOf(prop));
  for (const block of ast.blocks) {
    anchors.push(anchorOf(block));
    for (const stmt of block.statements) anchors.push(anchorOf(stmt));
    for (const section of block.sections) {
      anchors.push(anchorOf(section));
      for (const stmt of section.statements) anchors.push(anchorOf(stmt));
    }
  }
  return anchors.filter((a): a is Anchor => a !== null);
}

function addLeading(node: { comments?: JikuComments }, text: string) {
  node.comments = {
    ...node.comments,
    leading: [...(node.comments?.leading ?? []), text],
  };
}

function isSortedByStart(anchors: readonly Anchor[]): boolean {
  for (let i = 1; i < anchors.length; i += 1) {
    if (anchors[i]!.start < anchors[i - 1]!.start) return false;
  }
  return true;
}

function isSortedByLine(comments: readonly JikuComment[]): boolean {
  for (let i = 1; i < comments.length; i += 1) {
    if (comments[i]!.span.start.line < comments[i - 1]!.span.start.line) {
      return false;
    }
  }
  return true;
}

function attachSameLineComment(
  ast: JikuDocumentAst,
  owner: Anchor | undefined,
  text: string,
): void {
  if (!owner) {
    ast.trailingComments = [...(ast.trailingComments ?? []), text];
  } else if (
    owner.start === owner.end &&
    owner.node.comments?.trailing === undefined
  ) {
    owner.node.comments = { ...owner.node.comments, trailing: text };
  } else {
    addLeading(owner.node, text);
  }
}

/**
 * Attaches `//` comments to AST nodes so the canonical formatter can keep them.
 *
 * - A comment on its own line belongs to the next node (leading). Inside a
 *   multi-line node it moves above that node. After the last node it stays at
 *   the end of the document.
 * - A comment after code on the same line belongs to that line's node
 *   (trailing). If the node spans several lines, the comment moves above it.
 */
export function attachJikuComments(
  ast: JikuDocumentAst,
  comments: readonly JikuComment[],
): void {
  if (comments.length === 0) return;
  const anchors = documentAnchors(ast);
  if (isSortedByStart(anchors) && isSortedByLine(comments)) {
    // Both anchors and comments are in ascending line order in parsed sources:
    // track active enclosing anchors + next-start cursor in O(C + A).
    const active: Anchor[] = [];
    let cursor = 0;
    for (const comment of comments) {
      const line = comment.span.start.line;
      while (cursor < anchors.length && anchors[cursor]!.start <= line) {
        const candidate = anchors[cursor]!;
        if (candidate.end >= line) active.push(candidate);
        cursor += 1;
      }
      let write = 0;
      for (let i = 0; i < active.length; i += 1) {
        const item = active[i]!;
        if (item.end >= line) {
          active[write] = item;
          write += 1;
        }
      }
      active.length = write;

      if (!comment.ownLine) {
        attachSameLineComment(ast, active[active.length - 1], comment.text);
        continue;
      }
      let enclosing: Anchor | undefined;
      for (let i = active.length - 1; i >= 0; i -= 1) {
        if (active[i]!.start < line) {
          enclosing = active[i];
          break;
        }
      }
      const next = enclosing ?? anchors[cursor];
      if (next) addLeading(next.node, comment.text);
      else ast.trailingComments = [...(ast.trailingComments ?? []), comment.text];
    }
    return;
  }

  for (const comment of comments) {
    const line = comment.span.start.line;
    if (!comment.ownLine) {
      const owner = findLastAnchor(anchors, (a) => a.start <= line && line <= a.end);
      attachSameLineComment(ast, owner, comment.text);
      continue;
    }
    const enclosing = findLastAnchor(anchors, (a) => a.start < line && line <= a.end);
    const next = enclosing ?? anchors.find((a) => a.start > line);
    if (next) addLeading(next.node, comment.text);
    else ast.trailingComments = [...(ast.trailingComments ?? []), comment.text];
  }
}

type Commented = { comments?: JikuComments };

function commentTexts(comments: JikuComments | undefined): string[] {
  if (!comments) return [];
  return [
    ...(comments.leading ?? []),
    ...(comments.trailing !== undefined ? [comments.trailing] : []),
  ];
}

function prependLeading(node: Commented, texts: readonly string[]): void {
  if (texts.length === 0) return;
  node.comments = {
    ...node.comments,
    leading: [...texts, ...(node.comments?.leading ?? [])],
  };
}

function blockHasComments(block: JikuBlockNode): boolean {
  if (block.comments) return true;
  for (const stmt of block.statements) {
    if (stmt.comments) return true;
  }
  for (const section of block.sections) {
    if (section.comments) return true;
    for (const stmt of section.statements) {
      if (stmt.comments) return true;
    }
  }
  return false;
}

function hasAnyComments(ast: JikuDocumentAst): boolean {
  if (ast.header?.comments) return true;
  if (ast.trailingComments && ast.trailingComments.length > 0) return true;
  for (const prop of ast.properties) {
    if (prop.comments) return true;
  }
  for (const block of ast.blocks) {
    if (blockHasComments(block)) return true;
  }
  return false;
}

/** Queues source nodes by key so repeated keys match in source order. */
function queueByKey<T>(items: readonly T[], keyOf: (item: T) => string) {
  const queues = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const queue = queues.get(key);
    if (queue) queue.push(item);
    else queues.set(key, [item]);
  }
  return {
    take(key: string): T | undefined {
      return queues.get(key)?.shift();
    },
    rest(): T[] {
      return [...queues.values()].flat();
    },
  };
}

function statementKey(stmt: JikuStatement): string {
  return formatJikuStatement(stmt);
}

/**
 * Moves comments from matched source statements to target statements.
 * Returns the comment texts that found no target statement.
 */
function transferStatements(
  source: readonly JikuStatement[],
  target: readonly JikuStatement[],
): string[] {
  const commented = source.filter((s) => s.comments);
  if (commented.length === 0) return [];
  const queue = queueByKey(commented, statementKey);
  for (const stmt of target) {
    const match = queue.take(statementKey(stmt));
    if (match?.comments) stmt.comments = { ...match.comments };
  }
  return queue.rest().flatMap((stmt) => commentTexts(stmt.comments));
}

function blockComments(block: JikuBlockNode): string[] {
  return [
    ...commentTexts(block.comments),
    ...block.statements.flatMap((s) => commentTexts(s.comments)),
    ...block.sections.flatMap((section) => [
      ...commentTexts(section.comments),
      ...section.statements.flatMap((s) => commentTexts(s.comments)),
    ]),
  ];
}

function transferBlock(source: JikuBlockNode, target: JikuBlockNode): void {
  if (!blockHasComments(source)) return;
  if (source.comments) target.comments = { ...source.comments };
  const orphans = transferStatements(source.statements, target.statements);
  if (source.sections.some((section) => section.comments || section.statements.some((s) => s.comments))) {
    const sourceSections = assignSectionKeys(source.sections);
    const targetSections = assignSectionKeys(target.sections);
    const byKey = new Map(sourceSections.map((s) => [s.key, s.section]));
    for (const { key, section } of targetSections) {
      const match = byKey.get(key);
      if (!match) continue;
      byKey.delete(key);
      if (match.comments) section.comments = { ...match.comments };
      prependLeading(
        section,
        transferStatements(match.statements, section.statements),
      );
    }
    for (const section of byKey.values()) {
      orphans.push(
        ...commentTexts(section.comments),
        ...section.statements.flatMap((s) => commentTexts(s.comments)),
      );
    }
  }
  if (orphans.length > 0) {
    target.comments = {
      ...target.comments,
      leading: [...(target.comments?.leading ?? []), ...orphans],
    };
  }
}

/**
 * Copies comments from a parsed source AST onto an AST that was rebuilt from
 * the same document (for example by Layer 2 canonical output).
 *
 * Nodes are matched by identity: the header, document properties by key path,
 * blocks by type and id, sections by their diff identity, and statements by
 * their canonical text. A comment whose node no longer exists moves to the
 * leading comments of the nearest container that still exists.
 */
export function transferJikuComments(
  source: JikuDocumentAst,
  target: JikuDocumentAst,
): void {
  if (!hasAnyComments(source)) return;
  const orphans: string[] = [];
  if (source.header?.comments) {
    if (target.header) target.header.comments = { ...source.header.comments };
    else orphans.push(...commentTexts(source.header.comments));
  }
  const commentedProps = source.properties.filter((p) => p.comments);
  if (commentedProps.length > 0) {
    const properties = queueByKey(commentedProps, (p) => p.key.join("."));
    for (const prop of target.properties) {
      const match = properties.take(prop.key.join("."));
      if (match?.comments) prop.comments = { ...match.comments };
    }
    orphans.push(...properties.rest().flatMap((p) => commentTexts(p.comments)));
  }

  if (source.blocks.some(blockHasComments)) {
    const blocks = queueByKey(source.blocks, (b) => `${b.type}#${b.id}`);
    for (const block of target.blocks) {
      const match = blocks.take(`${block.type}#${block.id}`);
      if (match) transferBlock(match, block);
    }
    orphans.push(...blocks.rest().flatMap(blockComments));
  }

  if (orphans.length > 0) {
    const first = target.header ?? target.properties[0] ?? target.blocks[0];
    if (first) prependLeading(first, orphans);
    else target.trailingComments = [...orphans];
  }
  if (source.trailingComments?.length) {
    target.trailingComments = [
      ...(target.trailingComments ?? []),
      ...source.trailingComments,
    ];
  }
}
