//! Pure Rust extractor and source-map remapper for fenced `jiku` blocks inside
//! Markdown documents (`.md` / `.markdown`), mirroring `src/core/markdown-embed.ts`.

use crate::ast::{Position, Span};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownJikuFence {
    pub index: usize,
    pub fence_char: char,
    pub fence_length: usize,
    pub indent: String,
    pub open_line: usize,
    pub body_start_line: usize,
    pub close_line: usize,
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
    norm_start_offset: usize,
    line_number: usize,
}

fn split_lines(markdown: &str) -> Vec<RawLine<'_>> {
    let body = markdown.strip_prefix('\u{FEFF}').unwrap_or(markdown);
    let bytes = body.as_bytes();
    let mut lines = Vec::new();
    let mut i = 0usize;
    let mut norm_offset = 0usize;
    let mut line_number = 1usize;

    while i < bytes.len() {
        let start = i;
        while i < bytes.len() && bytes[i] != b'\n' && bytes[i] != b'\r' {
            i += 1;
        }
        let text = &body[start..i];
        let mut had_eol = false;
        if i < bytes.len() {
            had_eol = true;
            if bytes[i] == b'\r' && i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                i += 2;
            } else {
                i += 1;
            }
        }
        let u16_len: usize = text.chars().map(char::len_utf16).sum();
        lines.push(RawLine {
            text,
            norm_start_offset: norm_offset,
            line_number,
        });
        norm_offset += u16_len + usize::from(had_eol);
        line_number += 1;
    }

    lines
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
            let key = k.trim();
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
    let lines = split_lines(markdown);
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
                fences.push(MarkdownJikuFence {
                    index: fences.len(),
                    fence_char: ch,
                    fence_length: fence_len,
                    indent: indent.to_owned(),
                    open_line: line.line_number,
                    body_start_line,
                    close_line,
                    raw_body: body_lines.join("\n"),
                    closed,
                });
            }
            i = if closed { close_idx + 1 } else { lines.len() };
            continue;
        }

        if first_heading.is_none() {
            let trimmed = line.text.trim_start_matches(' ');
            if line.text.len() - trimmed.len() <= 3 && trimmed.starts_with("# ") {
                let heading = trimmed[2..].trim().trim_end_matches('#').trim();
                if !heading.is_empty() {
                    first_heading = Some(heading.to_owned());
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
        if !fence.raw_body.is_empty() || fence.body_start_line < fence.close_line {
            for (k, text) in fence.raw_body.split('\n').enumerate() {
                let orig = lines
                    .get(start_idx + k)
                    .unwrap_or(&lines[fence.open_line - 1]);
                let (_, stripped) = strip_indent(orig.text, fence.indent.len());
                let u16_len: usize = text.chars().map(char::len_utf16).sum();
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
            return pos.clone();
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
    }
}
