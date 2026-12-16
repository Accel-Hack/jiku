//! CamelCase JSON wire DTOs and converters between `jiku-core` Rust types and TypeScript Layer 1 types.

use jiku_core::{
    BlockDiff, BlockNode, Comment, Comments, Diagnostic, DiagnosticSeverity, DiffAction,
    DocumentAst, DocumentHeader, EdgeEndpoint, EdgeOperator, EdgeStatement, ExtractedMarkdownJiku,
    IndexMove, JoinItem, JoinOp, LexResult, MarkdownJikuFence, MarkdownLineMapping,
    MarkdownSourceMap, ParseResult, PipeRowStatement, PipeSeparatorStatement, Position,
    PredicateOp, PropertyEntry, PropertyStatement, SectionDiff, SectionNode, SemanticDiff, Span,
    Statement, StringChange, TbdAction, TbdChange, Token, TokenKind, Value,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

fn is_false(b: &bool) -> bool {
    !*b
}

fn norm_f64(v: f64) -> f64 {
    if v == 0.0 { 0.0 } else { v }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PositionWire {
    pub line: usize,
    pub col: usize,
    pub offset: usize,
}

impl From<Position> for PositionWire {
    fn from(p: Position) -> Self {
        Self {
            line: p.line,
            col: p.col,
            offset: p.offset,
        }
    }
}

impl From<PositionWire> for Position {
    fn from(p: PositionWire) -> Self {
        Self {
            line: p.line,
            col: p.col,
            offset: p.offset,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpanWire {
    pub start: PositionWire,
    pub end: PositionWire,
}

impl From<Span> for SpanWire {
    fn from(s: Span) -> Self {
        Self {
            start: s.start.into(),
            end: s.end.into(),
        }
    }
}

impl From<SpanWire> for Span {
    fn from(s: SpanWire) -> Self {
        Self {
            start: s.start.into(),
            end: s.end.into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticWire {
    pub code: String,
    pub severity: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

impl From<&Diagnostic> for DiagnosticWire {
    fn from(d: &Diagnostic) -> Self {
        let severity = match d.severity {
            DiagnosticSeverity::Error => "error",
            DiagnosticSeverity::Warning => "warning",
            DiagnosticSeverity::Info => "info",
        };
        Self {
            code: d.code.clone(),
            severity: severity.to_owned(),
            message: d.message.clone(),
            span: d.span.map(Into::into),
            path: d.path.clone(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CommentsWire {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub leading: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trailing: Option<String>,
}

impl From<&Comments> for CommentsWire {
    fn from(c: &Comments) -> Self {
        Self {
            leading: c.leading.clone(),
            trailing: c.trailing.clone(),
        }
    }
}

impl From<CommentsWire> for Comments {
    fn from(c: CommentsWire) -> Self {
        Self {
            leading: c.leading,
            trailing: c.trailing,
        }
    }
}

fn opt_comments_to_wire(c: Option<&Comments>) -> Option<CommentsWire> {
    c.filter(|x| !x.is_empty()).map(Into::into)
}

fn wire_to_opt_comments(c: Option<CommentsWire>) -> Option<Comments> {
    c.map(Into::into).filter(|x: &Comments| !x.is_empty())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertyEntryWire {
    pub key: Vec<String>,
    pub value: ValueWire,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
}

impl From<&PropertyEntry> for PropertyEntryWire {
    fn from(e: &PropertyEntry) -> Self {
        Self {
            key: e.key.clone(),
            value: (&e.value).into(),
            span: e.span.map(Into::into),
        }
    }
}

impl From<PropertyEntryWire> for PropertyEntry {
    fn from(e: PropertyEntryWire) -> Self {
        Self {
            key: e.key,
            value: e.value.into(),
            span: e.span.map(Into::into),
        }
    }
}

fn default_object_kind() -> String {
    "object".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ObjectValueWire {
    #[serde(default = "default_object_kind")]
    pub kind: String,
    pub entries: Vec<PropertyEntryWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
}

impl From<&jiku_core::ObjectValue> for ObjectValueWire {
    fn from(o: &jiku_core::ObjectValue) -> Self {
        Self {
            kind: "object".to_owned(),
            entries: o.entries.iter().map(Into::into).collect(),
            span: o.span.map(Into::into),
        }
    }
}

impl From<ObjectValueWire> for jiku_core::ObjectValue {
    fn from(o: ObjectValueWire) -> Self {
        Self {
            entries: o.entries.into_iter().map(Into::into).collect(),
            span: o.span.map(Into::into),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ValueWire {
    String {
        value: String,
        #[serde(default, skip_serializing_if = "is_false")]
        raw: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        lang: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Number {
        value: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Boolean {
        value: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Null {
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Tbd {
        #[serde(skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Ref {
        value: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Symbol {
        value: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Predicate {
        op: String,
        value: Box<ValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Range {
        min: f64,
        max: f64,
        exclusive: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    List {
        items: Vec<ValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Tuple {
        items: Vec<ValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
    Object {
        entries: Vec<PropertyEntryWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
    },
}

impl From<&Value> for ValueWire {
    fn from(v: &Value) -> Self {
        match v {
            Value::String {
                value,
                raw,
                lang,
                span,
            } => ValueWire::String {
                value: value.clone(),
                raw: *raw,
                lang: lang.clone(),
                span: span.map(Into::into),
            },
            Value::Number { value, span } => ValueWire::Number {
                value: norm_f64(*value),
                span: span.map(Into::into),
            },
            Value::Boolean { value, span } => ValueWire::Boolean {
                value: *value,
                span: span.map(Into::into),
            },
            Value::Null { span } => ValueWire::Null {
                span: span.map(Into::into),
            },
            Value::Tbd { note, span } => ValueWire::Tbd {
                note: note.clone(),
                span: span.map(Into::into),
            },
            Value::Ref { value, span } => ValueWire::Ref {
                value: value.clone(),
                span: span.map(Into::into),
            },
            Value::Symbol { value, span } => ValueWire::Symbol {
                value: value.clone(),
                span: span.map(Into::into),
            },
            Value::Predicate { op, value, span } => ValueWire::Predicate {
                op: op.as_str().to_owned(),
                value: Box::new(value.as_ref().into()),
                span: span.map(Into::into),
            },
            Value::Range {
                min,
                max,
                exclusive,
                span,
            } => ValueWire::Range {
                min: norm_f64(*min),
                max: norm_f64(*max),
                exclusive: *exclusive,
                span: span.map(Into::into),
            },
            Value::List { items, span } => ValueWire::List {
                items: items.iter().map(Into::into).collect(),
                span: span.map(Into::into),
            },
            Value::Tuple { items, span } => ValueWire::Tuple {
                items: items.iter().map(Into::into).collect(),
                span: span.map(Into::into),
            },
            Value::Object(obj) => ValueWire::Object {
                entries: obj.entries.iter().map(Into::into).collect(),
                span: obj.span.map(Into::into),
            },
        }
    }
}

impl From<ValueWire> for Value {
    fn from(v: ValueWire) -> Self {
        match v {
            ValueWire::String {
                value,
                raw,
                lang,
                span,
            } => Value::String {
                value,
                raw,
                lang,
                span: span.map(Into::into),
            },
            ValueWire::Number { value, span } => Value::Number {
                value: norm_f64(value),
                span: span.map(Into::into),
            },
            ValueWire::Boolean { value, span } => Value::Boolean {
                value,
                span: span.map(Into::into),
            },
            ValueWire::Null { span } => Value::Null {
                span: span.map(Into::into),
            },
            ValueWire::Tbd { note, span } => Value::Tbd {
                note,
                span: span.map(Into::into),
            },
            ValueWire::Ref { value, span } => Value::Ref {
                value,
                span: span.map(Into::into),
            },
            ValueWire::Symbol { value, span } => Value::Symbol {
                value,
                span: span.map(Into::into),
            },
            ValueWire::Predicate { op, value, span } => Value::Predicate {
                op: match op.as_str() {
                    "<" => PredicateOp::Lt,
                    "<=" => PredicateOp::Lte,
                    ">" => PredicateOp::Gt,
                    ">=" => PredicateOp::Gte,
                    _ => PredicateOp::Neq,
                },
                value: Box::new((*value).into()),
                span: span.map(Into::into),
            },
            ValueWire::Range {
                min,
                max,
                exclusive,
                span,
            } => Value::Range {
                min: norm_f64(min),
                max: norm_f64(max),
                exclusive,
                span: span.map(Into::into),
            },
            ValueWire::List { items, span } => Value::List {
                items: items.into_iter().map(Into::into).collect(),
                span: span.map(Into::into),
            },
            ValueWire::Tuple { items, span } => Value::Tuple {
                items: items.into_iter().map(Into::into).collect(),
                span: span.map(Into::into),
            },
            ValueWire::Object { entries, span } => Value::Object(jiku_core::ObjectValue {
                entries: entries.into_iter().map(Into::into).collect(),
                span: span.map(Into::into),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JoinItemWire {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EdgeEndpointWire {
    Node {
        value: String,
    },
    Wildcard,
    Ref {
        value: String,
    },
    Join {
        op: String,
        items: Vec<JoinItemWire>,
    },
}

impl From<&EdgeEndpoint> for EdgeEndpointWire {
    fn from(ep: &EdgeEndpoint) -> Self {
        match ep {
            EdgeEndpoint::Node(v) => EdgeEndpointWire::Node { value: v.clone() },
            EdgeEndpoint::Wildcard => EdgeEndpointWire::Wildcard,
            EdgeEndpoint::Ref(v) => EdgeEndpointWire::Ref { value: v.clone() },
            EdgeEndpoint::Join { op, items } => EdgeEndpointWire::Join {
                op: match op {
                    JoinOp::All => "all".to_owned(),
                    JoinOp::Any => "any".to_owned(),
                },
                items: items
                    .iter()
                    .map(|i| JoinItemWire {
                        id: i.id.clone(),
                        exit: i.exit.clone(),
                    })
                    .collect(),
            },
        }
    }
}

impl From<EdgeEndpointWire> for EdgeEndpoint {
    fn from(ep: EdgeEndpointWire) -> Self {
        match ep {
            EdgeEndpointWire::Node { value } => EdgeEndpoint::Node(value),
            EdgeEndpointWire::Wildcard => EdgeEndpoint::Wildcard,
            EdgeEndpointWire::Ref { value } => EdgeEndpoint::Ref(value),
            EdgeEndpointWire::Join { op, items } => EdgeEndpoint::Join {
                op: if op == "any" { JoinOp::Any } else { JoinOp::All },
                items: items
                    .into_iter()
                    .map(|i| JoinItem {
                        id: i.id,
                        exit: i.exit,
                    })
                    .collect(),
            },
        }
    }
}

fn default_property_kind() -> String {
    "property".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertyStatementWire {
    #[serde(default = "default_property_kind")]
    pub kind: String,
    pub key: Vec<String>,
    pub value: ValueWire,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comments: Option<CommentsWire>,
}

impl From<&PropertyStatement> for PropertyStatementWire {
    fn from(p: &PropertyStatement) -> Self {
        Self {
            kind: "property".to_owned(),
            key: p.key.clone(),
            value: (&p.value).into(),
            span: p.span.map(Into::into),
            comments: opt_comments_to_wire(p.comments.as_ref()),
        }
    }
}

impl From<PropertyStatementWire> for PropertyStatement {
    fn from(p: PropertyStatementWire) -> Self {
        Self {
            key: p.key,
            value: p.value.into(),
            span: p.span.map(Into::into),
            comments: wire_to_opt_comments(p.comments),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StatementWire {
    Property {
        key: Vec<String>,
        value: ValueWire,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        comments: Option<CommentsWire>,
    },
    Edge {
        op: String,
        from: EdgeEndpointWire,
        to: EdgeEndpointWire,
        #[serde(skip_serializing_if = "Option::is_none")]
        label: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        attrs: Option<ObjectValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        comments: Option<CommentsWire>,
    },
    PipeRow {
        cells: Vec<ValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        outcomes: Option<Vec<ValueWire>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        attrs: Option<ObjectValueWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        comments: Option<CommentsWire>,
    },
    PipeSep {
        #[serde(rename = "leftCount")]
        left_count: usize,
        #[serde(rename = "rightCount", skip_serializing_if = "Option::is_none")]
        right_count: Option<usize>,
        #[serde(skip_serializing_if = "Option::is_none")]
        span: Option<SpanWire>,
        #[serde(skip_serializing_if = "Option::is_none")]
        comments: Option<CommentsWire>,
    },
}

impl From<&Statement> for StatementWire {
    fn from(s: &Statement) -> Self {
        match s {
            Statement::Property(p) => StatementWire::Property {
                key: p.key.clone(),
                value: (&p.value).into(),
                span: p.span.map(Into::into),
                comments: opt_comments_to_wire(p.comments.as_ref()),
            },
            Statement::Edge(e) => StatementWire::Edge {
                op: e.op.as_str().to_owned(),
                from: (&e.from).into(),
                to: (&e.to).into(),
                label: e.label.clone(),
                attrs: e.attrs.as_ref().map(Into::into),
                span: e.span.map(Into::into),
                comments: opt_comments_to_wire(e.comments.as_ref()),
            },
            Statement::PipeRow(r) => StatementWire::PipeRow {
                cells: r.cells.iter().map(Into::into).collect(),
                outcomes: r
                    .outcomes
                    .as_ref()
                    .map(|o| o.iter().map(Into::into).collect()),
                attrs: r.attrs.as_ref().map(Into::into),
                span: r.span.map(Into::into),
                comments: opt_comments_to_wire(r.comments.as_ref()),
            },
            Statement::PipeSep(p) => StatementWire::PipeSep {
                left_count: p.left_count,
                right_count: p.right_count,
                span: p.span.map(Into::into),
                comments: opt_comments_to_wire(p.comments.as_ref()),
            },
        }
    }
}

impl From<StatementWire> for Statement {
    fn from(s: StatementWire) -> Self {
        match s {
            StatementWire::Property {
                key,
                value,
                span,
                comments,
            } => Statement::Property(PropertyStatement {
                key,
                value: value.into(),
                span: span.map(Into::into),
                comments: wire_to_opt_comments(comments),
            }),
            StatementWire::Edge {
                op,
                from,
                to,
                label,
                attrs,
                span,
                comments,
            } => Statement::Edge(EdgeStatement {
                op: if op == "--" {
                    EdgeOperator::Undirected
                } else {
                    EdgeOperator::Directed
                },
                from: from.into(),
                to: to.into(),
                label,
                attrs: attrs.map(Into::into),
                span: span.map(Into::into),
                comments: wire_to_opt_comments(comments),
            }),
            StatementWire::PipeRow {
                cells,
                outcomes,
                attrs,
                span,
                comments,
            } => Statement::PipeRow(PipeRowStatement {
                cells: cells.into_iter().map(Into::into).collect(),
                outcomes: outcomes.map(|o| o.into_iter().map(Into::into).collect()),
                attrs: attrs.map(Into::into),
                span: span.map(Into::into),
                comments: wire_to_opt_comments(comments),
            }),
            StatementWire::PipeSep {
                left_count,
                right_count,
                span,
                comments,
            } => Statement::PipeSep(PipeSeparatorStatement {
                left_count,
                right_count,
                span: span.map(Into::into),
                comments: wire_to_opt_comments(comments),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SectionNodeWire {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attrs: Option<ObjectValueWire>,
    pub statements: Vec<StatementWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comments: Option<CommentsWire>,
}

impl From<&SectionNode> for SectionNodeWire {
    fn from(s: &SectionNode) -> Self {
        Self {
            kind: s.kind.clone(),
            id: s.id.clone(),
            key: s.key.clone(),
            title: s.title.clone(),
            attrs: s.attrs.as_ref().map(Into::into),
            statements: s.statements.iter().map(Into::into).collect(),
            span: s.span.map(Into::into),
            comments: opt_comments_to_wire(s.comments.as_ref()),
        }
    }
}

impl From<SectionNodeWire> for SectionNode {
    fn from(s: SectionNodeWire) -> Self {
        Self {
            kind: s.kind,
            id: s.id,
            key: s.key,
            title: s.title,
            attrs: s.attrs.map(Into::into),
            statements: s.statements.into_iter().map(Into::into).collect(),
            span: s.span.map(Into::into),
            comments: wire_to_opt_comments(s.comments),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockNodeWire {
    #[serde(rename = "type")]
    pub block_type: String,
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attrs: Option<ObjectValueWire>,
    pub statements: Vec<StatementWire>,
    pub sections: Vec<SectionNodeWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comments: Option<CommentsWire>,
}

impl From<&BlockNode> for BlockNodeWire {
    fn from(b: &BlockNode) -> Self {
        Self {
            block_type: b.block_type.clone(),
            id: b.id.clone(),
            title: b.title.clone(),
            attrs: b.attrs.as_ref().map(Into::into),
            statements: b.statements.iter().map(Into::into).collect(),
            sections: b.sections.iter().map(Into::into).collect(),
            span: b.span.map(Into::into),
            comments: opt_comments_to_wire(b.comments.as_ref()),
        }
    }
}

impl From<BlockNodeWire> for BlockNode {
    fn from(b: BlockNodeWire) -> Self {
        Self {
            block_type: b.block_type,
            id: b.id,
            title: b.title,
            attrs: b.attrs.map(Into::into),
            statements: b.statements.into_iter().map(Into::into).collect(),
            sections: b.sections.into_iter().map(Into::into).collect(),
            span: b.span.map(Into::into),
            comments: wire_to_opt_comments(b.comments),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentHeaderWire {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attrs: Option<ObjectValueWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comments: Option<CommentsWire>,
}

impl From<&DocumentHeader> for DocumentHeaderWire {
    fn from(h: &DocumentHeader) -> Self {
        Self {
            spec_key: h.spec_key.clone(),
            title: h.title.clone(),
            attrs: h.attrs.as_ref().map(Into::into),
            span: h.span.map(Into::into),
            comments: opt_comments_to_wire(h.comments.as_ref()),
        }
    }
}

impl From<DocumentHeaderWire> for DocumentHeader {
    fn from(h: DocumentHeaderWire) -> Self {
        Self {
            spec_key: h.spec_key,
            title: h.title,
            attrs: h.attrs.map(Into::into),
            span: h.span.map(Into::into),
            comments: wire_to_opt_comments(h.comments),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentAstWire {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub header: Option<DocumentHeaderWire>,
    pub properties: Vec<PropertyStatementWire>,
    pub blocks: Vec<BlockNodeWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanWire>,
    #[serde(
        rename = "trailingComments",
        default,
        skip_serializing_if = "Vec::is_empty"
    )]
    pub trailing_comments: Vec<String>,
}

impl From<&DocumentAst> for DocumentAstWire {
    fn from(a: &DocumentAst) -> Self {
        Self {
            header: a.header.as_ref().map(Into::into),
            properties: a.properties.iter().map(Into::into).collect(),
            blocks: a.blocks.iter().map(Into::into).collect(),
            span: a.span.map(Into::into),
            trailing_comments: a.trailing_comments.clone(),
        }
    }
}

impl From<DocumentAstWire> for DocumentAst {
    fn from(a: DocumentAstWire) -> Self {
        Self {
            header: a.header.map(Into::into),
            properties: a.properties.into_iter().map(Into::into).collect(),
            blocks: a.blocks.into_iter().map(Into::into).collect(),
            span: a.span.map(Into::into),
            trailing_comments: a.trailing_comments,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenWire {
    pub kind: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    pub span: SpanWire,
}

impl From<&Token> for TokenWire {
    fn from(t: &Token) -> Self {
        Self {
            kind: t.kind.as_str().to_owned(),
            value: t.value.clone(),
            lang: t.lang.clone(),
            span: t.span.into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentWire {
    pub text: String,
    pub span: SpanWire,
    #[serde(rename = "ownLine")]
    pub own_line: bool,
}

impl From<&Comment> for CommentWire {
    fn from(c: &Comment) -> Self {
        Self {
            text: c.text.clone(),
            span: c.span.into(),
            own_line: c.own_line,
        }
    }
}

impl From<CommentWire> for Comment {
    fn from(c: CommentWire) -> Self {
        Self {
            text: c.text,
            span: c.span.into(),
            own_line: c.own_line,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LexResultWire {
    pub tokens: Vec<TokenWire>,
    pub diagnostics: Vec<DiagnosticWire>,
    pub comments: Vec<CommentWire>,
}

impl From<&LexResult> for LexResultWire {
    fn from(r: &LexResult) -> Self {
        Self {
            tokens: r.tokens.iter().map(Into::into).collect(),
            diagnostics: r.diagnostics.iter().map(Into::into).collect(),
            comments: r.comments.iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParseResultWire {
    pub ast: DocumentAstWire,
    pub diagnostics: Vec<DiagnosticWire>,
}

impl From<&ParseResult> for ParseResultWire {
    fn from(r: &ParseResult) -> Self {
        Self {
            ast: (&r.ast).into(),
            diagnostics: r.diagnostics.iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndexMoveWire {
    #[serde(rename = "fromIndex")]
    pub from_index: usize,
    #[serde(rename = "toIndex")]
    pub to_index: usize,
}

impl From<&IndexMove> for IndexMoveWire {
    fn from(m: &IndexMove) -> Self {
        Self {
            from_index: m.from_index,
            to_index: m.to_index,
        }
    }
}

impl From<IndexMoveWire> for IndexMove {
    fn from(m: IndexMoveWire) -> Self {
        Self {
            from_index: m.from_index,
            to_index: m.to_index,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StringChangeWire {
    pub from: String,
    pub to: String,
}

impl From<&StringChange> for StringChangeWire {
    fn from(c: &StringChange) -> Self {
        Self {
            from: c.from.clone(),
            to: c.to.clone(),
        }
    }
}

impl From<StringChangeWire> for StringChange {
    fn from(c: StringChangeWire) -> Self {
        Self {
            from: c.from,
            to: c.to,
        }
    }
}

fn parse_diff_action(s: &str) -> DiffAction {
    match s {
        "added" => DiffAction::Added,
        "removed" => DiffAction::Removed,
        "renamed" => DiffAction::Renamed,
        _ => DiffAction::Modified,
    }
}

fn parse_tbd_action(s: &str) -> TbdAction {
    match s {
        "added" => TbdAction::Added,
        "resolved" => TbdAction::Resolved,
        _ => TbdAction::Updated,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SectionDiffWire {
    pub key: String,
    pub action: String,
    #[serde(rename = "fromTitle", skip_serializing_if = "Option::is_none")]
    pub from_title: Option<String>,
    #[serde(rename = "toTitle", skip_serializing_if = "Option::is_none")]
    pub to_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub moved: Option<IndexMoveWire>,
    #[serde(rename = "statementChanges")]
    pub statement_changes: Vec<String>,
}

impl From<&SectionDiff> for SectionDiffWire {
    fn from(d: &SectionDiff) -> Self {
        Self {
            key: d.key.clone(),
            action: d.action.as_str().to_owned(),
            from_title: d.from_title.clone(),
            to_title: d.to_title.clone(),
            moved: d.moved.as_ref().map(Into::into),
            statement_changes: d.statement_changes.clone(),
        }
    }
}

impl From<SectionDiffWire> for SectionDiff {
    fn from(d: SectionDiffWire) -> Self {
        Self {
            key: d.key,
            action: parse_diff_action(&d.action),
            from_title: d.from_title,
            to_title: d.to_title,
            moved: d.moved.map(Into::into),
            statement_changes: d.statement_changes,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockDiffWire {
    pub id: String,
    #[serde(rename = "type")]
    pub block_type: String,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub renamed: Option<StringChangeWire>,
    #[serde(rename = "typeChanged", skip_serializing_if = "Option::is_none")]
    pub type_changed: Option<StringChangeWire>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub moved: Option<IndexMoveWire>,
    #[serde(rename = "statementChanges")]
    pub statement_changes: Vec<String>,
    #[serde(rename = "sectionChanges")]
    pub section_changes: Vec<SectionDiffWire>,
}

impl From<&BlockDiff> for BlockDiffWire {
    fn from(d: &BlockDiff) -> Self {
        Self {
            id: d.id.clone(),
            block_type: d.block_type.clone(),
            action: d.action.as_str().to_owned(),
            renamed: d.renamed.as_ref().map(Into::into),
            type_changed: d.type_changed.as_ref().map(Into::into),
            moved: d.moved.as_ref().map(Into::into),
            statement_changes: d.statement_changes.clone(),
            section_changes: d.section_changes.iter().map(Into::into).collect(),
        }
    }
}

impl From<BlockDiffWire> for BlockDiff {
    fn from(d: BlockDiffWire) -> Self {
        Self {
            id: d.id,
            block_type: d.block_type,
            action: parse_diff_action(&d.action),
            renamed: d.renamed.map(Into::into),
            type_changed: d.type_changed.map(Into::into),
            moved: d.moved.map(Into::into),
            statement_changes: d.statement_changes,
            section_changes: d.section_changes.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TbdChangeWire {
    pub path: String,
    pub action: String,
    #[serde(rename = "fromNote", skip_serializing_if = "Option::is_none")]
    pub from_note: Option<String>,
    #[serde(rename = "toNote", skip_serializing_if = "Option::is_none")]
    pub to_note: Option<String>,
    #[serde(rename = "resolvedValue", skip_serializing_if = "Option::is_none")]
    pub resolved_value: Option<String>,
}

impl From<&TbdChange> for TbdChangeWire {
    fn from(t: &TbdChange) -> Self {
        Self {
            path: t.path.clone(),
            action: t.action.as_str().to_owned(),
            from_note: t.from_note.clone(),
            to_note: t.to_note.clone(),
            resolved_value: t.resolved_value.clone(),
        }
    }
}

impl From<TbdChangeWire> for TbdChange {
    fn from(t: TbdChangeWire) -> Self {
        Self {
            path: t.path,
            action: parse_tbd_action(&t.action),
            from_note: t.from_note,
            to_note: t.to_note,
            resolved_value: t.resolved_value,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticDiffWire {
    #[serde(rename = "headerChanged")]
    pub header_changed: bool,
    #[serde(rename = "headerChanges")]
    pub header_changes: Vec<String>,
    #[serde(rename = "blockOrderChanged")]
    pub block_order_changed: bool,
    #[serde(rename = "blockChanges")]
    pub block_changes: Vec<BlockDiffWire>,
    #[serde(rename = "tbdChanges")]
    pub tbd_changes: Vec<TbdChangeWire>,
    #[serde(rename = "impactedRefs")]
    pub impacted_refs: Vec<String>,
}

impl From<&SemanticDiff> for SemanticDiffWire {
    fn from(d: &SemanticDiff) -> Self {
        Self {
            header_changed: d.header_changed,
            header_changes: d.header_changes.clone(),
            block_order_changed: d.block_order_changed,
            block_changes: d.block_changes.iter().map(Into::into).collect(),
            tbd_changes: d.tbd_changes.iter().map(Into::into).collect(),
            impacted_refs: d.impacted_refs.clone(),
        }
    }
}

impl From<SemanticDiffWire> for SemanticDiff {
    fn from(d: SemanticDiffWire) -> Self {
        Self {
            header_changed: d.header_changed,
            header_changes: d.header_changes,
            block_order_changed: d.block_order_changed,
            block_changes: d.block_changes.into_iter().map(Into::into).collect(),
            tbd_changes: d.tbd_changes.into_iter().map(Into::into).collect(),
            impacted_refs: d.impacted_refs,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarkdownJikuFenceWire {
    pub index: usize,
    #[serde(rename = "fenceChar")]
    pub fence_char: String,
    #[serde(rename = "fenceLength")]
    pub fence_length: usize,
    pub indent: String,
    #[serde(rename = "openLine")]
    pub open_line: usize,
    #[serde(rename = "bodyStartLine")]
    pub body_start_line: usize,
    #[serde(rename = "closeLine")]
    pub close_line: usize,
    #[serde(rename = "bodyStartOffset")]
    pub body_start_offset: usize,
    #[serde(rename = "bodyEndOffset")]
    pub body_end_offset: usize,
    #[serde(rename = "rawBody")]
    pub raw_body: String,
    pub closed: bool,
}

impl From<&MarkdownJikuFence> for MarkdownJikuFenceWire {
    fn from(f: &MarkdownJikuFence) -> Self {
        Self {
            index: f.index,
            fence_char: f.fence_char.to_string(),
            fence_length: f.fence_length,
            indent: f.indent.clone(),
            open_line: f.open_line,
            body_start_line: f.body_start_line,
            close_line: f.close_line,
            body_start_offset: f.body_start_offset,
            body_end_offset: f.body_end_offset,
            raw_body: f.raw_body.clone(),
            closed: f.closed,
        }
    }
}

impl From<MarkdownJikuFenceWire> for MarkdownJikuFence {
    fn from(f: MarkdownJikuFenceWire) -> Self {
        Self {
            index: f.index,
            fence_char: f.fence_char.chars().next().unwrap_or('`'),
            fence_length: f.fence_length,
            indent: f.indent,
            open_line: f.open_line,
            body_start_line: f.body_start_line,
            close_line: f.close_line,
            body_start_offset: f.body_start_offset,
            body_end_offset: f.body_end_offset,
            raw_body: f.raw_body,
            closed: f.closed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarkdownLineMappingWire {
    #[serde(rename = "originalLine")]
    pub original_line: usize,
    #[serde(rename = "originalLineStartOffset")]
    pub original_line_start_offset: usize,
    #[serde(rename = "virtualLineStartOffset")]
    pub virtual_line_start_offset: usize,
    #[serde(rename = "colShift")]
    pub col_shift: usize,
}

impl From<&MarkdownLineMapping> for MarkdownLineMappingWire {
    fn from(m: &MarkdownLineMapping) -> Self {
        Self {
            original_line: m.original_line,
            original_line_start_offset: m.original_line_start_offset,
            virtual_line_start_offset: m.virtual_line_start_offset,
            col_shift: m.col_shift,
        }
    }
}

impl From<MarkdownLineMappingWire> for MarkdownLineMapping {
    fn from(m: MarkdownLineMappingWire) -> Self {
        Self {
            original_line: m.original_line,
            original_line_start_offset: m.original_line_start_offset,
            virtual_line_start_offset: m.virtual_line_start_offset,
            col_shift: m.col_shift,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarkdownSourceMapWire {
    pub lines: Vec<MarkdownLineMappingWire>,
}

impl From<&MarkdownSourceMap> for MarkdownSourceMapWire {
    fn from(m: &MarkdownSourceMap) -> Self {
        Self {
            lines: m.lines.iter().map(Into::into).collect(),
        }
    }
}

impl From<MarkdownSourceMapWire> for MarkdownSourceMap {
    fn from(m: MarkdownSourceMapWire) -> Self {
        Self {
            lines: m.lines.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedMarkdownJikuWire {
    #[serde(rename = "hasJiku")]
    pub has_jiku: bool,
    pub fences: Vec<MarkdownJikuFenceWire>,
    #[serde(rename = "combinedSource")]
    pub combined_source: String,
    #[serde(rename = "sourceMap")]
    pub source_map: MarkdownSourceMapWire,
    #[serde(rename = "frontmatterSpecKey", skip_serializing_if = "Option::is_none")]
    pub frontmatter_spec_key: Option<String>,
    #[serde(rename = "frontmatterTitle", skip_serializing_if = "Option::is_none")]
    pub frontmatter_title: Option<String>,
    #[serde(rename = "firstHeading", skip_serializing_if = "Option::is_none")]
    pub first_heading: Option<String>,
}

impl From<&ExtractedMarkdownJiku> for ExtractedMarkdownJikuWire {
    fn from(e: &ExtractedMarkdownJiku) -> Self {
        Self {
            has_jiku: e.has_jiku,
            fences: e.fences.iter().map(Into::into).collect(),
            combined_source: e.combined_source.clone(),
            source_map: (&e.source_map).into(),
            frontmatter_spec_key: e.frontmatter_spec_key.clone(),
            frontmatter_title: e.frontmatter_title.clone(),
            first_heading: e.first_heading.clone(),
        }
    }
}

// ---------- Request payloads for JSON-RPC style Layer 1 Core calls ----------

#[derive(Deserialize)]
pub struct FormatValueReq {
    pub value: ValueWire,
    #[serde(default)]
    pub indent: usize,
    #[serde(default)]
    pub inline: bool,
}

#[derive(Deserialize)]
pub struct FormatObjectReq {
    pub value: ObjectValueWire,
    #[serde(default)]
    pub indent: usize,
    #[serde(default)]
    pub inline: bool,
}

#[derive(Deserialize)]
pub struct FormatStatementReq {
    pub stmt: StatementWire,
}

#[derive(Deserialize)]
pub struct AttachCommentsReq {
    pub ast: DocumentAstWire,
    pub comments: Vec<CommentWire>,
}

#[derive(Deserialize)]
pub struct TransferCommentsReq {
    pub source: DocumentAstWire,
    pub target: DocumentAstWire,
}

#[derive(Deserialize)]
pub struct DiffAstReq {
    pub before: DocumentAstWire,
    pub after: DocumentAstWire,
    /// Optional lookup map: `"blockType\0sectionKind\0keyPath"` -> ordered group name.
    #[serde(rename = "orderedGroups", default)]
    pub ordered_groups: HashMap<String, String>,
}

#[derive(Deserialize)]
pub struct RemapSpanReq {
    pub span: SpanWire,
    pub map: MarkdownSourceMapWire,
}

#[derive(Deserialize)]
pub struct RemapAstReq {
    pub ast: DocumentAstWire,
    pub map: MarkdownSourceMapWire,
}

#[derive(Deserialize)]
pub struct ReplaceMarkdownFencesReq {
    pub markdown: String,
    pub fences: Vec<MarkdownJikuFenceWire>,
    pub replacements: Vec<String>,
}

// Unused import suppression for TokenKind
#[allow(dead_code)]
fn _token_kind_ref(_: TokenKind) {}
