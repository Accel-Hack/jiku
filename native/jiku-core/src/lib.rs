//! Pure Rust, zero-dependency implementation of Jiku Layer 1 (Core):
//! lexer, parser, comment preservation, canonical formatter, and semantic AST diff.
//!
//! Conforms to `spec/grammar.jp.md` §2–5 and the language-agnostic Layer 1
//! conformance fixtures under `spec/conformance/core/{valid,invalid,diff}.json`.

pub mod ast;
pub mod comments;
pub mod diff;
pub mod formatter;
pub mod lexer;
pub mod markdown;
pub mod parser;

pub use ast::{
    BlockNode, Comments, Diagnostic, DiagnosticSeverity, DocumentAst, DocumentHeader,
    EdgeEndpoint, EdgeOperator, EdgeStatement, JoinItem, JoinOp, ObjectValue, ParseResult,
    PipeRowStatement, PipeSeparatorStatement, Position, PropertyEntry, PropertyStatement,
    SectionNode, Span, Statement, Value,
};
pub use diff::{
    BlockDiff, DiffAction, IndexMove, SectionDiff, SemanticDiff, StringChange, TbdAction,
    TbdChange, assign_section_keys, diff_jiku_ast, format_jiku_diff_summary,
};
pub use formatter::{
    format_jiku_block_node, format_jiku_core, format_jiku_object, format_jiku_statement,
    format_jiku_value, format_key_segment, is_bare_ident,
};
pub use lexer::{Comment, LexResult, Token, TokenKind, lex_jiku};
pub use markdown::{
    ExtractedMarkdownJiku, MarkdownJikuFence, MarkdownLineMapping, MarkdownSourceMap,
    extract_embedded_jiku, remap_span_from_markdown,
};
pub use parser::parse_jiku_core;
