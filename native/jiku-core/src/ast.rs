//! Jiku Layer 1 (Core) AST and diagnostic types.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Position {
    /// 1-indexed line number.
    pub line: usize,
    /// 1-indexed column number (UTF-16 code units).
    pub col: usize,
    /// 0-indexed character offset in normalized source (UTF-16 code units).
    pub offset: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: Position,
    pub end: Position,
}

impl Span {
    pub fn merge(start: Span, end: Span) -> Span {
        Span {
            start: start.start,
            end: end.end,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Info,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub code: String,
    pub severity: DiagnosticSeverity,
    pub message: String,
    pub span: Option<Span>,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Comments {
    pub leading: Vec<String>,
    pub trailing: Option<String>,
}

impl Comments {
    pub fn is_empty(&self) -> bool {
        self.leading.is_empty() && self.trailing.is_none()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct PropertyEntry {
    pub key: Vec<String>,
    pub value: Value,
    pub span: Option<Span>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ObjectValue {
    pub entries: Vec<PropertyEntry>,
    pub span: Option<Span>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PredicateOp {
    Lt,
    Lte,
    Gt,
    Gte,
    Neq,
}

impl PredicateOp {
    pub fn as_str(&self) -> &'static str {
        match self {
            PredicateOp::Lt => "<",
            PredicateOp::Lte => "<=",
            PredicateOp::Gt => ">",
            PredicateOp::Gte => ">=",
            PredicateOp::Neq => "!=",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    String {
        value: String,
        raw: bool,
        lang: Option<String>,
        span: Option<Span>,
    },
    Number {
        value: f64,
        span: Option<Span>,
    },
    Boolean {
        value: bool,
        span: Option<Span>,
    },
    Null {
        span: Option<Span>,
    },
    Tbd {
        note: Option<String>,
        span: Option<Span>,
    },
    Ref {
        value: String,
        span: Option<Span>,
    },
    Symbol {
        value: String,
        span: Option<Span>,
    },
    Predicate {
        op: PredicateOp,
        value: Box<Value>,
        span: Option<Span>,
    },
    Range {
        min: f64,
        max: f64,
        exclusive: bool,
        span: Option<Span>,
    },
    List {
        items: Vec<Value>,
        span: Option<Span>,
    },
    Tuple {
        items: Vec<Value>,
        span: Option<Span>,
    },
    Object(ObjectValue),
}

impl Value {
    pub fn span(&self) -> Option<Span> {
        match self {
            Value::String { span, .. }
            | Value::Number { span, .. }
            | Value::Boolean { span, .. }
            | Value::Null { span }
            | Value::Tbd { span, .. }
            | Value::Ref { span, .. }
            | Value::Symbol { span, .. }
            | Value::Predicate { span, .. }
            | Value::Range { span, .. }
            | Value::List { span, .. }
            | Value::Tuple { span, .. } => *span,
            Value::Object(obj) => obj.span,
        }
    }

    pub fn is_string(&self) -> bool {
        matches!(self, Value::String { .. })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EdgeOperator {
    Directed,
    Undirected,
}

impl EdgeOperator {
    pub fn as_str(&self) -> &'static str {
        match self {
            EdgeOperator::Directed => "->",
            EdgeOperator::Undirected => "--",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinOp {
    All,
    Any,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JoinItem {
    pub id: String,
    pub exit: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EdgeEndpoint {
    Node(String),
    Wildcard,
    Ref(String),
    Join { op: JoinOp, items: Vec<JoinItem> },
}

#[derive(Debug, Clone, PartialEq)]
pub struct PropertyStatement {
    pub key: Vec<String>,
    pub value: Value,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EdgeStatement {
    pub op: EdgeOperator,
    pub from: EdgeEndpoint,
    pub to: EdgeEndpoint,
    pub label: Option<String>,
    pub attrs: Option<ObjectValue>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PipeRowStatement {
    pub cells: Vec<Value>,
    pub outcomes: Option<Vec<Value>>,
    pub attrs: Option<ObjectValue>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PipeSeparatorStatement {
    pub left_count: usize,
    pub right_count: Option<usize>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Statement {
    Property(PropertyStatement),
    Edge(EdgeStatement),
    PipeRow(PipeRowStatement),
    PipeSep(PipeSeparatorStatement),
}

impl Statement {
    pub fn kind_name(&self) -> &'static str {
        match self {
            Statement::Property(_) => "property",
            Statement::Edge(_) => "edge",
            Statement::PipeRow(_) => "pipe_row",
            Statement::PipeSep(_) => "pipe_sep",
        }
    }

    pub fn span(&self) -> Option<Span> {
        match self {
            Statement::Property(s) => s.span,
            Statement::Edge(s) => s.span,
            Statement::PipeRow(s) => s.span,
            Statement::PipeSep(s) => s.span,
        }
    }

    pub fn comments(&self) -> Option<&Comments> {
        match self {
            Statement::Property(s) => s.comments.as_ref(),
            Statement::Edge(s) => s.comments.as_ref(),
            Statement::PipeRow(s) => s.comments.as_ref(),
            Statement::PipeSep(s) => s.comments.as_ref(),
        }
    }

    pub fn comments_mut(&mut self) -> &mut Option<Comments> {
        match self {
            Statement::Property(s) => &mut s.comments,
            Statement::Edge(s) => &mut s.comments,
            Statement::PipeRow(s) => &mut s.comments,
            Statement::PipeSep(s) => &mut s.comments,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SectionNode {
    pub kind: Option<String>,
    pub id: Option<String>,
    pub key: Option<String>,
    pub title: Option<String>,
    pub attrs: Option<ObjectValue>,
    pub statements: Vec<Statement>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BlockNode {
    pub block_type: String,
    pub id: String,
    pub title: String,
    pub attrs: Option<ObjectValue>,
    pub statements: Vec<Statement>,
    pub sections: Vec<SectionNode>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DocumentHeader {
    pub spec_key: String,
    pub title: String,
    pub attrs: Option<ObjectValue>,
    pub span: Option<Span>,
    pub comments: Option<Comments>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct DocumentAst {
    pub header: Option<DocumentHeader>,
    pub properties: Vec<PropertyStatement>,
    pub blocks: Vec<BlockNode>,
    pub span: Option<Span>,
    pub trailing_comments: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParseResult {
    pub ast: DocumentAst,
    pub diagnostics: Vec<Diagnostic>,
}
