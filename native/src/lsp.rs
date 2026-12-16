//! Zero-runtime Pure Rust Language Server Protocol (LSP) server for Jiku v2.
//!
//! Speaks standard Content-Length framed JSON-RPC 2.0 over stdio and supports
//! both standalone `.jiku` files and Markdown-embedded ```` ```jiku ```` files:
//! - Live diagnostics (syntax, schema, 0-Token logic lint warnings, and cross-file `JIKU_REF_NOT_FOUND`)
//! - Whole-document / Markdown-fence canonical formatting
//! - Document outline symbols
//! - Hover documentation on standard blocks, `x-` extensions, and cross-file `&SPEC#id` targets
//! - Completion items for standard 6 blocks, sections, and enum keywords
//! - Cross-file `textDocument/definition`, `textDocument/references`, `textDocument/prepareRename`, and `textDocument/rename`

use jiku_core::{
    extract_embedded_jiku, parse_jiku_core, remap_jiku_ast_from_markdown, DocumentAst,
    EdgeEndpoint, SectionNode, Span, Statement, Value,
};
use jiku_engine::{
    format_jiku, format_markdown_jiku, validate_jiku_with_locale, validate_markdown_jiku,
    validate_markdown_jiku_with_locale, Locale, SpanJson,
};
use serde_json::{json, Value as JsonValue};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

#[derive(Clone)]
struct OpenDoc {
    language_id: String,
    text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct LspPos {
    line: usize,
    character: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct LspRange {
    start: LspPos,
    end: LspPos,
}

impl LspRange {
    fn zero() -> Self {
        Self {
            start: LspPos {
                line: 0,
                character: 0,
            },
            end: LspPos {
                line: 0,
                character: 0,
            },
        }
    }

    fn contains(&self, pos: LspPos) -> bool {
        if pos.line < self.start.line || pos.line > self.end.line {
            return false;
        }
        if pos.line == self.start.line && pos.character < self.start.character {
            return false;
        }
        if pos.line == self.end.line && pos.character > self.end.character {
            return false;
        }
        true
    }

    fn to_json(&self) -> JsonValue {
        json!({
            "start": { "line": self.start.line, "character": self.start.character },
            "end": { "line": self.end.line, "character": self.end.character },
        })
    }
}

#[derive(Clone)]
struct AnchorDef {
    uri: String,
    spec_key: String,
    anchor: Option<String>,
    block_id: Option<String>,
    child_id: Option<String>,
    title: String,
    detail: Option<String>,
    decl_range: LspRange,
    name_range: LspRange,
}

#[derive(Clone)]
struct RefOcc {
    uri: String,
    target_spec_key: String,
    target_anchor: Option<String>,
    range: LspRange,
    spec_key_range: Option<LspRange>,
    anchor_range: Option<LspRange>,
}

struct IndexedDoc {
    definitions: Vec<AnchorDef>,
    references: Vec<RefOcc>,
}

struct WorkspaceIndex {
    by_uri: HashMap<String, IndexedDoc>,
    definitions_by_target: HashMap<String, AnchorDef>,
    all_references: Vec<RefOcc>,
}

fn is_markdown_doc(uri: &str, language_id: &str) -> bool {
    if language_id.eq_ignore_ascii_case("markdown") {
        return true;
    }
    let lower = uri.to_ascii_lowercase();
    lower.ends_with(".md") || lower.ends_with(".markdown")
}

fn uri_to_filename(uri: &str) -> &str {
    uri.rsplit('/').next().unwrap_or(uri)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn file_uri_to_path(uri: &str) -> Option<PathBuf> {
    let rest = uri.strip_prefix("file://")?;
    let path_part = if let Some(after_host) = rest.strip_prefix("localhost") {
        after_host
    } else {
        rest
    };
    let decoded = percent_decode(path_part);
    #[cfg(windows)]
    {
        let trimmed = decoded.strip_prefix('/').unwrap_or(&decoded);
        return Some(PathBuf::from(trimmed.replace('/', "\\")));
    }
    #[cfg(not(windows))]
    {
        Some(PathBuf::from(decoded))
    }
}

fn path_to_file_uri(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let mut encoded = String::with_capacity(raw.len() + 8);
    #[cfg(windows)]
    {
        let slashed = raw.replace('\\', "/");
        if slashed.starts_with('/') {
            encoded.push_str("file://");
        } else {
            encoded.push_str("file:///");
        }
        for b in slashed.bytes() {
            push_uri_byte(&mut encoded, b);
        }
    }
    #[cfg(not(windows))]
    {
        encoded.push_str("file://");
        for b in raw.bytes() {
            push_uri_byte(&mut encoded, b);
        }
    }
    encoded
}

fn push_uri_byte(out: &mut String, b: u8) {
    let safe = b.is_ascii_alphanumeric()
        || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~' | b':');
    if safe {
        out.push(b as char);
    } else {
        out.push_str(&format!("%{b:02X}"));
    }
}

fn line_at(text: &str, line_idx: usize) -> Option<&str> {
    text.split('\n')
        .nth(line_idx)
        .map(|l| l.strip_suffix('\r').unwrap_or(l))
}

fn byte_to_utf16_col(line: &str, byte_idx: usize) -> usize {
    let clamped = byte_idx.min(line.len());
    line[..clamped].chars().map(char::len_utf16).sum()
}

fn utf16_col_to_byte(line: &str, utf16_col: usize) -> usize {
    let mut acc = 0usize;
    for (byte_idx, ch) in line.char_indices() {
        if acc >= utf16_col {
            return byte_idx;
        }
        acc += ch.len_utf16();
    }
    line.len()
}

fn span_json_to_lsp_range(span: Option<&SpanJson>) -> JsonValue {
    match span {
        Some(s) => json!({
            "start": {
                "line": s.start.line.saturating_sub(1),
                "character": s.start.col.saturating_sub(1),
            },
            "end": {
                "line": s.end.line.saturating_sub(1),
                "character": s.end.col.saturating_sub(1),
            }
        }),
        None => json!({
            "start": { "line": 0, "character": 0 },
            "end": { "line": 0, "character": 1 },
        }),
    }
}

fn core_span_to_lsp_range_struct(span: Option<Span>) -> LspRange {
    match span {
        Some(s) => LspRange {
            start: LspPos {
                line: s.start.line.saturating_sub(1),
                character: s.start.col.saturating_sub(1),
            },
            end: LspPos {
                line: s.end.line.saturating_sub(1),
                character: s.end.col.saturating_sub(1),
            },
        },
        None => LspRange::zero(),
    }
}

fn core_span_to_lsp_range(span: Option<Span>) -> JsonValue {
    match span {
        Some(_) => core_span_to_lsp_range_struct(span).to_json(),
        None => json!({
            "start": { "line": 0, "character": 0 },
            "end": { "line": 0, "character": 1 },
        }),
    }
}

fn whole_document_range(text: &str) -> JsonValue {
    let lines: Vec<&str> = text.split('\n').collect();
    let end_line = lines.len().saturating_sub(1);
    let end_char = lines
        .last()
        .map(|l| l.trim_end_matches('\r').encode_utf16().count())
        .unwrap_or(0);
    json!({
        "start": { "line": 0, "character": 0 },
        "end": { "line": end_line, "character": end_char },
    })
}

fn target_key(spec_key: &str, anchor: Option<&str>) -> String {
    match anchor {
        Some(a) if !a.is_empty() => format!("{spec_key}#{a}"),
        _ => spec_key.to_string(),
    }
}

fn is_valid_ident(s: &str) -> bool {
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_') {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn is_valid_spec_key(s: &str) -> bool {
    if s.is_empty() || s.len() > 64 {
        return false;
    }
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphabetic() {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn find_token_range_in_span(
    text: &str,
    span: Option<Span>,
    prefix: &str,
    needle: &str,
) -> LspRange {
    let Some(sp) = span else {
        return LspRange::zero();
    };
    let full = format!("{prefix}{needle}");
    let start_line = sp.start.line.saturating_sub(1);
    let end_line = sp.end.line.saturating_sub(1).max(start_line);
    for line_idx in start_line..=end_line {
        if let Some(line) = line_at(text, line_idx) {
            if let Some(byte_pos) = line.find(&full) {
                let start_byte = byte_pos + prefix.len();
                let end_byte = start_byte + needle.len();
                return LspRange {
                    start: LspPos {
                        line: line_idx,
                        character: byte_to_utf16_col(line, start_byte),
                    },
                    end: LspPos {
                        line: line_idx,
                        character: byte_to_utf16_col(line, end_byte),
                    },
                };
            }
        }
    }
    core_span_to_lsp_range_struct(Some(sp))
}

fn find_amp_ref_ranges(
    text: &str,
    span: Option<Span>,
    body: &str,
    raw_key: &str,
    anchor: Option<&str>,
) -> Option<(LspRange, Option<LspRange>, Option<LspRange>)> {
    let sp = span?;
    let needle = format!("&{body}");
    let start_line = sp.start.line.saturating_sub(1);
    let end_line = sp.end.line.saturating_sub(1).max(start_line);
    for line_idx in start_line..=end_line {
        let Some(line) = line_at(text, line_idx) else {
            continue;
        };
        let hint = if line_idx == start_line {
            utf16_col_to_byte(line, sp.start.col.saturating_sub(1))
        } else {
            0
        };
        let found = line[hint..]
            .find(&needle)
            .map(|rel| hint + rel)
            .or_else(|| line.find(&needle));
        if let Some(byte_pos) = found {
            let start_char = byte_to_utf16_col(line, byte_pos);
            let end_char = byte_to_utf16_col(line, byte_pos + needle.len());
            let range = LspRange {
                start: LspPos {
                    line: line_idx,
                    character: start_char,
                },
                end: LspPos {
                    line: line_idx,
                    character: end_char,
                },
            };
            let spec_key_range = if !raw_key.is_empty() {
                let k_start = byte_to_utf16_col(line, byte_pos + 1);
                let k_end = byte_to_utf16_col(line, byte_pos + 1 + raw_key.len());
                Some(LspRange {
                    start: LspPos {
                        line: line_idx,
                        character: k_start,
                    },
                    end: LspPos {
                        line: line_idx,
                        character: k_end,
                    },
                })
            } else {
                None
            };
            let anchor_range = anchor.filter(|a| !a.is_empty()).map(|a| {
                let hash_offset = 1 + raw_key.len() + 1;
                let a_start = byte_to_utf16_col(line, byte_pos + hash_offset);
                let a_end = byte_to_utf16_col(line, byte_pos + hash_offset + a.len());
                LspRange {
                    start: LspPos {
                        line: line_idx,
                        character: a_start,
                    },
                    end: LspPos {
                        line: line_idx,
                        character: a_end,
                    },
                }
            });
            return Some((range, spec_key_range, anchor_range));
        }
    }
    None
}

fn section_anchor_id<'a>(block_type: &str, section: &'a SectionNode) -> Option<&'a str> {
    let id = section.id.as_deref()?;
    let kind = section.kind.as_deref()?;
    match block_type {
        "acceptance_criteria" if kind == "case" => Some(id),
        "state_transitions" if kind == "axis" || kind == "flag" => Some(id),
        "data_model" if kind == "table" || kind == "entity" => Some(id),
        _ => None,
    }
}

fn collect_ast_ref_values(value: &Value, out: &mut Vec<(String, Span)>) {
    match value {
        Value::Ref {
            value: body,
            span: Some(sp),
        } => out.push((body.clone(), *sp)),
        Value::Predicate { value: inner, .. } => collect_ast_ref_values(inner, out),
        Value::List { items, .. } | Value::Tuple { items, .. } => {
            for item in items {
                collect_ast_ref_values(item, out);
            }
        }
        Value::Object(obj) => {
            for entry in &obj.entries {
                collect_ast_ref_values(&entry.value, out);
            }
        }
        _ => {}
    }
}

fn collect_stmt_refs(stmts: &[Statement], out: &mut Vec<(String, Span)>) {
    for stmt in stmts {
        match stmt {
            Statement::Property(p) => collect_ast_ref_values(&p.value, out),
            Statement::Edge(e) => {
                if let (EdgeEndpoint::Ref(body), Some(sp)) = (&e.to, e.span) {
                    out.push((body.clone(), sp));
                }
                if let (EdgeEndpoint::Ref(body), Some(sp)) = (&e.from, e.span) {
                    out.push((body.clone(), sp));
                }
                if let Some(attrs) = &e.attrs {
                    for entry in &attrs.entries {
                        collect_ast_ref_values(&entry.value, out);
                    }
                }
            }
            Statement::PipeRow(row) => {
                for cell in &row.cells {
                    collect_ast_ref_values(cell, out);
                }
                if let Some(outcomes) = &row.outcomes {
                    for cell in outcomes {
                        collect_ast_ref_values(cell, out);
                    }
                }
                if let Some(attrs) = &row.attrs {
                    for entry in &attrs.entries {
                        collect_ast_ref_values(&entry.value, out);
                    }
                }
            }
            Statement::PipeSep(_) => {}
        }
    }
}

fn scan_spec_uri_refs(uri: &str, text: &str, out: &mut Vec<RefOcc>) {
    const PREFIX: &str = "spec://";
    for (line_idx, raw_line) in text.split('\n').enumerate() {
        let line = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        let bytes = line.as_bytes();
        let mut cursor = 0usize;
        while let Some(rel) = line[cursor..].find(PREFIX) {
            let start_byte = cursor + rel;
            let key_start = start_byte + PREFIX.len();
            if key_start >= bytes.len() || !bytes[key_start].is_ascii_alphabetic() {
                cursor = key_start;
                continue;
            }
            let mut key_end = key_start + 1;
            while key_end < bytes.len()
                && key_end - key_start < 64
                && (bytes[key_end].is_ascii_alphanumeric()
                    || bytes[key_end] == b'_'
                    || bytes[key_end] == b'-')
            {
                key_end += 1;
            }
            let key_str = &line[key_start..key_end];
            let mut full_end = key_end;
            let mut target_anchor = None;
            let mut anchor_range = None;
            if key_end < bytes.len() && bytes[key_end] == b'#' {
                let a_start = key_end + 1;
                let mut a_end = a_start;
                while a_end < bytes.len()
                    && (bytes[a_end].is_ascii_alphanumeric()
                        || matches!(bytes[a_end], b'_' | b'.' | b'-'))
                {
                    a_end += 1;
                }
                if a_end > a_start {
                    let a_str = &line[a_start..a_end];
                    target_anchor = Some(a_str.to_string());
                    anchor_range = Some(LspRange {
                        start: LspPos {
                            line: line_idx,
                            character: byte_to_utf16_col(line, a_start),
                        },
                        end: LspPos {
                            line: line_idx,
                            character: byte_to_utf16_col(line, a_end),
                        },
                    });
                    full_end = a_end;
                }
            }
            let range = LspRange {
                start: LspPos {
                    line: line_idx,
                    character: byte_to_utf16_col(line, start_byte),
                },
                end: LspPos {
                    line: line_idx,
                    character: byte_to_utf16_col(line, full_end),
                },
            };
            let spec_key_range = Some(LspRange {
                start: LspPos {
                    line: line_idx,
                    character: byte_to_utf16_col(line, key_start),
                },
                end: LspPos {
                    line: line_idx,
                    character: byte_to_utf16_col(line, key_end),
                },
            });
            out.push(RefOcc {
                uri: uri.to_string(),
                target_spec_key: key_str.to_string(),
                target_anchor,
                range,
                spec_key_range,
                anchor_range,
            });
            cursor = full_end;
        }
    }
}

fn parse_ast_for_doc(uri: &str, doc: &OpenDoc) -> Option<DocumentAst> {
    if is_markdown_doc(uri, &doc.language_id) {
        let extracted = extract_embedded_jiku(&doc.text);
        if !extracted.has_jiku {
            return None;
        }
        let parsed = parse_jiku_core(&extracted.combined_source);
        Some(remap_jiku_ast_from_markdown(
            &parsed.ast,
            &extracted.source_map,
        ))
    } else {
        Some(parse_jiku_core(&doc.text).ast)
    }
}

fn derive_doc_spec_key_and_title(uri: &str, doc: &OpenDoc, ast: &DocumentAst) -> (Option<String>, Option<String>) {
    if let Some(header) = &ast.header {
        return (Some(header.spec_key.clone()), Some(header.title.clone()));
    }
    if is_markdown_doc(uri, &doc.language_id) {
        let res = validate_markdown_jiku(&doc.text, Some(uri_to_filename(uri)), true);
        if let Some(spec_doc) = res.document {
            return (Some(spec_doc.spec_key), Some(spec_doc.title));
        }
    }
    (None, None)
}

fn index_document(uri: &str, doc: &OpenDoc) -> IndexedDoc {
    let mut definitions = Vec::new();
    let mut references = Vec::new();

    if let Some(ast) = parse_ast_for_doc(uri, doc) {
        let (spec_key_opt, title_opt) = derive_doc_spec_key_and_title(uri, doc, &ast);

        if let Some(header) = &ast.header {
            let decl_range = core_span_to_lsp_range_struct(header.span);
            let name_range = find_token_range_in_span(&doc.text, header.span, "spec ", &header.spec_key);
            definitions.push(AnchorDef {
                uri: uri.to_string(),
                spec_key: header.spec_key.clone(),
                anchor: None,
                block_id: None,
                child_id: None,
                title: if header.title.is_empty() {
                    header.spec_key.clone()
                } else {
                    header.title.clone()
                },
                detail: Some(format!("`[spec {}]`", header.spec_key)),
                decl_range,
                name_range,
            });
        } else if let Some(ref sk) = spec_key_opt {
            // Markdown document with derived spec_key (frontmatter or filename).
            definitions.push(AnchorDef {
                uri: uri.to_string(),
                spec_key: sk.clone(),
                anchor: None,
                block_id: None,
                child_id: None,
                title: title_opt.clone().unwrap_or_else(|| sk.clone()),
                detail: Some(format!("Markdown spec `{sk}`")),
                decl_range: LspRange::zero(),
                name_range: LspRange::zero(),
            });
        }

        let mut ast_refs: Vec<(String, Span)> = Vec::new();
        if let Some(header) = &ast.header {
            if let Some(attrs) = &header.attrs {
                for entry in &attrs.entries {
                    collect_ast_ref_values(&entry.value, &mut ast_refs);
                }
            }
        }
        for prop in &ast.properties {
            collect_ast_ref_values(&prop.value, &mut ast_refs);
        }

        for block in &ast.blocks {
            let block_decl = core_span_to_lsp_range_struct(block.span);
            if let Some(ref sk) = spec_key_opt {
                if !block.id.is_empty() {
                    let name_range =
                        find_token_range_in_span(&doc.text, block.span, "#", &block.id);
                    definitions.push(AnchorDef {
                        uri: uri.to_string(),
                        spec_key: sk.clone(),
                        anchor: Some(block.id.clone()),
                        block_id: Some(block.id.clone()),
                        child_id: None,
                        title: if block.title.is_empty() {
                            block.id.clone()
                        } else {
                            block.title.clone()
                        },
                        detail: Some(format!("`[[{} #{}]]`", block.block_type, block.id)),
                        decl_range: block_decl,
                        name_range,
                    });
                }
            }

            if let Some(attrs) = &block.attrs {
                for entry in &attrs.entries {
                    collect_ast_ref_values(&entry.value, &mut ast_refs);
                }
            }
            collect_stmt_refs(&block.statements, &mut ast_refs);

            for section in &block.sections {
                if let (Some(sk), Some(child_id)) =
                    (&spec_key_opt, section_anchor_id(&block.block_type, section))
                {
                    if !block.id.is_empty() {
                        let anchor = format!("{}.{}", block.id, child_id);
                        let sec_decl = section
                            .span
                            .map(|s| core_span_to_lsp_range_struct(Some(s)))
                            .unwrap_or(block_decl);
                        let name_range =
                            find_token_range_in_span(&doc.text, section.span, "#", child_id);
                        let sec_kind = section.kind.as_deref().unwrap_or("section");
                        let sec_title = section
                            .title
                            .as_deref()
                            .or(section.key.as_deref())
                            .unwrap_or(child_id);
                        definitions.push(AnchorDef {
                            uri: uri.to_string(),
                            spec_key: sk.clone(),
                            anchor: Some(anchor),
                            block_id: Some(block.id.clone()),
                            child_id: Some(child_id.to_string()),
                            title: sec_title.to_string(),
                            detail: Some(format!("`[{sec_kind} #{child_id}]` ({})", block.id)),
                            decl_range: sec_decl,
                            name_range,
                        });
                    }
                }
                if let Some(attrs) = &section.attrs {
                    for entry in &attrs.entries {
                        collect_ast_ref_values(&entry.value, &mut ast_refs);
                    }
                }
                collect_stmt_refs(&section.statements, &mut ast_refs);
            }
        }

        for (body, sp) in ast_refs {
            if body.contains(':') {
                continue;
            }
            let (raw_key, anchor_opt) = match body.split_once('#') {
                Some((k, a)) => (k, Some(a)),
                None => (body.as_str(), None),
            };
            let target_spec = if !raw_key.is_empty() {
                raw_key.to_string()
            } else if let Some(ref sk) = spec_key_opt {
                sk.clone()
            } else {
                continue;
            };
            if let Some((range, spec_key_range, anchor_range)) =
                find_amp_ref_ranges(&doc.text, Some(sp), &body, raw_key, anchor_opt)
            {
                references.push(RefOcc {
                    uri: uri.to_string(),
                    target_spec_key: target_spec,
                    target_anchor: anchor_opt.filter(|a| !a.is_empty()).map(str::to_string),
                    range,
                    spec_key_range,
                    anchor_range,
                });
            }
        }
    }

    scan_spec_uri_refs(uri, &doc.text, &mut references);

    IndexedDoc {
        definitions,
        references,
    }
}

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "build" | ".next" | ".cache"
    )
}

fn scan_dir_for_specs(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            if depth > 0 {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if !should_skip_dir(name) {
                        dirs.push(path);
                    }
                }
            }
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        let lower = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        if lower.ends_with(".jiku") || lower.ends_with(".md") || lower.ends_with(".markdown") {
            out.push(path);
        }
    }
    dirs.sort();
    for sub in dirs {
        scan_dir_for_specs(&sub, depth - 1, out);
    }
}

fn build_workspace_index(
    focus_uri: &str,
    open_docs: &HashMap<String, OpenDoc>,
    root_dirs: &[PathBuf],
) -> WorkspaceIndex {
    let mut entries: Vec<(String, OpenDoc)> = Vec::new();
    let mut seen_uris: HashSet<String> = HashSet::new();
    let mut seen_paths: HashSet<PathBuf> = HashSet::new();

    // Open documents always take priority (unsaved editor buffers).
    let mut open_uris: Vec<&String> = open_docs.keys().collect();
    open_uris.sort();
    for uri in open_uris {
        if let Some(doc) = open_docs.get(uri) {
            seen_uris.insert(uri.clone());
            if let Some(p) = file_uri_to_path(uri) {
                if let Ok(canon) = fs::canonicalize(&p) {
                    seen_paths.insert(canon);
                }
                seen_paths.insert(p);
            }
            entries.push((uri.clone(), doc.clone()));
        }
    }

    // Discover sibling files in the focus file's directory and workspace roots.
    let mut candidate_paths: Vec<PathBuf> = Vec::new();
    if let Some(focus_path) = file_uri_to_path(focus_uri) {
        if let Some(parent) = focus_path.parent() {
            scan_dir_for_specs(parent, 0, &mut candidate_paths);
        }
    }
    for root in root_dirs {
        scan_dir_for_specs(root, 3, &mut candidate_paths);
    }
    candidate_paths.sort();

    for path in candidate_paths {
        let canon = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
        if seen_paths.contains(&canon) || seen_paths.contains(&path) {
            continue;
        }
        let uri = path_to_file_uri(&path);
        if seen_uris.contains(&uri) {
            continue;
        }
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let lower = path.to_string_lossy().to_ascii_lowercase();
        let is_md = lower.ends_with(".md") || lower.ends_with(".markdown");
        if is_md && !extract_embedded_jiku(&text).has_jiku {
            continue;
        }
        seen_paths.insert(canon);
        seen_paths.insert(path);
        seen_uris.insert(uri.clone());
        entries.push((
            uri,
            OpenDoc {
                language_id: if is_md {
                    "markdown".to_string()
                } else {
                    "jiku".to_string()
                },
                text,
            },
        ));
    }

    let mut by_uri = HashMap::new();
    let mut definitions_by_target = HashMap::new();
    let mut all_references = Vec::new();

    for (uri, doc) in &entries {
        let indexed = index_document(uri, doc);
        for def in &indexed.definitions {
            let key = target_key(&def.spec_key, def.anchor.as_deref());
            definitions_by_target.entry(key).or_insert_with(|| def.clone());
        }
        all_references.extend(indexed.references.iter().cloned());
        by_uri.insert(uri.clone(), indexed);
    }

    WorkspaceIndex {
        by_uri,
        definitions_by_target,
        all_references,
    }
}

fn reference_matches_def(ref_occ: &RefOcc, def: &AnchorDef) -> bool {
    if ref_occ.target_spec_key != def.spec_key {
        return false;
    }
    match (&def.anchor, &def.child_id, &def.block_id) {
        (None, _, _) => true,
        (Some(anchor), Some(_), _) => ref_occ.target_anchor.as_deref() == Some(anchor.as_str()),
        (Some(_), None, Some(block_id)) => match ref_occ.target_anchor.as_deref() {
            Some(a) => a == block_id || a.starts_with(&format!("{block_id}.")),
            None => false,
        },
        (Some(anchor), None, None) => ref_occ.target_anchor.as_deref() == Some(anchor.as_str()),
    }
}

fn find_reference_at<'a>(doc: &'a IndexedDoc, pos: LspPos) -> Option<&'a RefOcc> {
    doc.references.iter().find(|r| r.range.contains(pos))
}

fn find_definition_at<'a>(doc: &'a IndexedDoc, pos: LspPos) -> Option<&'a AnchorDef> {
    // Prefer tight name_range match first, then decl_range (innermost/latest first).
    if let Some(def) = doc
        .definitions
        .iter()
        .rev()
        .find(|d| d.name_range.contains(pos))
    {
        return Some(def);
    }
    doc.definitions
        .iter()
        .rev()
        .find(|d| d.decl_range.contains(pos))
}

fn resolve_target_def_at<'a>(
    index: &'a WorkspaceIndex,
    uri: &str,
    pos: LspPos,
) -> Option<&'a AnchorDef> {
    let doc = index.by_uri.get(uri)?;
    if let Some(ref_occ) = find_reference_at(doc, pos) {
        if let Some(kr) = ref_occ.spec_key_range {
            if kr.contains(pos) && ref_occ.target_anchor.is_none() {
                return index.definitions_by_target.get(&ref_occ.target_spec_key);
            }
        }
        let full_key = target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
        if let Some(def) = index.definitions_by_target.get(&full_key) {
            return Some(def);
        }
        if let Some(kr) = ref_occ.spec_key_range {
            if kr.contains(pos) {
                return index.definitions_by_target.get(&ref_occ.target_spec_key);
            }
        }
        return None;
    }
    find_definition_at(doc, pos)
}

fn compute_definition(index: &WorkspaceIndex, uri: &str, pos: LspPos) -> JsonValue {
    let Some(doc) = index.by_uri.get(uri) else {
        return JsonValue::Null;
    };
    let Some(ref_occ) = find_reference_at(doc, pos) else {
        return JsonValue::Null;
    };
    let key = target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
    let def = index
        .definitions_by_target
        .get(&key)
        .or_else(|| index.definitions_by_target.get(&ref_occ.target_spec_key));
    match def {
        Some(d) => json!({
            "uri": d.uri,
            "range": d.name_range.to_json(),
        }),
        None => JsonValue::Null,
    }
}

fn compute_references(
    index: &WorkspaceIndex,
    uri: &str,
    pos: LspPos,
    include_declaration: bool,
) -> JsonValue {
    let Some(def) = resolve_target_def_at(index, uri, pos) else {
        return json!([]);
    };
    let mut locations = Vec::new();
    if include_declaration {
        locations.push(json!({
            "uri": def.uri,
            "range": def.name_range.to_json(),
        }));
    }
    for ref_occ in &index.all_references {
        if reference_matches_def(ref_occ, def) {
            locations.push(json!({
                "uri": ref_occ.uri,
                "range": ref_occ.range.to_json(),
            }));
        }
    }
    JsonValue::Array(locations)
}

fn compute_prepare_rename(index: &WorkspaceIndex, uri: &str, pos: LspPos) -> JsonValue {
    let Some(doc) = index.by_uri.get(uri) else {
        return JsonValue::Null;
    };
    if let Some(ref_occ) = find_reference_at(doc, pos) {
        if let Some(kr) = ref_occ.spec_key_range {
            if kr.contains(pos) {
                if let Some(spec_def) = index.definitions_by_target.get(&ref_occ.target_spec_key) {
                    return json!({
                        "range": kr.to_json(),
                        "placeholder": spec_def.spec_key,
                    });
                }
            }
        }
        if let Some(ar) = ref_occ.anchor_range {
            if ar.contains(pos) {
                let full_key =
                    target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
                if let Some(def) = index.definitions_by_target.get(&full_key) {
                    if let Some(ref child_id) = def.child_id {
                        return json!({
                            "range": ar.to_json(),
                            "placeholder": child_id,
                        });
                    }
                    if let Some(ref block_id) = def.block_id {
                        return json!({
                            "range": ar.to_json(),
                            "placeholder": block_id,
                        });
                    }
                }
            }
        }
    }
    if let Some(def) = find_definition_at(doc, pos) {
        if def.uri == uri && def.name_range.contains(pos) {
            let placeholder = def
                .child_id
                .as_deref()
                .or(def.block_id.as_deref())
                .unwrap_or(def.spec_key.as_str());
            return json!({
                "range": def.name_range.to_json(),
                "placeholder": placeholder,
            });
        }
    }
    JsonValue::Null
}

fn compute_rename(
    index: &WorkspaceIndex,
    uri: &str,
    pos: LspPos,
    new_name: &str,
    locale: Locale,
) -> Result<JsonValue, String> {
    let Some(doc) = index.by_uri.get(uri) else {
        return Err(if locale.is_ja() {
            "ドキュメントが開かれていません。".to_string()
        } else {
            "Document is not open.".to_string()
        });
    };

    // Determine exact target definition (if cursor is on spec_key part of &KEY#anchor, rename KEY).
    let target_def = if let Some(ref_occ) = find_reference_at(doc, pos) {
        if let Some(kr) = ref_occ.spec_key_range {
            if kr.contains(pos) {
                index.definitions_by_target.get(&ref_occ.target_spec_key)
            } else {
                let full_key =
                    target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
                index.definitions_by_target.get(&full_key)
            }
        } else {
            let full_key = target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
            index.definitions_by_target.get(&full_key)
        }
    } else {
        find_definition_at(doc, pos)
    };

    let Some(def) = target_def else {
        return Err(if locale.is_ja() {
            "カーソル位置にリネーム可能な定義または参照がありません。".to_string()
        } else {
            "No renameable definition or reference at cursor position.".to_string()
        });
    };

    let is_spec_key = def.anchor.is_none();
    let valid = if is_spec_key {
        is_valid_spec_key(new_name)
    } else {
        is_valid_ident(new_name)
    };
    if !valid {
        return Err(if locale.is_ja() {
            format!("リネーム先の識別子 \"{new_name}\" が Jiku の規則を満たしていません。")
        } else {
            format!("Target identifier \"{new_name}\" is not a valid Jiku identifier.")
        });
    }

    let mut changes: BTreeMap<String, Vec<JsonValue>> = BTreeMap::new();
    let mut add_edit = |target_uri: &str, range: LspRange, text: String| {
        changes
            .entry(target_uri.to_string())
            .or_default()
            .push(json!({
                "range": range.to_json(),
                "newText": text,
            }));
    };

    if def.name_range != LspRange::zero() {
        add_edit(&def.uri, def.name_range, new_name.to_string());
    }

    for ref_occ in &index.all_references {
        if ref_occ.target_spec_key != def.spec_key {
            continue;
        }
        if is_spec_key {
            if let Some(kr) = ref_occ.spec_key_range {
                add_edit(&ref_occ.uri, kr, new_name.to_string());
            }
        } else if let (Some(block_id), Some(child_id)) = (&def.block_id, &def.child_id) {
            let expected = format!("{block_id}.{child_id}");
            if ref_occ.target_anchor.as_deref() == Some(expected.as_str()) {
                if let Some(ar) = ref_occ.anchor_range {
                    add_edit(&ref_occ.uri, ar, format!("{block_id}.{new_name}"));
                }
            }
        } else if let Some(block_id) = &def.block_id {
            if let Some(ar) = ref_occ.anchor_range {
                if ref_occ.target_anchor.as_deref() == Some(block_id.as_str()) {
                    add_edit(&ref_occ.uri, ar, new_name.to_string());
                } else if let Some(anchor) = &ref_occ.target_anchor {
                    let prefix = format!("{block_id}.");
                    if let Some(suffix) = anchor.strip_prefix(&prefix) {
                        add_edit(&ref_occ.uri, ar, format!("{new_name}.{suffix}"));
                    }
                }
            }
        }
    }

    Ok(json!({ "changes": changes }))
}

fn read_lsp_message<R: BufRead>(reader: &mut R) -> io::Result<Option<JsonValue>> {
    let mut content_length: Option<usize> = None;
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Ok(None);
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some((name, value)) = trimmed.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                content_length = value.trim().parse::<usize>().ok();
            }
        }
    }
    let Some(len) = content_length else {
        return Ok(None);
    };
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body)?;
    match serde_json::from_slice::<JsonValue>(&body) {
        Ok(val) => Ok(Some(val)),
        Err(_) => Ok(Some(JsonValue::Null)),
    }
}

fn write_lsp_message<W: Write>(writer: &mut W, payload: &JsonValue) -> io::Result<()> {
    let body = serde_json::to_vec(payload).unwrap_or_default();
    write!(writer, "Content-Length: {}\r\n\r\n", body.len())?;
    writer.write_all(&body)?;
    writer.flush()
}

fn compute_diagnostics(
    uri: &str,
    doc: &OpenDoc,
    open_docs: &HashMap<String, OpenDoc>,
    root_dirs: &[PathBuf],
    locale: Locale,
) -> Vec<JsonValue> {
    let is_md = is_markdown_doc(uri, &doc.language_id);
    if is_md && !extract_embedded_jiku(&doc.text).has_jiku {
        return Vec::new();
    }

    let res = if is_md {
        validate_markdown_jiku_with_locale(&doc.text, Some(uri_to_filename(uri)), true, locale)
    } else {
        validate_jiku_with_locale(&doc.text, true, locale)
    };

    let mut out = Vec::new();
    for d in &res.diagnostics {
        let severity = match d.severity.as_str() {
            "error" => 1,
            "warning" => 2,
            _ => 3,
        };
        out.push(json!({
            "range": span_json_to_lsp_range(d.span.as_ref()),
            "severity": severity,
            "code": d.code,
            "source": "jiku",
            "message": d.message,
        }));
    }

    // Map block IDs to spans so logic lint warnings land on their block header line.
    let block_spans = collect_block_spans(uri, doc);
    for w in &res.warnings {
        let range = block_spans
            .get(&w.block_id)
            .copied()
            .map(|sp| core_span_to_lsp_range(Some(sp)))
            .unwrap_or_else(|| span_json_to_lsp_range(None));
        out.push(json!({
            "range": range,
            "severity": 2,
            "code": format!("JIKU_LINT_{}", w.rule.to_ascii_uppercase()),
            "source": "jiku",
            "message": w.message,
        }));
    }

    // Cross-file reference check (`JIKU_REF_NOT_FOUND`).
    let index = build_workspace_index(uri, open_docs, root_dirs);
    if let Some(indexed) = index.by_uri.get(uri) {
        for ref_occ in &indexed.references {
            let key = target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
            if !index.definitions_by_target.contains_key(&key) {
                let message = if locale.is_ja() {
                    format!("参照先 `{key}` が見つかりません。")
                } else {
                    format!("Referenced target `{key}` was not found.")
                };
                out.push(json!({
                    "range": ref_occ.range.to_json(),
                    "severity": 1,
                    "code": "JIKU_REF_NOT_FOUND",
                    "source": "jiku",
                    "message": message,
                }));
            }
        }
    }

    out
}

fn collect_block_spans(uri: &str, doc: &OpenDoc) -> HashMap<String, Span> {
    let mut map = HashMap::new();
    if let Some(ast) = parse_ast_for_doc(uri, doc) {
        for block in &ast.blocks {
            if let Some(sp) = block.span {
                map.insert(block.id.clone(), sp);
            }
        }
    }
    map
}

fn compute_document_symbols(uri: &str, doc: &OpenDoc) -> Vec<JsonValue> {
    let Some(ast) = parse_ast_for_doc(uri, doc) else {
        return Vec::new();
    };

    let mut block_symbols = Vec::new();
    for block in &ast.blocks {
        let range = core_span_to_lsp_range(block.span);
        let children: Vec<JsonValue> = block
            .sections
            .iter()
            .map(|sec| {
                let srange = core_span_to_lsp_range(sec.span);
                let label = sec
                    .title
                    .as_deref()
                    .or(sec.id.as_deref())
                    .or(sec.key.as_deref())
                    .or(sec.kind.as_deref())
                    .unwrap_or("section");
                json!({
                    "name": label,
                    "detail": sec.kind.as_deref().unwrap_or(""),
                    "kind": 8,
                    "range": srange,
                    "selectionRange": srange,
                })
            })
            .collect();
        block_symbols.push(json!({
            "name": if block.title.is_empty() { block.id.as_str() } else { block.title.as_str() },
            "detail": format!("{} #{}", block.block_type, block.id),
            "kind": 5,
            "range": range,
            "selectionRange": range,
            "children": children,
        }));
    }

    if let Some(header) = &ast.header {
        let hrange = core_span_to_lsp_range(ast.span.or(header.span));
        let sel = core_span_to_lsp_range(header.span);
        vec![json!({
            "name": if header.title.is_empty() { header.spec_key.as_str() } else { header.title.as_str() },
            "detail": header.spec_key,
            "kind": 2,
            "range": hrange,
            "selectionRange": sel,
            "children": block_symbols,
        })]
    } else {
        block_symbols
    }
}

fn block_hover_doc(word: &str) -> Option<&'static str> {
    match word {
        "state_transitions" => Some("**`state_transitions`** (Core)\n\nSingle- or multi-axis state machine with `[axis]`, `[invariant]` forbid rules, reachability, and deadlock verification."),
        "decision_table" => Some("**`decision_table`** (Core)\n\nCondition/outcome table with `hit_policy` (`unique`, `first`, `any`, `collect`) and `condition_domains` conflict & gap checks."),
        "permission_matrix" => Some("**`permission_matrix`** (Core)\n\nRole-by-action RBAC authorization matrix with PR escalation/revocation behavioral diff."),
        "acceptance_criteria" => Some("**`acceptance_criteria`** (Core)\n\nExecutable `[scenario]` and `[case]` specifications cross-checked against `decision_table` and exported as test oracles."),
        "api_operation" => Some("**`api_operation`** (Contracts)\n\nHTTP API contract (`method`, `path`, `[request_body]`, `[response]`) with JSON Schema example checks and OpenAPI 3.1 export."),
        "data_model" => Some("**`data_model`** (Contracts)\n\nLogical/physical schema (`[table]`, `[index]`, `[fk]`, `[entity]`) with PostgreSQL SQL DDL export."),
        "hit_policy" => Some("**`hit_policy`**: `unique` | `first` | `any` | `collect` — controls how overlapping decision table rules are checked."),
        "condition_domains" => Some("**`condition_domains.<col>`**: declares the finite domain of values for a condition column to enable gap detection."),
        "invariant" => Some("**`[invariant #id]`**: declares forbidden state/axis/flag combinations verified via BFS reachability."),
        _ if word.starts_with("x-") => Some("**`x-*` Extension Block**\n\nDomain-specific extension block preserved cleanly by Jiku Layer 1/2 and validated via optional BlockPacks."),
        _ => None,
    }
}

fn compute_hover(
    index: &WorkspaceIndex,
    uri: &str,
    doc: &OpenDoc,
    pos: LspPos,
) -> JsonValue {
    if let Some(indexed) = index.by_uri.get(uri) {
        if let Some(ref_occ) = find_reference_at(indexed, pos) {
            let key = target_key(&ref_occ.target_spec_key, ref_occ.target_anchor.as_deref());
            if let Some(def) = index.definitions_by_target.get(&key) {
                let mut md = format!("**`&{key}`** — {}", def.title);
                if let Some(ref detail) = def.detail {
                    md.push_str("\n\n");
                    md.push_str(detail);
                }
                return json!({
                    "contents": { "kind": "markdown", "value": md },
                    "range": ref_occ.range.to_json(),
                });
            }
        }
    }

    let Some(line_text) = line_at(&doc.text, pos.line) else {
        return JsonValue::Null;
    };
    let chars: Vec<char> = line_text.chars().collect();
    if chars.is_empty() {
        return JsonValue::Null;
    }
    let idx = pos.character.min(chars.len().saturating_sub(1));
    let is_word = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if !is_word(chars[idx]) {
        return JsonValue::Null;
    }
    let mut start = idx;
    while start > 0 && is_word(chars[start - 1]) {
        start -= 1;
    }
    let mut end = idx;
    while end + 1 < chars.len() && is_word(chars[end + 1]) {
        end += 1;
    }
    let word: String = chars[start..=end].iter().collect();
    let Some(markdown) = block_hover_doc(&word) else {
        return JsonValue::Null;
    };
    json!({
        "contents": {
            "kind": "markdown",
            "value": markdown,
        },
        "range": {
            "start": { "line": pos.line, "character": start },
            "end": { "line": pos.line, "character": end + 1 },
        }
    })
}

fn compute_completions() -> JsonValue {
    json!([
        { "label": "state_transitions", "kind": 7, "detail": "Core — Single/multi-axis state machine" },
        { "label": "decision_table", "kind": 7, "detail": "Core — Condition/outcome decision table" },
        { "label": "permission_matrix", "kind": 7, "detail": "Core — Role-by-action authorization matrix" },
        { "label": "acceptance_criteria", "kind": 7, "detail": "Core — Executable scenarios & cases" },
        { "label": "api_operation", "kind": 7, "detail": "Contracts — HTTP API operation (OpenAPI 3.1)" },
        { "label": "data_model", "kind": 7, "detail": "Contracts — Physical/logical schema (SQL DDL)" },
        { "label": "hit_policy = unique", "kind": 10, "detail": "No overlapping rules allowed" },
        { "label": "condition_domains.", "kind": 10, "detail": "Declare closed condition domain" },
        { "label": "[invariant #", "kind": 14, "detail": "Declare forbidden state combination" },
        { "label": "[axis #", "kind": 14, "detail": "Declare multi-axis state axis" },
    ])
}

fn parse_position(params: Option<&JsonValue>) -> Option<(String, LspPos)> {
    let p = params?;
    let uri = p.get("textDocument")?.get("uri")?.as_str()?.to_string();
    let pos = p.get("position")?;
    let line = pos.get("line")?.as_u64()? as usize;
    let character = pos.get("character")?.as_u64()? as usize;
    Some((uri, LspPos { line, character }))
}

fn publish_diagnostics_for<W: Write>(
    writer: &mut W,
    uri: &str,
    docs: &HashMap<String, OpenDoc>,
    root_dirs: &[PathBuf],
    locale: Locale,
) {
    if let Some(doc) = docs.get(uri) {
        let diags = compute_diagnostics(uri, doc, docs, root_dirs, locale);
        let _ = write_lsp_message(
            writer,
            &json!({
                "jsonrpc": "2.0",
                "method": "textDocument/publishDiagnostics",
                "params": { "uri": uri, "diagnostics": diags },
            }),
        );
    }
}

pub fn run_lsp() -> ExitCode {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = BufWriter::new(stdout.lock());

    let mut docs: HashMap<String, OpenDoc> = HashMap::new();
    let mut root_dirs: Vec<PathBuf> = Vec::new();
    let mut locale = std::env::var("JIKU_LOCALE")
        .map(|v| Locale::parse(&v))
        .unwrap_or(Locale::En);
    let mut shutdown_requested = false;

    while let Ok(Some(msg)) = read_lsp_message(&mut reader) {
        if msg.is_null() {
            continue;
        }
        let method = msg.get("method").and_then(JsonValue::as_str).unwrap_or("");
        let id = msg.get("id").cloned();
        let params = msg.get("params");

        match method {
            "initialize" => {
                root_dirs.clear();
                if let Some(p) = params {
                    if let Some(loc_str) = p
                        .get("initializationOptions")
                        .and_then(|o| o.get("locale"))
                        .and_then(JsonValue::as_str)
                        .or_else(|| p.get("locale").and_then(JsonValue::as_str))
                    {
                        locale = Locale::parse(loc_str);
                    }
                    if let Some(root_uri) = p.get("rootUri").and_then(JsonValue::as_str) {
                        if let Some(path) = file_uri_to_path(root_uri) {
                            root_dirs.push(path);
                        }
                    }
                    if let Some(folders) = p.get("workspaceFolders").and_then(JsonValue::as_array) {
                        for f in folders {
                            if let Some(uri) = f.get("uri").and_then(JsonValue::as_str) {
                                if let Some(path) = file_uri_to_path(uri) {
                                    if !root_dirs.contains(&path) {
                                        root_dirs.push(path);
                                    }
                                }
                            }
                        }
                    }
                }
                if let Some(req_id) = id {
                    let resp = json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "capabilities": {
                                "positionEncoding": "utf-16",
                                "textDocumentSync": 1,
                                "documentFormattingProvider": true,
                                "documentSymbolProvider": true,
                                "hoverProvider": true,
                                "definitionProvider": true,
                                "referencesProvider": true,
                                "renameProvider": {
                                    "prepareProvider": true
                                },
                                "completionProvider": {
                                    "triggerCharacters": ["[", "#", "&", "."]
                                }
                            },
                            "serverInfo": {
                                "name": "jiku-native-lsp",
                                "version": env!("CARGO_PKG_VERSION"),
                            }
                        }
                    });
                    if write_lsp_message(&mut writer, &resp).is_err() {
                        break;
                    }
                }
            }
            "initialized" => {}
            "shutdown" => {
                shutdown_requested = true;
                if let Some(req_id) = id {
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": JsonValue::Null }),
                    );
                }
            }
            "exit" => {
                return if shutdown_requested {
                    ExitCode::SUCCESS
                } else {
                    ExitCode::from(1)
                };
            }
            "textDocument/didOpen" => {
                if let Some(td) = params.and_then(|p| p.get("textDocument")) {
                    if let (Some(uri), Some(text)) = (
                        td.get("uri").and_then(JsonValue::as_str),
                        td.get("text").and_then(JsonValue::as_str),
                    ) {
                        let lang = td
                            .get("languageId")
                            .and_then(JsonValue::as_str)
                            .unwrap_or("jiku")
                            .to_string();
                        docs.insert(
                            uri.to_string(),
                            OpenDoc {
                                language_id: lang,
                                text: text.to_string(),
                            },
                        );
                        publish_diagnostics_for(&mut writer, uri, &docs, &root_dirs, locale);
                    }
                }
            }
            "textDocument/didChange" => {
                if let Some(p) = params {
                    if let Some(uri) = p
                        .get("textDocument")
                        .and_then(|t| t.get("uri"))
                        .and_then(JsonValue::as_str)
                    {
                        if let Some(new_text) = p
                            .get("contentChanges")
                            .and_then(JsonValue::as_array)
                            .and_then(|arr| arr.last())
                            .and_then(|c| c.get("text"))
                            .and_then(JsonValue::as_str)
                        {
                            if let Some(doc) = docs.get_mut(uri) {
                                doc.text = new_text.to_string();
                            }
                            publish_diagnostics_for(&mut writer, uri, &docs, &root_dirs, locale);
                        }
                    }
                }
            }
            "textDocument/didSave" => {
                if let Some(uri) = params
                    .and_then(|p| p.get("textDocument"))
                    .and_then(|t| t.get("uri"))
                    .and_then(JsonValue::as_str)
                {
                    let mut open_uris: Vec<String> = docs.keys().cloned().collect();
                    open_uris.sort();
                    // Re-publish for saved doc and other open docs so cross-file refs stay fresh.
                    publish_diagnostics_for(&mut writer, uri, &docs, &root_dirs, locale);
                    for other_uri in open_uris {
                        if other_uri != uri {
                            publish_diagnostics_for(
                                &mut writer,
                                &other_uri,
                                &docs,
                                &root_dirs,
                                locale,
                            );
                        }
                    }
                }
            }
            "textDocument/didClose" => {
                if let Some(uri) = params
                    .and_then(|p| p.get("textDocument"))
                    .and_then(|t| t.get("uri"))
                    .and_then(JsonValue::as_str)
                {
                    docs.remove(uri);
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({
                            "jsonrpc": "2.0",
                            "method": "textDocument/publishDiagnostics",
                            "params": { "uri": uri, "diagnostics": [] },
                        }),
                    );
                }
            }
            "textDocument/formatting" => {
                if let Some(req_id) = id {
                    let edits = params
                        .and_then(|p| p.get("textDocument"))
                        .and_then(|t| t.get("uri"))
                        .and_then(JsonValue::as_str)
                        .and_then(|uri| docs.get(uri).map(|doc| (uri, doc)))
                        .and_then(|(uri, doc)| {
                            let formatted = if is_markdown_doc(uri, &doc.language_id) {
                                format_markdown_jiku(&doc.text).ok()?
                            } else {
                                format_jiku(&doc.text).ok()?
                            };
                            if formatted == doc.text {
                                Some(Vec::new())
                            } else {
                                Some(vec![json!({
                                    "range": whole_document_range(&doc.text),
                                    "newText": formatted,
                                })])
                            }
                        })
                        .unwrap_or_default();
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": edits }),
                    );
                }
            }
            "textDocument/documentSymbol" => {
                if let Some(req_id) = id {
                    let syms = params
                        .and_then(|p| p.get("textDocument"))
                        .and_then(|t| t.get("uri"))
                        .and_then(JsonValue::as_str)
                        .and_then(|uri| docs.get(uri).map(|doc| compute_document_symbols(uri, doc)))
                        .unwrap_or_default();
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": syms }),
                    );
                }
            }
            "textDocument/hover" => {
                if let Some(req_id) = id {
                    let result = parse_position(params)
                        .and_then(|(uri, pos)| {
                            let doc = docs.get(&uri)?;
                            let index = build_workspace_index(&uri, &docs, &root_dirs);
                            Some(compute_hover(&index, &uri, doc, pos))
                        })
                        .unwrap_or(JsonValue::Null);
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    );
                }
            }
            "textDocument/definition" => {
                if let Some(req_id) = id {
                    let result = parse_position(params)
                        .map(|(uri, pos)| {
                            let index = build_workspace_index(&uri, &docs, &root_dirs);
                            compute_definition(&index, &uri, pos)
                        })
                        .unwrap_or(JsonValue::Null);
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    );
                }
            }
            "textDocument/references" => {
                if let Some(req_id) = id {
                    let include_decl = params
                        .and_then(|p| p.get("context"))
                        .and_then(|c| c.get("includeDeclaration"))
                        .and_then(JsonValue::as_bool)
                        .unwrap_or(true);
                    let result = parse_position(params)
                        .map(|(uri, pos)| {
                            let index = build_workspace_index(&uri, &docs, &root_dirs);
                            compute_references(&index, &uri, pos, include_decl)
                        })
                        .unwrap_or_else(|| json!([]));
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    );
                }
            }
            "textDocument/prepareRename" => {
                if let Some(req_id) = id {
                    let result = parse_position(params)
                        .map(|(uri, pos)| {
                            let index = build_workspace_index(&uri, &docs, &root_dirs);
                            compute_prepare_rename(&index, &uri, pos)
                        })
                        .unwrap_or(JsonValue::Null);
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    );
                }
            }
            "textDocument/rename" => {
                if let Some(req_id) = id {
                    let new_name = params
                        .and_then(|p| p.get("newName"))
                        .and_then(JsonValue::as_str);
                    let payload = match (parse_position(params), new_name) {
                        (Some((uri, pos)), Some(name)) => {
                            let index = build_workspace_index(&uri, &docs, &root_dirs);
                            match compute_rename(&index, &uri, pos, name, locale) {
                                Ok(edit) => json!({ "jsonrpc": "2.0", "id": req_id, "result": edit }),
                                Err(msg) => json!({
                                    "jsonrpc": "2.0",
                                    "id": req_id,
                                    "error": { "code": -32602, "message": msg }
                                }),
                            }
                        }
                        _ => json!({
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": { "code": -32602, "message": "textDocument.uri, position, and newName are required" }
                        }),
                    };
                    let _ = write_lsp_message(&mut writer, &payload);
                }
            }
            "textDocument/completion" => {
                if let Some(req_id) = id {
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": compute_completions() }),
                    );
                }
            }
            _ => {
                if let Some(req_id) = id {
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": JsonValue::Null }),
                    );
                }
            }
        }
    }

    if shutdown_requested {
        ExitCode::SUCCESS
    } else {
        ExitCode::SUCCESS
    }
}
