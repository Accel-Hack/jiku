import { lexJiku } from "./lexer";
import type {
  JikuBlockNode,
  JikuComments,
  JikuColumnStatement,
  JikuDocumentAst,
  JikuEdgeEndpoint,
  JikuEdgeStatement,
  JikuForeignKeyStatement,
  JikuIndexStatement,
  JikuJourneyStatement,
  JikuObjectValue,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuRelationStatement,
  JikuSectionNode,
  JikuStatement,
  JikuStateStatement,
  JikuValue,
} from "./types";

const BARE_IDENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const RESERVED_IDENT_VALUES = new Set(["true", "false", "null"]);
const BARE_COL_TYPE_PATTERN = /^[A-Za-z0-9_.,()[\] -]+$/;

function canFormatBareColType(dataType: string): boolean {
  if (!dataType || dataType.trim() !== dataType) return false;
  if (!BARE_COL_TYPE_PATTERN.test(dataType)) return false;
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < dataType.length; i += 1) {
    const ch = dataType[i] ?? "";
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) return false;
    } else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") {
      bracketDepth -= 1;
      if (bracketDepth < 0) return false;
    }
  }
  if (parenDepth !== 0 || bracketDepth !== 0) return false;
  return lexJiku(dataType).diagnostics.length === 0;
}

export function isBareIdent(value: string): boolean {
  return BARE_IDENT_PATTERN.test(value) && !RESERVED_IDENT_VALUES.has(value);
}

export function formatKeySegment(segment: string): string {
  return isBareIdent(segment) ? segment : JSON.stringify(segment);
}

function formatKeyPath(segments: readonly string[]): string {
  return segments.map(formatKeySegment).join(".");
}

function formatNodeToken(value: string): string {
  return isBareIdent(value) ? value : JSON.stringify(value);
}

// Unicode mode matches individual surrogate code points and skips valid pairs.
const unpairedSurrogate = /[\uD800-\uDFFF]/u;

function formatRawString(value: string, lang?: string): string {
  if (value.includes("\r") || unpairedSurrogate.test(value)) {
    return JSON.stringify(value);
  }
  let maxQuotes = 2;
  for (const line of value.split("\n")) {
    const trimmedRight = line.replace(/[ \t]+$/, "");
    if (/^"{3,}$/.test(trimmedRight) && trimmedRight.length > maxQuotes) {
      maxQuotes = trimmedRight.length;
    }
  }
  const fence = '"'.repeat(maxQuotes + 1);
  const header = lang ? `${fence}${lang}` : fence;
  if (value === "") {
    return `${header}\n${fence}`;
  }
  return `${header}\n${value}\n${fence}`;
}

function isSimpleInlineValue(val: JikuValue): boolean {
  switch (val.kind) {
    case "number":
    case "boolean":
    case "null":
    case "symbol":
    case "ref":
    case "tbd":
      return true;
    case "string":
      return !val.value.includes("\n") && val.value.length <= 48;
    default:
      return false;
  }
}

export function formatJikuValue(
  val: JikuValue,
  options: { indent?: number; inline?: boolean } = {},
): string {
  const indent = options.indent ?? 0;
  const inline = options.inline ?? false;
  const pad = " ".repeat(indent);
  const childPad = " ".repeat(indent + 2);

  switch (val.kind) {
    case "string":
      if (!inline && (val.raw || val.value.includes("\n"))) {
        return formatRawString(val.value, val.lang);
      }
      return JSON.stringify(val.value);
    case "number":
      return String(val.value);
    case "boolean":
      return val.value ? "true" : "false";
    case "null":
      return "null";
    case "tbd":
      return val.note !== undefined ? `? ${JSON.stringify(val.note)}` : "?";
    case "ref":
      return `&${val.value}`;
    case "symbol":
      return val.value;
    case "tuple":
      return `(${val.items.map((item) => formatJikuValue(item, { inline: true })).join(", ")})`;
    case "list": {
      if (val.items.length === 0) return "[]";
      const allSimple = val.items.every(isSimpleInlineValue);
      const compact =
        inline ||
        (allSimple &&
          val.items.every((item) => item.kind !== "string") &&
          val.items.length <= 8);
      if (compact) {
        return `[${val.items.map((item) => formatJikuValue(item, { inline: true })).join(", ")}]`;
      }
      // Single-line list of short strings when inline or <= 4 short items with total length <= 72
      if (allSimple && val.items.length <= 4) {
        const oneLine = `[${val.items.map((item) => formatJikuValue(item, { inline: true })).join(", ")}]`;
        if (oneLine.length <= 72) return oneLine;
      }
      const lines = val.items.map(
        (item) =>
          `${childPad}${formatJikuValue(item, { indent: indent + 2, inline: item.kind === "string" })},`,
      );
      return `[\n${lines.join("\n")}\n${pad}]`;
    }
    case "object":
      return formatJikuObject(val, { indent, inline });
  }
}

function formatEntry(
  entry: JikuPropertyEntry,
  options: { indent: number; inline: boolean },
): string {
  return `${formatKeyPath(entry.key)} = ${formatJikuValue(entry.value, options)}`;
}

export function formatJikuObject(
  obj: JikuObjectValue,
  options: { indent?: number; inline?: boolean } = {},
): string {
  const indent = options.indent ?? 0;
  const inline = options.inline ?? false;
  if (obj.entries.length === 0) return "{}";
  if (inline) {
    const parts = obj.entries.map((entry) =>
      formatEntry(entry, { indent, inline: true }),
    );
    return `{ ${parts.join(", ")} }`;
  }
  const pad = " ".repeat(indent);
  const childPad = " ".repeat(indent + 2);
  const lines = obj.entries.map(
    (entry) =>
      `${childPad}${formatEntry(entry, { indent: indent + 2, inline: entry.value.kind === "string" })},`,
  );
  return `{\n${lines.join("\n")}\n${pad}}`;
}

function formatEdgeEndpoint(endpoint: JikuEdgeEndpoint): string {
  switch (endpoint.kind) {
    case "wildcard":
      return "*";
    case "node":
      return formatNodeToken(endpoint.value);
    case "ref":
      return `&${endpoint.value}`;
    case "join": {
      const sep = endpoint.op === "all" ? " & " : " | ";
      return endpoint.items
        .map((item) => {
          const base = formatNodeToken(item.id);
          if (item.exit === undefined || item.exit === "success") {
            return base;
          }
          return `${base}:${formatNodeToken(item.exit)}`;
        })
        .join(sep);
    }
  }
}

function formatEdgeStatement(stmt: JikuEdgeStatement): string {
  let out = `${formatEdgeEndpoint(stmt.from)} ${stmt.op} ${formatEdgeEndpoint(stmt.to)}`;
  if (stmt.label !== undefined) {
    out += ` : ${JSON.stringify(stmt.label)}`;
  }
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatRelationStatement(stmt: JikuRelationStatement): string {
  let out = `${formatNodeToken(stmt.from)} (${stmt.fromCount}) -- (${stmt.toCount}) ${formatNodeToken(stmt.to)} : ${JSON.stringify(stmt.label)}`;
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatColumnStatement(stmt: JikuColumnStatement): string {
  const marker = stmt.nullable ? "?" : "!";
  const typeText = canFormatBareColType(stmt.dataType)
    ? stmt.dataType
    : JSON.stringify(stmt.dataType);
  let out = `col ${stmt.name} : ${typeText}${marker}`;
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  if (stmt.description !== undefined) {
    out += ` ${JSON.stringify(stmt.description)}`;
  }
  return out;
}

function formatIndexStatement(stmt: JikuIndexStatement): string {
  let out = `index ${stmt.name}`;
  if (stmt.columns) {
    out += ` (${stmt.columns.join(", ")})`;
  } else if (stmt.expression !== undefined) {
    out += ` expr ${JSON.stringify(stmt.expression)}`;
  }
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatFkStatement(stmt: JikuForeignKeyStatement): string {
  let out = `fk (${stmt.columns.join(", ")}) -> ${stmt.targetTable}(${stmt.targetColumns.join(", ")})`;
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatStateStatement(stmt: JikuStateStatement): string {
  let out = `state ${formatNodeToken(stmt.name)} ${JSON.stringify(stmt.description)}`;
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatJourneyStatement(stmt: JikuJourneyStatement): string {
  let out = `journey #${stmt.id} ${JSON.stringify(stmt.title)} : ${stmt.steps.join(" -> ")}`;
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatPipeRowStatement(stmt: JikuPipeRowStatement): string {
  const left = stmt.cells
    .map((cell) => formatJikuValue(cell, { inline: true }))
    .join(" | ");
  let out: string;
  if (stmt.outcomes !== undefined) {
    if (stmt.outcomes.length === 0) {
      out = `| ${left} => |`;
    } else {
      const right = stmt.outcomes
        .map((cell) => formatJikuValue(cell, { inline: true }))
        .join(" | ");
      out = `| ${left} => ${right} |`;
    }
  } else {
    out = `| ${left} |`;
  }
  if (stmt.attrs && stmt.attrs.entries.length > 0) {
    out += ` ${formatJikuObject(stmt.attrs, { inline: true })}`;
  }
  return out;
}

function formatPipeSeparatorStatement(
  stmt: JikuPipeSeparatorStatement,
): string {
  const left = Array.from({ length: stmt.leftCount }, () => "---").join(" | ");
  if (stmt.rightCount !== undefined) {
    if (stmt.rightCount === 0) {
      return `| ${left} => |`;
    }
    const right = Array.from({ length: stmt.rightCount }, () => "---").join(
      " | ",
    );
    return `| ${left} => ${right} |`;
  }
  return `| ${left} |`;
}

export function formatJikuStatement(stmt: JikuStatement): string {
  switch (stmt.kind) {
    case "property":
      return `${formatKeyPath(stmt.key)} = ${formatJikuValue(stmt.value, { indent: 0, inline: false })}`;
    case "edge":
      return formatEdgeStatement(stmt);
    case "relation":
      return formatRelationStatement(stmt);
    case "column":
      return formatColumnStatement(stmt);
    case "index":
      return formatIndexStatement(stmt);
    case "fk":
      return formatFkStatement(stmt);
    case "state":
      return formatStateStatement(stmt);
    case "crud":
      return `crud ${stmt.entries.map((e) => `${e.resource} : ${formatNodeToken(e.operations)}`).join(", ")}`;
    case "perm":
      return `perm ${stmt.role} = ${formatNodeToken(stmt.level)}`;
    case "journey":
      return formatJourneyStatement(stmt);
    case "pipe_row":
      return formatPipeRowStatement(stmt);
    case "pipe_sep":
      return formatPipeSeparatorStatement(stmt);
  }
}

function commentLines(comments: JikuComments | undefined): string[] {
  return (comments?.leading ?? []).map((text) => `//${text}`);
}

/**
 * Writes a node with its comments: leading comments above it and the trailing
 * comment at the end of its line. A trailing comment on a multi-line node is
 * written above it, because a comment cannot follow every closing delimiter.
 */
function withComments(text: string, comments: JikuComments | undefined): string[] {
  const lines = commentLines(comments);
  const trailing = comments?.trailing;
  if (trailing === undefined) return [...lines, text];
  if (text.includes("\n")) return [...lines, `//${trailing}`, text];
  return [...lines, `${text} //${trailing}`];
}

function formatSectionHeader(section: JikuSectionNode): string {
  const inside: string[] = [];
  if (section.kind) inside.push(section.kind);
  if (section.id) inside.push(`#${section.id}`);
  else if (section.key !== undefined) inside.push(JSON.stringify(section.key));

  let header = `[${inside.join(" ")}]`;
  if (section.title !== undefined) {
    header += ` ${JSON.stringify(section.title)}`;
  }
  if (section.attrs && section.attrs.entries.length > 0) {
    header += ` ${formatJikuObject(section.attrs, { inline: true })}`;
  }
  return header;
}

export function formatJikuBlockNode(block: JikuBlockNode): string {
  const lines: string[] = [];
  let header = `[[${block.type} #${block.id}]] ${JSON.stringify(block.title)}`;
  if (block.attrs && block.attrs.entries.length > 0) {
    header += ` ${formatJikuObject(block.attrs, { inline: true })}`;
  }
  lines.push(...withComments(header, block.comments));

  for (const stmt of block.statements) {
    lines.push(...withComments(formatJikuStatement(stmt), stmt.comments));
  }

  let prevSectionHadBody = block.statements.length > 0;
  let prevSectionKind: string | undefined;

  for (const section of block.sections) {
    const hasBody = section.statements.length > 0 || section.comments !== undefined;
    const isConsecutiveCompact =
      !hasBody &&
      !prevSectionHadBody &&
      prevSectionKind !== undefined &&
      prevSectionKind === section.kind;

    if (!isConsecutiveCompact) {
      lines.push("");
    }
    lines.push(...withComments(formatSectionHeader(section), section.comments));
    for (const stmt of section.statements) {
      lines.push(...withComments(formatJikuStatement(stmt), stmt.comments));
    }
    prevSectionHadBody = hasBody;
    prevSectionKind = section.kind;
  }

  return lines.join("\n");
}

export function formatJikuCore(ast: JikuDocumentAst): string {
  const chunks: string[] = [];

  if (ast.header || ast.properties.length > 0) {
    const headerLines: string[] = [];
    if (ast.header) {
      let line = `[spec ${ast.header.specKey}] ${JSON.stringify(ast.header.title)}`;
      if (ast.header.attrs && ast.header.attrs.entries.length > 0) {
        line += ` ${formatJikuObject(ast.header.attrs, { inline: true })}`;
      }
      headerLines.push(...withComments(line, ast.header.comments));
    }
    for (const prop of ast.properties) {
      headerLines.push(...withComments(formatJikuStatement(prop), prop.comments));
    }
    chunks.push(headerLines.join("\n"));
  }

  for (const block of ast.blocks) {
    chunks.push(formatJikuBlockNode(block));
  }

  if (ast.trailingComments?.length) {
    chunks.push(ast.trailingComments.map((text) => `//${text}`).join("\n"));
  }

  return chunks.length > 0 ? `${chunks.join("\n\n")}\n` : "";
}
