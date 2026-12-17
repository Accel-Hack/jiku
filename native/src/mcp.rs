//! Zero-dependency Model Context Protocol (MCP) server over stdio (`jiku mcp`).
//!
//! Speaks JSON-RPC 2.0 over stdin/stdout (supporting both standard MCP
//! newline-delimited JSON and `Content-Length` framed JSON-RPC) and exposes
//! 5 deterministic 0-Token verification tools for AI coding agents:
//! - `jiku_lint`
//! - `jiku_diff`
//! - `jiku_format`
//! - `jiku_export`
//! - `jiku_render_svg`

use jiku_core::extract_embedded_jiku;
use jiku_engine::{
    compute_behavior_diff, export_openapi_json, export_openapi_yaml, export_sql_ddl,
    export_test_oracle_json, format_jiku, format_markdown_jiku, render_document_svgs,
    validate_jiku_with_locale, validate_markdown_jiku_with_locale, Locale, ValidationResult,
};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::process::ExitCode;

const DEFAULT_PROTOCOL_VERSION: &str = "2024-11-05";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Framing {
    Ndjson,
    ContentLength,
}

fn read_mcp_message<R: BufRead>(reader: &mut R) -> io::Result<Option<(Framing, Value)>> {
    let mut first_line = String::new();
    loop {
        first_line.clear();
        let n = reader.read_line(&mut first_line)?;
        if n == 0 {
            return Ok(None);
        }
        let trimmed = first_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Support Content-Length framing in addition to standard MCP NDJSON.
        if let Some((name, value)) = trimmed.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                let mut content_length = value.trim().parse::<usize>().ok();
                let mut header = String::new();
                loop {
                    header.clear();
                    let hn = reader.read_line(&mut header)?;
                    if hn == 0 {
                        return Ok(None);
                    }
                    let ht = header.trim_end_matches(['\r', '\n']);
                    if ht.is_empty() {
                        break;
                    }
                    if let Some((k, v)) = ht.split_once(':') {
                        if k.trim().eq_ignore_ascii_case("content-length") {
                            content_length = v.trim().parse::<usize>().ok();
                        }
                    }
                }
                let Some(len) = content_length else {
                    return Ok(Some((Framing::ContentLength, Value::Null)));
                };
                let mut body = vec![0u8; len];
                reader.read_exact(&mut body)?;
                let parsed = serde_json::from_slice::<Value>(&body).unwrap_or(Value::Null);
                return Ok(Some((Framing::ContentLength, parsed)));
            }
        }
        let parsed = serde_json::from_str::<Value>(trimmed).unwrap_or(Value::Null);
        return Ok(Some((Framing::Ndjson, parsed)));
    }
}

fn write_mcp_message<W: Write>(
    writer: &mut W,
    framing: Framing,
    payload: &Value,
) -> io::Result<()> {
    let body = serde_json::to_vec(payload).unwrap_or_default();
    match framing {
        Framing::Ndjson => {
            writer.write_all(&body)?;
            writer.write_all(b"\n")?;
        }
        Framing::ContentLength => {
            write!(writer, "Content-Length: {}\r\n\r\n", body.len())?;
            writer.write_all(&body)?;
        }
    }
    writer.flush()
}

fn is_markdown_hint(filename: Option<&str>, source: &str) -> bool {
    if let Some(name) = filename {
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".md") || lower.ends_with(".markdown") {
            return true;
        }
    }
    extract_embedded_jiku(source).has_jiku
}

fn resolve_input(
    args: &Value,
    source_key: &str,
    path_key: &str,
    filename_key: &str,
) -> Result<(String, Option<String>), String> {
    let explicit_filename = args
        .get(filename_key)
        .and_then(Value::as_str)
        .map(str::to_string);
    if let Some(src) = args.get(source_key).and_then(Value::as_str) {
        return Ok((src.to_string(), explicit_filename));
    }
    if let Some(path) = args.get(path_key).and_then(Value::as_str) {
        let content =
            fs::read_to_string(path).map_err(|e| format!("Failed to read '{path}': {e}"))?;
        let fname = explicit_filename.or_else(|| Some(path.to_string()));
        return Ok((content, fname));
    }
    Err(format!(
        "Either '{source_key}' or '{path_key}' must be provided."
    ))
}

fn validate_any(
    source: &str,
    filename: Option<&str>,
    allow_tbd: bool,
    locale: Locale,
) -> ValidationResult {
    if is_markdown_hint(filename, source) {
        validate_markdown_jiku_with_locale(source, filename, allow_tbd, locale)
    } else {
        validate_jiku_with_locale(source, allow_tbd, locale)
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "jiku_lint",
            "description": "Validate a .jiku or Markdown-embedded ```jiku specification and run 0-Token verification (deadlocks, forbidden invariants, decision-table conflicts/gaps, acceptance cross-execution, JSON Schema examples).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string", "description": "Raw .jiku or Markdown source text containing ```jiku blocks." },
                    "path": { "type": "string", "description": "Path to a local .jiku or .md file (used when source is omitted)." },
                    "filename": { "type": "string", "description": "Optional virtual filename (e.g. 'order-spec.md') for Markdown spec_key derivation." },
                    "allow_tbd": { "type": "boolean", "description": "Allow unresolved `?` TBD markers without failing validation (default: true)." },
                    "locale": { "type": "string", "enum": ["en", "ja"], "description": "Diagnostic language ('en' default, or 'ja')." }
                }
            }
        },
        {
            "name": "jiku_diff",
            "description": "Return structuredContent with before/after validation, diff, complete and unchecked. Compute a semantic and behavioral diff between two versions of a .jiku or Markdown-embedded ```jiku specification (state transitions, decision table rules, permission escalations/revocations).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "before": { "type": "string", "description": "Before specification source (.jiku or Markdown)." },
                    "after": { "type": "string", "description": "After specification source (.jiku or Markdown)." },
                    "before_path": { "type": "string", "description": "Path to the before file (used when before is omitted)." },
                    "after_path": { "type": "string", "description": "Path to the after file (used when after is omitted)." },
                    "before_filename": { "type": "string", "description": "Optional filename hint for before source." },
                    "after_filename": { "type": "string", "description": "Optional filename hint for after source." }
                }
            }
        },
        {
            "name": "jiku_format",
            "description": "Format a .jiku file or all ```jiku fences inside a Markdown file into canonical Jiku syntax while preserving surrounding Markdown prose.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string", "description": "Raw .jiku or Markdown source text." },
                    "path": { "type": "string", "description": "Path to a local .jiku or .md file (used when source is omitted)." },
                    "filename": { "type": "string", "description": "Optional filename hint (e.g. 'spec.md')." }
                }
            }
        },
        {
            "name": "jiku_export",
            "description": "Export a validated .jiku or Markdown-embedded ```jiku specification to OpenAPI 3.1 (YAML/JSON), PostgreSQL SQL DDL, or an executable test oracle JSON.",
            "inputSchema": {
                "type": "object",
                "required": ["target"],
                "properties": {
                    "source": { "type": "string", "description": "Raw .jiku or Markdown source text." },
                    "path": { "type": "string", "description": "Path to a local .jiku or .md file (used when source is omitted)." },
                    "filename": { "type": "string", "description": "Optional filename hint." },
                    "target": {
                        "type": "string",
                        "enum": ["openapi", "sql", "oracle"],
                        "description": "Target export format."
                    },
                    "format": {
                        "type": "string",
                        "enum": ["yaml", "json"],
                        "description": "Output serialization for openapi target (default: yaml)."
                    }
                }
            }
        },
        {
            "name": "jiku_render_svg",
            "description": "Render standalone zero-React inline SVG diagrams for state_transitions and decision_table blocks in a .jiku or Markdown specification.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string", "description": "Raw .jiku or Markdown source text." },
                    "path": { "type": "string", "description": "Path to a local .jiku or .md file (used when source is omitted)." },
                    "filename": { "type": "string", "description": "Optional filename hint." }
                }
            }
        }
    ])
}

fn tool_ok(text: String) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "isError": false
    })
}

fn tool_err(message: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": message.into() }],
        "isError": true
    })
}

fn verification(v: &ValidationResult) -> Value {
    json!({
        "valid": v.valid, "diagnostics": v.diagnostics,
        "warnings": v.warnings, "tbdItems": v.tbd_items,
    })
}

fn comparison_scope(
    before: &ValidationResult,
    after: &ValidationResult,
    diff: &jiku_engine::BehaviorDiffResult,
) -> (bool, Vec<String>) {
    let mut reasons = std::collections::BTreeSet::new();
    for result in [before, after] {
        if !result.valid || result.document.is_none() {
            reasons.insert("invalid_source".to_string());
        }
        if !result.tbd_items.is_empty() {
            reasons.insert("unresolved_tbd".to_string());
        }
        if let Some(doc) = &result.document {
            for block in &doc.blocks {
                if let jiku_engine::SpecBlock::StateTransitions(state) = block {
                    if jiku_engine::analyze_state_machine(state).truncated {
                        reasons.insert("state_space_truncated".to_string());
                    }
                }
            }
        }
    }
    for table in &diff.decision_tables {
        if !table.comparable {
            reasons.insert(table.reason.clone().unwrap_or_else(|| "uncomparable".into()));
        }
    }
    let complete = reasons.is_empty();
    let mut unchecked = vec!["markdown_prose".into(), "implementation".into(),
                             "full_schema_compatibility".into()];
    unchecked.extend(reasons);
    (complete, unchecked)
}

fn call_tool(name: &str, args: &Value) -> Value {
    match name {
        "jiku_lint" => {
            let (source, filename) = match resolve_input(args, "source", "path", "filename") {
                Ok(v) => v,
                Err(e) => return tool_err(e),
            };
            let allow_tbd = args
                .get("allow_tbd")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let locale = args
                .get("locale")
                .and_then(Value::as_str)
                .map(Locale::parse)
                .unwrap_or(Locale::En);
            let res = validate_any(&source, filename.as_deref(), allow_tbd, locale);
            let payload = json!({
                "valid": res.valid,
                "specKey": res.document.as_ref().map(|d| d.spec_key.as_str()),
                "title": res.document.as_ref().map(|d| d.title.as_str()),
                "blockCount": res.document.as_ref().map(|d| d.blocks.len()).unwrap_or(0),
                "diagnostics": res.diagnostics,
                "warnings": res.warnings,
                "tbdItems": res.tbd_items,
            });
            tool_ok(serde_json::to_string_pretty(&payload).unwrap_or_default())
        }
        "jiku_diff" => {
            let (before, before_file) =
                match resolve_input(args, "before", "before_path", "before_filename") {
                    Ok(v) => v,
                    Err(e) => return tool_err(e),
                };
            let (after, after_file) =
                match resolve_input(args, "after", "after_path", "after_filename") {
                    Ok(v) => v,
                    Err(e) => return tool_err(e),
                };
            let b_val = validate_any(&before, before_file.as_deref(), true, Locale::En);
            let a_val = validate_any(&after, after_file.as_deref(), true, Locale::En);
            let b_ast_src = if is_markdown_hint(before_file.as_deref(), &before) {
                extract_embedded_jiku(&before).combined_source
            } else {
                before
            };
            let a_ast_src = if is_markdown_hint(after_file.as_deref(), &after) {
                extract_embedded_jiku(&after).combined_source
            } else {
                after
            };
            let diff = compute_behavior_diff(
                &b_ast_src,
                &a_ast_src,
                b_val.document.as_ref(),
                a_val.document.as_ref(),
            );
            let (complete, unchecked) = comparison_scope(&b_val, &a_val, &diff);
            let mut reply = tool_ok(serde_json::to_string_pretty(&diff).unwrap_or_default());
            reply["structuredContent"] = json!({
                "before": verification(&b_val),
                "after": verification(&a_val),
                "complete": complete, "unchecked": unchecked, "diff": diff,
            });
            reply
        }
        "jiku_format" => {
            let (source, filename) = match resolve_input(args, "source", "path", "filename") {
                Ok(v) => v,
                Err(e) => return tool_err(e),
            };
            let result = if is_markdown_hint(filename.as_deref(), &source) {
                format_markdown_jiku(&source)
            } else {
                format_jiku(&source)
            };
            match result {
                Ok(formatted) => tool_ok(formatted),
                Err(diags) => tool_err(
                    serde_json::to_string_pretty(&json!({ "diagnostics": diags }))
                        .unwrap_or_else(|_| "Failed to format Jiku source.".to_string()),
                ),
            }
        }
        "jiku_export" => {
            let (source, filename) = match resolve_input(args, "source", "path", "filename") {
                Ok(v) => v,
                Err(e) => return tool_err(e),
            };
            let Some(target) = args.get("target").and_then(Value::as_str) else {
                return tool_err("Missing required argument 'target' (openapi | sql | oracle).");
            };
            let format = args
                .get("format")
                .and_then(Value::as_str)
                .unwrap_or("yaml");
            let res = validate_any(&source, filename.as_deref(), true, Locale::En);
            let Some(doc) = res.document else {
                return tool_err(
                    serde_json::to_string_pretty(&json!({ "diagnostics": res.diagnostics }))
                        .unwrap_or_else(|_| "Specification failed validation.".to_string()),
                );
            };
            let out = match target {
                "openapi" => match format {
                    "json" => {
                        serde_json::to_string_pretty(&export_openapi_json(&doc)).unwrap_or_default()
                    }
                    "yaml" => export_openapi_yaml(&doc),
                    other => {
                        return tool_err(format!(
                            "Unsupported openapi format '{other}' (expected 'yaml' or 'json')."
                        ));
                    }
                },
                "sql" => export_sql_ddl(&doc),
                "oracle" => {
                    serde_json::to_string_pretty(&export_test_oracle_json(&doc)).unwrap_or_default()
                }
                other => {
                    return tool_err(format!(
                        "Unsupported export target '{other}' (expected 'openapi', 'sql', or 'oracle')."
                    ));
                }
            };
            tool_ok(out)
        }
        "jiku_render_svg" => {
            let (source, filename) = match resolve_input(args, "source", "path", "filename") {
                Ok(v) => v,
                Err(e) => return tool_err(e),
            };
            let res = validate_any(&source, filename.as_deref(), true, Locale::En);
            let Some(doc) = res.document else {
                return tool_err(
                    serde_json::to_string_pretty(&json!({ "diagnostics": res.diagnostics }))
                        .unwrap_or_else(|_| "Specification failed validation.".to_string()),
                );
            };
            let svgs = render_document_svgs(&doc);
            tool_ok(serde_json::to_string_pretty(&svgs).unwrap_or_default())
        }
        other => tool_err(format!("Unknown Jiku MCP tool: {other}")),
    }
}

fn negotiate_protocol_version(params: Option<&Value>) -> &'static str {
    match params
        .and_then(|p| p.get("protocolVersion"))
        .and_then(Value::as_str)
    {
        Some("2025-06-18") => "2025-06-18",
        Some("2025-03-26") => "2025-03-26",
        Some("2024-11-05") => "2024-11-05",
        _ => DEFAULT_PROTOCOL_VERSION,
    }
}

pub fn run_mcp() -> ExitCode {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = BufWriter::new(stdout.lock());

    while let Ok(Some((framing, msg))) = read_mcp_message(&mut reader) {
        if msg.is_null() {
            continue;
        }
        let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
        let id = msg.get("id").cloned();
        let params = msg.get("params");

        // Notifications have no `id` and expect no JSON-RPC response.
        if id.is_none() {
            continue;
        }
        let req_id = id.unwrap();

        let response = match method {
            "initialize" => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": negotiate_protocol_version(params),
                    "capabilities": {
                        "tools": { "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "jiku",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }
            }),
            "ping" => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {}
            }),
            "tools/list" => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": tool_definitions()
                }
            }),
            "tools/call" => {
                let name = params
                    .and_then(|p| p.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let empty_args = json!({});
                let args = params
                    .and_then(|p| p.get("arguments"))
                    .unwrap_or(&empty_args);
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": call_tool(name, args)
                })
            }
            _ => json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32601,
                    "message": format!("Method not found: {method}")
                }
            }),
        };

        if write_mcp_message(&mut writer, framing, &response).is_err() {
            break;
        }
    }

    ExitCode::SUCCESS
}
