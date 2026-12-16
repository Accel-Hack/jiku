//! Zero-runtime Pure Rust Language Server Protocol (LSP) server for Jiku v2.
//!
//! Speaks standard Content-Length framed JSON-RPC 2.0 over stdio and supports
//! both standalone `.jiku` files and Markdown-embedded ```` ```jiku ```` files:
//! - Live diagnostics (syntax, schema, and 0-Token logic lint warnings)
//! - Whole-document / Markdown-fence canonical formatting
//! - Document outline symbols
//! - Hover documentation on standard blocks & `x-` extensions
//! - Completion items for standard 6 blocks, sections, and enum keywords

use jiku_core::{
    extract_embedded_jiku, parse_jiku_core, remap_jiku_ast_from_markdown, DocumentAst, Span,
};
use jiku_engine::{
    format_jiku, format_markdown_jiku, validate_jiku, validate_markdown_jiku, SpanJson,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::process::ExitCode;

#[derive(Clone)]
struct OpenDoc {
    language_id: String,
    text: String,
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

fn span_json_to_lsp_range(span: Option<&SpanJson>) -> Value {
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

fn core_span_to_lsp_range(span: Option<Span>) -> Value {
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

fn whole_document_range(text: &str) -> Value {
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

fn read_lsp_message<R: BufRead>(reader: &mut R) -> io::Result<Option<Value>> {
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
    match serde_json::from_slice::<Value>(&body) {
        Ok(val) => Ok(Some(val)),
        Err(_) => Ok(Some(Value::Null)),
    }
}

fn write_lsp_message<W: Write>(writer: &mut W, payload: &Value) -> io::Result<()> {
    let body = serde_json::to_vec(payload).unwrap_or_default();
    write!(writer, "Content-Length: {}\r\n\r\n", body.len())?;
    writer.write_all(&body)?;
    writer.flush()
}

fn compute_diagnostics(uri: &str, doc: &OpenDoc) -> Vec<Value> {
    let is_md = is_markdown_doc(uri, &doc.language_id);
    if is_md && !extract_embedded_jiku(&doc.text).has_jiku {
        return Vec::new();
    }

    let res = if is_md {
        validate_markdown_jiku(&doc.text, Some(uri_to_filename(uri)), true)
    } else {
        validate_jiku(&doc.text, true)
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

    out
}

fn parse_ast_for_doc(uri: &str, doc: &OpenDoc) -> Option<DocumentAst> {
    if is_markdown_doc(uri, &doc.language_id) {
        let extracted = extract_embedded_jiku(&doc.text);
        if !extracted.has_jiku {
            return None;
        }
        let parsed = parse_jiku_core(&extracted.combined_source);
        Some(remap_jiku_ast_from_markdown(&parsed.ast, &extracted.source_map))
    } else {
        Some(parse_jiku_core(&doc.text).ast)
    }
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

fn compute_document_symbols(uri: &str, doc: &OpenDoc) -> Vec<Value> {
    let Some(ast) = parse_ast_for_doc(uri, doc) else {
        return Vec::new();
    };

    let mut block_symbols = Vec::new();
    for block in &ast.blocks {
        let range = core_span_to_lsp_range(block.span);
        let children: Vec<Value> = block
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

fn compute_hover(doc: &OpenDoc, line: usize, character: usize) -> Value {
    let Some(line_text) = doc.text.split('\n').nth(line) else {
        return Value::Null;
    };
    let chars: Vec<char> = line_text.chars().collect();
    if chars.is_empty() {
        return Value::Null;
    }
    let idx = character.min(chars.len().saturating_sub(1));
    let is_word = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if !is_word(chars[idx]) {
        return Value::Null;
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
        return Value::Null;
    };
    json!({
        "contents": {
            "kind": "markdown",
            "value": markdown,
        },
        "range": {
            "start": { "line": line, "character": start },
            "end": { "line": line, "character": end + 1 },
        }
    })
}

fn compute_completions() -> Value {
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

pub fn run_lsp() -> ExitCode {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = BufReader::new(stdin.lock());
    let mut writer = BufWriter::new(stdout.lock());

    let mut docs: HashMap<String, OpenDoc> = HashMap::new();
    let mut shutdown_requested = false;

    while let Ok(Some(msg)) = read_lsp_message(&mut reader) {
        if msg.is_null() {
            continue;
        }
        let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
        let id = msg.get("id").cloned();
        let params = msg.get("params");

        match method {
            "initialize" => {
                if let Some(req_id) = id {
                    let resp = json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "capabilities": {
                                "textDocumentSync": 1,
                                "documentFormattingProvider": true,
                                "documentSymbolProvider": true,
                                "hoverProvider": true,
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
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": Value::Null }),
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
                        td.get("uri").and_then(Value::as_str),
                        td.get("text").and_then(Value::as_str),
                    ) {
                        let lang = td
                            .get("languageId")
                            .and_then(Value::as_str)
                            .unwrap_or("jiku")
                            .to_string();
                        let doc = OpenDoc {
                            language_id: lang,
                            text: text.to_string(),
                        };
                        let diags = compute_diagnostics(uri, &doc);
                        docs.insert(uri.to_string(), doc);
                        let _ = write_lsp_message(
                            &mut writer,
                            &json!({
                                "jsonrpc": "2.0",
                                "method": "textDocument/publishDiagnostics",
                                "params": { "uri": uri, "diagnostics": diags },
                            }),
                        );
                    }
                }
            }
            "textDocument/didChange" => {
                if let Some(p) = params {
                    if let Some(uri) = p
                        .get("textDocument")
                        .and_then(|t| t.get("uri"))
                        .and_then(Value::as_str)
                    {
                        if let Some(new_text) = p
                            .get("contentChanges")
                            .and_then(Value::as_array)
                            .and_then(|arr| arr.last())
                            .and_then(|c| c.get("text"))
                            .and_then(Value::as_str)
                        {
                            if let Some(doc) = docs.get_mut(uri) {
                                doc.text = new_text.to_string();
                                let diags = compute_diagnostics(uri, doc);
                                let _ = write_lsp_message(
                                    &mut writer,
                                    &json!({
                                        "jsonrpc": "2.0",
                                        "method": "textDocument/publishDiagnostics",
                                        "params": { "uri": uri, "diagnostics": diags },
                                    }),
                                );
                            }
                        }
                    }
                }
            }
            "textDocument/didSave" => {
                if let Some(uri) = params
                    .and_then(|p| p.get("textDocument"))
                    .and_then(|t| t.get("uri"))
                    .and_then(Value::as_str)
                {
                    if let Some(doc) = docs.get(uri) {
                        let diags = compute_diagnostics(uri, doc);
                        let _ = write_lsp_message(
                            &mut writer,
                            &json!({
                                "jsonrpc": "2.0",
                                "method": "textDocument/publishDiagnostics",
                                "params": { "uri": uri, "diagnostics": diags },
                            }),
                        );
                    }
                }
            }
            "textDocument/didClose" => {
                if let Some(uri) = params
                    .and_then(|p| p.get("textDocument"))
                    .and_then(|t| t.get("uri"))
                    .and_then(Value::as_str)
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
                        .and_then(Value::as_str)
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
                        .and_then(Value::as_str)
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
                    let result = params
                        .and_then(|p| {
                            let uri = p.get("textDocument")?.get("uri")?.as_str()?;
                            let pos = p.get("position")?;
                            let line = pos.get("line")?.as_u64()? as usize;
                            let ch = pos.get("character")?.as_u64()? as usize;
                            docs.get(uri).map(|doc| compute_hover(doc, line, ch))
                        })
                        .unwrap_or(Value::Null);
                    let _ = write_lsp_message(
                        &mut writer,
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": result }),
                    );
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
                        &json!({ "jsonrpc": "2.0", "id": req_id, "result": Value::Null }),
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
