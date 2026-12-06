export type SqlToken = {
  kind: "word" | "string" | "paren" | "punct";
  raw: string;
  upper: string;
};

type SqlQuote = "'" | '"' | "`" | "[";

function isSqlQuoteOpen(ch: string): ch is SqlQuote {
  return ch === "'" || ch === '"' || ch === "`" || ch === "[";
}

function isPgEscapeStringStart(source: string, quoteIndex: number): boolean {
  if (quoteIndex <= 0) return false;
  const prev = source[quoteIndex - 1];
  if (prev !== "E" && prev !== "e") return false;
  const before = quoteIndex >= 2 ? source[quoteIndex - 2] : undefined;
  return before === undefined || !/[A-Za-z0-9_$]/.test(before);
}

/**
 * Advances past a SQL string literal or quoted identifier starting at `startIndex`
 * (which must point at `'`, `"`, `` ` ``, or `[`) and returns the index right after
 * the closing delimiter (or `source.length` if unterminated).
 */
function advanceSqlQuoted(source: string, startIndex: number): number {
  const open = source[startIndex];
  if (!open || !isSqlQuoteOpen(open)) return startIndex + 1;
  const close = open === "[" ? "]" : open;
  const escapeBackslash =
    open === "'" && isPgEscapeStringStart(source, startIndex);
  let i = startIndex + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === close) {
      if (close !== "]" && source[i + 1] === close) {
        i += 2;
        continue;
      }
      return i + 1;
    }
    if (escapeBackslash && ch === "\\" && i + 1 < source.length) {
      i += 2;
      continue;
    }
    i += 1;
  }
  return source.length;
}

export function stripSqlCommentsAndSplitStatements(source: string): string[] {
  const statements: string[] = [];
  let current = "";
  let i = 0;
  let parenDepth = 0;

  while (i < source.length) {
    const ch = source[i] ?? "";
    const next = source[i + 1];

    if (ch === "-" && next === "-") {
      while (i < source.length && source[i] !== "\n") i += 1;
      current += " ";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === "*" && source[i + 1] === "/")
      ) {
        i += 1;
      }
      i = Math.min(i + 2, source.length);
      current += " ";
      continue;
    }
    if (isSqlQuoteOpen(ch)) {
      const end = advanceSqlQuoted(source, i);
      current += source.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      i += 1;
      continue;
    }
    if (ch === ";" && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

export function splitTopLevelComma(body: string): string[] {
  const parts: string[] = [];
  let current = "";
  let parenDepth = 0;
  let i = 0;

  while (i < body.length) {
    const ch = body[i] ?? "";
    if (isSqlQuoteOpen(ch)) {
      const end = advanceSqlQuoted(body, i);
      current += body.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      i += 1;
      continue;
    }
    if (ch === "," && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

export function extractBalancedParen(
  input: string,
  openIndex: number,
): { inner: string; endIndex: number } | null {
  if (input[openIndex] !== "(") return null;
  let depth = 0;
  let i = openIndex;

  while (i < input.length) {
    const ch = input[i] ?? "";
    if (isSqlQuoteOpen(ch)) {
      i = advanceSqlQuoted(input, i);
      continue;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return {
          inner: input.slice(openIndex + 1, i),
          endIndex: i,
        };
      }
    }
    i += 1;
  }
  return null;
}

export function extractTrailingWhere(trailing: string): string | undefined {
  let depth = 0;
  let i = 0;

  while (i < trailing.length) {
    const ch = trailing[i] ?? "";
    if (isSqlQuoteOpen(ch)) {
      i = advanceSqlQuoted(trailing, i);
      continue;
    }
    if (ch === "(") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (depth === 0) {
      const prev = i > 0 ? trailing[i - 1] : undefined;
      if (
        (prev === undefined || /\s|\)/.test(prev)) &&
        /^WHERE(?=\s)/i.test(trailing.slice(i))
      ) {
        const predicate = trailing.slice(i + 5).trim();
        return predicate || undefined;
      }
    }
    i += 1;
  }
  return undefined;
}

export function unquoteSqlIdent(raw: string): string {
  const trimmed = raw.trim();
  // Drop schema qualifier (e.g. public.users, "public"."users")
  let cur = "";
  let quote: '"' | "`" | "[" | null = null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i] ?? "";
    if (quote) {
      const close = quote === "[" ? "]" : quote;
      if (ch === close) {
        if (quote !== "[" && trimmed[i + 1] === close) {
          cur += close;
          i += 1;
        } else {
          quote = null;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "`" || ch === "[") {
      quote = ch;
      continue;
    }
    if (ch === ".") {
      cur = "";
      continue;
    }
    cur += ch;
  }
  return cur.trim();
}

function scanQualifiedIdentTail(clause: string, start: number): number {
  let j = start;
  while (clause[j] === ".") {
    j += 1;
    const ch = clause[j];
    if (ch === '"' || ch === "`" || ch === "[") {
      j = advanceSqlQuoted(clause, j);
    } else {
      while (j < clause.length && /[A-Za-z0-9_$]/.test(clause[j] ?? "")) {
        j += 1;
      }
    }
  }
  return j;
}

export function tokenizeSqlClause(clause: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  while (i < clause.length) {
    const ch = clause[i] ?? "";
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    const isPgEscape = (ch === "E" || ch === "e") && clause[i + 1] === "'";
    if (ch === "'" || isPgEscape) {
      const end = advanceSqlQuoted(clause, isPgEscape ? i + 1 : i);
      const raw = clause.slice(i, end);
      tokens.push({ kind: "string", raw, upper: raw.toUpperCase() });
      i = end;
      continue;
    }
    if (ch === '"' || ch === "`" || ch === "[") {
      const end = scanQualifiedIdentTail(clause, advanceSqlQuoted(clause, i));
      const raw = clause.slice(i, end);
      tokens.push({ kind: "word", raw, upper: raw.toUpperCase() });
      i = end;
      continue;
    }
    if (ch === "(") {
      const balanced = extractBalancedParen(clause, i);
      if (!balanced) {
        const raw = clause.slice(i);
        tokens.push({ kind: "paren", raw, upper: raw.toUpperCase() });
        break;
      }
      const raw = clause.slice(i, balanced.endIndex + 1);
      tokens.push({ kind: "paren", raw, upper: raw.toUpperCase() });
      i = balanced.endIndex + 1;
      continue;
    }
    if (/[A-Za-z0-9_$.+-]/.test(ch)) {
      let j = i + 1;
      while (j < clause.length && /[A-Za-z0-9_$]/.test(clause[j] ?? "")) {
        j += 1;
      }
      j = scanQualifiedIdentTail(clause, j);
      const raw = clause.slice(i, j);
      tokens.push({ kind: "word", raw, upper: raw.toUpperCase() });
      i = j;
      continue;
    }
    tokens.push({ kind: "punct", raw: ch, upper: ch });
    i += 1;
  }
  return tokens;
}
