//! Pure Rust Jiku Layer 1 canonical formatter matching `spec/grammar.jp.md` §3.5.

use crate::ast::{
    BlockNode, Comments, DocumentAst, EdgeEndpoint, EdgeStatement, JoinOp, ObjectValue,
    PipeRowStatement, PipeSeparatorStatement, PropertyEntry, SectionNode, Statement, Value,
};

const SURROGATE_SENTINEL: char = '\u{FDD0}';

fn parse_sentinel_hex(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<u16> {
    let mut clone = chars.clone();
    let mut hex = String::with_capacity(4);
    for _ in 0..4 {
        let ch = clone.next()?;
        if !ch.is_ascii_hexdigit() {
            return None;
        }
        hex.push(ch);
    }
    let val = u16::from_str_radix(&hex, 16).ok()?;
    if val == 0xFDD0 || (0xD800..=0xDFFF).contains(&val) {
        for _ in 0..4 {
            chars.next();
        }
        Some(val)
    } else {
        None
    }
}

fn contains_lone_surrogate(value: &str) -> bool {
    if !value.contains(SURROGATE_SENTINEL) {
        return false;
    }
    let mut chars = value.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == SURROGATE_SENTINEL
            && let Some(val) = parse_sentinel_hex(&mut chars)
            && (0xD800..=0xDFFF).contains(&val)
        {
            return true;
        }
    }
    false
}

pub fn json_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    let mut chars = value.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            SURROGATE_SENTINEL => {
                if let Some(val) = parse_sentinel_hex(&mut chars) {
                    if val == 0xFDD0 {
                        out.push(SURROGATE_SENTINEL);
                    } else {
                        out.push_str(&format!("\\u{val:04x}"));
                    }
                } else {
                    out.push(ch);
                }
            }
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

pub fn is_bare_ident(value: &str) -> bool {
    if value.is_empty() || matches!(value, "true" | "false" | "null") {
        return false;
    }
    let mut chars = value.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_') {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub fn format_key_segment(segment: &str) -> String {
    if is_bare_ident(segment) {
        segment.to_owned()
    } else {
        json_quote(segment)
    }
}

fn format_key_path(segments: &[String]) -> String {
    segments
        .iter()
        .map(|s| format_key_segment(s))
        .collect::<Vec<_>>()
        .join(".")
}

fn format_node_token(value: &str) -> String {
    if is_bare_ident(value) {
        value.to_owned()
    } else {
        json_quote(value)
    }
}

fn format_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_owned();
    }
    n.to_string()
}

fn format_raw_string(value: &str, lang: Option<&str>) -> String {
    if value.contains('\r') || contains_lone_surrogate(value) {
        return json_quote(value);
    }
    let mut max_quotes = 2usize;
    for line in value.split('\n') {
        let trimmed_right = line.trim_end_matches([' ', '\t']);
        if trimmed_right.len() >= 3
            && trimmed_right.bytes().all(|b| b == b'"')
            && trimmed_right.len() > max_quotes
        {
            max_quotes = trimmed_right.len();
        }
    }
    let fence = "\"".repeat(max_quotes + 1);
    let header = match lang {
        Some(l) if !l.is_empty() => format!("{fence}{l}"),
        _ => fence.clone(),
    };
    if value.is_empty() {
        format!("{header}\n{fence}")
    } else {
        format!("{header}\n{value}\n{fence}")
    }
}

fn is_simple_inline_value(val: &Value) -> bool {
    match val {
        Value::Number { .. }
        | Value::Boolean { .. }
        | Value::Null { .. }
        | Value::Symbol { .. }
        | Value::Ref { .. }
        | Value::Tbd { .. }
        | Value::Range { .. } => true,
        Value::Predicate { value, .. } => is_simple_inline_value(value),
        Value::String { value, .. } => !value.contains('\n') && value.encode_utf16().count() <= 48,
        _ => false,
    }
}

pub fn format_jiku_value(val: &Value, indent: usize, inline: bool) -> String {
    let pad = " ".repeat(indent);
    let child_pad = " ".repeat(indent + 2);

    match val {
        Value::String {
            value, raw, lang, ..
        } => {
            if !inline && (*raw || value.contains('\n')) {
                format_raw_string(value, lang.as_deref())
            } else {
                json_quote(value)
            }
        }
        Value::Number { value, .. } => format_number(*value),
        Value::Boolean { value, .. } => {
            if *value {
                "true".to_owned()
            } else {
                "false".to_owned()
            }
        }
        Value::Null { .. } => "null".to_owned(),
        Value::Tbd { note, .. } => match note {
            Some(n) => format!("? {}", json_quote(n)),
            None => "?".to_owned(),
        },
        Value::Ref { value, .. } => format!("&{value}"),
        Value::Symbol { value, .. } => value.clone(),
        Value::Predicate { op, value, .. } => {
            format!("{} {}", op.as_str(), format_jiku_value(value, 0, true))
        }
        Value::Range {
            min,
            max,
            exclusive,
            ..
        } => {
            let op = if *exclusive { "..<" } else { ".." };
            format!("{}{}{}", format_number(*min), op, format_number(*max))
        }
        Value::Tuple { items, .. } => {
            let parts: Vec<String> = items
                .iter()
                .map(|item| format_jiku_value(item, 0, true))
                .collect();
            format!("({})", parts.join(", "))
        }
        Value::List { items, .. } => {
            if items.is_empty() {
                return "[]".to_owned();
            }
            let all_simple = items.iter().all(is_simple_inline_value);
            let compact = inline
                || (all_simple
                    && items.iter().all(|item| !item.is_string())
                    && items.len() <= 8);
            if compact {
                let parts: Vec<String> = items
                    .iter()
                    .map(|item| format_jiku_value(item, 0, true))
                    .collect();
                return format!("[{}]", parts.join(", "));
            }
            if all_simple && items.len() <= 4 {
                let parts: Vec<String> = items
                    .iter()
                    .map(|item| format_jiku_value(item, 0, true))
                    .collect();
                let one_line = format!("[{}]", parts.join(", "));
                if one_line.encode_utf16().count() <= 72 {
                    return one_line;
                }
            }
            let lines: Vec<String> = items
                .iter()
                .map(|item| {
                    format!(
                        "{child_pad}{},",
                        format_jiku_value(item, indent + 2, item.is_string())
                    )
                })
                .collect();
            format!("[\n{}\n{pad}]", lines.join("\n"))
        }
        Value::Object(obj) => format_jiku_object(obj, indent, inline),
    }
}

fn format_entry(entry: &PropertyEntry, indent: usize, inline: bool) -> String {
    format!(
        "{} = {}",
        format_key_path(&entry.key),
        format_jiku_value(&entry.value, indent, inline)
    )
}

pub fn format_jiku_object(obj: &ObjectValue, indent: usize, inline: bool) -> String {
    if obj.entries.is_empty() {
        return "{}".to_owned();
    }
    if inline {
        let parts: Vec<String> = obj
            .entries
            .iter()
            .map(|entry| format_entry(entry, indent, true))
            .collect();
        return format!("{{ {} }}", parts.join(", "));
    }
    let pad = " ".repeat(indent);
    let child_pad = " ".repeat(indent + 2);
    let lines: Vec<String> = obj
        .entries
        .iter()
        .map(|entry| {
            format!(
                "{child_pad}{},",
                format_entry(entry, indent + 2, entry.value.is_string())
            )
        })
        .collect();
    format!("{{\n{}\n{pad}}}", lines.join("\n"))
}

fn format_edge_endpoint(endpoint: &EdgeEndpoint) -> String {
    match endpoint {
        EdgeEndpoint::Wildcard => "*".to_owned(),
        EdgeEndpoint::Node(v) => format_node_token(v),
        EdgeEndpoint::Ref(v) => format!("&{v}"),
        EdgeEndpoint::Join { op, items } => {
            let sep = match op {
                JoinOp::All => " & ",
                JoinOp::Any => " | ",
            };
            items
                .iter()
                .map(|item| {
                    let base = format_node_token(&item.id);
                    match &item.exit {
                        None => base,
                        Some(ex) => format!("{base}:{}", format_node_token(ex)),
                    }
                })
                .collect::<Vec<_>>()
                .join(sep)
        }
    }
}

fn format_edge_statement(stmt: &EdgeStatement) -> String {
    let mut out = format!(
        "{} {} {}",
        format_edge_endpoint(&stmt.from),
        stmt.op.as_str(),
        format_edge_endpoint(&stmt.to)
    );
    if let Some(label) = &stmt.label {
        out.push_str(" : ");
        out.push_str(&json_quote(label));
    }
    if let Some(attrs) = &stmt.attrs
        && !attrs.entries.is_empty()
    {
        out.push(' ');
        out.push_str(&format_jiku_object(attrs, 0, true));
    }
    out
}

fn format_pipe_row_statement(stmt: &PipeRowStatement) -> String {
    let left = stmt
        .cells
        .iter()
        .map(|cell| format_jiku_value(cell, 0, true))
        .collect::<Vec<_>>()
        .join(" | ");
    let mut out = match &stmt.outcomes {
        Some(outcomes) if outcomes.is_empty() => format!("| {left} => |"),
        Some(outcomes) => {
            let right = outcomes
                .iter()
                .map(|cell| format_jiku_value(cell, 0, true))
                .collect::<Vec<_>>()
                .join(" | ");
            format!("| {left} => {right} |")
        }
        None => format!("| {left} |"),
    };
    if let Some(attrs) = &stmt.attrs
        && !attrs.entries.is_empty()
    {
        out.push(' ');
        out.push_str(&format_jiku_object(attrs, 0, true));
    }
    out
}

fn format_pipe_separator_statement(stmt: &PipeSeparatorStatement) -> String {
    let left = vec!["---"; stmt.left_count].join(" | ");
    match stmt.right_count {
        Some(0) => format!("| {left} => |"),
        Some(r) => {
            let right = vec!["---"; r].join(" | ");
            format!("| {left} => {right} |")
        }
        None => format!("| {left} |"),
    }
}

pub fn format_jiku_statement(stmt: &Statement) -> String {
    match stmt {
        Statement::Property(prop) => format!(
            "{} = {}",
            format_key_path(&prop.key),
            format_jiku_value(&prop.value, 0, false)
        ),
        Statement::Edge(edge) => format_edge_statement(edge),
        Statement::PipeRow(row) => format_pipe_row_statement(row),
        Statement::PipeSep(sep) => format_pipe_separator_statement(sep),
    }
}

fn with_comments(text: String, comments: Option<&Comments>) -> Vec<String> {
    let mut lines: Vec<String> = comments
        .map(|c| c.leading.iter().map(|t| format!("//{t}")).collect())
        .unwrap_or_default();
    match comments.and_then(|c| c.trailing.as_deref()) {
        None => lines.push(text),
        Some(trailing) if text.contains('\n') => {
            lines.push(format!("//{trailing}"));
            lines.push(text);
        }
        Some(trailing) => {
            lines.push(format!("{text} //{trailing}"));
        }
    }
    lines
}

fn format_section_header(section: &SectionNode) -> String {
    let mut inside: Vec<String> = Vec::new();
    if let Some(kind) = &section.kind {
        inside.push(kind.clone());
    }
    if let Some(id) = &section.id {
        inside.push(format!("#{id}"));
    } else if let Some(key) = &section.key {
        inside.push(json_quote(key));
    }
    let mut header = format!("[{}]", inside.join(" "));
    if let Some(title) = &section.title {
        header.push(' ');
        header.push_str(&json_quote(title));
    }
    if let Some(attrs) = &section.attrs
        && !attrs.entries.is_empty()
    {
        header.push(' ');
        header.push_str(&format_jiku_object(attrs, 0, true));
    }
    header
}

pub fn format_jiku_block_node(block: &BlockNode) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut header = format!(
        "[[{} #{}]] {}",
        block.block_type,
        block.id,
        json_quote(&block.title)
    );
    if let Some(attrs) = &block.attrs
        && !attrs.entries.is_empty()
    {
        header.push(' ');
        header.push_str(&format_jiku_object(attrs, 0, true));
    }
    lines.extend(with_comments(header, block.comments.as_ref()));

    for stmt in &block.statements {
        lines.extend(with_comments(format_jiku_statement(stmt), stmt.comments()));
    }

    let mut prev_section_had_body = !block.statements.is_empty();
    let mut prev_section_kind: Option<&str> = None;

    for section in &block.sections {
        let has_body = !section.statements.is_empty()
            || section
                .comments
                .as_ref()
                .is_some_and(|c| !c.is_empty());
        let is_consecutive_compact = !has_body
            && !prev_section_had_body
            && prev_section_kind.is_some()
            && prev_section_kind == section.kind.as_deref();

        if !is_consecutive_compact {
            lines.push(String::new());
        }
        lines.extend(with_comments(
            format_section_header(section),
            section.comments.as_ref(),
        ));
        for stmt in &section.statements {
            lines.extend(with_comments(format_jiku_statement(stmt), stmt.comments()));
        }
        prev_section_had_body = has_body;
        prev_section_kind = section.kind.as_deref();
    }

    lines.join("\n")
}

/// Formats a Layer 1 AST into Jiku's canonical text form.
pub fn format_jiku_core(ast: &DocumentAst) -> String {
    let mut chunks: Vec<String> = Vec::new();

    if ast.header.is_some() || !ast.properties.is_empty() {
        let mut header_lines: Vec<String> = Vec::new();
        if let Some(header) = &ast.header {
            let mut line = format!("[spec {}] {}", header.spec_key, json_quote(&header.title));
            if let Some(attrs) = &header.attrs
                && !attrs.entries.is_empty()
            {
                line.push(' ');
                line.push_str(&format_jiku_object(attrs, 0, true));
            }
            header_lines.extend(with_comments(line, header.comments.as_ref()));
        }
        for prop in &ast.properties {
            let stmt = Statement::Property(prop.clone());
            header_lines.extend(with_comments(
                format_jiku_statement(&stmt),
                prop.comments.as_ref(),
            ));
        }
        chunks.push(header_lines.join("\n"));
    }

    for block in &ast.blocks {
        chunks.push(format_jiku_block_node(block));
    }

    if !ast.trailing_comments.is_empty() {
        let trailing: Vec<String> = ast
            .trailing_comments
            .iter()
            .map(|text| format!("//{text}"))
            .collect();
        chunks.push(trailing.join("\n"));
    }

    if chunks.is_empty() {
        String::new()
    } else {
        format!("{}\n", chunks.join("\n\n"))
    }
}
