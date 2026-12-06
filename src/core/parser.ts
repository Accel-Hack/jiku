import {
  type JikuToken,
  type JikuTokenKind,
  lexNormalizedJiku,
  normalizeJikuSource,
} from "./lexer";
import type {
  JikuBlockNode,
  JikuColumnStatement,
  JikuCrudStatement,
  JikuDiagnostic,
  JikuDocumentHeader,
  JikuEdgeEndpoint,
  JikuEdgeStatement,
  JikuForeignKeyStatement,
  JikuIndexStatement,
  JikuJourneyStatement,
  JikuObjectValue,
  JikuParseResult,
  JikuPermStatement,
  JikuPipeRowStatement,
  JikuPipeSeparatorStatement,
  JikuPropertyEntry,
  JikuPropertyStatement,
  JikuRelationStatement,
  JikuRowStatement,
  JikuRuleStatement,
  JikuSectionNode,
  JikuSpan,
  JikuStatement,
  JikuStateStatement,
  JikuValue,
} from "./types";

const MAX_NESTING_DEPTH = 64;

function spanOf(start: JikuSpan, end: JikuSpan): JikuSpan {
  return { start: start.start, end: end.end };
}

class JikuParser {
  private readonly tokens: JikuToken[];
  private readonly eofToken: JikuToken;
  private readonly normalizedSource: string;
  private readonly diagnostics: JikuDiagnostic[];
  private cursor = 0;
  private nestingDepth = 0;

  constructor(
    normalizedSource: string,
    tokens: JikuToken[],
    lexDiagnostics: JikuDiagnostic[],
  ) {
    this.normalizedSource = normalizedSource;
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

  private isRuleLineStart(): boolean {
    if (!this.at("lbracket") || this.isAdjacentDouble("lbracket")) return false;
    let depth = 0;
    for (let d = 0; ; d += 1) {
      const tok = this.peek(d);
      if (tok.kind === "eof" || tok.kind === "newline") return false;
      if (tok.kind === "lbracket") depth += 1;
      else if (tok.kind === "rbracket") {
        depth -= 1;
        if (depth === 0) {
          return this.peek(d + 1).kind === "fat_arrow";
        }
      }
    }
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

  private isRelationLineStart(): boolean {
    const first = this.peek(0);
    if (first.kind !== "ident" && first.kind !== "string") return false;
    if (this.peek(1).kind !== "lparen") return false;
    let d = 2;
    while (
      this.peek(d).kind !== "rparen" &&
      this.peek(d).kind !== "newline" &&
      this.peek(d).kind !== "eof"
    ) {
      d += 1;
    }
    if (this.peek(d).kind !== "rparen") return false;
    return this.peek(d + 1).kind === "dash2";
  }

  private hasArrowOnLine(): boolean {
    for (let d = 0; ; d += 1) {
      const tok = this.peek(d);
      if (tok.kind === "newline" || tok.kind === "eof") return false;
      if (tok.kind === "arrow") return true;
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
        return { kind: "number", value: num, span: tok.span };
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
    if (this.at("hash")) {
      this.advance();
      keyTok = this.expect(
        "ident",
        "JIKU_PARSE_SPEC_KEY",
        "[spec ...] には仕様キーを指定してください。",
      );
    } else if (this.at("ident")) {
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
    const typeTok = this.expect(
      "ident",
      "JIKU_PARSE_BLOCK_TYPE",
      "[[block_type #id]] のブロック種別を指定してください。",
    );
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

  private parseCardinality(): string | null {
    const start = this.peek().span;
    let raw = "";
    while (!this.at("rparen") && !this.isLineEnd()) {
      const tok = this.advance();
      raw += tok.value;
    }
    if (!raw) {
      this.addError(
        "JIKU_PARSE_CARDINALITY",
        "多重度（0..1 / 1 / 0..* / 1..*）を指定してください。",
        start,
      );
      return null;
    }
    return raw;
  }

  private parseRelation(): JikuRelationStatement | null {
    const fromTok = this.advance();
    if (
      !this.expect(
        "lparen",
        "JIKU_PARSE_REL_LPAREN",
        "多重度の開始括弧 ( を指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const fromCount = this.parseCardinality();
    if (
      !this.expect(
        "rparen",
        "JIKU_PARSE_REL_RPAREN",
        "多重度の閉じ括弧 ) が不足しています。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "dash2",
        "JIKU_PARSE_REL_DASH",
        "論理関連の演算子 -- を指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "lparen",
        "JIKU_PARSE_REL_LPAREN",
        "右側多重度の開始括弧 ( を指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const toCount = this.parseCardinality();
    if (
      !this.expect(
        "rparen",
        "JIKU_PARSE_REL_RPAREN",
        "右側多重度の閉じ括弧 ) が不足しています。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const toTok = this.peek();
    if (toTok.kind !== "ident" && toTok.kind !== "string") {
      this.addError(
        "JIKU_PARSE_REL_TO",
        "関連先のエンティティ ID を指定してください。",
        toTok.span,
      );
      this.skipToNextLine();
      return null;
    }
    this.advance();
    if (
      !this.expect(
        "colon",
        "JIKU_PARSE_REL_COLON",
        '関連名の前にコロン（:）を指定してください（例: a (1) -- (0..*) b : "発行する"）。',
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const labelTok = this.parseStringLiteral(
      "JIKU_PARSE_REL_LABEL",
      '関連名は文字列（"..."）で指定してください。',
    );
    let attrs: JikuObjectValue | undefined;
    let end = labelTok?.span ?? toTok.span;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) end = attrs.span;
    }
    this.expectLineEnd();
    if (!fromCount || !toCount || !labelTok) return null;
    return {
      kind: "relation",
      from: fromTok.value,
      fromCount,
      to: toTok.value,
      toCount,
      label: labelTok.value,
      ...(attrs ? { attrs } : {}),
      span: spanOf(fromTok.span, end),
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

    if (
      !this.expect(
        "arrow",
        "JIKU_PARSE_EDGE_ARROW",
        "エッジ演算子 -> を指定してください。",
      )
    ) {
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
      from,
      to,
      ...(label !== undefined ? { label } : {}),
      ...(attrs ? { attrs } : {}),
      span: spanOf(startSpan, endSpan),
    };
  }

  private parseRule(): JikuRuleStatement | null {
    const startSpan = this.peek().span;
    const condList = this.parseList();
    if (condList?.kind !== "list") {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "fat_arrow",
        "JIKU_PARSE_RULE_ARROW",
        "判定ルール演算子 => を指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    let outcomes: JikuValue[];
    let endSpan: JikuSpan;
    if (this.at("lbracket")) {
      const outList = this.parseList();
      if (outList?.kind !== "list") {
        this.skipToNextLine();
        return null;
      }
      outcomes = outList.items;
      endSpan = outList.span ?? startSpan;
    } else {
      const single = this.parseValue();
      if (!single) {
        this.skipToNextLine();
        return null;
      }
      outcomes = [single];
      endSpan = single.span ?? startSpan;
    }

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }

    this.expectLineEnd();
    return {
      kind: "rule",
      conditions: condList.items,
      outcomes,
      ...(attrs ? { attrs } : {}),
      span: spanOf(startSpan, endSpan),
    };
  }

  private parseColumn(): JikuColumnStatement | null {
    const kw = this.advance(); // "col"
    const nameTok = this.expect(
      "ident",
      "JIKU_PARSE_COL_NAME",
      "col の後ろにカラム名を指定してください。",
    );
    if (!nameTok) {
      this.skipToNextLine();
      return null;
    }
    const colon = this.expect(
      "colon",
      "JIKU_PARSE_COL_COLON",
      "カラム名と型の間には : を指定してください（例: col id : uuid!）。",
    );
    if (!colon) {
      this.skipToNextLine();
      return null;
    }

    let dataType = "";
    let nullable: boolean | null = null;
    let endSpan = colon.span;

    if (this.at("string")) {
      const typeStr = this.advance();
      dataType = typeStr.value;
      if (this.at("bang")) {
        nullable = false;
        endSpan = this.advance().span;
      } else if (this.at("question")) {
        nullable = true;
        endSpan = this.advance().span;
      } else {
        this.addError(
          "JIKU_PARSE_COL_NULLABLE",
          "col の型末尾には !（NOT NULL）または ?（NULL 可）を指定してください。",
          this.peek().span,
        );
        this.skipToNextLine();
        return null;
      }
    } else {
      const typeStartOffset = this.peek().span.start.offset;
      let parenDepth = 0;
      let bracketDepth = 0;
      let markerTok: JikuToken | null = null;

      while (!this.isLineEnd()) {
        const tok = this.peek();
        if (tok.kind === "lparen") parenDepth += 1;
        else if (tok.kind === "rparen" && parenDepth > 0) parenDepth -= 1;
        else if (tok.kind === "lbracket") bracketDepth += 1;
        else if (tok.kind === "rbracket" && bracketDepth > 0) bracketDepth -= 1;
        else if (
          parenDepth === 0 &&
          bracketDepth === 0 &&
          (tok.kind === "bang" || tok.kind === "question")
        ) {
          markerTok = this.advance();
          break;
        }
        this.advance();
      }

      if (!markerTok) {
        this.addError(
          "JIKU_PARSE_COL_NULLABLE",
          "col の型末尾には !（NOT NULL）または ?（NULL 可）を指定してください。",
          kw.span,
        );
        this.skipToNextLine();
        return null;
      }

      dataType = this.normalizedSource
        .slice(typeStartOffset, markerTok.span.start.offset)
        .trim();
      nullable = markerTok.kind === "question";
      endSpan = markerTok.span;
    }

    if (!dataType) {
      this.addError("JIKU_PARSE_COL_TYPE", "col のデータ型が空です。", kw.span);
      this.skipToNextLine();
      return null;
    }

    let attrs: JikuObjectValue | undefined;
    let description: string | undefined;

    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }
    if (this.at("string")) {
      const descTok = this.advance();
      description = descTok.value;
      endSpan = descTok.span;
    }
    if (!attrs && this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }

    this.expectLineEnd();
    return {
      kind: "column",
      name: nameTok.value,
      dataType,
      nullable,
      ...(description !== undefined ? { description } : {}),
      ...(attrs ? { attrs } : {}),
      span: spanOf(kw.span, endSpan),
    };
  }

  private parseIdentGroup(): { names: string[]; span: JikuSpan } | null {
    const open = this.expect(
      "lparen",
      "JIKU_PARSE_GROUP_OPEN",
      "カラム列の開始括弧 ( を指定してください。",
    );
    if (!open) return null;
    const names: string[] = [];
    while (!this.at("rparen") && !this.isLineEnd()) {
      const colTok = this.expect(
        "ident",
        "JIKU_PARSE_GROUP_IDENT",
        "括弧内にはカラム識別子を指定してください。",
      );
      if (!colTok) break;
      names.push(colTok.value);
      if (this.at("comma")) this.advance();
      else if (!this.at("rparen")) {
        this.addError(
          "JIKU_PARSE_GROUP_SEP",
          "カラム名はカンマ（,）で区切ってください。",
          this.peek().span,
        );
        break;
      }
    }
    const close = this.expect(
      "rparen",
      "JIKU_PARSE_GROUP_CLOSE",
      "カラム列の閉じ括弧 ) が不足しています。",
    );
    return {
      names,
      span: close ? spanOf(open.span, close.span) : open.span,
    };
  }

  private parseIndex(): JikuIndexStatement | null {
    const kw = this.advance(); // "index"
    const nameTok = this.expect(
      "ident",
      "JIKU_PARSE_INDEX_NAME",
      "index の後ろに索引名を指定してください。",
    );
    if (!nameTok) {
      this.skipToNextLine();
      return null;
    }

    let columns: string[] | undefined;
    let expression: string | undefined;
    let endSpan = nameTok.span;

    if (this.at("lparen")) {
      const grp = this.parseIdentGroup();
      if (!grp) {
        this.skipToNextLine();
        return null;
      }
      columns = grp.names;
      endSpan = grp.span;
    } else if (this.at("ident") && this.peek().value === "expr") {
      this.advance(); // "expr"
      const exprTok = this.parseStringLiteral(
        "JIKU_PARSE_INDEX_EXPR",
        '式索引には expr "式" の形式で文字列を指定してください。',
      );
      if (!exprTok) {
        this.skipToNextLine();
        return null;
      }
      expression = exprTok.value;
      endSpan = exprTok.span;
    } else {
      this.addError(
        "JIKU_PARSE_INDEX_BODY",
        'index には (col1, col2) または expr "..." を指定してください。',
        this.peek().span,
      );
      this.skipToNextLine();
      return null;
    }

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }

    this.expectLineEnd();
    return {
      kind: "index",
      name: nameTok.value,
      ...(columns ? { columns } : {}),
      ...(expression !== undefined ? { expression } : {}),
      ...(attrs ? { attrs } : {}),
      span: spanOf(kw.span, endSpan),
    };
  }

  private parseFk(): JikuForeignKeyStatement | null {
    const kw = this.advance(); // "fk"
    const cols = this.parseIdentGroup();
    if (!cols) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "arrow",
        "JIKU_PARSE_FK_ARROW",
        "外部キー定義には -> を指定してください（例: fk (project_id) -> project(id)）。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const targetTable = this.expect(
      "ident",
      "JIKU_PARSE_FK_TARGET",
      "参照先テーブル名を指定してください。",
    );
    if (!targetTable) {
      this.skipToNextLine();
      return null;
    }
    const refs = this.parseIdentGroup();
    if (!refs) {
      this.skipToNextLine();
      return null;
    }

    let attrs: JikuObjectValue | undefined;
    let endSpan = refs.span;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }

    this.expectLineEnd();
    return {
      kind: "fk",
      columns: cols.names,
      targetTable: targetTable.value,
      targetColumns: refs.names,
      ...(attrs ? { attrs } : {}),
      span: spanOf(kw.span, endSpan),
    };
  }

  private parseState(): JikuStateStatement | null {
    const kw = this.advance(); // "state"
    const nameTok = this.peek();
    if (nameTok.kind !== "ident" && nameTok.kind !== "string") {
      this.addError(
        "JIKU_PARSE_STATE_NAME",
        "state の後ろに状態名（識別子または文字列）を指定してください。",
        nameTok.span,
      );
      this.skipToNextLine();
      return null;
    }
    this.advance();
    const descTok = this.parseStringLiteral(
      "JIKU_PARSE_STATE_DESC",
      'state の状態説明を文字列（"..."）で指定してください。',
    );
    if (!descTok) {
      this.skipToNextLine();
      return null;
    }
    let attrs: JikuObjectValue | undefined;
    let endSpan = descTok.span;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }
    this.expectLineEnd();
    return {
      kind: "state",
      name: nameTok.value,
      description: descTok.value,
      ...(attrs ? { attrs } : {}),
      span: spanOf(kw.span, endSpan),
    };
  }

  private parseCrud(): JikuCrudStatement | null {
    const kw = this.advance(); // "crud"
    const entries: Array<{ resource: string; operations: string }> = [];
    let endSpan = kw.span;

    while (!this.isLineEnd()) {
      const resTok = this.expect(
        "ident",
        "JIKU_PARSE_CRUD_RESOURCE",
        "crud の後ろにリソース ID を指定してください。",
      );
      if (!resTok) {
        this.skipToNextLine();
        return null;
      }
      if (
        !this.expect(
          "colon",
          "JIKU_PARSE_CRUD_COLON",
          "リソース ID と CRUD 操作の間には : を指定してください（例: crud invitation : RU）。",
        )
      ) {
        this.skipToNextLine();
        return null;
      }
      const opsTok = this.peek();
      if (opsTok.kind !== "ident" && opsTok.kind !== "string") {
        this.addError(
          "JIKU_PARSE_CRUD_OPS",
          "CRUD 操作（C / R / U / D の組合せ）を指定してください。",
          opsTok.span,
        );
        this.skipToNextLine();
        return null;
      }
      this.advance();
      entries.push({ resource: resTok.value, operations: opsTok.value });
      endSpan = opsTok.span;
      if (this.at("comma")) {
        this.advance();
      } else {
        break;
      }
    }

    if (entries.length === 0) {
      this.addError(
        "JIKU_PARSE_CRUD_EMPTY",
        "crud 文には 1 件以上のリソース操作を指定してください。",
        kw.span,
      );
      this.skipToNextLine();
      return null;
    }
    this.expectLineEnd();
    return {
      kind: "crud",
      entries,
      span: spanOf(kw.span, endSpan),
    };
  }

  private parsePerm(): JikuPermStatement | null {
    const kw = this.advance(); // "perm"
    const roleTok = this.expect(
      "ident",
      "JIKU_PARSE_PERM_ROLE",
      "perm の後ろにロール ID を指定してください。",
    );
    if (!roleTok) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "eq",
        "JIKU_PARSE_PERM_EQ",
        "perm のロールと権限の間には = を指定してください（例: perm admin = allow）。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const levelTok = this.peek();
    if (levelTok.kind !== "ident" && levelTok.kind !== "string") {
      this.addError(
        "JIKU_PARSE_PERM_LEVEL",
        "権限レベル（allow / conditional / deny）を指定してください。",
        levelTok.span,
      );
      this.skipToNextLine();
      return null;
    }
    this.advance();
    this.expectLineEnd();
    return {
      kind: "perm",
      role: roleTok.value,
      level: levelTok.value,
      span: spanOf(kw.span, levelTok.span),
    };
  }

  private parseJourney(): JikuJourneyStatement | null {
    const kw = this.advance(); // "journey"
    if (
      !this.expect(
        "hash",
        "JIKU_PARSE_JOURNEY_HASH",
        "journey の ID は #id 形式で指定してください。",
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const idTok = this.expect(
      "ident",
      "JIKU_PARSE_JOURNEY_ID",
      "journey ID を指定してください。",
    );
    if (!idTok) {
      this.skipToNextLine();
      return null;
    }
    const titleTok = this.parseStringLiteral(
      "JIKU_PARSE_JOURNEY_TITLE",
      'journey の見出しを文字列（"..."）で指定してください。',
    );
    if (!titleTok) {
      this.skipToNextLine();
      return null;
    }
    if (
      !this.expect(
        "colon",
        "JIKU_PARSE_JOURNEY_COLON",
        'journey の経路の前に : を指定してください（例: journey #happy "正常" : a -> b）。',
      )
    ) {
      this.skipToNextLine();
      return null;
    }
    const steps: string[] = [];
    let endSpan = titleTok.span;
    const firstStep = this.expect(
      "ident",
      "JIKU_PARSE_JOURNEY_STEP",
      "journey の開始画面 ID を指定してください。",
    );
    if (!firstStep) {
      this.skipToNextLine();
      return null;
    }
    steps.push(firstStep.value);
    endSpan = firstStep.span;
    while (this.at("arrow")) {
      this.advance();
      const step = this.expect(
        "ident",
        "JIKU_PARSE_JOURNEY_STEP",
        "-> の後ろに遷移先の画面 ID を指定してください。",
      );
      if (!step) {
        this.skipToNextLine();
        return null;
      }
      steps.push(step.value);
      endSpan = step.span;
    }

    let attrs: JikuObjectValue | undefined;
    if (this.at("lbrace")) {
      attrs = this.parseInlineObject() ?? undefined;
      if (attrs?.span) endSpan = attrs.span;
    }
    this.expectLineEnd();
    return {
      kind: "journey",
      id: idTok.value,
      title: titleTok.value,
      steps,
      ...(attrs ? { attrs } : {}),
      span: spanOf(kw.span, endSpan),
    };
  }

  private parseRow(): JikuRowStatement | null {
    const kw = this.advance(); // "row"
    const list = this.parseList();
    if (list?.kind !== "list") {
      this.skipToNextLine();
      return null;
    }
    this.expectLineEnd();
    return {
      kind: "row",
      cells: list.items,
      span: list.span ? spanOf(kw.span, list.span) : kw.span,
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

    // Decision table rule: [cond1, cond2] => [out1]
    if (this.isRuleLineStart()) {
      return this.parseRule();
    }

    // Wildcard edge: * -> state : "event"
    if (tok.kind === "star") {
      return this.parseEdge();
    }

    // Context-sensitive directive keywords (never shadow `key = value` or `key.sub = value`)
    if (tok.kind === "ident" && !this.isPropertyLineStart()) {
      switch (tok.value) {
        case "col":
          if (this.at("ident", 1) && this.at("colon", 2)) {
            return this.parseColumn();
          }
          break;
        case "index":
          if (this.at("ident", 1)) {
            return this.parseIndex();
          }
          break;
        case "fk":
          if (this.at("lparen", 1) && !this.isRelationLineStart()) {
            return this.parseFk();
          }
          break;
        case "state":
          if (
            (this.at("ident", 1) || this.at("string", 1)) &&
            this.at("string", 2)
          ) {
            return this.parseState();
          }
          break;
        case "crud":
          if (this.at("ident", 1) && this.at("colon", 2)) {
            return this.parseCrud();
          }
          break;
        case "perm":
          if (this.at("ident", 1) && this.at("eq", 2)) {
            return this.parsePerm();
          }
          break;
        case "journey":
          if (this.at("hash", 1)) {
            return this.parseJourney();
          }
          break;
        case "row":
          if (this.at("lbracket", 1)) {
            return this.parseRow();
          }
          break;
      }
    }

    // Property assignment: key = value | a.b = value | "200".desc = "..."
    if (this.isPropertyLineStart()) {
      return this.parseProperty();
    }

    // Logical ER relation: a (1) -- (0..*) b : "title"
    if (this.isRelationLineStart()) {
      return this.parseRelation();
    }

    // Directed edge / job trigger join: a -> b | a & b -> c
    if (
      (tok.kind === "ident" || tok.kind === "string") &&
      this.hasArrowOnLine()
    ) {
      return this.parseEdge();
    }

    this.addError(
      "JIKU_PARSE_STATEMENT",
      `解釈できない文です: ${tok.value || tok.kind}`,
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
        !this.isRuleLineStart() &&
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
      if (this.at("lbracket") && !this.isRuleLineStart()) {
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
  const normalizedSource = normalizeJikuSource(source);
  const { tokens, diagnostics } = lexNormalizedJiku(normalizedSource);
  const parser = new JikuParser(normalizedSource, tokens, diagnostics);
  return parser.parse();
}
