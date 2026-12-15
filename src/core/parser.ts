import { attachJikuComments } from "./comments";
import { type JikuToken, type JikuTokenKind, lexJiku } from "./lexer";
import type {
  JikuBlockNode,
  JikuDiagnostic,
  JikuDocumentHeader,
  JikuEdgeEndpoint,
  JikuEdgeStatement,
  JikuObjectValue,
  JikuParseResult,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuPropertyStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuValue,
} from "./types";

const MAX_NESTING_DEPTH = 64;

function spanOf(start: JikuSpan, end: JikuSpan): JikuSpan {
  return { start: start.start, end: end.end };
}

class JikuParser {
  private readonly tokens: JikuToken[];
  private readonly eofToken: JikuToken;
  private readonly diagnostics: JikuDiagnostic[];
  private cursor = 0;
  private nestingDepth = 0;

  constructor(tokens: JikuToken[], lexDiagnostics: JikuDiagnostic[]) {
    this.tokens = tokens;
    this.eofToken = tokens[tokens.length - 1] ?? {
      kind: "eof",
      value: "",
      span: {
        start: { line: 1, col: 1, offset: 0 },
        end: { line: 1, col: 1, offset: 0 },
      },
    };
    this.diagnostics = [...lexDiagnostics];
  }

  private peek(delta = 0): JikuToken {
    return this.tokens[this.cursor + delta] ?? this.eofToken;
  }

  private advance(): JikuToken {
    const tok = this.peek();
    if (tok.kind !== "eof") this.cursor += 1;
    return tok;
  }

  private at(kind: JikuTokenKind, delta = 0): boolean {
    return this.peek(delta).kind === kind;
  }

  private isEof(): boolean {
    return this.at("eof");
  }

  private isLineEnd(): boolean {
    return this.at("newline") || this.at("eof");
  }

  private skipNewlines(): void {
    while (this.at("newline")) this.advance();
  }

  private skipToNextLine(): void {
    while (!this.at("newline") && !this.at("eof")) {
      this.advance();
    }
    if (this.at("newline")) this.advance();
  }

  private addError(code: string, message: string, span: JikuSpan): void {
    this.diagnostics.push({ code, severity: "error", message, span });
  }

  private expect(
    kind: JikuTokenKind,
    code: string,
    message: string,
  ): JikuToken | null {
    if (this.at(kind)) return this.advance();
    this.addError(code, message, this.peek().span);
    return null;
  }

  private expectLineEnd(): void {
    if (this.isLineEnd()) {
      if (this.at("newline")) this.advance();
      return;
    }
    const unexpected = this.peek();
    this.addError(
      "JIKU_PARSE_TRAILING_TOKENS",
      `行末に不要なトークンがあります: ${unexpected.value}`,
      unexpected.span,
    );
    this.skipToNextLine();
  }

  private isAdjacentDouble(kind: JikuTokenKind, delta = 0): boolean {
    const first = this.peek(delta);
    const second = this.peek(delta + 1);
    return (
      first.kind === kind &&
      second.kind === kind &&
      first.span.end.offset === second.span.start.offset
    );
  }

  private isPropertyLineStart(): boolean {
    let d = 0;
    const first = this.peek(d);
    if (first.kind !== "ident" && first.kind !== "string") return false;
    d += 1;
    while (this.peek(d).kind === "dot") {
      const next = this.peek(d + 1);
      if (next.kind !== "ident" && next.kind !== "string") return false;
      d += 2;
    }
    return this.peek(d).kind === "eq";
  }

  private hasEdgeOpOnLine(): boolean {
    for (let d = 0; ; d += 1) {
      const tok = this.peek(d);
      if (tok.kind === "newline" || tok.kind === "eof") return false;
      if (tok.kind === "arrow" || tok.kind === "dash2") return true;
      if (tok.kind === "lbrace") return false;
    }
  }

  private parseDottedIdent(): { value: string; span: JikuSpan } | null {
    const first = this.expect(
      "ident",
      "JIKU_PARSE_IDENT",
      "識別子を指定してください。",
    );
    if (!first) return null;
    let value = first.value;
    let end = first.span;
    while (this.at("dot") && this.at("ident", 1)) {
      this.advance(); // .
      const part = this.advance();
      value += `.${part.value}`;
      end = part.span;
    }
    return { value, span: spanOf(first.span, end) };
  }

  private parseKeyPath(): { segments: string[]; span: JikuSpan } | null {
    const first = this.peek();
    if (first.kind !== "ident" && first.kind !== "string") {
      this.addError(
        "JIKU_PARSE_KEY",
        "属性キーには識別子または文字列を指定してください。",
        first.span,
      );
      return null;
    }
    this.advance();
    const segments: string[] = [first.value];
    let end = first.span;
    while (this.at("dot")) {
      this.advance();
      const seg = this.peek();
      if (seg.kind !== "ident" && seg.kind !== "string") {
        this.addError(
          "JIKU_PARSE_KEY_SEGMENT",
          "ドット（.）の後ろには識別子または文字列キーを指定してください。",
          seg.span,
        );
        return null;
      }
      this.advance();
      segments.push(seg.value);
      end = seg.span;
    }
    return { segments, span: spanOf(first.span, end) };
  }

  private parseStringLiteral(code: string, message: string): JikuToken | null {
    if (this.at("string")) {
      return this.advance();
    }
    this.addError(code, message, this.peek().span);
    return null;
  }

  private skipNestedStructure(
    openKind: JikuTokenKind,
    closeKind: JikuTokenKind,
  ): void {
    let depth = 0;
    while (!this.isEof()) {
      const tok = this.advance();
      if (tok.kind === openKind) depth += 1;
      else if (tok.kind === closeKind) {
        depth -= 1;
        if (depth <= 0) break;
      }
    }
  }

  private parseInlineObject(): JikuObjectValue | null {
    if (this.nestingDepth >= MAX_NESTING_DEPTH) {
      this.addError(
        "JIKU_PARSE_MAX_DEPTH",
        `値のネストが上限（${MAX_NESTING_DEPTH}階層）を超えています。`,
        this.peek().span,
      );
      this.skipNestedStructure("lbrace", "rbrace");
      return null;
    }
    const open = this.expect(
      "lbrace",
      "JIKU_PARSE_OBJECT_OPEN",
      "オブジェクト開始の { を指定してください。",
    );
    if (!open) return null;

    this.nestingDepth += 1;
    try {
      const entries: JikuPropertyEntry[] = [];
      this.skipNewlines();

      while (!this.at("rbrace") && !this.isEof()) {
        const key = this.parseKeyPath();
        if (!key) {
          while (
            !this.at("comma") &&
            !this.at("rbrace") &&
            !this.at("newline") &&
            !this.isEof()
          ) {
            this.advance();
          }
          if (this.at("comma")) this.advance();
          this.skipNewlines();
          continue;
        }
        if (
          !this.expect(
            "eq",
            "JIKU_PARSE_OBJECT_EQ",
            "オブジェクト属性のキーと値の間には = を指定してください。",
          )
        ) {
          while (
            !this.at("comma") &&
            !this.at("rbrace") &&
            !this.at("newline") &&
            !this.isEof()
          ) {
            this.advance();
          }
          if (this.at("comma")) this.advance();
          this.skipNewlines();
          continue;
        }
        const value = this.parseValue();
        if (value) {
          entries.push({
            key: key.segments,
            value,
            span: value.span ? spanOf(key.span, value.span) : key.span,
          });
        }
        this.skipNewlines();
        if (this.at("comma")) {
          this.advance();
          this.skipNewlines();
        } else if (!this.at("rbrace")) {
          this.addError(
            "JIKU_PARSE_OBJECT_SEP",
            "オブジェクトの各項目はカンマ（,）で区切ってください。",
            this.peek().span,
          );
          break;
        }
      }

      const close = this.expect(
        "rbrace",
        "JIKU_PARSE_OBJECT_CLOSE",
        "オブジェクトの閉じ括弧 } が不足しています。",
      );
      return {
        kind: "object",
        entries,
        span: close ? spanOf(open.span, close.span) : open.span,
      };
    } finally {
      this.nestingDepth -= 1;
    }
  }

  private parseList(): JikuValue | null {
    if (this.nestingDepth >= MAX_NESTING_DEPTH) {
      this.addError(
        "JIKU_PARSE_MAX_DEPTH",
        `値のネストが上限（${MAX_NESTING_DEPTH}階層）を超えています。`,
        this.peek().span,
      );
      this.skipNestedStructure("lbracket", "rbracket");
      return null;
    }
    const open = this.expect(
      "lbracket",
      "JIKU_PARSE_LIST_OPEN",
      "リスト開始の [ を指定してください。",
    );
    if (!open) return null;

    this.nestingDepth += 1;
    try {
      const items: JikuValue[] = [];
      this.skipNewlines();

      while (!this.at("rbracket") && !this.isEof()) {
        const value = this.parseValue();
        if (!value) {
          while (
            !this.at("comma") &&
            !this.at("rbracket") &&
            !this.at("newline") &&
            !this.isEof()
          ) {
            this.advance();
          }
        } else {
          items.push(value);
        }
        this.skipNewlines();
        if (this.at("comma")) {
          this.advance();
          this.skipNewlines();
        } else if (!this.at("rbracket")) {
          this.addError(
            "JIKU_PARSE_LIST_SEP",
            "リストの要素はカンマ（,）で区切ってください。",
            this.peek().span,
          );
          break;
        }
      }

      const close = this.expect(
        "rbracket",
        "JIKU_PARSE_LIST_CLOSE",
        "リストの閉じ括弧 ] が不足しています。",
      );
      return {
        kind: "list",
        items,
        span: close ? spanOf(open.span, close.span) : open.span,
      };
    } finally {
      this.nestingDepth -= 1;
    }
  }

  private parseTuple(): JikuValue | null {
    if (this.nestingDepth >= MAX_NESTING_DEPTH) {
      this.addError(
        "JIKU_PARSE_MAX_DEPTH",
        `値のネストが上限（${MAX_NESTING_DEPTH}階層）を超えています。`,
        this.peek().span,
      );
      this.skipNestedStructure("lparen", "rparen");
      return null;
    }
    const open = this.expect(
      "lparen",
      "JIKU_PARSE_TUPLE_OPEN",
      "タプル開始の ( を指定してください。",
    );
    if (!open) return null;

    this.nestingDepth += 1;
    try {
      const items: JikuValue[] = [];
      this.skipNewlines();

      while (!this.at("rparen") && !this.isEof()) {
        const value = this.parseValue();
        if (value) items.push(value);
        this.skipNewlines();
        if (this.at("comma")) {
          this.advance();
          this.skipNewlines();
        } else if (!this.at("rparen")) {
          this.addError(
            "JIKU_PARSE_TUPLE_SEP",
            "タプルの要素はカンマ（,）で区切ってください。",
            this.peek().span,
          );
          break;
        }
      }

      const close = this.expect(
        "rparen",
        "JIKU_PARSE_TUPLE_CLOSE",
        "タプルの閉じ括弧 ) が不足しています。",
      );
      return {
        kind: "tuple",
        items,
        span: close ? spanOf(open.span, close.span) : open.span,
      };
    } finally {
      this.nestingDepth -= 1;
    }
  }

  private parseValue(): JikuValue | null {
    const tok = this.peek();
    switch (tok.kind) {
      case "string":
        this.advance();
        return { kind: "string", value: tok.value, span: tok.span };
      case "raw_string":
        this.advance();
        return {
          kind: "string",
          value: tok.value,
          raw: true,
          lang: tok.lang,
          span: tok.span,
        };
      case "number": {
        this.advance();
        const num = Number(tok.value);
        if (!Number.isFinite(num)) {
          this.addError(
            "JIKU_PARSE_NUMBER",
            `有効な数値ではありません: ${tok.value}`,
            tok.span,
          );
          return null;
        }
        if (this.at("dotdot") || this.at("dotdot_lt")) {
          const opTok = this.advance();
          const maxTok = this.peek();
          if (maxTok.kind !== "number") {
            this.addError(
              "JIKU_PARSE_VALUE",
              `範囲の上限に数値を期待しましたが予期しないトークンです: ${maxTok.value || maxTok.kind}`,
              maxTok.span,
            );
            return null;
          }
          this.advance();
          const maxNum = Number(maxTok.value);
          if (!Number.isFinite(maxNum)) {
            this.addError(
              "JIKU_PARSE_NUMBER",
              `有効な数値ではありません: ${maxTok.value}`,
              maxTok.span,
            );
            return null;
          }
          return {
            kind: "range",
            min: num,
            max: maxNum,
            exclusive: opTok.kind === "dotdot_lt",
            span: spanOf(tok.span, maxTok.span),
          };
        }
        return { kind: "number", value: num, span: tok.span };
      }
      case "lt":
      case "lte":
      case "gt":
      case "gte":
      case "neq": {
        const opTok = this.advance();
        const op = opTok.value as "<" | "<=" | ">" | ">=" | "!=";
        const rhs = this.parseValue();
        if (
          !rhs ||
          (rhs.kind !== "number" &&
            rhs.kind !== "string" &&
            rhs.kind !== "boolean" &&
            rhs.kind !== "symbol")
        ) {
          if (rhs) {
            this.addError(
              "JIKU_PARSE_VALUE",
              `比較述語 ${op} の右辺には数値・文字列・真偽値・シンボルを指定してください。`,
              rhs.span ?? opTok.span,
            );
          }
          return null;
        }
        return {
          kind: "predicate",
          op,
          value: rhs,
          span: spanOf(opTok.span, rhs.span ?? opTok.span),
        };
      }
      case "ref":
        this.advance();
        return { kind: "ref", value: tok.value, span: tok.span };
      case "question": {
        this.advance();
        let note: string | undefined;
        let end = tok.span;
        if (this.at("string")) {
          const noteTok = this.advance();
          note = noteTok.value;
          end = noteTok.span;
        }
        return { kind: "tbd", note, span: spanOf(tok.span, end) };
      }
      case "ident": {
        if (
          (tok.value === "true" ||
            tok.value === "false" ||
            tok.value === "null") &&
          !this.at("dot", 1)
        ) {
          this.advance();
          if (tok.value === "null") {
            return { kind: "null", span: tok.span };
          }
          return {
            kind: "boolean",
            value: tok.value === "true",
            span: tok.span,
          };
        }
        const sym = this.parseDottedIdent();
        return sym
          ? { kind: "symbol", value: sym.value, span: sym.span }
          : null;
      }
      case "lbracket":
        return this.parseList();
      case "lparen":
        return this.parseTuple();
      case "lbrace":
        return this.parseInlineObject();
      default:
        this.addError(
          "JIKU_PARSE_VALUE",
          `値を期待しましたが予期しないトークンです: ${tok.value || tok.kind}`,
          tok.span,
        );
        return null;
    }
  }

  private parseDocumentHeader(): JikuDocumentHeader | null {
    const open = this.advance(); // [
    this.advance(); // "spec"
    let keyTok: JikuToken | null = null;
    if (this.at("ident")) {
      keyTok = this.advance();
    } else {
      this.addError(
        "JIKU_PARSE_SPEC_KEY",
        "[spec ...] には英字始まりの仕様キーを指定してください。",
        this.peek().span,
      );
      this.skipToNextLine();
      return null;
    }
    const close = this.expect(
      "rbracket",
      "JIKU_PARSE_HEADER_CLOSE",
      "[spec ...] の閉じ括弧 ] が不足しています。",
    );
    const titleTok = this.parseStringLiteral(
      "JIKU_PARSE_SPEC_TITLE",
      '[spec KEY] の後ろにページタイトル（"..."）を指定してください。',
    );
    let attrs: JikuObjectValue | undefined;
    let end = titleTok?.span ?? close?.span ?? open.span;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) end = attrs.span;
    }
    this.expectLineEnd();
    if (!keyTok || !titleTok) return null;
    return {
      specKey: keyTok.value,
      title: titleTok.value,
      ...(attrs ? { attrs } : {}),
      span: spanOf(open.span, end),
    };
  }

  private parseBlockHeader(): JikuBlockNode | null {
    const open = this.advance(); // first [
    this.advance(); // second [
    const typeStart = this.expect(
      "ident",
      "JIKU_PARSE_BLOCK_TYPE",
      "[[block_type #id]] のブロック種別を指定してください。",
    );
    // Dotted types such as x-acme.gantt namespace extension blocks.
    let typeTok: { value: string; span: JikuSpan } | null = typeStart;
    while (typeTok && this.at("dot") && this.at("ident", 1)) {
      this.advance(); // .
      const part = this.advance();
      typeTok = {
        value: `${typeTok.value}.${part.value}`,
        span: spanOf(typeTok.span, part.span),
      };
    }
    let idStr = "";
    let end = typeTok?.span ?? open.span;
    if (this.at("hash")) {
      this.advance();
      const idPart = this.parseDottedIdent();
      if (idPart) {
        idStr = idPart.value;
        end = idPart.span;
      }
    } else {
      this.addError(
        "JIKU_PARSE_BLOCK_ID",
        "[[block_type #id]] には #id 形式でブロック ID を指定してください。",
        this.peek().span,
      );
    }
    if (this.isAdjacentDouble("rbracket")) {
      this.advance();
      end = this.advance().span;
    } else {
      this.addError(
        "JIKU_PARSE_BLOCK_CLOSE",
        "ブロック宣言の閉じ括弧 ]] が不足しています。",
        this.peek().span,
      );
      while (!this.at("rbracket") && !this.isLineEnd()) this.advance();
      while (this.at("rbracket")) end = this.advance().span;
    }

    const titleTok = this.parseStringLiteral(
      "JIKU_PARSE_BLOCK_TITLE",
      'ブロック宣言の後ろに見出し（"..."）を指定してください。',
    );
    if (titleTok) end = titleTok.span;

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) end = attrs.span;
    }
    this.expectLineEnd();
    if (!typeTok || !idStr) return null;
    return {
      type: typeTok.value,
      id: idStr,
      title: titleTok?.value ?? "",
      ...(attrs ? { attrs } : {}),
      statements: [],
      sections: [],
      span: spanOf(open.span, end),
    };
  }

  private parseSectionHeader(): JikuSectionNode | null {
    const open = this.advance(); // [
    let kind: string | undefined;
    let id: string | undefined;
    let key: string | undefined;

    if (this.at("ident")) {
      kind = this.advance().value;
    }
    if (this.at("hash")) {
      this.advance();
      const idPart = this.parseDottedIdent();
      if (idPart) id = idPart.value;
    } else if (this.at("string")) {
      key = this.advance().value;
    }

    if (!kind && !id && key === undefined) {
      this.addError(
        "JIKU_PARSE_SECTION_EMPTY",
        "セクション宣言 [] の中身が空です。",
        open.span,
      );
    }

    const close = this.expect(
      "rbracket",
      "JIKU_PARSE_SECTION_CLOSE",
      "セクション宣言の閉じ括弧 ] が不足しています。",
    );
    let end = close?.span ?? open.span;

    let title: string | undefined;
    if (this.at("string")) {
      const titleTok = this.advance();
      title = titleTok.value;
      end = titleTok.span;
    }

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) end = attrs.span;
    }
    this.expectLineEnd();
    return {
      ...(kind !== undefined ? { kind } : {}),
      ...(id !== undefined ? { id } : {}),
      ...(key !== undefined ? { key } : {}),
      ...(title !== undefined ? { title } : {}),
      ...(attrs ? { attrs } : {}),
      statements: [],
      span: spanOf(open.span, end),
    };
  }

  private parseProperty(): JikuPropertyStatement | null {
    const key = this.parseKeyPath();
    if (!key) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "eq",
        "JIKU_PARSE_PROP_EQ",
        "属性代入には = を指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const value = this.parseValue();
    if (!value) {
      this.skipToNextLine();
      return null;
    }
    this.expectLineEnd();
    return {
      kind: "property",
      key: key.segments,
      value,
      span: value.span ? spanOf(key.span, value.span) : key.span,
    };
  }

  private parseJoinItem(): { id: string; exit?: string } | null {
    const idTok = this.peek();
    if (idTok.kind !== "ident" && idTok.kind !== "string") {
      this.addError(
        "JIKU_PARSE_EDGE_NODE",
        "エッジの起点ノード ID または文字列を指定してください。",
        idTok.span,
      );
      return null;
    }
    this.advance();
    let exit: string | undefined;
    if (this.at("colon")) {
      this.advance();
      const exitTok = this.peek();
      if (exitTok.kind === "ident" || exitTok.kind === "string") {
        this.advance();
        exit = exitTok.value;
      } else {
        this.addError(
          "JIKU_PARSE_EDGE_EXIT",
          "終了条件（: の後ろ）には識別子または文字列を指定してください。",
          exitTok.span,
        );
        return null;
      }
    }
    return exit !== undefined ? { id: idTok.value, exit } : { id: idTok.value };
  }

  private parseEdge(): JikuEdgeStatement | null {
    const startSpan = this.peek().span;
    let from: JikuEdgeEndpoint;

    if (this.at("star")) {
      this.advance();
      from = { kind: "wildcard" };
    } else {
      const firstItem = this.parseJoinItem();
      if (!firstItem) {
        this.skipToNextLine();
        return null;
      }
      if (this.at("amp") || this.at("pipe")) {
        const opKind = this.peek().kind as "amp" | "pipe";
        const op: "all" | "any" = opKind === "amp" ? "all" : "any";
        const items = [firstItem];
        while (this.at("amp") || this.at("pipe")) {
          const nextOp = this.peek();
          if (nextOp.kind !== opKind) {
            this.addError(
              "JIKU_PARSE_JOIN_MIXED",
              "1 つの合流条件で &（AND）と |（OR）を混在させることはできません。",
              nextOp.span,
            );
            this.skipToNextLine();
            return null;
          }
          this.advance();
          const item = this.parseJoinItem();
          if (!item) {
            this.skipToNextLine();
            return null;
          }
          items.push(item);
        }
        from = { kind: "join", op, items };
      } else if (firstItem.exit !== undefined) {
        from = { kind: "join", op: "all", items: [firstItem] };
      } else {
        from = { kind: "node", value: firstItem.id };
      }
    }

    const opTok = this.peek();
    let op: "->" | "--";
    if (opTok.kind === "arrow") {
      this.advance();
      op = "->";
    } else if (opTok.kind === "dash2") {
      this.advance();
      op = "--";
    } else {
      this.addError(
        "JIKU_PARSE_EDGE_ARROW",
        "エッジ演算子 -> または -- を指定してください。",
        opTok.span,
      );
      this.skipToNextLine();
      return null;
    }

    let to: JikuEdgeEndpoint;
    let endSpan: JikuSpan;
    const toTok = this.peek();
    if (toTok.kind === "ref") {
      this.advance();
      to = { kind: "ref", value: toTok.value };
      endSpan = toTok.span;
    } else if (toTok.kind === "ident" || toTok.kind === "string") {
      this.advance();
      to = { kind: "node", value: toTok.value };
      endSpan = toTok.span;
    } else {
      this.addError(
        "JIKU_PARSE_EDGE_TO",
        "エッジの遷移先にはノード ID・文字列・または &参照 を指定してください。",
        toTok.span,
      );
      this.skipToNextLine();
      return null;
    }

    let label: string | undefined;
    if (this.at("colon")) {
      this.advance();
      const labelTok = this.peek();
      if (labelTok.kind === "string" || labelTok.kind === "ident") {
        this.advance();
        label = labelTok.value;
        endSpan = labelTok.span;
      } else {
        this.addError(
          "JIKU_PARSE_EDGE_LABEL",
          "エッジのラベル（: の後ろ）には文字列または識別子を指定してください。",
          labelTok.span,
        );
        this.skipToNextLine();
        return null;
      }
    }

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }

    this.expectLineEnd();
    return {
      kind: "edge",
      op,
      from,
      to,
      ...(label !== undefined ? { label } : {}),
      ...(attrs ? { attrs } : {}),
      span: spanOf(startSpan, endSpan),
    };
  }

  private parsePipeSeparator(
    open: JikuToken,
  ): JikuPipeSeparatorStatement | null {
    let leftCount = 0;
    let rightCount: number | undefined;
    let endSpan = open.span;
    let closed = false;

    while (!this.isLineEnd()) {
      const dash = this.expect(
        "dash3",
        "JIKU_PARSE_PIPE_SEP_CELL",
        "パイプ表の区切り行の各列には --- を指定してください。",
      );
      if (!dash) {
        this.skipToNextLine();
        return null;
      }
      if (rightCount === undefined) leftCount += 1;
      else rightCount += 1;
      endSpan = dash.span;

      if (this.at("pipe")) {
        const p = this.advance();
        endSpan = p.span;
        if (this.isLineEnd()) {
          closed = true;
          break;
        }
        continue;
      }
      if (this.at("fat_arrow")) {
        if (rightCount !== undefined) {
          this.addError(
            "JIKU_PARSE_PIPE_ARROW_DUP",
            "パイプ行内で => は 1 回のみ使用できます。",
            this.peek().span,
          );
          this.skipToNextLine();
          return null;
        }
        const arrow = this.advance();
        endSpan = arrow.span;
        rightCount = 0;
        if (this.at("pipe")) {
          const p = this.advance();
          endSpan = p.span;
          if (this.isLineEnd()) {
            closed = true;
            break;
          }
          this.addError(
            "JIKU_PARSE_PIPE_TRAILING",
            "パイプ区切り行の閉じ | の後ろには文字を記述できません。",
            this.peek().span,
          );
          this.skipToNextLine();
          return null;
        }
        continue;
      }
      this.addError(
        "JIKU_PARSE_PIPE_CLOSE",
        "パイプ区切り行の列間は |（または =>）で区切り、行末を | で閉じてください。",
        this.peek().span,
      );
      this.skipToNextLine();
      return null;
    }

    if (!closed) {
      this.addError(
        "JIKU_PARSE_PIPE_CLOSE",
        "パイプ行の末尾は | で閉じてください。",
        endSpan,
      );
      this.skipToNextLine();
      return null;
    }
    this.expectLineEnd();
    return {
      kind: "pipe_sep",
      leftCount,
      ...(rightCount !== undefined ? { rightCount } : {}),
      span: spanOf(open.span, endSpan),
    };
  }

  private parsePipeLine():
    | JikuPipeRowStatement
    | JikuPipeSeparatorStatement
    | null {
    const open = this.advance(); // leading "|"
    if (this.isLineEnd() || this.at("pipe")) {
      this.addError(
        "JIKU_PARSE_PIPE_EMPTY",
        "パイプ行には 1 つ以上のセルを指定してください。",
        open.span,
      );
      this.skipToNextLine();
      return null;
    }

    if (this.at("dash3")) {
      return this.parsePipeSeparator(open);
    }

    const cells: JikuValue[] = [];
    let outcomes: JikuValue[] | undefined;
    let attrs: JikuObjectValue | undefined;
    let endSpan = open.span;
    let closed = false;
    let pendingValue: JikuValue | null = null;

    while (!this.isLineEnd() || pendingValue !== null) {
      if (pendingValue === null && this.at("raw_string")) {
        this.addError(
          "JIKU_PARSE_VALUE",
          "パイプ行のセル直下に生テキストフェンスは記述できません。改行は \\n でエスケープしてください。",
          this.peek().span,
        );
        this.skipToNextLine();
        return null;
      }
      const val = pendingValue ?? this.parseValue();
      pendingValue = null;
      if (!val) {
        this.skipToNextLine();
        return null;
      }
      if (outcomes === undefined) cells.push(val);
      else outcomes.push(val);
      if (val.span) endSpan = val.span;

      if (this.at("fat_arrow")) {
        if (outcomes !== undefined) {
          this.addError(
            "JIKU_PARSE_PIPE_ARROW_DUP",
            "パイプ行内で => は 1 回のみ使用できます。",
            this.peek().span,
          );
          this.skipToNextLine();
          return null;
        }
        const arrow = this.advance();
        endSpan = arrow.span;
        outcomes = [];
        if (this.at("pipe")) {
          const p = this.advance();
          endSpan = p.span;
          if (this.isLineEnd()) {
            closed = true;
            break;
          }
          if (this.at("lbrace")) {
            const parsedObj = this.parseInlineObject();
            if (!parsedObj) {
              this.skipToNextLine();
              return null;
            }
            attrs = parsedObj;
            if (parsedObj.span) endSpan = parsedObj.span;
            closed = true;
            break;
          }
          this.addError(
            "JIKU_PARSE_PIPE_TRAILING",
            "パイプ行の閉じ | の後ろには { ... } 属性のみ記述できます。",
            this.peek().span,
          );
          this.skipToNextLine();
          return null;
        }
        continue;
      }

      if (this.at("pipe")) {
        const p = this.advance();
        endSpan = p.span;
        if (this.isLineEnd()) {
          closed = true;
          break;
        }
        if (this.at("lbrace")) {
          // Disambiguate trailing `{ reason = "..." }` after closing `|` vs an object cell `| { a = 1 } |`.
          const objStartLine = this.peek().span.start.line;
          const diagBefore = this.diagnostics.length;
          const parsedObj = this.parseInlineObject();
          if (!parsedObj || this.diagnostics.length > diagBefore) {
            if (this.peek().span.start.line === objStartLine) {
              this.skipToNextLine();
            }
            return null;
          }
          if (this.at("pipe") || this.at("fat_arrow")) {
            pendingValue = parsedObj;
            continue;
          }
          attrs = parsedObj;
          if (parsedObj.span) endSpan = parsedObj.span;
          closed = true;
          break;
        }
        continue;
      }

      this.addError(
        "JIKU_PARSE_PIPE_CLOSE",
        "パイプ行のセル間は |（または =>）で区切り、行末を | で閉じてください。",
        this.peek().span,
      );
      this.skipToNextLine();
      return null;
    }

    if (!closed) {
      this.addError(
        "JIKU_PARSE_PIPE_CLOSE",
        "パイプ行の末尾は | で閉じてください。",
        endSpan,
      );
      this.skipToNextLine();
      return null;
    }

    this.expectLineEnd();
    return {
      kind: "pipe_row",
      cells,
      ...(outcomes !== undefined ? { outcomes } : {}),
      ...(attrs ? { attrs } : {}),
      span: spanOf(open.span, endSpan),
    };
  }

  private parseStatement(): JikuStatement | null {
    const tok = this.peek();

    // Pipe table row / separator: | "a" | "b" | or | --- | --- | or | "c1" => "o1" |
    if (tok.kind === "pipe") {
      return this.parsePipeLine();
    }

    // Wildcard edge: * -> state : "event"
    if (tok.kind === "star") {
      return this.parseEdge();
    }

    // Property assignment: key = value | a.b = value | "200".desc = "..."
    if (this.isPropertyLineStart()) {
      return this.parseProperty();
    }

    // Directed or undirected edge / job trigger join: a -> b | a -- b | a & b -> c
    if (
      (tok.kind === "ident" || tok.kind === "string") &&
      this.hasEdgeOpOnLine()
    ) {
      return this.parseEdge();
    }

    // `a--b` lexes as one identifier because identifiers may contain `--`
    // (for example `home--screen`). Point users at the spaced edge form.
    const edgeHint =
      tok.kind === "ident" && tok.value.includes("--")
        ? "（無向エッジは a -- b のように -- の前後に空白を入れてください）"
        : "";
    this.addError(
      "JIKU_PARSE_STATEMENT",
      `解釈できない文です: ${tok.value || tok.kind}${edgeHint}`,
      tok.span,
    );
    this.skipToNextLine();
    return null;
  }

  parse(): JikuParseResult {
    const startPos = this.peek().span.start;
    let header: JikuDocumentHeader | undefined;
    const properties: JikuPropertyStatement[] = [];
    const blocks: JikuBlockNode[] = [];
    let currentBlock: JikuBlockNode | null = null;
    let currentSection: JikuSectionNode | null = null;

    this.skipNewlines();

    while (!this.isEof()) {
      // Block header: [[type #id]] "Title"
      if (this.isAdjacentDouble("lbracket")) {
        const block = this.parseBlockHeader();
        if (block) {
          blocks.push(block);
          currentBlock = block;
          currentSection = null;
        }
        this.skipNewlines();
        continue;
      }

      // Document header: [spec KEY] "Title"
      if (
        this.at("lbracket") &&
        this.at("ident", 1) &&
        this.peek(1).value === "spec" &&
        currentBlock === null &&
        header === undefined &&
        properties.length === 0
      ) {
        header = this.parseDocumentHeader() ?? undefined;
        this.skipNewlines();
        continue;
      }

      // Section header inside a block: [kind #id | "key"] "Title"
      if (this.at("lbracket")) {
        if (!currentBlock) {
          this.addError(
            "JIKU_PARSE_STRAY_SECTION",
            "ブロック宣言（[[type #id]]）より前に子セクション宣言を記述できません。",
            this.peek().span,
          );
          this.skipToNextLine();
          this.skipNewlines();
          continue;
        }
        const section = this.parseSectionHeader();
        if (section) {
          currentBlock.sections.push(section);
          currentSection = section;
        }
        this.skipNewlines();
        continue;
      }

      // Regular statement
      const stmt = this.parseStatement();
      if (stmt) {
        if (currentSection) {
          currentSection.statements.push(stmt);
        } else if (currentBlock) {
          currentBlock.statements.push(stmt);
        } else if (stmt.kind === "property") {
          properties.push(stmt);
        } else {
          this.addError(
            "JIKU_PARSE_TOPLEVEL_STMT",
            "文書ヘッダ領域には属性代入（key = value）のみ記述できます。",
            stmt.span ?? this.peek().span,
          );
        }
      }
      this.skipNewlines();
    }

    const endPos = this.peek().span.end;
    return {
      ast: {
        ...(header ? { header } : {}),
        properties,
        blocks,
        span: { start: startPos, end: endPos },
      },
      diagnostics: this.diagnostics,
    };
  }
}

export function parseJikuCore(source: string): JikuParseResult {
  const { tokens, diagnostics, comments } = lexJiku(source);
  const parser = new JikuParser(tokens, diagnostics);
  const result = parser.parse();
  attachJikuComments(result.ast, comments);
  return result;
}
