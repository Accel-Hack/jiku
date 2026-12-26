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
    diff_jiku_inputs, export_openapi_json, export_openapi_yaml, export_sql_ddl,
    export_test_oracle_json, format_jiku, format_markdown_jiku_with_filename,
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
            "name": "jiku_verify",
            "description": "Run full formal verification on a .jiku or Markdown specification: symbolic decision-table proofs, ROBDD/BFS temporal state-machine proofs, cross-block guard/RBAC/SoD/DB-enum verification, and model-checked CEGIS repair hints.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "source": { "type": "string", "description": "Raw .jiku or Markdown source text containing ```jiku blocks." },
                    "path": { "type": "string", "description": "Path to a local .jiku or .md file (used when source is omitted)." },
                    "filename": { "type": "string", "description": "Optional virtual filename (e.g. 'order-spec.md') for Markdown spec_key derivation." },
                    "allow_tbd": { "type": "boolean", "description": "Allow unresolved `?` TBD markers without failing validation (default: true)." },
                    "locale": { "type": "string", "enum": ["en", "ja"], "description": "Diagnostic language ('en' default, or 'ja')." },
                    "include_repairs": { "type": "boolean", "description": "Include model-checked CEGIS minimal repair hints for detected violations (default: true)." }
                }
            }
        },
        {
            "name": "jiku_diff",
            "description": "Return structuredContent with before/after validation, diff, complete, unchecked, authorReason, actions and approvals. Compute a semantic and behavioral diff between two versions of a .jiku or Markdown-embedded ```jiku specification (state transitions, decision table rules, permission escalations/revocations).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "change_reason": { "type": "string", "description": "Author-provided intent. Treated as unverified context." },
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
            "description": "Render standalone zero-React inline SVG diagrams for state_transitions, decision_table and supported x-chart blocks in a .jiku or Markdown specification.",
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
        "jiku_verify" => {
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
            let include_repairs = args
                .get("include_repairs")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            let res = validate_any(&source, filename.as_deref(), allow_tbd, locale);
            let formal = res.document.as_ref().map(|d| {
                jiku_engine::logic::repair::build_formal_verification_summary_native(
                    d,
                    include_repairs,
                )
            });
            let complete = res.valid && formal.as_ref().is_some_and(|f| f.complete);
            let verdict = if !res.valid {
                "failed"
            } else {
                let f_verdict = formal
                    .as_ref()
                    .map(|f| f.verdict.as_str())
                    .unwrap_or("verified");
                if f_verdict == "verified" && res.warnings.is_empty() {
                    "verified"
                } else if f_verdict == "incomplete" {
                    "incomplete"
                } else if !res.warnings.is_empty() || f_verdict == "failed" {
                    "failed"
                } else {
                    "verified"
                }
            };
            let payload = json!({
                "valid": res.valid,
                "verdict": verdict,
                "complete": complete,
                "specKey": res.document.as_ref().map(|d| d.spec_key.as_str()),
                "title": res.document.as_ref().map(|d| d.title.as_str()),
                "diagnostics": res.diagnostics,
                "warnings": res.warnings,
                "tbdItems": res.tbd_items,
                "decisionTables": formal.as_ref().map(|f| &f.decision_tables).cloned().unwrap_or_default(),
                "stateMachines": formal.as_ref().map(|f| &f.state_machines).cloned().unwrap_or_default(),
                "crossBlock": formal.as_ref().map(|f| &f.cross_block),
                "repairs": formal.as_ref().map(|f| &f.repairs).cloned().unwrap_or_default(),
                "unchecked": formal.as_ref().map(|f| &f.unchecked).cloned().unwrap_or_default(),
            });
            let mut reply = tool_ok(serde_json::to_string_pretty(&payload).unwrap_or_default());
            reply["structuredContent"] = payload;
            reply
        }
        "jiku_diff" => {
            if args.get("change_reason").is_some_and(|r| !r.is_string()) {
                return tool_err("change_reason must be a string");
            }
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
            let (diff, b_val, a_val) = diff_jiku_inputs(
                &before,
                before_file.as_deref(),
                &after,
                after_file.as_deref(),
            );
            let actions = diff.review.findings.iter().map(|f| {
                let reason = &f.reason;
                let suggestion = if reason.contains("invariant") {
                    "Restore the approved invariant and guard the failing transition"
                } else if reason.starts_with("permission_") {
                    "Restore the previous grant and confirm the role with its owner"
                } else if reason.starts_with("api_") {
                    "Keep the old contract or introduce a versioned endpoint"
                } else if f.impact == "incomplete" {
                    "Resolve the comparison limit before approving"
                } else if reason == "outcome_changed" {
                    "Check the changed boundary against the approved result"
                } else { "Verify the previous behavior with affected callers" };
                json!({"blockId":f.block_id,"file":f.file,"line":f.line,"side":f.side,"reason":reason,"evidence":f.example,"trace":f.trace,
                    "requiresApproval":f.impact=="breaking" || diff.review.approvals.contains(reason),
                    "suggestion":suggestion})
            }).collect::<Vec<_>>();
            let mut reply = tool_ok(serde_json::to_string_pretty(&diff).unwrap_or_default());
            reply["structuredContent"] = json!({
                "before": verification(&b_val),
                "after": verification(&a_val),
                "complete": diff.review.complete, "unchecked": diff.review.unchecked,
                "approvals": diff.review.approvals, "diff": diff,
                "authorReason": args.get("change_reason"), "actions": actions,
            });
            reply
        }
        "jiku_format" => {
            let (source, filename) = match resolve_input(args, "source", "path", "filename") {
                Ok(v) => v,
                Err(e) => return tool_err(e),
            };
            let result = if is_markdown_hint(filename.as_deref(), &source) {
                format_markdown_jiku_with_filename(&source, filename.as_deref())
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
            let res = validate_any(&source, filename.as_deref(), false, Locale::En);
            let Some(doc) = res.document else {
                return tool_err(
                    serde_json::to_string_pretty(&json!({ "diagnostics": res.diagnostics }))
                        .unwrap_or_else(|_| "Specification failed validation.".to_string()),
                );
            };
            let (svgs, issues) = jiku_engine::svg::render_document_svgs_with_issues(&doc);
            if !issues.is_empty() {
                return tool_err(issues.join("\n"));
            }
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
