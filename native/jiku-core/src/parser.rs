//! Pure Rust Jiku Layer 1 recursive-descent parser matching `spec/grammar.jp.md` §3–4.

use crate::ast::{
    BlockNode, Diagnostic, DiagnosticSeverity, DocumentAst, DocumentHeader, EdgeEndpoint,
    EdgeOperator, EdgeStatement, JoinItem, JoinOp, ObjectValue, ParseResult, PipeRowStatement,
    PipeSeparatorStatement, Position, PredicateOp, PropertyEntry, PropertyStatement, SectionNode,
    Span, Statement, Value,
};
use crate::comments::attach_jiku_comments;
use crate::lexer::{Token, TokenKind, lex_jiku};

const MAX_NESTING_DEPTH: usize = 64;

struct Parser {
    tokens: Vec<Token>,
    eof_token: Token,
    diagnostics: Vec<Diagnostic>,
    cursor: usize,
    nesting_depth: usize,
}

impl Parser {
    fn new(tokens: Vec<Token>, lex_diagnostics: Vec<Diagnostic>) -> Self {
        let eof_token = tokens.last().cloned().unwrap_or(Token {
            kind: TokenKind::Eof,
            value: String::new(),
            lang: None,
            span: Span {
                start: Position {
                    line: 1,
                    col: 1,
                    offset: 0,
                },
                end: Position {
                    line: 1,
                    col: 1,
                    offset: 0,
                },
            },
        });
        Self {
            tokens,
            eof_token,
            diagnostics: lex_diagnostics,
            cursor: 0,
            nesting_depth: 0,
        }
    }

    fn peek(&self, delta: usize) -> &Token {
        self.tokens
            .get(self.cursor + delta)
            .unwrap_or(&self.eof_token)
    }

    fn advance(&mut self) -> Token {
        let tok = self.peek(0).clone();
        if tok.kind != TokenKind::Eof {
            self.cursor += 1;
        }
        tok
    }

    fn at(&self, kind: TokenKind, delta: usize) -> bool {
        self.peek(delta).kind == kind
    }

    fn is_eof(&self) -> bool {
        self.at(TokenKind::Eof, 0)
    }

    fn is_line_end(&self) -> bool {
        self.at(TokenKind::Newline, 0) || self.at(TokenKind::Eof, 0)
    }

    fn skip_newlines(&mut self) {
        while self.at(TokenKind::Newline, 0) {
            self.advance();
        }
    }

    fn skip_to_next_line(&mut self) {
        while !self.at(TokenKind::Newline, 0) && !self.at(TokenKind::Eof, 0) {
            self.advance();
        }
        if self.at(TokenKind::Newline, 0) {
            self.advance();
        }
    }

    fn add_error(&mut self, code: &str, message: impl Into<String>, span: Span) {
        self.diagnostics.push(Diagnostic {
            code: code.to_owned(),
            severity: DiagnosticSeverity::Error,
            message: message.into(),
            span: Some(span),
            path: None,
        });
    }

    fn expect(&mut self, kind: TokenKind, code: &str, message: &str) -> Option<Token> {
        if self.at(kind, 0) {
            return Some(self.advance());
        }
        let span = self.peek(0).span;
        self.add_error(code, message, span);
        None
    }

    fn expect_line_end(&mut self) {
        if self.is_line_end() {
            if self.at(TokenKind::Newline, 0) {
                self.advance();
            }
            return;
        }
        let unexpected = self.peek(0).clone();
        self.add_error(
            "JIKU_PARSE_TRAILING_TOKENS",
            format!("行末に不要なトークンがあります: {}", unexpected.value),
            unexpected.span,
        );
        self.skip_to_next_line();
    }

    fn is_adjacent_double(&self, kind: TokenKind, delta: usize) -> bool {
        let first = self.peek(delta);
        let second = self.peek(delta + 1);
        first.kind == kind && second.kind == kind && first.span.end.offset == second.span.start.offset
    }

    fn is_property_line_start(&self) -> bool {
        let mut d = 0usize;
        let first = self.peek(d);
        if !matches!(first.kind, TokenKind::Ident | TokenKind::String) {
            return false;
        }
        d += 1;
        while self.peek(d).kind == TokenKind::Dot {
            let next = self.peek(d + 1);
            if !matches!(next.kind, TokenKind::Ident | TokenKind::String) {
                return false;
            }
            d += 2;
        }
        self.peek(d).kind == TokenKind::Eq
    }

    fn has_edge_op_on_line(&self) -> bool {
        let mut d = 0usize;
        loop {
            let tok = self.peek(d);
            match tok.kind {
                TokenKind::Newline | TokenKind::Eof | TokenKind::LBrace => return false,
                TokenKind::Arrow | TokenKind::Dash2 => return true,
                _ => d += 1,
            }
        }
    }

    fn parse_dotted_ident_impl(&mut self) -> Option<(String, Span)> {
        let first = self.expect(
            TokenKind::Ident,
            "JIKU_PARSE_IDENT",
            "識別子を指定してください。",
        )?;
        let mut value = first.value;
        let mut end = first.span;
        while self.at(TokenKind::Dot, 0) && self.at(TokenKind::Ident, 1) {
            self.advance();
            let part = self.advance();
            value.push('.');
            value.push_str(&part.value);
            end = part.span;
        }
        Some((value, Span::merge(first.span, end)))
    }

    fn parse_key_path(&mut self) -> Option<(Vec<String>, Span)> {
        let first = self.peek(0).clone();
        if !matches!(first.kind, TokenKind::Ident | TokenKind::String) {
            self.add_error(
                "JIKU_PARSE_KEY",
                "属性キーには識別子または文字列を指定してください。",
                first.span,
            );
            return None;
        }
        self.advance();
        let mut segments = vec![first.value];
        let mut end = first.span;
        while self.at(TokenKind::Dot, 0) {
            self.advance();
            let seg = self.peek(0).clone();
            if !matches!(seg.kind, TokenKind::Ident | TokenKind::String) {
                self.add_error(
                    "JIKU_PARSE_KEY_SEGMENT",
                    "ドット（.）の後ろには識別子または文字列キーを指定してください。",
                    seg.span,
                );
                return None;
            }
            self.advance();
            segments.push(seg.value);
            end = seg.span;
        }
        Some((segments, Span::merge(first.span, end)))
    }

    fn parse_string_literal(&mut self, code: &str, message: &str) -> Option<Token> {
        if self.at(TokenKind::String, 0) {
            return Some(self.advance());
        }
        let span = self.peek(0).span;
        self.add_error(code, message, span);
        None
    }

    fn skip_nested_structure(&mut self, open_kind: TokenKind, close_kind: TokenKind) {
        let mut depth = 0isize;
        while !self.is_eof() {
            let tok = self.advance();
            if tok.kind == open_kind {
                depth += 1;
            } else if tok.kind == close_kind {
                depth -= 1;
                if depth <= 0 {
                    break;
                }
            }
        }
    }

    fn parse_inline_object(&mut self) -> Option<ObjectValue> {
        if self.nesting_depth >= MAX_NESTING_DEPTH {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_MAX_DEPTH",
                format!("値のネストが上限（{MAX_NESTING_DEPTH}階層）を超えています。"),
                span,
            );
            self.skip_nested_structure(TokenKind::LBrace, TokenKind::RBrace);
            return None;
        }
        let open = self.expect(
            TokenKind::LBrace,
            "JIKU_PARSE_OBJECT_OPEN",
            "オブジェクト開始の { を指定してください。",
        )?;
        self.nesting_depth += 1;
        let mut entries = Vec::new();
        self.skip_newlines();

        while !self.at(TokenKind::RBrace, 0) && !self.is_eof() {
            let Some((key_segments, key_span)) = self.parse_key_path() else {
                while !self.at(TokenKind::Comma, 0)
                    && !self.at(TokenKind::RBrace, 0)
                    && !self.at(TokenKind::Newline, 0)
                    && !self.is_eof()
                {
                    self.advance();
                }
                if self.at(TokenKind::Comma, 0) {
                    self.advance();
                }
                self.skip_newlines();
                continue;
            };
            if self
                .expect(
                    TokenKind::Eq,
                    "JIKU_PARSE_OBJECT_EQ",
                    "オブジェクト属性のキーと値の間には = を指定してください。",
                )
                .is_none()
            {
                while !self.at(TokenKind::Comma, 0)
                    && !self.at(TokenKind::RBrace, 0)
                    && !self.at(TokenKind::Newline, 0)
                    && !self.is_eof()
                {
                    self.advance();
                }
                if self.at(TokenKind::Comma, 0) {
                    self.advance();
                }
                self.skip_newlines();
                continue;
            }
            if let Some(value) = self.parse_value() {
                let entry_span = value
                    .span()
                    .map(|vs| Span::merge(key_span, vs))
                    .unwrap_or(key_span);
                entries.push(PropertyEntry {
                    key: key_segments,
                    value,
                    span: Some(entry_span),
                });
            }
            self.skip_newlines();
            if self.at(TokenKind::Comma, 0) {
                self.advance();
                self.skip_newlines();
            } else if !self.at(TokenKind::RBrace, 0) {
                let span = self.peek(0).span;
                self.add_error(
                    "JIKU_PARSE_OBJECT_SEP",
                    "オブジェクトの各項目はカンマ（,）で区切ってください。",
                    span,
                );
                break;
            }
        }

        let close = self.expect(
            TokenKind::RBrace,
            "JIKU_PARSE_OBJECT_CLOSE",
            "オブジェクトの閉じ括弧 } が不足しています。",
        );
        self.nesting_depth -= 1;
        Some(ObjectValue {
            entries,
            span: Some(
                close
                    .map(|c| Span::merge(open.span, c.span))
                    .unwrap_or(open.span),
            ),
        })
    }

    fn parse_list(&mut self) -> Option<Value> {
        if self.nesting_depth >= MAX_NESTING_DEPTH {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_MAX_DEPTH",
                format!("値のネストが上限（{MAX_NESTING_DEPTH}階層）を超えています。"),
                span,
            );
            self.skip_nested_structure(TokenKind::LBracket, TokenKind::RBracket);
            return None;
        }
        let open = self.expect(
            TokenKind::LBracket,
            "JIKU_PARSE_LIST_OPEN",
            "リスト開始の [ を指定してください。",
        )?;
        self.nesting_depth += 1;
        let mut items = Vec::new();
        self.skip_newlines();

        while !self.at(TokenKind::RBracket, 0) && !self.is_eof() {
            if let Some(value) = self.parse_value() {
                items.push(value);
            } else {
                while !self.at(TokenKind::Comma, 0)
                    && !self.at(TokenKind::RBracket, 0)
                    && !self.at(TokenKind::Newline, 0)
                    && !self.is_eof()
                {
                    self.advance();
                }
            }
            self.skip_newlines();
            if self.at(TokenKind::Comma, 0) {
                self.advance();
                self.skip_newlines();
            } else if !self.at(TokenKind::RBracket, 0) {
                let span = self.peek(0).span;
                self.add_error(
                    "JIKU_PARSE_LIST_SEP",
                    "リストの要素はカンマ（,）で区切ってください。",
                    span,
                );
                break;
            }
        }

        let close = self.expect(
            TokenKind::RBracket,
            "JIKU_PARSE_LIST_CLOSE",
            "リストの閉じ括弧 ] が不足しています。",
        );
        self.nesting_depth -= 1;
        Some(Value::List {
            items,
            span: Some(
                close
                    .map(|c| Span::merge(open.span, c.span))
                    .unwrap_or(open.span),
            ),
        })
    }

    fn parse_tuple(&mut self) -> Option<Value> {
        if self.nesting_depth >= MAX_NESTING_DEPTH {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_MAX_DEPTH",
                format!("値のネストが上限（{MAX_NESTING_DEPTH}階層）を超えています。"),
                span,
            );
            self.skip_nested_structure(TokenKind::LParen, TokenKind::RParen);
            return None;
        }
        let open = self.expect(
            TokenKind::LParen,
            "JIKU_PARSE_TUPLE_OPEN",
            "タプル開始の ( を指定してください。",
        )?;
        self.nesting_depth += 1;
        let mut items = Vec::new();
        self.skip_newlines();

        while !self.at(TokenKind::RParen, 0) && !self.is_eof() {
            if let Some(value) = self.parse_value() {
                items.push(value);
            }
            self.skip_newlines();
            if self.at(TokenKind::Comma, 0) {
                self.advance();
                self.skip_newlines();
            } else if !self.at(TokenKind::RParen, 0) {
                let span = self.peek(0).span;
                self.add_error(
                    "JIKU_PARSE_TUPLE_SEP",
                    "タプルの要素はカンマ（,）で区切ってください。",
                    span,
                );
                break;
            }
        }

        let close = self.expect(
            TokenKind::RParen,
            "JIKU_PARSE_TUPLE_CLOSE",
            "タプルの閉じ括弧 ) が不足しています。",
        );
        self.nesting_depth -= 1;
        Some(Value::Tuple {
            items,
            span: Some(
                close
                    .map(|c| Span::merge(open.span, c.span))
                    .unwrap_or(open.span),
            ),
        })
    }

    fn parse_value(&mut self) -> Option<Value> {
        let tok = self.peek(0).clone();
        match tok.kind {
            TokenKind::String => {
                self.advance();
                Some(Value::String {
                    value: tok.value,
                    raw: false,
                    lang: None,
                    span: Some(tok.span),
                })
            }
            TokenKind::RawString => {
                self.advance();
                Some(Value::String {
                    value: tok.value,
                    raw: true,
                    lang: tok.lang,
                    span: Some(tok.span),
                })
            }
            TokenKind::Number => {
                self.advance();
                let num = match tok.value.parse::<f64>() {
                    Ok(n) if n.is_finite() => n,
                    _ => {
                        self.add_error(
                            "JIKU_PARSE_NUMBER",
                            format!("有効な数値ではありません: {}", tok.value),
                            tok.span,
                        );
                        return None;
                    }
                };
                if self.at(TokenKind::DotDot, 0) || self.at(TokenKind::DotDotLt, 0) {
                    let op_tok = self.advance();
                    let max_tok = self.peek(0).clone();
                    if max_tok.kind != TokenKind::Number {
                        let shown = if max_tok.value.is_empty() {
                            max_tok.kind.as_str().to_owned()
                        } else {
                            max_tok.value
                        };
                        self.add_error(
                            "JIKU_PARSE_VALUE",
                            format!("範囲の上限に数値を期待しましたが予期しないトークンです: {shown}"),
                            max_tok.span,
                        );
                        return None;
                    }
                    self.advance();
                    let max_num = match max_tok.value.parse::<f64>() {
                        Ok(n) if n.is_finite() => n,
                        _ => {
                            self.add_error(
                                "JIKU_PARSE_NUMBER",
                                format!("有効な数値ではありません: {}", max_tok.value),
                                max_tok.span,
                            );
                            return None;
                        }
                    };
                    return Some(Value::Range {
                        min: num,
                        max: max_num,
                        exclusive: op_tok.kind == TokenKind::DotDotLt,
                        span: Some(Span::merge(tok.span, max_tok.span)),
                    });
                }
                Some(Value::Number {
                    value: num,
                    span: Some(tok.span),
                })
            }
            TokenKind::Lt
            | TokenKind::Lte
            | TokenKind::Gt
            | TokenKind::Gte
            | TokenKind::Neq => {
                let op_tok = self.advance();
                let op = match op_tok.kind {
                    TokenKind::Lt => PredicateOp::Lt,
                    TokenKind::Lte => PredicateOp::Lte,
                    TokenKind::Gt => PredicateOp::Gt,
                    TokenKind::Gte => PredicateOp::Gte,
                    _ => PredicateOp::Neq,
                };
                let rhs = self.parse_value()?;
                if !matches!(
                    rhs,
                    Value::Number { .. }
                        | Value::String { .. }
                        | Value::Boolean { .. }
                        | Value::Symbol { .. }
                ) {
                    self.add_error(
                        "JIKU_PARSE_VALUE",
                        format!(
                            "比較述語 {} の右辺には数値・文字列・真偽値・シンボルを指定してください。",
                            op.as_str()
                        ),
                        rhs.span().unwrap_or(op_tok.span),
                    );
                    return None;
                }
                let end_span = rhs.span().unwrap_or(op_tok.span);
                Some(Value::Predicate {
                    op,
                    value: Box::new(rhs),
                    span: Some(Span::merge(op_tok.span, end_span)),
                })
            }
            TokenKind::Ref => {
                self.advance();
                Some(Value::Ref {
                    value: tok.value,
                    span: Some(tok.span),
                })
            }
            TokenKind::Question => {
                self.advance();
                let mut note = None;
                let mut end = tok.span;
                if self.at(TokenKind::String, 0) {
                    let note_tok = self.advance();
                    note = Some(note_tok.value);
                    end = note_tok.span;
                }
                Some(Value::Tbd {
                    note,
                    span: Some(Span::merge(tok.span, end)),
                })
            }
            TokenKind::Ident => {
                if matches!(tok.value.as_str(), "true" | "false" | "null")
                    && !self.at(TokenKind::Dot, 1)
                {
                    self.advance();
                    if tok.value == "null" {
                        return Some(Value::Null {
                            span: Some(tok.span),
                        });
                    }
                    return Some(Value::Boolean {
                        value: tok.value == "true",
                        span: Some(tok.span),
                    });
                }
                let (sym, span) = self.parse_dotted_ident_impl()?;
                Some(Value::Symbol {
                    value: sym,
                    span: Some(span),
                })
            }
            TokenKind::LBracket => self.parse_list(),
            TokenKind::LParen => self.parse_tuple(),
            TokenKind::LBrace => self.parse_inline_object().map(Value::Object),
            _ => {
                let shown = if tok.value.is_empty() {
                    tok.kind.as_str().to_owned()
                } else {
                    tok.value
                };
                self.add_error(
                    "JIKU_PARSE_VALUE",
                    format!("値を期待しましたが予期しないトークンです: {shown}"),
                    tok.span,
                );
                None
            }
        }
    }

    fn parse_document_header(&mut self) -> Option<DocumentHeader> {
        let open = self.advance(); // [
        self.advance(); // spec
        let key_tok = if self.at(TokenKind::Ident, 0) {
            self.advance()
        } else {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_SPEC_KEY",
                "[spec ...] には英字始まりの仕様キーを指定してください。",
                span,
            );
            self.skip_to_next_line();
            return None;
        };
        let close = self.expect(
            TokenKind::RBracket,
            "JIKU_PARSE_HEADER_CLOSE",
            "[spec ...] の閉じ括弧 ] が不足しています。",
        );
        let title_tok = self.parse_string_literal(
            "JIKU_PARSE_SPEC_TITLE",
            "[spec KEY] の後ろにページタイトル（\"...\"）を指定してください。",
        );
        let mut end = title_tok
            .as_ref()
            .map(|t| t.span)
            .or_else(|| close.as_ref().map(|c| c.span))
            .unwrap_or(open.span);
        let mut attrs = None;
        if self.at(TokenKind::LBrace, 0) {
            attrs = self.parse_inline_object();
            if let Some(a_span) = attrs.as_ref().and_then(|a| a.span) {
                end = a_span;
            }
        }
        self.expect_line_end();
        let title_tok = title_tok?;
        Some(DocumentHeader {
            spec_key: key_tok.value,
            title: title_tok.value,
            attrs,
            span: Some(Span::merge(open.span, end)),
            comments: None,
        })
    }

    fn parse_block_header(&mut self) -> Option<BlockNode> {
        let open = self.advance(); // first [
        self.advance(); // second [
        let type_start = self.expect(
            TokenKind::Ident,
            "JIKU_PARSE_BLOCK_TYPE",
            "[[block_type #id]] のブロック種別を指定してください。",
        );
        let mut type_tok = type_start.map(|t| (t.value, t.span));
        while let Some((ref mut val, ref mut sp)) = type_tok {
            if self.at(TokenKind::Dot, 0) && self.at(TokenKind::Ident, 1) {
                self.advance();
                let part = self.advance();
                val.push('.');
                val.push_str(&part.value);
                *sp = Span::merge(*sp, part.span);
            } else {
                break;
            }
        }
        let mut id_str = String::new();
        let mut end = type_tok.as_ref().map(|(_, s)| *s).unwrap_or(open.span);
        if self.at(TokenKind::Hash, 0) {
            self.advance();
            if let Some((id_val, id_span)) = self.parse_dotted_ident_impl() {
                id_str = id_val;
                end = id_span;
            }
        } else {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_BLOCK_ID",
                "[[block_type #id]] には #id 形式でブロック ID を指定してください。",
                span,
            );
        }
        if self.is_adjacent_double(TokenKind::RBracket, 0) {
            self.advance();
            end = self.advance().span;
        } else {
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_BLOCK_CLOSE",
                "ブロック宣言の閉じ括弧 ]] が不足しています。",
                span,
            );
            while !self.at(TokenKind::RBracket, 0) && !self.is_line_end() {
                self.advance();
            }
            while self.at(TokenKind::RBracket, 0) {
                end = self.advance().span;
            }
        }

        let title_tok = self.parse_string_literal(
            "JIKU_PARSE_BLOCK_TITLE",
            "ブロック宣言の後ろに見出し（\"...\"）を指定してください。",
        );
        if let Some(ref t) = title_tok {
            end = t.span;
        }
        let mut attrs = None;
        if self.at(TokenKind::LBrace, 0) {
            attrs = self.parse_inline_object();
            if let Some(a_span) = attrs.as_ref().and_then(|a| a.span) {
                end = a_span;
            }
        }
        self.expect_line_end();
        let (block_type, _) = type_tok?;
        if id_str.is_empty() {
            return None;
        }
        Some(BlockNode {
            block_type,
            id: id_str,
            title: title_tok.map(|t| t.value).unwrap_or_default(),
            attrs,
            statements: Vec::new(),
            sections: Vec::new(),
            span: Some(Span::merge(open.span, end)),
            comments: None,
        })
    }

    fn parse_section_header(&mut self) -> Option<SectionNode> {
        let open = self.advance(); // [
        let mut kind = None;
        let mut id = None;
        let mut key = None;

        if self.at(TokenKind::Ident, 0) {
            kind = Some(self.advance().value);
        }
        if self.at(TokenKind::Hash, 0) {
            self.advance();
            if let Some((id_val, _)) = self.parse_dotted_ident_impl() {
                id = Some(id_val);
            }
        } else if self.at(TokenKind::String, 0) {
            key = Some(self.advance().value);
        }

        if kind.is_none() && id.is_none() && key.is_none() {
            self.add_error(
                "JIKU_PARSE_SECTION_EMPTY",
                "セクション宣言 [] の中身が空です。",
                open.span,
            );
        }

        let close = self.expect(
            TokenKind::RBracket,
            "JIKU_PARSE_SECTION_CLOSE",
            "セクション宣言の閉じ括弧 ] が不足しています。",
        );
        let mut end = close.map(|c| c.span).unwrap_or(open.span);

        let mut title = None;
        if self.at(TokenKind::String, 0) {
            let title_tok = self.advance();
            title = Some(title_tok.value);
            end = title_tok.span;
        }

        let mut attrs = None;
        if self.at(TokenKind::LBrace, 0) {
            attrs = self.parse_inline_object();
            if let Some(a_span) = attrs.as_ref().and_then(|a| a.span) {
                end = a_span;
            }
        }
        self.expect_line_end();
        Some(SectionNode {
            kind,
            id,
            key,
            title,
            attrs,
            statements: Vec::new(),
            span: Some(Span::merge(open.span, end)),
            comments: None,
        })
    }

    fn parse_property(&mut self) -> Option<PropertyStatement> {
        let Some((segments, key_span)) = self.parse_key_path() else {
            self.skip_to_next_line();
            return None;
        };
        if self
            .expect(
                TokenKind::Eq,
                "JIKU_PARSE_PROP_EQ",
                "属性代入には = を指定してください。",
            )
            .is_none()
        {
            self.skip_to_next_line();
            return None;
        }
        let Some(value) = self.parse_value() else {
            self.skip_to_next_line();
            return None;
        };
        self.expect_line_end();
        let span = value
            .span()
            .map(|vs| Span::merge(key_span, vs))
            .unwrap_or(key_span);
        Some(PropertyStatement {
            key: segments,
            value,
            span: Some(span),
            comments: None,
        })
    }

    fn parse_join_item(&mut self) -> Option<JoinItem> {
        let id_tok = self.peek(0).clone();
        if !matches!(id_tok.kind, TokenKind::Ident | TokenKind::String) {
            self.add_error(
                "JIKU_PARSE_EDGE_NODE",
                "エッジの起点ノード ID または文字列を指定してください。",
                id_tok.span,
            );
            return None;
        }
        self.advance();
        let mut exit = None;
        if self.at(TokenKind::Colon, 0) {
            self.advance();
            let exit_tok = self.peek(0).clone();
            if matches!(exit_tok.kind, TokenKind::Ident | TokenKind::String) {
                self.advance();
                exit = Some(exit_tok.value);
            } else {
                self.add_error(
                    "JIKU_PARSE_EDGE_EXIT",
                    "終了条件（: の後ろ）には識別子または文字列を指定してください。",
                    exit_tok.span,
                );
                return None;
            }
        }
        Some(JoinItem {
            id: id_tok.value,
            exit,
        })
    }

    fn parse_edge(&mut self) -> Option<EdgeStatement> {
        let start_span = self.peek(0).span;
        let from = if self.at(TokenKind::Star, 0) {
            self.advance();
            EdgeEndpoint::Wildcard
        } else {
            let Some(first_item) = self.parse_join_item() else {
                self.skip_to_next_line();
                return None;
            };
            if self.at(TokenKind::Amp, 0) || self.at(TokenKind::Pipe, 0) {
                let op_kind = self.peek(0).kind;
                let op = if op_kind == TokenKind::Amp {
                    JoinOp::All
                } else {
                    JoinOp::Any
                };
                let mut items = vec![first_item];
                while self.at(TokenKind::Amp, 0) || self.at(TokenKind::Pipe, 0) {
                    let next_op = self.peek(0).clone();
                    if next_op.kind != op_kind {
                        self.add_error(
                            "JIKU_PARSE_JOIN_MIXED",
                            "1 つの合流条件で &（AND）と |（OR）を混在させることはできません。",
                            next_op.span,
                        );
                        self.skip_to_next_line();
                        return None;
                    }
                    self.advance();
                    let Some(item) = self.parse_join_item() else {
                        self.skip_to_next_line();
                        return None;
                    };
                    items.push(item);
                }
                EdgeEndpoint::Join { op, items }
            } else if first_item.exit.is_some() {
                EdgeEndpoint::Join {
                    op: JoinOp::All,
                    items: vec![first_item],
                }
            } else {
                EdgeEndpoint::Node(first_item.id)
            }
        };

        let op_tok = self.peek(0).clone();
        let op = match op_tok.kind {
            TokenKind::Arrow => {
                self.advance();
                EdgeOperator::Directed
            }
            TokenKind::Dash2 => {
                self.advance();
                EdgeOperator::Undirected
            }
            _ => {
                self.add_error(
                    "JIKU_PARSE_EDGE_ARROW",
                    "エッジ演算子 -> または -- を指定してください。",
                    op_tok.span,
                );
                self.skip_to_next_line();
                return None;
            }
        };

        let to_tok = self.peek(0).clone();
        let (to, mut end_span) = match to_tok.kind {
            TokenKind::Ref => {
                self.advance();
                (EdgeEndpoint::Ref(to_tok.value), to_tok.span)
            }
            TokenKind::Ident | TokenKind::String => {
                self.advance();
                (EdgeEndpoint::Node(to_tok.value), to_tok.span)
            }
            _ => {
                self.add_error(
                    "JIKU_PARSE_EDGE_TO",
                    "エッジの遷移先にはノード ID・文字列・または &参照 を指定してください。",
                    to_tok.span,
                );
                self.skip_to_next_line();
                return None;
            }
        };

        let mut label = None;
        if self.at(TokenKind::Colon, 0) {
            self.advance();
            let label_tok = self.peek(0).clone();
            if matches!(label_tok.kind, TokenKind::String | TokenKind::Ident) {
                self.advance();
                label = Some(label_tok.value);
                end_span = label_tok.span;
            } else {
                self.add_error(
                    "JIKU_PARSE_EDGE_LABEL",
                    "エッジのラベル（: の後ろ）には文字列または識別子を指定してください。",
                    label_tok.span,
                );
                self.skip_to_next_line();
                return None;
            }
        }

        let mut attrs = None;
        if self.at(TokenKind::LBrace, 0) {
            attrs = self.parse_inline_object();
            if let Some(a_span) = attrs.as_ref().and_then(|a| a.span) {
                end_span = a_span;
            }
        }

        self.expect_line_end();
        Some(EdgeStatement {
            op,
            from,
            to,
            label,
            attrs,
            span: Some(Span::merge(start_span, end_span)),
            comments: None,
        })
    }

    fn parse_pipe_separator(&mut self, open: Token) -> Option<Statement> {
        let mut left_count = 0usize;
        let mut right_count: Option<usize> = None;
        let mut end_span = open.span;
        let mut closed = false;

        while !self.is_line_end() {
            let Some(_dash) = self.expect(
                TokenKind::Dash3,
                "JIKU_PARSE_PIPE_SEP_CELL",
                "パイプ表の区切り行の各列には --- を指定してください。",
            ) else {
                self.skip_to_next_line();
                return None;
            };
            match &mut right_count {
                None => left_count += 1,
                Some(r) => *r += 1,
            }

            if self.at(TokenKind::Pipe, 0) {
                let p = self.advance();
                end_span = p.span;
                if self.is_line_end() {
                    closed = true;
                    break;
                }
                continue;
            }
            if self.at(TokenKind::FatArrow, 0) {
                if right_count.is_some() {
                    let span = self.peek(0).span;
                    self.add_error(
                        "JIKU_PARSE_PIPE_ARROW_DUP",
                        "パイプ行内で => は 1 回のみ使用できます。",
                        span,
                    );
                    self.skip_to_next_line();
                    return None;
                }
                let arrow = self.advance();
                end_span = arrow.span;
                right_count = Some(0);
                if self.at(TokenKind::Pipe, 0) {
                    let p = self.advance();
                    end_span = p.span;
                    if self.is_line_end() {
                        closed = true;
                        break;
                    }
                    let span = self.peek(0).span;
                    self.add_error(
                        "JIKU_PARSE_PIPE_TRAILING",
                        "パイプ区切り行の閉じ | の後ろには文字を記述できません。",
                        span,
                    );
                    self.skip_to_next_line();
                    return None;
                }
                continue;
            }
            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_PIPE_CLOSE",
                "パイプ区切り行の列間は |（または =>）で区切り、行末を | で閉じてください。",
                span,
            );
            self.skip_to_next_line();
            return None;
        }

        if !closed {
            self.add_error(
                "JIKU_PARSE_PIPE_CLOSE",
                "パイプ行の末尾は | で閉じてください。",
                end_span,
            );
            self.skip_to_next_line();
            return None;
        }
        self.expect_line_end();
        Some(Statement::PipeSep(PipeSeparatorStatement {
            left_count,
            right_count,
            span: Some(Span::merge(open.span, end_span)),
            comments: None,
        }))
    }

    fn parse_pipe_line(&mut self) -> Option<Statement> {
        let open = self.advance(); // leading "|"
        if self.is_line_end() || self.at(TokenKind::Pipe, 0) {
            self.add_error(
                "JIKU_PARSE_PIPE_EMPTY",
                "パイプ行には 1 つ以上のセルを指定してください。",
                open.span,
            );
            self.skip_to_next_line();
            return None;
        }
        if self.at(TokenKind::Dash3, 0) {
            return self.parse_pipe_separator(open);
        }

        let mut cells = Vec::new();
        let mut outcomes: Option<Vec<Value>> = None;
        let mut attrs: Option<ObjectValue> = None;
        let mut end_span = open.span;
        let mut closed = false;
        let mut pending_value: Option<Value> = None;

        while !self.is_line_end() || pending_value.is_some() {
            if pending_value.is_none() && self.at(TokenKind::RawString, 0) {
                let span = self.peek(0).span;
                self.add_error(
                    "JIKU_PARSE_VALUE",
                    "パイプ行のセル直下に生テキストフェンスは記述できません。改行は \\n でエスケープしてください。",
                    span,
                );
                self.skip_to_next_line();
                return None;
            }
            let val = match pending_value.take() {
                Some(v) => v,
                None => match self.parse_value() {
                    Some(v) => v,
                    None => {
                        self.skip_to_next_line();
                        return None;
                    }
                },
            };
            match &mut outcomes {
                None => cells.push(val),
                Some(out_list) => out_list.push(val),
            }

            if self.at(TokenKind::FatArrow, 0) {
                if outcomes.is_some() {
                    let span = self.peek(0).span;
                    self.add_error(
                        "JIKU_PARSE_PIPE_ARROW_DUP",
                        "パイプ行内で => は 1 回のみ使用できます。",
                        span,
                    );
                    self.skip_to_next_line();
                    return None;
                }
                let arrow = self.advance();
                end_span = arrow.span;
                outcomes = Some(Vec::new());
                if self.at(TokenKind::Pipe, 0) {
                    let p = self.advance();
                    end_span = p.span;
                    if self.is_line_end() {
                        closed = true;
                        break;
                    }
                    if self.at(TokenKind::LBrace, 0) {
                        let Some(parsed_obj) = self.parse_inline_object() else {
                            self.skip_to_next_line();
                            return None;
                        };
                        if let Some(os) = parsed_obj.span {
                            end_span = os;
                        }
                        attrs = Some(parsed_obj);
                        closed = true;
                        break;
                    }
                    let span = self.peek(0).span;
                    self.add_error(
                        "JIKU_PARSE_PIPE_TRAILING",
                        "パイプ行の閉じ | の後ろには { ... } 属性のみ記述できます。",
                        span,
                    );
                    self.skip_to_next_line();
                    return None;
                }
                continue;
            }

            if self.at(TokenKind::Pipe, 0) {
                let p = self.advance();
                end_span = p.span;
                if self.is_line_end() {
                    closed = true;
                    break;
                }
                if self.at(TokenKind::LBrace, 0) {
                    let obj_start_line = self.peek(0).span.start.line;
                    let diag_before = self.diagnostics.len();
                    let parsed_obj = self.parse_inline_object();
                    if parsed_obj.is_none() || self.diagnostics.len() > diag_before {
                        if self.peek(0).span.start.line == obj_start_line {
                            self.skip_to_next_line();
                        }
                        return None;
                    }
                    let parsed_obj = parsed_obj.unwrap();
                    if self.at(TokenKind::Pipe, 0) || self.at(TokenKind::FatArrow, 0) {
                        pending_value = Some(Value::Object(parsed_obj));
                        continue;
                    }
                    if let Some(os) = parsed_obj.span {
                        end_span = os;
                    }
                    attrs = Some(parsed_obj);
                    closed = true;
                    break;
                }
                continue;
            }

            let span = self.peek(0).span;
            self.add_error(
                "JIKU_PARSE_PIPE_CLOSE",
                "パイプ行のセル間は |（または =>）で区切り、行末を | で閉じてください。",
                span,
            );
            self.skip_to_next_line();
            return None;
        }

        if !closed {
            self.add_error(
                "JIKU_PARSE_PIPE_CLOSE",
                "パイプ行の末尾は | で閉じてください。",
                end_span,
            );
            self.skip_to_next_line();
            return None;
        }

        self.expect_line_end();
        Some(Statement::PipeRow(PipeRowStatement {
            cells,
            outcomes,
            attrs,
            span: Some(Span::merge(open.span, end_span)),
            comments: None,
        }))
    }

    fn parse_statement(&mut self) -> Option<Statement> {
        let tok = self.peek(0).clone();
        if tok.kind == TokenKind::Pipe {
            return self.parse_pipe_line();
        }
        if tok.kind == TokenKind::Star {
            return self.parse_edge().map(Statement::Edge);
        }
        if self.is_property_line_start() {
            return self.parse_property().map(Statement::Property);
        }
        if matches!(tok.kind, TokenKind::Ident | TokenKind::String) && self.has_edge_op_on_line() {
            return self.parse_edge().map(Statement::Edge);
        }

        let edge_hint = if tok.kind == TokenKind::Ident && tok.value.contains("--") {
            "（無向エッジは a -- b のように -- の前後に空白を入れてください）"
        } else {
            ""
        };
        let shown = if tok.value.is_empty() {
            tok.kind.as_str().to_owned()
        } else {
            tok.value
        };
        self.add_error(
            "JIKU_PARSE_STATEMENT",
            format!("解釈できない文です: {shown}{edge_hint}"),
            tok.span,
        );
        self.skip_to_next_line();
        None
    }

    fn parse(mut self) -> ParseResult {
        let start_pos = self.peek(0).span.start;
        let mut header: Option<DocumentHeader> = None;
        let mut properties: Vec<PropertyStatement> = Vec::new();
        let mut blocks: Vec<BlockNode> = Vec::new();
        let mut in_section = false;

        self.skip_newlines();

        while !self.is_eof() {
            if self.is_adjacent_double(TokenKind::LBracket, 0) {
                if let Some(block) = self.parse_block_header() {
                    blocks.push(block);
                    in_section = false;
                }
                self.skip_newlines();
                continue;
            }

            if self.at(TokenKind::LBracket, 0)
                && self.at(TokenKind::Ident, 1)
                && self.peek(1).value == "spec"
                && blocks.is_empty()
                && header.is_none()
                && properties.is_empty()
            {
                header = self.parse_document_header();
                self.skip_newlines();
                continue;
            }

            if self.at(TokenKind::LBracket, 0) {
                if blocks.is_empty() {
                    let span = self.peek(0).span;
                    self.add_error(
                        "JIKU_PARSE_STRAY_SECTION",
                        "ブロック宣言（[[type #id]]）より前に子セクション宣言を記述できません。",
                        span,
                    );
                    self.skip_to_next_line();
                    self.skip_newlines();
                    continue;
                }
                if let Some(section) = self.parse_section_header() {
                    blocks.last_mut().unwrap().sections.push(section);
                    in_section = true;
                }
                self.skip_newlines();
                continue;
            }

            if let Some(stmt) = self.parse_statement() {
                if in_section {
                    blocks
                        .last_mut()
                        .unwrap()
                        .sections
                        .last_mut()
                        .unwrap()
                        .statements
                        .push(stmt);
                } else if let Some(block) = blocks.last_mut() {
                    block.statements.push(stmt);
                } else if let Statement::Property(prop) = stmt {
                    properties.push(prop);
                } else {
                    let span = stmt.span().unwrap_or_else(|| self.peek(0).span);
                    self.add_error(
                        "JIKU_PARSE_TOPLEVEL_STMT",
                        "文書ヘッダ領域には属性代入（key = value）のみ記述できます。",
                        span,
                    );
                }
            }
            self.skip_newlines();
        }

        let end_pos = self.peek(0).span.end;
        ParseResult {
            ast: DocumentAst {
                header,
                properties,
                blocks,
                span: Some(Span {
                    start: start_pos,
                    end: end_pos,
                }),
                trailing_comments: Vec::new(),
            },
            diagnostics: self.diagnostics,
        }
    }
}

/// Parses a Jiku source string into a Layer 1 AST and diagnostics, preserving `//` comments.
pub fn parse_jiku_core(source: &str) -> ParseResult {
    let lexed = lex_jiku(source);
    let parser = Parser::new(lexed.tokens, lexed.diagnostics);
    let mut result = parser.parse();
    attach_jiku_comments(&mut result.ast, &lexed.comments);
    result
}
