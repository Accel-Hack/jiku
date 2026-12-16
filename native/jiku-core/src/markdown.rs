//! Pure Rust extractor and source-map remapper for fenced `jiku` blocks inside
//! Markdown documents (`.md` / `.markdown`), mirroring `src/core/markdown-embed.ts`.

use crate::ast::{
    BlockNode, DocumentAst, DocumentHeader, ObjectValue, Position, PropertyEntry,
    PropertyStatement, SectionNode, Span, Statement, Value,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownJikuFence {
    pub index: usize,
    pub fence_char: char,
    pub fence_length: usize,
    pub indent: String,
    pub open_line: usize,
    pub body_start_line: usize,
    pub close_line: usize,
    pub body_start_offset: usize,
    pub body_end_offset: usize,
    pub raw_body: String,
    pub closed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownLineMapping {
    pub original_line: usize,
    pub original_line_start_offset: usize,
    pub virtual_line_start_offset: usize,
    pub col_shift: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownSourceMap {
    pub lines: Vec<MarkdownLineMapping>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractedMarkdownJiku {
    pub has_jiku: bool,
    pub fences: Vec<MarkdownJikuFence>,
    pub combined_source: String,
    pub source_map: MarkdownSourceMap,
    pub frontmatter_spec_key: Option<String>,
    pub frontmatter_title: Option<String>,
    pub first_heading: Option<String>,
}

struct RawLine<'a> {
    text: &'a str,
    eol_u16_len: usize,
    raw_start_offset: usize,
    norm_start_offset: usize,
    line_number: usize,
}

fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

fn split_lines(markdown: &str) -> (bool, usize, Vec<RawLine<'_>>) {
    let (has_bom, body) = match markdown.strip_prefix('\u{FEFF}') {
        Some(rest) => (true, rest),
        None => (false, markdown),
    };
    let bytes = body.as_bytes();
    let mut lines = Vec::new();
    let mut i = 0usize;
    let mut raw_offset = 0usize;
    let mut norm_offset = 0usize;
    let mut line_number = 1usize;

    while i < bytes.len() {
        let start = i;
        while i < bytes.len() && bytes[i] != b'\n' && bytes[i] != b'\r' {
            i += 1;
        }
        let text = &body[start..i];
        let mut eol_u16_len = 0usize;
        if i < bytes.len() {
            if bytes[i] == b'\r' && i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                eol_u16_len = 2;
                i += 2;
            } else {
                eol_u16_len = 1;
                i += 1;
            }
        }
        let text_u16_len = utf16_len(text);
        lines.push(RawLine {
            text,
            eol_u16_len,
            raw_start_offset: raw_offset,
            norm_start_offset: norm_offset,
            line_number,
        });
        raw_offset += text_u16_len + eol_u16_len;
        norm_offset += text_u16_len + usize::from(eol_u16_len > 0);
        line_number += 1;
    }

    (has_bom, raw_offset, lines)
}

fn parse_opening_fence(line: &str) -> Option<(&str, char, usize, &str)> {
    let leading_spaces = line.bytes().take_while(|&b| b == b' ').count();
    if leading_spaces > 3 {
        return None;
    }
    let rest = &line[leading_spaces..];
    let first = rest.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let marker_len = rest.bytes().take_while(|&b| b == first as u8).count();
    if marker_len < 3 {
        return None;
    }
    let info = &rest[marker_len..];
    if first == '`' && info.contains('`') {
        return None;
    }
    Some((&line[..leading_spaces], first, marker_len, info))
}

fn is_closing_fence(line: &str, ch: char, min_len: usize) -> bool {
    let leading_spaces = line.bytes().take_while(|&b| b == b' ').count();
    if leading_spaces > 3 {
        return false;
    }
    let rest = &line[leading_spaces..];
    let marker_len = rest.bytes().take_while(|&b| b == ch as u8).count();
    if marker_len < min_len {
        return false;
    }
    rest[marker_len..].bytes().all(|b| b == b' ' || b == b'\t')
}

fn strip_indent(line: &str, max_spaces: usize) -> (&str, usize) {
    let stripped = line
        .bytes()
        .take(max_spaces)
        .take_while(|&b| b == b' ')
        .count();
    (&line[stripped..], stripped)
}

fn is_frontmatter_key(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn parse_frontmatter(lines: &[RawLine<'_>]) -> (usize, Option<String>, Option<String>) {
    if lines.len() < 3 || lines[0].text.trim_end() != "---" {
        return (0, None, None);
    }
    let Some(end) = (1..lines.len()).find(|&idx| {
        let t = lines[idx].text.trim_end();
        t == "---" || t == "..."
    }) else {
        return (0, None, None);
    };
    let mut spec_key = None;
    let mut title = None;
    for line in &lines[1..end] {
        if let Some((k, raw_v)) = line.text.split_once(':') {
            let key = k.trim_end();
            if !is_frontmatter_key(key) {
                continue;
            }
            let mut val = raw_v.trim();
            if (val.starts_with('"') && val.ends_with('"'))
                || (val.starts_with('\'') && val.ends_with('\''))
            {
                if val.len() >= 2 {
                    val = &val[1..val.len() - 1];
                }
            }
            let val = val.trim();
            if !val.is_empty() {
                if key == "jiku_spec_key" || key == "spec_key" {
                    spec_key = Some(val.to_owned());
                } else if key == "title" {
                    title = Some(val.to_owned());
                }
            }
        }
    }
    (end + 1, spec_key, title)
}

pub fn extract_embedded_jiku(markdown: &str) -> ExtractedMarkdownJiku {
    let (_has_bom, body_u16_len, lines) = split_lines(markdown);
    let (mut i, frontmatter_spec_key, frontmatter_title) = parse_frontmatter(&lines);
    let mut fences: Vec<MarkdownJikuFence> = Vec::new();
    let mut first_heading: Option<String> = None;

    while i < lines.len() {
        let line = &lines[i];
        if let Some((indent, ch, fence_len, info)) = parse_opening_fence(line.text) {
            let lang = info
                .split_whitespace()
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            let body_start_idx = i + 1;
            let mut close_idx = lines.len();
            let mut closed = false;
            for (j, candidate) in lines.iter().enumerate().skip(body_start_idx) {
                if is_closing_fence(candidate.text, ch, fence_len) {
                    close_idx = j;
                    closed = true;
                    break;
                }
            }
            if lang == "jiku" {
                let body_lines: Vec<&str> = lines[body_start_idx..close_idx]
                    .iter()
                    .map(|l| strip_indent(l.text, indent.len()).0)
                    .collect();
                let body_start_line = if body_start_idx < lines.len() {
                    lines[body_start_idx].line_number
                } else {
                    line.line_number + 1
                };
                let close_line = if closed {
                    lines[close_idx].line_number
                } else {
                    lines.last().map_or(line.line_number, |l| l.line_number)
                };
                let body_start_offset = if body_start_idx < lines.len() {
                    lines[body_start_idx].raw_start_offset
                } else {
                    line.raw_start_offset + utf16_len(line.text) + line.eol_u16_len
                };
                let body_end_offset = if close_idx < lines.len() {
                    lines[close_idx].raw_start_offset
                } else {
                    body_u16_len
                };
                fences.push(MarkdownJikuFence {
                    index: fences.len(),
                    fence_char: ch,
                    fence_length: fence_len,
                    indent: indent.to_owned(),
                    open_line: line.line_number,
                    body_start_line,
                    close_line,
                    body_start_offset,
                    body_end_offset,
                    raw_body: body_lines.join("\n"),
                    closed,
                });
            }
            i = if closed { close_idx + 1 } else { lines.len() };
            continue;
        }

        if first_heading.is_none() {
            let trimmed = line.text.trim_start_matches(' ');
            if line.text.len() - trimmed.len() <= 3 && trimmed.starts_with('#') {
                let after_hash = &trimmed[1..];
                if after_hash
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_whitespace())
                {
                    let heading = after_hash.trim().trim_end_matches('#').trim();
                    if !heading.is_empty() {
                        first_heading = Some(heading.to_owned());
                    }
                }
            }
        }
        i += 1;
    }

    let mut combined_lines: Vec<String> = Vec::new();
    let mut mappings: Vec<MarkdownLineMapping> = Vec::new();
    let mut virtual_offset = 0usize;

    for (f_idx, fence) in fences.iter().enumerate() {
        if f_idx > 0 {
            let anchor = &lines[fence.open_line - 1];
            combined_lines.push(String::new());
            mappings.push(MarkdownLineMapping {
                original_line: anchor.line_number,
                original_line_start_offset: anchor.norm_start_offset,
                virtual_line_start_offset: virtual_offset,
                col_shift: 0,
            });
            virtual_offset += 1;
        }
        let start_idx = fence.body_start_line - 1;
        let is_empty_fence =
            fence.raw_body.is_empty() && fence.body_start_offset == fence.body_end_offset;
        if !is_empty_fence {
            for (k, text) in fence.raw_body.split('\n').enumerate() {
                let orig = lines
                    .get(start_idx + k)
                    .unwrap_or(&lines[fence.open_line - 1]);
                let (_, stripped) = strip_indent(orig.text, fence.indent.len());
                let u16_len = utf16_len(text);
                combined_lines.push(text.to_owned());
                mappings.push(MarkdownLineMapping {
                    original_line: orig.line_number,
                    original_line_start_offset: orig.norm_start_offset,
                    virtual_line_start_offset: virtual_offset,
                    col_shift: stripped,
                });
                virtual_offset += u16_len + 1;
            }
        }
    }

    let combined_source = if combined_lines.is_empty() {
        String::new()
    } else {
        format!("{}\n", combined_lines.join("\n"))
    };

    ExtractedMarkdownJiku {
        has_jiku: !fences.is_empty(),
        fences,
        combined_source,
        source_map: MarkdownSourceMap { lines: mappings },
        frontmatter_spec_key,
        frontmatter_title,
        first_heading,
    }
}

pub fn remap_span_from_markdown(span: &Span, map: &MarkdownSourceMap) -> Span {
    let remap_pos = |pos: &Position| -> Position {
        if map.lines.is_empty() {
            return *pos;
        }
        let idx = pos.line.saturating_sub(1).min(map.lines.len() - 1);
        let entry = &map.lines[idx];
        let col = pos.col + entry.col_shift;
        Position {
            line: entry.original_line,
            col,
            offset: entry.original_line_start_offset + col.saturating_sub(1),
        }
    };
    Span {
        start: remap_pos(&span.start),
        end: remap_pos(&span.end),
    }
}

fn remap_opt_span(span: Option<Span>, map: &MarkdownSourceMap) -> Option<Span> {
    span.map(|s| remap_span_from_markdown(&s, map))
}

fn remap_value(val: &Value, map: &MarkdownSourceMap) -> Value {
    match val {
        Value::String {
            value,
            raw,
            lang,
            span,
        } => Value::String {
            value: value.clone(),
            raw: *raw,
            lang: lang.clone(),
            span: remap_opt_span(*span, map),
        },
        Value::Number { value, span } => Value::Number {
            value: *value,
            span: remap_opt_span(*span, map),
        },
        Value::Boolean { value, span } => Value::Boolean {
            value: *value,
            span: remap_opt_span(*span, map),
        },
        Value::Null { span } => Value::Null {
            span: remap_opt_span(*span, map),
        },
        Value::Tbd { note, span } => Value::Tbd {
            note: note.clone(),
            span: remap_opt_span(*span, map),
        },
        Value::Ref { value, span } => Value::Ref {
            value: value.clone(),
            span: remap_opt_span(*span, map),
        },
        Value::Symbol { value, span } => Value::Symbol {
            value: value.clone(),
            span: remap_opt_span(*span, map),
        },
        Value::Predicate { op, value, span } => Value::Predicate {
            op: *op,
            value: Box::new(remap_value(value, map)),
            span: remap_opt_span(*span, map),
        },
        Value::Range {
            min,
            max,
            exclusive,
            span,
        } => Value::Range {
            min: *min,
            max: *max,
            exclusive: *exclusive,
            span: remap_opt_span(*span, map),
        },
        Value::List { items, span } => Value::List {
            items: items.iter().map(|i| remap_value(i, map)).collect(),
            span: remap_opt_span(*span, map),
        },
        Value::Tuple { items, span } => Value::Tuple {
            items: items.iter().map(|i| remap_value(i, map)).collect(),
            span: remap_opt_span(*span, map),
        },
        Value::Object(obj) => Value::Object(remap_object(obj, map)),
    }
}

fn remap_object(obj: &ObjectValue, map: &MarkdownSourceMap) -> ObjectValue {
    ObjectValue {
        entries: obj
            .entries
            .iter()
            .map(|e| PropertyEntry {
                key: e.key.clone(),
                value: remap_value(&e.value, map),
                span: remap_opt_span(e.span, map),
            })
            .collect(),
        span: remap_opt_span(obj.span, map),
    }
}

fn remap_property_stmt(p: &PropertyStatement, map: &MarkdownSourceMap) -> PropertyStatement {
    PropertyStatement {
        key: p.key.clone(),
        value: remap_value(&p.value, map),
        span: remap_opt_span(p.span, map),
        comments: p.comments.clone(),
    }
}

fn remap_statement(stmt: &Statement, map: &MarkdownSourceMap) -> Statement {
    match stmt {
        Statement::Property(p) => Statement::Property(remap_property_stmt(p, map)),
        Statement::Edge(e) => {
            let mut next = e.clone();
            next.attrs = e.attrs.as_ref().map(|a| remap_object(a, map));
            next.span = remap_opt_span(e.span, map);
            Statement::Edge(next)
        }
        Statement::PipeRow(r) => {
            let mut next = r.clone();
            next.cells = r.cells.iter().map(|c| remap_value(c, map)).collect();
            next.outcomes = r
                .outcomes
                .as_ref()
                .map(|o| o.iter().map(|c| remap_value(c, map)).collect());
            next.attrs = r.attrs.as_ref().map(|a| remap_object(a, map));
            next.span = remap_opt_span(r.span, map);
            Statement::PipeRow(next)
        }
        Statement::PipeSep(s) => {
            let mut next = s.clone();
            next.span = remap_opt_span(s.span, map);
            Statement::PipeSep(next)
        }
    }
}

fn remap_section(sec: &SectionNode, map: &MarkdownSourceMap) -> SectionNode {
    SectionNode {
        kind: sec.kind.clone(),
        id: sec.id.clone(),
        key: sec.key.clone(),
        title: sec.title.clone(),
        attrs: sec.attrs.as_ref().map(|a| remap_object(a, map)),
        statements: sec
            .statements
            .iter()
            .map(|s| remap_statement(s, map))
            .collect(),
        span: remap_opt_span(sec.span, map),
        comments: sec.comments.clone(),
    }
}

fn remap_block(blk: &BlockNode, map: &MarkdownSourceMap) -> BlockNode {
    BlockNode {
        block_type: blk.block_type.clone(),
        id: blk.id.clone(),
        title: blk.title.clone(),
        attrs: blk.attrs.as_ref().map(|a| remap_object(a, map)),
        statements: blk
            .statements
            .iter()
            .map(|s| remap_statement(s, map))
            .collect(),
        sections: blk.sections.iter().map(|s| remap_section(s, map)).collect(),
        span: remap_opt_span(blk.span, map),
        comments: blk.comments.clone(),
    }
}

pub fn remap_jiku_ast_from_markdown(ast: &DocumentAst, map: &MarkdownSourceMap) -> DocumentAst {
    DocumentAst {
        header: ast.header.as_ref().map(|h| DocumentHeader {
            spec_key: h.spec_key.clone(),
            title: h.title.clone(),
            attrs: h.attrs.as_ref().map(|a| remap_object(a, map)),
            span: remap_opt_span(h.span, map),
            comments: h.comments.clone(),
        }),
        properties: ast
            .properties
            .iter()
            .map(|p| remap_property_stmt(p, map))
            .collect(),
        blocks: ast.blocks.iter().map(|b| remap_block(b, map)).collect(),
        span: remap_opt_span(ast.span, map),
        trailing_comments: ast.trailing_comments.clone(),
    }
}

fn utf16_offset_to_byte_index(s: &str, u16_target: usize) -> usize {
    let mut u16_pos = 0usize;
    for (byte_idx, ch) in s.char_indices() {
        if u16_pos >= u16_target {
            return byte_idx;
        }
        u16_pos += ch.len_utf16();
    }
    s.len()
}

/// Replaces each extracted `jiku` fence body in `markdown` in-place while
/// preserving surrounding prose, line endings, and leading BOM byte-for-byte.
pub fn replace_markdown_jiku_fences(
    markdown: &str,
    fences: &[MarkdownJikuFence],
    replacements: &[String],
) -> String {
    if fences.is_empty() {
        return markdown.to_owned();
    }
    let (has_bom, body) = match markdown.strip_prefix('\u{FEFF}') {
        Some(rest) => (true, rest),
        None => (false, markdown),
    };
    let dominant_eol = if body.contains("\r\n") { "\r\n" } else { "\n" };

    let mut out = String::with_capacity(markdown.len());
    let mut cursor_u16 = 0usize;
    for (i, fence) in fences.iter().enumerate() {
        let raw_replacement = replacements
            .get(i)
            .map(String::as_str)
            .unwrap_or(fence.raw_body.as_str());
        let start_b = utf16_offset_to_byte_index(body, cursor_u16);
        let fence_start_b = utf16_offset_to_byte_index(body, fence.body_start_offset);
        if start_b <= fence_start_b {
            out.push_str(&body[start_b..fence_start_b]);
        }
        let trimmed = raw_replacement
            .strip_suffix('\n')
            .unwrap_or(raw_replacement);
        if !trimmed.is_empty() {
            if !fence.indent.is_empty() {
                for (li, line) in trimmed.split('\n').enumerate() {
                    if li > 0 {
                        out.push_str(dominant_eol);
                    }
                    if !line.is_empty() {
                        out.push_str(&fence.indent);
                        out.push_str(line);
                    }
                }
            } else {
                out.push_str(&trimmed.replace('\n', dominant_eol));
            }
            out.push_str(dominant_eol);
        }
        cursor_u16 = fence.body_end_offset;
    }
    let tail_b = utf16_offset_to_byte_index(body, cursor_u16);
    out.push_str(&body[tail_b..]);
    if has_bom {
        format!("\u{FEFF}{out}")
    } else {
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse_jiku_core;

    #[test]
    fn extracts_fences_and_remaps_spans_to_original_markdown_lines() {
        let md = "---\njiku_spec_key: SHIP\ntitle: Shipping\n---\n\n# Shipping Guide\n\nIntro prose.\n\n```jiku\n[[decision_table #fee]] \"Fee\"\nhit_policy = unique\n```\n\nMore prose.\n\n```jiku\n[[acceptance_criteria #ac]] \"AC\"\nref = &#fee\n```\n";
        let extracted = extract_embedded_jiku(md);
        assert!(extracted.has_jiku);
        assert_eq!(extracted.fences.len(), 2);
        assert_eq!(extracted.frontmatter_spec_key.as_deref(), Some("SHIP"));
        assert_eq!(extracted.first_heading.as_deref(), Some("Shipping Guide"));
        let parsed = parse_jiku_core(&extracted.combined_source);
        assert!(parsed.diagnostics.is_empty());
        assert_eq!(parsed.ast.blocks.len(), 2);
        let first_span = remap_span_from_markdown(
            parsed.ast.blocks[0].span.as_ref().unwrap(),
            &extracted.source_map,
        );
        let second_span = remap_span_from_markdown(
            parsed.ast.blocks[1].span.as_ref().unwrap(),
            &extracted.source_map,
        );
        assert_eq!(first_span.start.line, 11);
        assert_eq!(second_span.start.line, 18);

        let replaced = replace_markdown_jiku_fences(
            md,
            &extracted.fences,
            &[
                "[[decision_table #fee]] \"Fee\"\nhit_policy = unique\n".to_string(),
                extracted.fences[1].raw_body.clone(),
            ],
        );
        assert_eq!(replaced, md);
    }
}
