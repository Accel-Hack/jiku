import type { JikuDiagnostic, JikuPosition, JikuSpan } from "./types";

/** Closed set of Layer 1 lexical token kinds. */
export const JIKU_TOKEN_KINDS = [
  "lbracket",
  "rbracket",
  "lbrace",
  "rbrace",
  "lparen",
  "rparen",
  "eq",
  "colon",
  "comma",
  "dot",
  "hash",
  "star",
  "question",
  "amp",
  "pipe",
  "arrow",
  "fat_arrow",
  "dash2",
  "dash3",
  "lt",
  "lte",
  "gt",
  "gte",
  "neq",
  "dotdot",
  "dotdot_lt",
  "string",
  "raw_string",
  "number",
  "ident",
  "ref",
  "newline",
  "eof",
] as const;

export type JikuTokenKind = (typeof JIKU_TOKEN_KINDS)[number];

export type JikuToken = {
  kind: JikuTokenKind;
  value: string;
  lang?: string;
  span: JikuSpan;
};

/** A `//` comment. `text` is everything after `//` with trailing whitespace removed. */
export type JikuComment = {
  text: string;
  span: JikuSpan;
  /** True when no token precedes the comment on its line. */
  ownLine: boolean;
};

export type LexResult = {
  tokens: JikuToken[];
  diagnostics: JikuDiagnostic[];
  comments: JikuComment[];
};

function isIdentStart(ch: string): boolean {
  return (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || ch === "_";
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isHexDigit(ch: string): boolean {
  return (
    (ch >= "0" && ch <= "9") ||
    (ch >= "a" && ch <= "f") ||
    (ch >= "A" && ch <= "F")
  );
}

function normalizeJikuSource(source: string): string {
  // Strip optional leading UTF-8 BOM and normalize CRLF/CR -> LF so lexer offsets match parser slices.
  const withoutBom = source.startsWith("\ufeff") ? source.slice(1) : source;
  if (!withoutBom.includes("\r")) return withoutBom;
  return withoutBom.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

export function lexJiku(source: string): LexResult {
  return lexNormalizedJiku(normalizeJikuSource(source));
}

function lexNormalizedJiku(input: string): LexResult {
  const tokens: JikuToken[] = [];
  const diagnostics: JikuDiagnostic[] = [];
  const comments: JikuComment[] = [];

  const len = input.length;
  const ident = /[A-Za-z_](?:[A-Za-z0-9_]|-(?!>))*/y;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: C0 controls and DEL terminate Jiku references.
  const ref = /&[^\x00-\x20\x7f,\]}){|"']+/y;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: handle raw C0 controls individually for precise diagnostics.
  const plainString = /[^"\\\x00-\x1f]+/y;

  let offset = 0;
  let line = 1;
  let col = 1;

  const pos = (): JikuPosition => ({ line, col, offset });

  const advance = (): string => {
    const ch = input[offset] ?? "";
    offset += 1;
    if (ch === "\n") {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
    return ch;
  };

  const peek = (delta = 0): string => input[offset + delta] ?? "";

  // These runs contain no newlines. Scan in the regexp engine and retain UTF-16 offsets.
  const takeRun = (pattern: RegExp): string => {
    pattern.lastIndex = offset;
    const match = pattern.exec(input);
    if (!match) return "";
    col += match[0].length;
    offset = pattern.lastIndex;
    return match[0];
  };

  const takeLine = (): string => {
    const start = offset;
    const newline = input.indexOf("\n", offset);
    offset = newline < 0 ? len : newline;
    col += offset - start;
    return input.slice(start, offset);
  };

  const pushToken = (
    kind: JikuTokenKind,
    value: string,
    start: JikuPosition,
    end: JikuPosition,
    lang?: string,
  ) => {
    tokens.push(
      lang !== undefined
        ? { kind, value, lang, span: { start, end } }
        : { kind, value, span: { start, end } },
    );
  };

  const pushError = (code: string, message: string, start: JikuPosition) => {
    diagnostics.push({
      code,
      severity: "error",
      message,
      span: { start, end: pos() },
    });
  };

  while (offset < len) {
    const ch = peek();

    // Horizontal whitespace
    if (ch === " " || ch === "\t") {
      advance();
      continue;
    }

    // Newline
    if (ch === "\n") {
      const start = pos();
      advance();
      pushToken("newline", "\n", start, pos());
      continue;
    }

    // Line comment: // ...
    if (ch === "/" && peek(1) === "/") {
      const start = pos();
      const last = tokens.at(-1);
      const ownLine =
        last === undefined ||
        last.kind === "newline" ||
        last.span.end.line < start.line;
      const text = takeLine().slice(2).trimEnd();
      comments.push({ text, span: { start, end: pos() }, ownLine });
      continue;
    }

    const start = pos();

    // Multi-char punctuation
    if (ch === "-" && peek(1) === ">") {
      advance();
      advance();
      pushToken("arrow", "->", start, pos());
      continue;
    }
    if (ch === "=" && peek(1) === ">") {
      advance();
      advance();
      pushToken("fat_arrow", "=>", start, pos());
      continue;
    }
    if (ch === "-" && peek(1) === "-") {
      if (peek(2) === "-") {
        let dashes = "";
        while (peek() === "-") {
          dashes += advance();
        }
        pushToken("dash3", dashes, start, pos());
        continue;
      }
      advance();
      advance();
      pushToken("dash2", "--", start, pos());
      continue;
    }
    if (ch === "<") {
      advance();
      if (peek() === "=") {
        advance();
        pushToken("lte", "<=", start, pos());
      } else {
        pushToken("lt", "<", start, pos());
      }
      continue;
    }
    if (ch === ">") {
      advance();
      if (peek() === "=") {
        advance();
        pushToken("gte", ">=", start, pos());
      } else {
        pushToken("gt", ">", start, pos());
      }
      continue;
    }
    if (ch === "!" && peek(1) === "=") {
      advance();
      advance();
      pushToken("neq", "!=", start, pos());
      continue;
    }
    if (ch === "." && peek(1) === ".") {
      advance();
      advance();
      if (peek() === "<") {
        advance();
        pushToken("dotdot_lt", "..<", start, pos());
      } else {
        pushToken("dotdot", "..", start, pos());
      }
      continue;
    }

    // String or raw fenced string ("""...""")
    if (ch === '"') {
      if (peek(1) === '"' && peek(2) === '"') {
        let fenceLen = 0;
        while (peek() === '"') {
          advance();
          fenceLen += 1;
        }
        let lang = "";
        while (
          offset < len &&
          peek() !== "\n" &&
          peek() !== " " &&
          peek() !== "\t"
        ) {
          lang += advance();
        }
        while (offset < len && (peek() === " " || peek() === "\t")) {
          advance();
        }
        if (offset < len && peek() !== "\n") {
          pushError(
            "JIKU_LEX_FENCE_HEADER",
            "生テキストフェンス開始行には言語ヒント以外の文字を記述できません。",
            start,
          );
          while (offset < len && peek() !== "\n") advance();
        }
        if (peek() === "\n") advance();

        const fenceMarker = '"'.repeat(fenceLen);
        const bodyLines: string[] = [];
        let closed = false;

        while (offset < len) {
          const rawLine = takeLine();
          const trimmedRight = rawLine.replace(/[ \t]+$/, "");
          if (trimmedRight === fenceMarker) {
            closed = true;
            break;
          }
          bodyLines.push(rawLine);
          if (peek() === "\n") advance();
        }

        if (!closed) {
          pushError(
            "JIKU_LEX_UNTERMINATED_FENCE",
            `生テキストフェンス（${fenceMarker}）が閉じられていません。`,
            start,
          );
        }
        pushToken(
          "raw_string",
          bodyLines.join("\n"),
          start,
          pos(),
          lang || undefined,
        );
        continue;
      }

      // Standard single-line quoted string
      advance(); // consume opening "
      let str = "";
      let closed = false;
      while (offset < len) {
        const c = peek();
        if (c === "\n") {
          break;
        }
        if (c === '"') {
          advance();
          closed = true;
          break;
        }
        if (c === "\\") {
          const escStart = pos();
          advance();
          if (offset >= len || peek() === "\n") {
            pushError(
              "JIKU_LEX_UNTERMINATED_ESCAPE",
              "文字列内のエスケープシーケンスが途中で終了しています。",
              escStart,
            );
            break;
          }
          const esc = advance();
          switch (esc) {
            case '"':
              str += '"';
              break;
            case "\\":
              str += "\\";
              break;
            case "/":
              str += "/";
              break;
            case "b":
              str += "\b";
              break;
            case "f":
              str += "\f";
              break;
            case "n":
              str += "\n";
              break;
            case "r":
              str += "\r";
              break;
            case "t":
              str += "\t";
              break;
            case "u": {
              let hex = "";
              for (let i = 0; i < 4; i += 1) {
                const h = peek();
                if (!isHexDigit(h)) break;
                hex += advance();
              }
              if (hex.length !== 4) {
                pushError(
                  "JIKU_LEX_INVALID_UNICODE",
                  "Unicode エスケープは \\uXXXX（4桁の16進数）で指定してください。",
                  escStart,
                );
              } else {
                str += String.fromCharCode(Number.parseInt(hex, 16));
              }
              break;
            }
            default:
              pushError(
                "JIKU_LEX_INVALID_ESCAPE",
                `未対応のエスケープシーケンスです: \\${esc}`,
                escStart,
              );
              str += esc;
          }
          continue;
        }
        if (c.charCodeAt(0) < 0x20) {
          const ctrlStart = pos();
          const codeHex = c.charCodeAt(0).toString(16).padStart(4, "0");
          advance();
          pushError(
            "JIKU_LEX_CONTROL_CHAR",
            `文字列リテラル内に生の制御文字（\\u${codeHex}）は記述できません。エスケープシーケンスを使用してください。`,
            ctrlStart,
          );
          continue;
        }
        str += takeRun(plainString);
      }
      if (!closed) {
        pushError(
          "JIKU_LEX_UNTERMINATED_STRING",
          '文字列リテラルが閉じられていません（" が不足しています）。',
          start,
        );
      }
      pushToken("string", str, start, pos());
      continue;
    }

    // Reference literal (&SPEC#id, &#local, &code:..., &asset:...) vs AND operator (&)
    if (ch === "&") {
      if (isIdentStart(peek(1)) || (peek(1) === "#" && isIdentStart(peek(2)))) {
        const body = takeRun(ref).slice(1);
        pushToken("ref", body, start, pos());
      } else {
        advance();
        pushToken("amp", "&", start, pos());
      }
      continue;
    }

    // Number (positive or negative)
    if (isDigit(ch) || (ch === "-" && isDigit(peek(1)))) {
      let raw = "";
      if (ch === "-") raw += advance();
      const intStart = raw.length;
      while (offset < len && isDigit(peek())) {
        raw += advance();
      }
      const intPart = raw.slice(intStart);
      if (peek() === "." && isDigit(peek(1))) {
        raw += advance();
        while (offset < len && isDigit(peek())) {
          raw += advance();
        }
      }
      if (peek() === "e" || peek() === "E") {
        const expNext = peek(1);
        const expNext2 = peek(2);
        if (
          isDigit(expNext) ||
          ((expNext === "+" || expNext === "-") && isDigit(expNext2))
        ) {
          raw += advance();
          if (peek() === "+" || peek() === "-") raw += advance();
          while (offset < len && isDigit(peek())) {
            raw += advance();
          }
        }
      }
      if (intPart.length > 1 && intPart.startsWith("0")) {
        pushError(
          "JIKU_LEX_LEADING_ZERO",
          `数値リテラルに先頭ゼロは使用できません: ${raw}`,
          start,
        );
      }
      pushToken("number", raw, start, pos());
      continue;
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const value = takeRun(ident);
      pushToken("ident", value, start, pos());
      continue;
    }

    // Single-char tokens
    advance();
    switch (ch) {
      case "[":
        pushToken("lbracket", "[", start, pos());
        break;
      case "]":
        pushToken("rbracket", "]", start, pos());
        break;
      case "{":
        pushToken("lbrace", "{", start, pos());
        break;
      case "}":
        pushToken("rbrace", "}", start, pos());
        break;
      case "(":
        pushToken("lparen", "(", start, pos());
        break;
      case ")":
        pushToken("rparen", ")", start, pos());
        break;
      case "=":
        pushToken("eq", "=", start, pos());
        break;
      case ":":
        pushToken("colon", ":", start, pos());
        break;
      case ",":
        pushToken("comma", ",", start, pos());
        break;
      case ".":
        pushToken("dot", ".", start, pos());
        break;
      case "#":
        pushToken("hash", "#", start, pos());
        break;
      case "*":
        pushToken("star", "*", start, pos());
        break;
      case "?":
        pushToken("question", "?", start, pos());
        break;
      case "|":
        pushToken("pipe", "|", start, pos());
        break;
      default:
        pushError(
          "JIKU_LEX_UNEXPECTED_CHAR",
          `予期しない文字です: ${JSON.stringify(ch)}`,
          start,
        );
        break;
    }
  }

  const end = pos();
  pushToken("eof", "", end, end);
  return { tokens, diagnostics, comments };
}
