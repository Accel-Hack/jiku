//! Pure Rust Jiku v2 verification, behavioral diff, and zero-dep SVG engine.
//!
//! Built directly on top of `jiku-core` with zero QuickJS or JavaScript runtime dependencies.

pub mod certificate;
pub mod chart;
pub mod diff;
pub mod exporters;
pub mod intervals;
pub mod json_schema;
pub mod lint;
pub mod logic;
pub mod model;
pub mod review;
pub mod state_machine;
pub mod svg;

pub use certificate::{
    CertificateDecisionTableProof, CertificateSolverInfo, CertificateStateMachineProof,
    VerificationCertificate, sha256_hex, verify_certificate_auto, verify_certificate_integrity,
    verify_certificate_jiku, verify_certificate_markdown, verify_certificates_project,
};
pub use diff::{
    BehaviorDiffResult, DecisionDiffSummary, PermissionChange, PermissionDiffSummary,
    StateDiffSummary, compute_behavior_diff,
};
pub use exporters::{
    export_openapi_json, export_openapi_yaml, export_sql_ddl, export_test_oracle_json,
};
pub use intervals::{
    DecisionConflict, DecisionGapResult, Predicate, detect_decision_table_conflicts,
    detect_decision_table_gaps, evaluate_decision_table, parse_cell_predicate,
    parse_single_predicate, predicates_overlap,
};
pub use lint::{LintWarning, Locale, collect_lint_warnings, collect_lint_warnings_with_locale};
pub use model::{
    DataModelColumnDef, DataModelFk, DataModelIndex, EngineDiagnostic, PositionJson,
    STANDARD_BLOCK_TYPES, SpanJson, SpecBlock, SpecDocument, TbdItem, lower_ast,
};
pub use state_machine::{InvariantViolation, StateAnalysis, TraceStep, analyze_state_machine};
pub use svg::{
    SvgOutput, render_decision_table_svg, render_document_svgs, render_preview_html,
    render_state_machine_svg,
};

use jiku_core::{
    extract_embedded_jiku, format_jiku_core, parse_jiku_core, remap_span_from_markdown,
    replace_markdown_jiku_fences,
};
use serde::{Deserialize, Serialize};

pub const MAX_INPUT_UTF16_LEN: usize = 1_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ValidationResult {
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document: Option<SpecDocument>,
    pub diagnostics: Vec<EngineDiagnostic>,
    pub warnings: Vec<LintWarning>,
    pub tbd_items: Vec<TbdItem>,
}

/// Stable Markdown identity shared by native tools and TypeScript hosts.
pub fn derive_spec_key(filename: Option<&str>) -> String {
    let name = filename.unwrap_or("").rsplit(['/', '\\']).next().unwrap_or("");
    let stem = match name.rsplit_once('.') {
        Some((stem, ext)) if ["md", "markdown", "jiku"].iter().any(|e| e.eq_ignore_ascii_case(ext)) => stem,
        _ => name,
    };
    if !stem.is_ascii() {
        let hash = stem.bytes().fold(0x811c9dc5_u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(0x01000193)
        });
        return format!("DOC-{hash:08x}");
    }
    // Preserve case, underscores and literal hyphens. Collapse runs of other characters.
    let mut result = String::new();
    let mut separator = false;
    for ch in stem.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-') {
            if separator { result.push('-'); }
            separator = false;
            result.push(ch);
        } else {
            separator = true;
        }
    }
    let key = result.trim_matches('-');
    match key.as_bytes().first() {
        None => "SPEC-DOC".into(),
        Some(first) if first.is_ascii_alphabetic() => key.to_string(),
        _ => format!("S-{key}"),
    }
}

pub fn validate_jiku(source: &str, allow_tbd: bool) -> ValidationResult {
    validate_jiku_with_locale(source, allow_tbd, Locale::En)
}

pub fn validate_jiku_with_locale(
    source: &str,
    allow_tbd: bool,
    locale: Locale,
) -> ValidationResult {
    let utf16_len: usize = source.chars().map(char::len_utf16).sum();
    if utf16_len > MAX_INPUT_UTF16_LEN {
        let msg = if locale.is_ja() {
            format!("入力長（{utf16_len}）が上限（{MAX_INPUT_UTF16_LEN}）を超えています。")
        } else {
            format!("Input length ({utf16_len}) exceeds limit ({MAX_INPUT_UTF16_LEN}).")
        };
        return ValidationResult {
            valid: false,
            document: None,
            diagnostics: vec![EngineDiagnostic::error("JIKU_MAX_LENGTH", msg, None, None)],
            warnings: Vec::new(),
            tbd_items: Vec::new(),
        };
    }

    let parsed = parse_jiku_core(source);
    let mut diagnostics: Vec<EngineDiagnostic> =
        parsed.diagnostics.iter().map(EngineDiagnostic::from_core).collect();
    let has_core_errors = diagnostics.iter().any(|d| d.severity == "error");
    if has_core_errors {
        return ValidationResult {
            valid: false,
            document: None,
            diagnostics,
            warnings: Vec::new(),
            tbd_items: Vec::new(),
        };
    }

    let lowered = lower_ast(&parsed.ast, allow_tbd);
    diagnostics.extend(lowered.diagnostics);
    let warnings = match &lowered.document {
        Some(doc) => collect_lint_warnings_with_locale(doc, &lowered.all_strings, locale),
        None => Vec::new(),
    };
    let valid = lowered.document.is_some() && !diagnostics.iter().any(|d| d.severity == "error");

    ValidationResult {
        valid,
        document: lowered.document,
        diagnostics,
        warnings,
        tbd_items: lowered.tbd_items,
    }
}

pub fn validate_markdown_jiku(
    markdown: &str,
    filename: Option<&str>,
    allow_tbd: bool,
) -> ValidationResult {
    validate_markdown_jiku_with_locale(markdown, filename, allow_tbd, Locale::En)
}

pub fn validate_markdown_jiku_with_locale(
    markdown: &str,
    filename: Option<&str>,
    allow_tbd: bool,
    locale: Locale,
) -> ValidationResult {
    validate_extracted_markdown(&extract_embedded_jiku(markdown), filename, allow_tbd, locale)
}

fn validate_extracted_markdown(
    extracted: &jiku_core::ExtractedMarkdownJiku,
    filename: Option<&str>,
    allow_tbd: bool,
    locale: Locale,
) -> ValidationResult {
    if !extracted.has_jiku {
        let msg = if locale.is_ja() {
            "Markdown ファイル内に ```jiku フェンスブロックが見つかりません。"
        } else {
            "Markdown file contains no fenced ```jiku blocks."
        };
        return ValidationResult {
            valid: false,
            document: None,
            diagnostics: vec![EngineDiagnostic::error(
                "JIKU_MARKDOWN_NO_JIKU",
                msg,
                None,
                None,
            )],
            warnings: Vec::new(),
            tbd_items: Vec::new(),
        };
    }

    let parsed_check = parse_jiku_core(&extracted.combined_source);
    let (virtual_source, header_line_offset) = if parsed_check.ast.header.is_some() {
        (extracted.combined_source.clone(), 0usize)
    } else {
        let key = extracted
            .frontmatter_spec_key
            .clone()
            .unwrap_or_else(|| derive_spec_key(filename));
        let title = extracted
            .frontmatter_title
            .clone()
            .or(extracted.first_heading.clone())
            .unwrap_or_else(|| key.clone());
        let escaped_title = title.replace('\\', "\\\\").replace('"', "\\\"");
        (
            format!("[spec {key}] \"{escaped_title}\"\nversion = 1\n\n{}", extracted.combined_source),
            3usize,
        )
    };

    let mut res = validate_jiku_with_locale(&virtual_source, allow_tbd, locale);
    for d in &mut res.diagnostics {
        if let Some(span) = &mut d.span {
            if span.start.line > header_line_offset {
                let virt_span = jiku_core::Span {
                    start: jiku_core::Position {
                        line: span.start.line - header_line_offset,
                        col: span.start.col,
                        offset: span.start.offset,
                    },
                    end: jiku_core::Position {
                        line: span.end.line.saturating_sub(header_line_offset).max(1),
                        col: span.end.col,
                        offset: span.end.offset,
                    },
                };
                let mapped = remap_span_from_markdown(&virt_span, &extracted.source_map);
                *span = SpanJson::from(mapped);
            }
        }
    }
    res
}

pub fn format_jiku(source: &str) -> Result<String, Vec<EngineDiagnostic>> {
    format_fragment(source, None)
}

// A Markdown fence may refer to the implicit page or to a header in another fence.
fn format_fragment(source: &str, implicit_page: Option<&str>) -> Result<String, Vec<EngineDiagnostic>> {
    let parsed = parse_jiku_core(source);
    let mut errors: Vec<EngineDiagnostic> = parsed.diagnostics.iter()
        .filter(|d| d.severity == jiku_core::DiagnosticSeverity::Error)
        .map(EngineDiagnostic::from_core)
        .collect();
    if !errors.is_empty() {
        return Err(errors);
    }
    if !parsed.ast.blocks.iter().any(|b| b.block_type.starts_with("x-")) {
        return Ok(format_jiku_core(&parsed.ast));
    }
    if implicit_page.is_none() {
        let validated = lower_ast(&parsed.ast, false);
        if validated.document.is_none() {
            return Err(validated.diagnostics);
        }
    }

    let mut canonical = parsed.ast.clone();
    if let Some(header) = &mut canonical.header {
        if let Some(attrs) = header.attrs.take() {
            canonical.properties.splice(0..0, attrs.entries.into_iter().map(|e| jiku_core::PropertyStatement {
                key: e.key, value: e.value, span: e.span, comments: None,
            }));
        }
        if !canonical.properties.iter().any(|p| p.key == ["version"]) {
            canonical.properties.insert(0, jiku_core::PropertyStatement {
                key: vec!["version".into()], value: jiku_core::Value::Number { value: 1., span: None },
                span: None, comments: None,
            });
        }
    }
    let page = parsed.ast.header.as_ref().map(|h| h.spec_key.as_str()).or(implicit_page);
    for block in &mut canonical.blocks {
        if block.block_type == "decision_table" {
            for stmt in &mut block.statements {
                if let jiku_core::Statement::PipeSep(sep) = stmt {
                    // Unnamed outcomes still occupy one column in canonical Jiku.
                    if sep.right_count.unwrap_or(0) == 0 {
                        sep.right_count = Some(1);
                    }
                }
            }
        } else if block.block_type.starts_with("x-") {
            model::extension::normalize(block, page, &mut errors);
            model::extension::canonical_properties(&mut block.statements);
            for section in &mut block.sections {
                model::extension::canonical_properties(&mut section.statements);
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    canonical.trailing_comments.clear();
    jiku_core::transfer_jiku_comments(&parsed.ast, &mut canonical);
    let output = format_jiku_core(&canonical);
    if output.encode_utf16().count() > MAX_INPUT_UTF16_LEN {
        return Err(vec![EngineDiagnostic::error("JIKU_MAX_LENGTH", "Formatted document exceeds the size limit.", None, None)]);
    }
    Ok(output)
}

/// Formats each embedded ```jiku fence while preserving the surrounding Markdown.
pub fn format_markdown_jiku(markdown: &str) -> Result<String, Vec<EngineDiagnostic>> {
    format_markdown_jiku_with_filename(markdown, None)
}

pub fn format_markdown_jiku_with_filename(
    markdown: &str, filename: Option<&str>,
) -> Result<String, Vec<EngineDiagnostic>> {
    let extracted = extract_embedded_jiku(markdown);
    if !extracted.has_jiku {
        return Ok(markdown.to_string());
    }
    let validation = validate_extracted_markdown(&extracted, filename, false, Locale::En);
    let Some(doc) = validation.document else { return Err(validation.diagnostics) };
    let mut replacements = Vec::with_capacity(extracted.fences.len());
    for fence in &extracted.fences {
        let formatted = format_fragment(&fence.raw_body, Some(&doc.spec_key))?;
        replacements.push(formatted.trim_end_matches('\n').to_string());
    }
    Ok(replace_markdown_jiku_fences(
        markdown,
        &extracted.fences,
        &replacements,
    ))
}

/// Keep synthetic Markdown headers for validation only. Prose, headings and
/// file-derived identifiers must never be compared as standalone Jiku source.
fn comparison_input<'a>(
    source: &'a str,
    filename: Option<&str>,
) -> (std::borrow::Cow<'a, str>, ValidationResult, Option<jiku_core::MarkdownSourceMap>) {
    let extracted = extract_embedded_jiku(source);
    let markdown_file = filename.is_some_and(|name| {
        let lower = name.to_ascii_lowercase();
        lower.ends_with(".md") || lower.ends_with(".markdown")
    });
    if markdown_file || extracted.has_jiku {
        let validation = validate_extracted_markdown(&extracted, filename, true, Locale::En);
        (std::borrow::Cow::Owned(extracted.combined_source), validation, Some(extracted.source_map))
    } else {
        (std::borrow::Cow::Borrowed(source), validate_jiku(source, true), None)
    }
}

/// Compare two revisions and retain both validation reports for MCP.
pub fn diff_jiku_inputs(
    before: &str,
    before_file: Option<&str>,
    after: &str,
    after_file: Option<&str>,
) -> (BehaviorDiffResult, ValidationResult, ValidationResult) {
    let (old, b_val, old_map) = comparison_input(before, before_file);
    let (new, a_val, new_map) = comparison_input(after, after_file);
    let mut diff = compute_behavior_diff(&old, &new, b_val.document.as_ref(), a_val.document.as_ref());
    diff.review.check_inputs(&b_val, &a_val);
    for f in &mut diff.review.findings {
        if matches!(f.reason.as_str(), "invalid_source" | "unresolved_tbd") && f.example == "before" {
            f.side = "before".into();
        }
        let (file, map) = if f.side == "before" { (before_file, &old_map) } else { (after_file, &new_map) };
        f.file = file.map(str::to_owned);
        if let (Some(line), Some(map)) = (f.line, map) {
            f.line = map.lines.get(line - 1).map(|m| m.original_line);
        }
    }
    (diff, b_val, a_val)
}

pub fn diff_jiku(before: &str, after: &str) -> BehaviorDiffResult {
    diff_jiku_inputs(before, None, after, None).0
}

pub fn render_svg(source: &str) -> Vec<SvgOutput> {
    match validate_jiku(source, false).document {
        Some(doc) => render_document_svgs(&doc),
        None => Vec::new(),
    }
}

pub fn list_tbd(source: &str) -> Vec<TbdItem> {
    validate_jiku(source, true).tbd_items
}
