//! Pure Rust Jiku Layer 1 lexer matching `spec/grammar.jp.md` §2–3.

use crate::ast::{Diagnostic, DiagnosticSeverity, Position, Span};
use crate::formatter::json_quote;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    LBracket,
    RBracket,
    LBrace,
    RBrace,
    LParen,
    RParen,
    Eq,
    Colon,
    Comma,
    Dot,
    Hash,
    Star,
    Question,
    Amp,
    Pipe,
    Arrow,
    FatArrow,
    Dash2,
    Dash3,
    Lt,
    Lte,
    Gt,
    Gte,
    Neq,
    DotDot,
    DotDotLt,
    String,
    RawString,
    Number,
    Ident,
    Ref,
    Newline,
    Eof,
}

impl TokenKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            TokenKind::LBracket => "lbracket",
            TokenKind::RBracket => "rbracket",
            TokenKind::LBrace => "lbrace",
            TokenKind::RBrace => "rbrace",
            TokenKind::LParen => "lparen",
            TokenKind::RParen => "rparen",
            TokenKind::Eq => "eq",
            TokenKind::Colon => "colon",
            TokenKind::Comma => "comma",
            TokenKind::Dot => "dot",
            TokenKind::Hash => "hash",
            TokenKind::Star => "star",
            TokenKind::Question => "question",
            TokenKind::Amp => "amp",
            TokenKind::Pipe => "pipe",
            TokenKind::Arrow => "arrow",
            TokenKind::FatArrow => "fat_arrow",
            TokenKind::Dash2 => "dash2",
            TokenKind::Dash3 => "dash3",
            TokenKind::Lt => "lt",
            TokenKind::Lte => "lte",
            TokenKind::Gt => "gt",
            TokenKind::Gte => "gte",
            TokenKind::Neq => "neq",
            TokenKind::DotDot => "dotdot",
            TokenKind::DotDotLt => "dotdot_lt",
            TokenKind::String => "string",
            TokenKind::RawString => "raw_string",
            TokenKind::Number => "number",
            TokenKind::Ident => "ident",
            TokenKind::Ref => "ref",
            TokenKind::Newline => "newline",
            TokenKind::Eof => "eof",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub kind: TokenKind,
    pub value: String,
    pub lang: Option<String>,
    pub span: Span,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comment {
    pub text: String,
    pub span: Span,
    pub own_line: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LexResult {
    pub tokens: Vec<Token>,
    pub diagnostics: Vec<Diagnostic>,
    pub comments: Vec<Comment>,
}

fn is_ident_start(ch: char) -> bool {
    ch.is_ascii_alphabetic() || ch == '_'
}

fn is_ident_body(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn is_ref_terminator(ch: char) -> bool {
    let code = ch as u32;
    code <= 0x20
        || code == 0x7f
        || matches!(ch, ',' | ']' | '}' | ')' | '{' | '|' | '"' | '\'')
}

fn normalize_source(source: &str) -> String {
    // Strip at most ONE leading UTF-8 BOM and normalize CRLF/CR -> LF.
    let without_bom = source.strip_prefix('\u{FEFF}').unwrap_or(source);
    if !without_bom.contains('\r') {
        return without_bom.to_owned();
    }
    let mut out = String::with_capacity(without_bom.len());
    let mut chars = without_bom.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\r' {
            if chars.peek() == Some(&'\n') {
                chars.next();
            }
            out.push('\n');
        } else {
            out.push(c);
        }
    }
    out
}

pub fn lex_jiku(source: &str) -> LexResult {
    let normalized = normalize_source(source);
    let chars: Vec<char> = normalized.chars().collect();
    let len = chars.len();

    let mut tokens: Vec<Token> = Vec::new();
    let mut diagnostics: Vec<Diagnostic> = Vec::new();
    let mut comments: Vec<Comment> = Vec::new();

    let mut idx = 0usize;
    let mut line = 1usize;
    let mut col = 1usize;
    let mut utf16_offset = 0usize;

    let pos = |line: usize, col: usize, offset: usize| Position { line, col, offset };

    macro_rules! peek {
        () => {
            chars.get(idx).copied()
        };
        ($d:expr) => {
            chars.get(idx + $d).copied()
        };
    }

    macro_rules! advance {
        () => {{
            let ch = chars[idx];
            idx += 1;
            let u16_len = ch.len_utf16();
            utf16_offset += u16_len;
            if ch == '\n' {
                line += 1;
                col = 1;
            } else {
                col += u16_len;
            }
            ch
        }};
    }

    while idx < len {
        let ch = chars[idx];

        // Horizontal whitespace
        if ch == ' ' || ch == '\t' {
            advance!();
            continue;
        }

        // Newline
        if ch == '\n' {
            let start = pos(line, col, utf16_offset);
            advance!();
            tokens.push(Token {
                kind: TokenKind::Newline,
                value: "\n".to_owned(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }

        // Line comment: // ...
        if ch == '/' && peek!(1) == Some('/') {
            let start = pos(line, col, utf16_offset);
            let own_line = match tokens.last() {
                None => true,
                Some(last) => last.kind == TokenKind::Newline || last.span.end.line < start.line,
            };
            let mut raw = String::new();
            while idx < len && chars[idx] != '\n' {
                raw.push(advance!());
            }
            let text = raw[2..].trim_end().to_owned();
            comments.push(Comment {
                text,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
                own_line,
            });
            continue;
        }

        let start = pos(line, col, utf16_offset);

        // Multi-char punctuation
        if ch == '-' && peek!(1) == Some('>') {
            advance!();
            advance!();
            tokens.push(Token {
                kind: TokenKind::Arrow,
                value: "->".to_owned(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }
        if ch == '=' && peek!(1) == Some('>') {
            advance!();
            advance!();
            tokens.push(Token {
                kind: TokenKind::FatArrow,
                value: "=>".to_owned(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }
        if ch == '-' && peek!(1) == Some('-') {
            if peek!(2) == Some('-') {
                let mut dashes = String::new();
                while peek!() == Some('-') {
                    dashes.push(advance!());
                }
                tokens.push(Token {
                    kind: TokenKind::Dash3,
                    value: dashes,
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
                continue;
            }
            advance!();
            advance!();
            tokens.push(Token {
                kind: TokenKind::Dash2,
                value: "--".to_owned(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }
        if ch == '<' {
            advance!();
            if peek!() == Some('=') {
                advance!();
                tokens.push(Token {
                    kind: TokenKind::Lte,
                    value: "<=".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            } else {
                tokens.push(Token {
                    kind: TokenKind::Lt,
                    value: "<".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            }
            continue;
        }
        if ch == '>' {
            advance!();
            if peek!() == Some('=') {
                advance!();
                tokens.push(Token {
                    kind: TokenKind::Gte,
                    value: ">=".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            } else {
                tokens.push(Token {
                    kind: TokenKind::Gt,
                    value: ">".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            }
            continue;
        }
        if ch == '!' && peek!(1) == Some('=') {
            advance!();
            advance!();
            tokens.push(Token {
                kind: TokenKind::Neq,
                value: "!=".to_owned(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }
        if ch == '.' && peek!(1) == Some('.') {
            advance!();
            advance!();
            if peek!() == Some('<') {
                advance!();
                tokens.push(Token {
                    kind: TokenKind::DotDotLt,
                    value: "..<".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            } else {
                tokens.push(Token {
                    kind: TokenKind::DotDot,
                    value: "..".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            }
            continue;
        }

        // String or raw fenced string
        if ch == '"' {
            if peek!(1) == Some('"') && peek!(2) == Some('"') {
                let mut fence_len = 0usize;
                while peek!() == Some('"') {
                    advance!();
                    fence_len += 1;
                }
                let mut lang = String::new();
                while idx < len && !matches!(chars[idx], '\n' | ' ' | '\t') {
                    lang.push(advance!());
                }
                while idx < len && matches!(chars[idx], ' ' | '\t') {
                    advance!();
                }
                if idx < len && chars[idx] != '\n' {
                    diagnostics.push(Diagnostic {
                        code: "JIKU_LEX_FENCE_HEADER".to_owned(),
                        severity: DiagnosticSeverity::Error,
                        message: "生テキストフェンス開始行には言語ヒント以外の文字を記述できません。"
                            .to_owned(),
                        span: Some(Span {
                            start,
                            end: pos(line, col, utf16_offset),
                        }),
                        path: None,
                    });
                    while idx < len && chars[idx] != '\n' {
                        advance!();
                    }
                }
                if peek!() == Some('\n') {
                    advance!();
                }

                let fence_marker = "\"".repeat(fence_len);
                let mut body_lines: Vec<String> = Vec::new();
                let mut closed = false;

                while idx < len {
                    let mut raw_line = String::new();
                    while idx < len && chars[idx] != '\n' {
                        raw_line.push(advance!());
                    }
                    let trimmed_right = raw_line.trim_end_matches([' ', '\t']);
                    if trimmed_right == fence_marker {
                        closed = true;
                        break;
                    }
                    body_lines.push(raw_line);
                    if peek!() == Some('\n') {
                        advance!();
                    }
                }

                if !closed {
                    diagnostics.push(Diagnostic {
                        code: "JIKU_LEX_UNTERMINATED_FENCE".to_owned(),
                        severity: DiagnosticSeverity::Error,
                        message: format!("生テキストフェンス（{fence_marker}）が閉じられていません。"),
                        span: Some(Span {
                            start,
                            end: pos(line, col, utf16_offset),
                        }),
                        path: None,
                    });
                }

                tokens.push(Token {
                    kind: TokenKind::RawString,
                    value: body_lines.join("\n"),
                    lang: if lang.is_empty() { None } else { Some(lang) },
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
                continue;
            }

            // Standard single-line quoted string
            advance!(); // opening "
            let mut str_val = String::new();
            let mut closed = false;

            while idx < len {
                let c = chars[idx];
                if c == '\n' {
                    break;
                }
                if c == '"' {
                    advance!();
                    closed = true;
                    break;
                }
                if c == '\\' {
                    let esc_start = pos(line, col, utf16_offset);
                    advance!();
                    if idx >= len || chars[idx] == '\n' {
                        diagnostics.push(Diagnostic {
                            code: "JIKU_LEX_UNTERMINATED_ESCAPE".to_owned(),
                            severity: DiagnosticSeverity::Error,
                            message: "文字列内のエスケープシーケンスが途中で終了しています。"
                                .to_owned(),
                            span: Some(Span {
                                start: esc_start,
                                end: pos(line, col, utf16_offset),
                            }),
                            path: None,
                        });
                        break;
                    }
                    let esc = advance!();
                    match esc {
                        '"' => str_val.push('"'),
                        '\\' => str_val.push('\\'),
                        '/' => str_val.push('/'),
                        'b' => str_val.push('\u{0008}'),
                        'f' => str_val.push('\u{000C}'),
                        'n' => str_val.push('\n'),
                        'r' => str_val.push('\r'),
                        't' => str_val.push('\t'),
                        'u' => {
                            let mut hex = String::new();
                            for _ in 0..4 {
                                match peek!() {
                                    Some(h) if h.is_ascii_hexdigit() => hex.push(advance!()),
                                    _ => break,
                                }
                            }
                            if hex.len() != 4 {
                                diagnostics.push(Diagnostic {
                                    code: "JIKU_LEX_INVALID_UNICODE".to_owned(),
                                    severity: DiagnosticSeverity::Error,
                                    message: "Unicode エスケープは \\uXXXX（4桁の16進数）で指定してください。"
                                        .to_owned(),
                                    span: Some(Span {
                                        start: esc_start,
                                        end: pos(line, col, utf16_offset),
                                    }),
                                    path: None,
                                });
                            } else {
                                let code_unit = u16::from_str_radix(&hex, 16).unwrap();
                                // Combine valid UTF-16 surrogate pair (`\uD800..\uDBFF` followed by `\uDC00..\uDFFF`).
                                if (0xD800..=0xDBFF).contains(&code_unit)
                                    && peek!(0) == Some('\\')
                                    && peek!(1) == Some('u')
                                    && peek!(2).is_some_and(|h| h.is_ascii_hexdigit())
                                    && peek!(3).is_some_and(|h| h.is_ascii_hexdigit())
                                    && peek!(4).is_some_and(|h| h.is_ascii_hexdigit())
                                    && peek!(5).is_some_and(|h| h.is_ascii_hexdigit())
                                {
                                    let low_hex: String = (2..6).map(|d| chars[idx + d]).collect();
                                    let low_unit = u16::from_str_radix(&low_hex, 16).unwrap();
                                    if (0xDC00..=0xDFFF).contains(&low_unit) {
                                        for _ in 0..6 {
                                            advance!();
                                        }
                                        let scalar = 0x10000
                                            + (((code_unit as u32 - 0xD800) << 10)
                                                | (low_unit as u32 - 0xDC00));
                                        if let Some(combined) = char::from_u32(scalar) {
                                            str_val.push(combined);
                                        }
                                        continue;
                                    }
                                }
                                if let Some(decoded) = char::from_u32(code_unit as u32) {
                                    if decoded == '\u{FDD0}' {
                                        str_val.push_str("\u{FDD0}fdd0");
                                    } else {
                                        str_val.push(decoded);
                                    }
                                } else {
                                    str_val.push_str(&format!("\u{FDD0}{code_unit:04x}"));
                                }
                            }
                        }
                        other => {
                            diagnostics.push(Diagnostic {
                                code: "JIKU_LEX_INVALID_ESCAPE".to_owned(),
                                severity: DiagnosticSeverity::Error,
                                message: format!("未対応のエスケープシーケンスです: \\{other}"),
                                span: Some(Span {
                                    start: esc_start,
                                    end: pos(line, col, utf16_offset),
                                }),
                                path: None,
                            });
                            str_val.push(other);
                        }
                    }
                    continue;
                }
                if (c as u32) < 0x20 {
                    let ctrl_start = pos(line, col, utf16_offset);
                    advance!();
                    diagnostics.push(Diagnostic {
                        code: "JIKU_LEX_CONTROL_CHAR".to_owned(),
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "文字列リテラル内に生の制御文字（\\u{:04x}）は記述できません。エスケープシーケンスを使用してください。",
                            c as u32
                        ),
                        span: Some(Span {
                            start: ctrl_start,
                            end: pos(line, col, utf16_offset),
                        }),
                        path: None,
                    });
                    continue;
                }
                str_val.push(advance!());
            }

            if !closed {
                diagnostics.push(Diagnostic {
                    code: "JIKU_LEX_UNTERMINATED_STRING".to_owned(),
                    severity: DiagnosticSeverity::Error,
                    message: "文字列リテラルが閉じられていません（\" が不足しています）。".to_owned(),
                    span: Some(Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    }),
                    path: None,
                });
            }

            tokens.push(Token {
                kind: TokenKind::String,
                value: str_val,
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }

        // Reference literal (&SPEC#id, &#local, &code:..., &asset:...) vs AND operator (&)
        if ch == '&' {
            if peek!(1).is_some_and(is_ident_start)
                || (peek!(1) == Some('#') && peek!(2).is_some_and(is_ident_start))
            {
                advance!(); // &
                let mut body = String::new();
                while idx < len && !is_ref_terminator(chars[idx]) {
                    body.push(advance!());
                }
                tokens.push(Token {
                    kind: TokenKind::Ref,
                    value: body,
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            } else {
                advance!();
                tokens.push(Token {
                    kind: TokenKind::Amp,
                    value: "&".to_owned(),
                    lang: None,
                    span: Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    },
                });
            }
            continue;
        }

        // Number (positive or negative)
        if ch.is_ascii_digit() || (ch == '-' && peek!(1).is_some_and(|c| c.is_ascii_digit())) {
            let mut raw = String::new();
            if ch == '-' {
                raw.push(advance!());
            }
            let int_start = raw.len();
            while idx < len && chars[idx].is_ascii_digit() {
                raw.push(advance!());
            }
            let int_part = raw[int_start..].to_owned();
            if peek!() == Some('.') && peek!(1).is_some_and(|c| c.is_ascii_digit()) {
                raw.push(advance!());
                while idx < len && chars[idx].is_ascii_digit() {
                    raw.push(advance!());
                }
            }
            if matches!(peek!(), Some('e' | 'E')) {
                let exp_next = peek!(1);
                let exp_next2 = peek!(2);
                if exp_next.is_some_and(|c| c.is_ascii_digit())
                    || (matches!(exp_next, Some('+' | '-'))
                        && exp_next2.is_some_and(|c| c.is_ascii_digit()))
                {
                    raw.push(advance!());
                    if matches!(peek!(), Some('+' | '-')) {
                        raw.push(advance!());
                    }
                    while idx < len && chars[idx].is_ascii_digit() {
                        raw.push(advance!());
                    }
                }
            }
            if int_part.len() > 1 && int_part.starts_with('0') {
                diagnostics.push(Diagnostic {
                    code: "JIKU_LEX_LEADING_ZERO".to_owned(),
                    severity: DiagnosticSeverity::Error,
                    message: format!("数値リテラルに先頭ゼロは使用できません: {raw}"),
                    span: Some(Span {
                        start,
                        end: pos(line, col, utf16_offset),
                    }),
                    path: None,
                });
            }
            tokens.push(Token {
                kind: TokenKind::Number,
                value: raw,
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }

        // Identifier: [A-Za-z_](?:[A-Za-z0-9_]|-(?!>))*
        if is_ident_start(ch) {
            let mut value = String::new();
            value.push(advance!());
            while idx < len {
                let c = chars[idx];
                if is_ident_body(c) || (c == '-' && peek!(1) != Some('>')) {
                    value.push(advance!());
                } else {
                    break;
                }
            }
            tokens.push(Token {
                kind: TokenKind::Ident,
                value,
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
            continue;
        }

        // Single-char tokens
        advance!();
        let kind = match ch {
            '[' => Some(TokenKind::LBracket),
            ']' => Some(TokenKind::RBracket),
            '{' => Some(TokenKind::LBrace),
            '}' => Some(TokenKind::RBrace),
            '(' => Some(TokenKind::LParen),
            ')' => Some(TokenKind::RParen),
            '=' => Some(TokenKind::Eq),
            ':' => Some(TokenKind::Colon),
            ',' => Some(TokenKind::Comma),
            '.' => Some(TokenKind::Dot),
            '#' => Some(TokenKind::Hash),
            '*' => Some(TokenKind::Star),
            '?' => Some(TokenKind::Question),
            '|' => Some(TokenKind::Pipe),
            _ => None,
        };
        if let Some(kind) = kind {
            tokens.push(Token {
                kind,
                value: ch.to_string(),
                lang: None,
                span: Span {
                    start,
                    end: pos(line, col, utf16_offset),
                },
            });
        } else {
            diagnostics.push(Diagnostic {
                code: "JIKU_LEX_UNEXPECTED_CHAR".to_owned(),
                severity: DiagnosticSeverity::Error,
                message: format!("予期しない文字です: {}", json_quote(&ch.to_string())),
                span: Some(Span {
                    start,
                    end: pos(line, col, utf16_offset),
                }),
                path: None,
            });
        }
    }

    let end = pos(line, col, utf16_offset);
    tokens.push(Token {
        kind: TokenKind::Eof,
        value: String::new(),
        lang: None,
        span: Span { start: end, end },
    });

    LexResult {
        tokens,
        diagnostics,
        comments,
    }
}
