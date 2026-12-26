//! WASM-ready JSON and linear-memory C-ABI bindings for `jiku-engine`.
//!
//! Exposes both ergonomic Rust JSON helpers (`validate_jiku_json`, `validate_markdown_jiku_json`,
//! `format_jiku_json`, `diff_jiku_json`, `render_svg_json`) and zero-dependency `extern "C"`
//! linear-memory entry points suitable for `wasm32-unknown-unknown` hosts.

mod core_wire;
mod logic_wire;

use core_wire::{
    AttachCommentsReq, BlockNodeWire, DiffAstReq, DocumentAstWire, ExtractedMarkdownJikuWire,
    FormatObjectReq, FormatStatementReq, FormatValueReq, LexResultWire, ParseResultWire,
    RemapAstReq, RemapSpanReq, ReplaceMarkdownFencesReq, SectionNodeWire, SemanticDiffWire,
    SpanWire, TransferCommentsReq,
};
use serde::Serialize;
use std::cell::RefCell;

thread_local! {
    static LAST_RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[derive(Serialize)]
struct FormatResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    formatted: Option<String>,
    diagnostics: Vec<jiku_engine::EngineDiagnostic>,
}

/// Validate standalone `.jiku` source and return JSON.
pub fn validate_jiku_json(source: &str, allow_tbd: bool) -> String {
    let res = jiku_engine::validate_jiku(source, allow_tbd);
    serde_json::to_string(&res).unwrap_or_else(|e| format!("{{\"valid\":false,\"error\":\"{e}\"}}"))
}

/// Extract and validate fenced ` ```jiku ` blocks inside Markdown and return JSON.
pub fn validate_markdown_jiku_json(markdown: &str, filename: Option<&str>, allow_tbd: bool) -> String {
    let res = jiku_engine::validate_markdown_jiku(markdown, filename, allow_tbd);
    serde_json::to_string(&res).unwrap_or_else(|e| format!("{{\"valid\":false,\"error\":\"{e}\"}}"))
}

/// Format `.jiku` source into canonical form and return JSON.
pub fn format_jiku_json(source: &str) -> String {
    let resp = match jiku_engine::format_jiku(source) {
        Ok(formatted) => FormatResponse {
            ok: true,
            formatted: Some(formatted),
            diagnostics: Vec::new(),
        },
        Err(diagnostics) => FormatResponse {
            ok: false,
            formatted: None,
            diagnostics,
        },
    };
    serde_json::to_string(&resp).unwrap_or_else(|e| format!("{{\"ok\":false,\"error\":\"{e}\"}}"))
}

/// Compute semantic + behavioral diff between two `.jiku` sources and return JSON.
pub fn diff_jiku_json(before: &str, after: &str) -> String {
    let res = jiku_engine::diff_jiku(before, after);
    serde_json::to_string(&res).unwrap_or_else(|e| format!("{{\"has_changes\":false,\"error\":\"{e}\"}}"))
}

/// Render all `state_transitions` and `decision_table` blocks as standalone SVGs and return JSON.
pub fn render_svg_json(source: &str) -> String {
    let res = jiku_engine::render_svg(source);
    serde_json::to_string(&res).unwrap_or_else(|_| "[]".to_string())
}

fn to_json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|e| format!("{{\"__wasm_error\":\"{e}\"}}"))
}

fn err_json(msg: impl std::fmt::Display) -> String {
    let s = msg.to_string();
    serde_json::json!({ "__wasm_error": s }).to_string()
}

/// Unified JSON/text RPC dispatcher backing the thin TypeScript WASM wrapper.
pub fn invoke_json(op: &str, payload: &str) -> String {
    if let Some(res) = logic_wire::dispatch_logic_op(op, payload) {
        return res;
    }
    match op {
        "core.lex" => {
            let res = jiku_core::lex_jiku(payload);
            to_json(&LexResultWire::from(&res))
        }
        "core.parse" => {
            let res = jiku_core::parse_jiku_core(payload);
            to_json(&ParseResultWire::from(&res))
        }
        "core.is_bare_ident" => to_json(&jiku_core::is_bare_ident(payload)),
        "core.format_key_segment" => to_json(&jiku_core::format_key_segment(payload)),
        "core.format" => match serde_json::from_str::<DocumentAstWire>(payload) {
            Ok(wire) => {
                let ast: jiku_core::DocumentAst = wire.into();
                to_json(&jiku_core::format_jiku_core(&ast))
            }
            Err(e) => err_json(e),
        },
        "core.format_block" => match serde_json::from_str::<BlockNodeWire>(payload) {
            Ok(wire) => {
                let blk: jiku_core::BlockNode = wire.into();
                to_json(&jiku_core::format_jiku_block_node(&blk))
            }
            Err(e) => err_json(e),
        },
        "core.format_statement" => match serde_json::from_str::<FormatStatementReq>(payload) {
            Ok(req) => {
                let stmt: jiku_core::Statement = req.stmt.into();
                to_json(&jiku_core::format_jiku_statement(&stmt))
            }
            Err(e) => err_json(e),
        },
        "core.format_value" => match serde_json::from_str::<FormatValueReq>(payload) {
            Ok(req) => {
                let val: jiku_core::Value = req.value.into();
                to_json(&jiku_core::format_jiku_value(&val, req.indent, req.inline))
            }
            Err(e) => err_json(e),
        },
        "core.format_object" => match serde_json::from_str::<FormatObjectReq>(payload) {
            Ok(req) => {
                let obj: jiku_core::ObjectValue = req.value.into();
                to_json(&jiku_core::format_jiku_object(&obj, req.indent, req.inline))
            }
            Err(e) => err_json(e),
        },
        "core.attach_comments" => match serde_json::from_str::<AttachCommentsReq>(payload) {
            Ok(req) => {
                let mut ast: jiku_core::DocumentAst = req.ast.into();
                let comments: Vec<jiku_core::Comment> =
                    req.comments.into_iter().map(Into::into).collect();
                jiku_core::attach_jiku_comments(&mut ast, &comments);
                to_json(&DocumentAstWire::from(&ast))
            }
            Err(e) => err_json(e),
        },
        "core.transfer_comments" => match serde_json::from_str::<TransferCommentsReq>(payload) {
            Ok(req) => {
                let source: jiku_core::DocumentAst = req.source.into();
                let mut target: jiku_core::DocumentAst = req.target.into();
                jiku_core::transfer_jiku_comments(&source, &mut target);
                to_json(&DocumentAstWire::from(&target))
            }
            Err(e) => err_json(e),
        },
        "core.assign_section_keys" => match serde_json::from_str::<Vec<SectionNodeWire>>(payload) {
            Ok(wires) => {
                let sections: Vec<jiku_core::SectionNode> =
                    wires.into_iter().map(Into::into).collect();
                let keys: Vec<String> = jiku_core::assign_section_keys(&sections)
                    .into_iter()
                    .map(|(k, _)| k)
                    .collect();
                to_json(&keys)
            }
            Err(e) => err_json(e),
        },
        "core.diff" => match serde_json::from_str::<DiffAstReq>(payload) {
            Ok(req) => {
                let before: jiku_core::DocumentAst = req.before.into();
                let after: jiku_core::DocumentAst = req.after.into();
                let diff = if req.ordered_groups.is_empty() {
                    jiku_core::diff_jiku_ast(&before, &after)
                } else {
                    let map = &req.ordered_groups;
                    let classifier =
                        |block_type: &str,
                         section_kind: Option<&str>,
                         stmt: &jiku_core::PropertyStatement| {
                            let key_path = stmt.key.join(".");
                            let lookup =
                                format!("{block_type}\0{}\0{key_path}", section_kind.unwrap_or(""));
                            map.get(&lookup).cloned()
                        };
                    jiku_core::diff_jiku_ast_with_classifier(&before, &after, Some(&classifier))
                };
                to_json(&SemanticDiffWire::from(&diff))
            }
            Err(e) => err_json(e),
        },
        "core.format_diff_summary" => match serde_json::from_str::<SemanticDiffWire>(payload) {
            Ok(wire) => {
                let diff: jiku_core::SemanticDiff = wire.into();
                to_json(&jiku_core::format_jiku_diff_summary(&diff))
            }
            Err(e) => err_json(e),
        },
        "core.extract_markdown" => {
            let extracted = jiku_core::extract_embedded_jiku(payload);
            to_json(&ExtractedMarkdownJikuWire::from(&extracted))
        }
        "core.remap_span" => match serde_json::from_str::<RemapSpanReq>(payload) {
            Ok(req) => {
                let span: jiku_core::Span = req.span.into();
                let map: jiku_core::MarkdownSourceMap = req.map.into();
                to_json(&SpanWire::from(jiku_core::remap_span_from_markdown(
                    &span, &map,
                )))
            }
            Err(e) => err_json(e),
        },
        "core.remap_ast" => match serde_json::from_str::<RemapAstReq>(payload) {
            Ok(req) => {
                let ast: jiku_core::DocumentAst = req.ast.into();
                let map: jiku_core::MarkdownSourceMap = req.map.into();
                let remapped = jiku_core::remap_jiku_ast_from_markdown(&ast, &map);
                to_json(&DocumentAstWire::from(&remapped))
            }
            Err(e) => err_json(e),
        },
        "core.replace_markdown_fences" => {
            match serde_json::from_str::<ReplaceMarkdownFencesReq>(payload) {
                Ok(req) => {
                    let fences: Vec<jiku_core::MarkdownJikuFence> =
                        req.fences.into_iter().map(Into::into).collect();
                    to_json(&jiku_core::replace_markdown_jiku_fences(
                        &req.markdown,
                        &fences,
                        &req.replacements,
                    ))
                }
                Err(e) => err_json(e),
            }
        }
        "visual.charts" => {
            #[derive(serde::Deserialize)]
            struct Req {
                document: jiku_engine::SpecDocument,
                options: jiku_engine::chart::Options,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&jiku_engine::chart::render_charts(&req.document, req.options)),
                Err(e) => err_json(e),
            }
        }
        "engine.resolve_literal" => {
            #[derive(serde::Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct Req { raw: String, as_asset: bool, page: Option<String> }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&jiku_engine::model::resolve_literal(&req.raw, req.as_asset, req.page.as_deref())),
                Err(e) => err_json(e),
            }
        }
        "engine.derive_spec_key" => match serde_json::from_str::<String>(payload) {
            Ok(filename) => to_json(&jiku_engine::derive_spec_key(Some(&filename))),
            Err(e) => err_json(e),
        },
        "engine.validate" => {
            #[derive(serde::Deserialize)]
            struct Req {
                source: String,
                #[serde(rename = "allowTbd", default)]
                allow_tbd: bool,
                #[serde(default)]
                locale: Option<String>,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => {
                    let loc = req
                        .locale
                        .as_deref()
                        .map(jiku_engine::Locale::parse)
                        .unwrap_or(jiku_engine::Locale::En);
                    to_json(&jiku_engine::validate_jiku_with_locale(
                        &req.source,
                        req.allow_tbd,
                        loc,
                    ))
                }
                Err(e) => err_json(e),
            }
        }
        "engine.validate_markdown" => {
            #[derive(serde::Deserialize)]
            struct Req {
                markdown: String,
                #[serde(default)]
                filename: Option<String>,
                #[serde(rename = "allowTbd", default)]
                allow_tbd: bool,
                #[serde(default)]
                locale: Option<String>,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => {
                    let loc = req
                        .locale
                        .as_deref()
                        .map(jiku_engine::Locale::parse)
                        .unwrap_or(jiku_engine::Locale::En);
                    to_json(&jiku_engine::validate_markdown_jiku_with_locale(
                        &req.markdown,
                        req.filename.as_deref(),
                        req.allow_tbd,
                        loc,
                    ))
                }
                Err(e) => err_json(e),
            }
        }
        "engine.verify_certificate" => {
            #[derive(serde::Deserialize)]
            struct Req {
                source: String,
                #[serde(default)]
                filename: Option<String>,
                #[serde(rename = "allowTbd", default)]
                allow_tbd: bool,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&jiku_engine::verify_certificate_auto(
                    &req.source,
                    req.filename.as_deref(),
                    req.allow_tbd,
                )),
                Err(e) => err_json(e),
            }
        }
        "engine.verify_certificates_project" => {
            #[derive(serde::Deserialize)]
            struct InputItem {
                source: String,
                #[serde(default)]
                filename: Option<String>,
            }
            #[derive(serde::Deserialize)]
            struct Req {
                inputs: Vec<InputItem>,
                #[serde(rename = "allowTbd", default)]
                allow_tbd: bool,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => {
                    let refs: Vec<(&str, Option<&str>)> = req
                        .inputs
                        .iter()
                        .map(|i| (i.source.as_str(), i.filename.as_deref()))
                        .collect();
                    to_json(&jiku_engine::verify_certificates_project(&refs, req.allow_tbd))
                }
                Err(e) => err_json(e),
            }
        }
        "engine.verify_certificate_integrity" => {
            match serde_json::from_str::<jiku_engine::VerificationCertificate>(payload) {
                Ok(cert) => to_json(&jiku_engine::verify_certificate_integrity(&cert)),
                Err(e) => err_json(e),
            }
        }
        other => err_json(format!("unknown WASM operation: {other}")),
    }
}

fn store_result(json: String) -> usize {
    let bytes = json.into_bytes();
    let len = bytes.len();
    LAST_RESULT.with(|cell| {
        *cell.borrow_mut() = bytes;
    });
    len
}

/// Allocate `len` bytes in WASM linear memory for host-to-guest string transfer.
#[unsafe(no_mangle)]
pub extern "C" fn jiku_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// Free a buffer previously allocated by `jiku_alloc`.
///
/// # Safety
/// `ptr` and `len` must match an allocation returned by `jiku_alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        let _ = unsafe { Vec::from_raw_parts(ptr, 0, len) };
    }
}

/// Return pointer to the UTF-8 JSON bytes produced by the most recent `jiku_*` call.
#[unsafe(no_mangle)]
pub extern "C" fn jiku_result_ptr() -> *const u8 {
    LAST_RESULT.with(|cell| cell.borrow().as_ptr())
}

/// Return byte length of the UTF-8 JSON produced by the most recent `jiku_*` call.
#[unsafe(no_mangle)]
pub extern "C" fn jiku_result_len() -> usize {
    LAST_RESULT.with(|cell| cell.borrow().len())
}

unsafe fn read_utf8<'a>(ptr: *const u8, len: usize) -> &'a str {
    if ptr.is_null() || len == 0 {
        return "";
    }
    let slice = unsafe { std::slice::from_raw_parts(ptr, len) };
    std::str::from_utf8(slice).unwrap_or("")
}

/// Unified RPC entry point: invokes any `jiku-core` or `jiku-engine` operation by name.
///
/// # Safety
/// Both pointer/length pairs must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_invoke(
    op_ptr: *const u8,
    op_len: usize,
    payload_ptr: *const u8,
    payload_len: usize,
) -> usize {
    let op = unsafe { read_utf8(op_ptr, op_len) };
    let payload = unsafe { read_utf8(payload_ptr, payload_len) };
    store_result(invoke_json(op, payload))
}

/// Validate `.jiku` source via linear memory; returns result byte length.
///
/// # Safety
/// `ptr..ptr+len` must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_validate(ptr: *const u8, len: usize, allow_tbd: u32) -> usize {
    let src = unsafe { read_utf8(ptr, len) };
    store_result(validate_jiku_json(src, allow_tbd != 0))
}

/// Validate Markdown-embedded `.jiku` via linear memory; returns result byte length.
///
/// # Safety
/// `ptr..ptr+len` must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_validate_markdown(
    ptr: *const u8,
    len: usize,
    allow_tbd: u32,
) -> usize {
    let src = unsafe { read_utf8(ptr, len) };
    store_result(validate_markdown_jiku_json(src, None, allow_tbd != 0))
}

/// Format `.jiku` source via linear memory; returns result byte length.
///
/// # Safety
/// `ptr..ptr+len` must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_format(ptr: *const u8, len: usize) -> usize {
    let src = unsafe { read_utf8(ptr, len) };
    store_result(format_jiku_json(src))
}

/// Diff two `.jiku` sources via linear memory; returns result byte length.
///
/// # Safety
/// Both pointer/length pairs must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_diff(
    before_ptr: *const u8,
    before_len: usize,
    after_ptr: *const u8,
    after_len: usize,
) -> usize {
    let before = unsafe { read_utf8(before_ptr, before_len) };
    let after = unsafe { read_utf8(after_ptr, after_len) };
    store_result(diff_jiku_json(before, after))
}

/// Render SVGs for a `.jiku` source via linear memory; returns result byte length.
///
/// # Safety
/// `ptr..ptr+len` must point to valid UTF-8 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn jiku_render_svg(ptr: *const u8, len: usize) -> usize {
    let src = unsafe { read_utf8(ptr, len) };
    store_result(render_svg_json(src))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"[spec W-1] "WASM Test"
version = 1

[[decision_table #dt]] "Shipping"
hit_policy = unique
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |
"#;

    #[test]
    fn json_entrypoints_validate_format_diff_and_render_svg() {
        let v: serde_json::Value =
            serde_json::from_str(&validate_jiku_json(SAMPLE, false)).expect("json");
        assert_eq!(v["valid"], true);

        let f: serde_json::Value = serde_json::from_str(&format_jiku_json(SAMPLE)).expect("json");
        assert_eq!(f["ok"], true);

        let svgs: serde_json::Value =
            serde_json::from_str(&render_svg_json(SAMPLE)).expect("json");
        assert_eq!(svgs.as_array().map(Vec::len), Some(1));

        let d: serde_json::Value =
            serde_json::from_str(&diff_jiku_json(SAMPLE, SAMPLE)).expect("json");
        assert_eq!(d["has_changes"], false);
    }

    #[test]
    fn c_abi_linear_memory_bridge_roundtrips() {
        let bytes = SAMPLE.as_bytes();
        let len = unsafe { jiku_validate(bytes.as_ptr(), bytes.len(), 0) };
        assert_eq!(len, jiku_result_len());
        let out_ptr = jiku_result_ptr();
        let out_slice = unsafe { std::slice::from_raw_parts(out_ptr, len) };
        let parsed: serde_json::Value =
            serde_json::from_slice(out_slice).expect("valid utf8 json");
        assert_eq!(parsed["valid"], true);

        let svg_len = unsafe { jiku_render_svg(bytes.as_ptr(), bytes.len()) };
        assert!(svg_len > 20);
    }
}
