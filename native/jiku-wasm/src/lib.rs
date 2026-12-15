//! WASM-ready JSON and linear-memory C-ABI bindings for `jiku-engine`.
//!
//! Exposes both ergonomic Rust JSON helpers (`validate_jiku_json`, `validate_markdown_jiku_json`,
//! `format_jiku_json`, `diff_jiku_json`, `render_svg_json`) and zero-dependency `extern "C"`
//! linear-memory entry points suitable for `wasm32-unknown-unknown` hosts.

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
