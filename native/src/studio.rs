//! Pure Rust local loopback Studio HTTP server (`jiku studio [dir] [--port 4310] [--no-open]`).
//! Zero external crates beyond `std`, `serde`, `serde_json`, `jiku_core`, and `jiku_engine`.

use jiku_core::extract_embedded_jiku;
use jiku_engine::Locale;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::env;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const STUDIO_JS: &str = include_str!("../../assets/studio/studio.js");
const STUDIO_WASM: &[u8] = include_bytes!("../../wasm/jiku_wasm.wasm");
const MAX_BODY_BYTES: usize = 5 * 1024 * 1024;

static TMP_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize)]
struct StudioFileEntry {
    path: String,
    kind: &'static str,
}

#[derive(Serialize)]
struct FilesResponse<'a> {
    #[serde(rename = "rootName")]
    root_name: &'a str,
    files: Vec<StudioFileEntry>,
}

#[derive(Serialize)]
struct FileReadResponse {
    path: String,
    source: String,
    #[serde(rename = "baselineSource")]
    baseline_source: Option<String>,
}

#[derive(Deserialize)]
struct SaveFileRequest {
    path: String,
    source: String,
}

#[derive(Deserialize)]
struct NewFileRequest {
    path: String,
    #[serde(default)]
    template: Option<String>,
}

struct StudioState {
    canonical_root: PathBuf,
    root_name: String,
    git_root: Option<PathBuf>,
    token: String,
    index_html: String,
}

fn generate_session_token() -> String {
    let mut bytes = [0u8; 16];
    let mut filled = false;
    if let Ok(mut f) = fs::File::open("/dev/urandom") {
        if f.read_exact(&mut bytes).is_ok() {
            filled = true;
        }
    }
    if !filled {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id() as u64;
        let addr = (&bytes as *const [u8; 16]) as usize as u64;
        let mut s1 = (nanos as u64) ^ pid.rotate_left(17) ^ addr.rotate_left(31) ^ 0x9e37_79b9_7f4a_7c15;
        let mut s2 = ((nanos >> 64) as u64) ^ pid.rotate_left(41) ^ 0xbf58_476d_1ce4_e5b9;
        let splitmix = |x: &mut u64| -> u64 {
            *x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = *x;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^ (z >> 31)
        };
        let a = splitmix(&mut s1);
        let b = splitmix(&mut s2);
        bytes[..8].copy_from_slice(&a.to_le_bytes());
        bytes[8..].copy_from_slice(&b.to_le_bytes());
    }
    let mut out = String::with_capacity(32);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn ct_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_allowed_extension(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("jiku" | "md" | "markdown")
    )
}

fn to_rel_posix(root: &Path, target: &Path) -> Option<String> {
    let rel = target.strip_prefix(root).ok()?;
    let parts: Vec<&str> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => os.to_str(),
            _ => None,
        })
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn resolve_workspace_path(
    canonical_root: &Path,
    raw_rel: &str,
    must_exist: bool,
) -> Option<(PathBuf, String)> {
    if raw_rel.is_empty() || raw_rel.contains('\0') {
        return None;
    }
    if raw_rel.starts_with('/') || raw_rel.starts_with('\\') {
        return None;
    }
    if raw_rel.len() >= 2 && raw_rel.as_bytes()[0].is_ascii_alphabetic() && raw_rel.as_bytes()[1] == b':' {
        return None;
    }
    let normalized = raw_rel.replace('\\', "/");
    let mut candidate = canonical_root.to_path_buf();
    let mut parts: Vec<&str> = Vec::new();
    for seg in normalized.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return None;
        }
        parts.push(seg);
        candidate.push(seg);
    }
    if parts.is_empty() || !is_allowed_extension(&candidate) {
        return None;
    }

    if candidate.exists() {
        let real = candidate.canonicalize().ok()?;
        if !real.starts_with(canonical_root) || real == canonical_root {
            return None;
        }
        let rel = to_rel_posix(canonical_root, &real)?;
        return Some((real, rel));
    }

    if must_exist {
        return None;
    }

    let mut ancestor = candidate.parent()?;
    while !ancestor.exists() {
        ancestor = ancestor.parent()?;
    }
    let real_ancestor = ancestor.canonicalize().ok()?;
    if !real_ancestor.starts_with(canonical_root) {
        return None;
    }
    Some((candidate, parts.join("/")))
}

fn should_skip_dir(name: &str) -> bool {
    name.starts_with('.')
        || matches!(
            name,
            "node_modules" | "target" | "dist" | "vendor" | "build"
        )
}

fn scan_workspace_specs(canonical_root: &Path) -> Vec<StudioFileEntry> {
    let mut out = Vec::new();
    fn walk(root: &Path, dir: &Path, out: &mut Vec<StudioFileEntry>) {
        let Ok(rd) = fs::read_dir(dir) else {
            return;
        };
        for entry in rd.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            if should_skip_dir(name_str) {
                continue;
            }
            let path = entry.path();
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() {
                walk(root, &path, out);
            } else if ft.is_file() {
                let ext = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(str::to_ascii_lowercase);
                match ext.as_deref() {
                    Some("jiku") => {
                        if let Some(rel) = to_rel_posix(root, &path) {
                            out.push(StudioFileEntry { path: rel, kind: "jiku" });
                        }
                    }
                    Some("md" | "markdown") => {
                        if let Ok(text) = fs::read_to_string(&path) {
                            if extract_embedded_jiku(&text).has_jiku {
                                if let Some(rel) = to_rel_posix(root, &path) {
                                    out.push(StudioFileEntry { path: rel, kind: "markdown" });
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    walk(canonical_root, canonical_root, &mut out);
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

fn find_git_root(dir: &Path) -> Option<PathBuf> {
    let output = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(dir)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8(output.stdout).ok()?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    PathBuf::from(trimmed).canonicalize().ok()
}

fn read_git_head_baseline(git_root: Option<&Path>, abs_path: &Path) -> Option<String> {
    let root = git_root?;
    let rel = to_rel_posix(root, abs_path)?;
    let spec = format!("HEAD:{rel}");
    let output = Command::new("git")
        .args(["show", &spec])
        .current_dir(root)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout).ok()
}

fn write_file_atomic(target: &Path, content: &str) -> io::Result<()> {
    let dir = target
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing parent directory"))?;
    fs::create_dir_all(dir)?;
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = dir.join(format!(".jiku-studio-tmp-{}-{seq}", std::process::id()));
    let res = fs::write(&tmp, content.as_bytes()).and_then(|_| fs::rename(&tmp, target));
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

fn starter_spec_template(rel_posix: &str, template: Option<&str>) -> String {
    let p = Path::new(rel_posix);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("SPEC");
    let mut key: String = stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c.to_ascii_uppercase() } else { '-' })
        .collect();
    key = key.trim_matches('-').to_string();
    if key.is_empty() {
        key = "SPEC".to_string();
    } else if !key.as_bytes()[0].is_ascii_alphabetic() {
        key = format!("SPEC-{key}");
    }
    let is_md = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| !e.eq_ignore_ascii_case("jiku"))
        .unwrap_or(false);

    let body = match template.unwrap_or("decision_table") {
        "state_transitions" => format!(
            "[spec {key}] \"Workflow Lifecycle\"\nversion = 1\n\n[[state_transitions #lifecycle]] \"Order Lifecycle\"\nmode = single\ninitial = draft\nterminal = [completed, cancelled]\ndraft -> review : \"submit\"\nreview -> completed : \"approve\"\nreview -> cancelled : \"reject\"\n"
        ),
        "permission_matrix" => format!(
            "[spec {key}] \"Access Control\"\nversion = 1\n\n[[permission_matrix #rbac]] \"Role Permissions\"\n[role #admin] \"Admin\"\n[role #member] \"Member\"\n[action] \"publish\"\nresource = \"spec\"\npermissions.admin = allow\npermissions.member = deny\n[action] \"edit\"\nresource = \"draft\"\npermissions.admin = allow\npermissions.member = allow\n"
        ),
        _ => format!(
            "[spec {key}] \"Decision Rules\"\nversion = 1\n\n[[decision_table #rules]] \"Pricing Rules\"\nhit_policy = unique\ncondition_domains.tier = [\"pro\", \"free\"]\ncondition_domains.total = [< 50, >= 50]\n| \"tier\" | \"total\" => \"fee\" |\n| --- | --- => --- |\n| \"pro\" | \"*\" => \"free\" |\n| \"free\" | >= 50 => \"free\" |\n| \"free\" | < 50 => \"$5\" |\n"
        ),
    };

    if is_md {
        format!("# {key}\n\n```jiku\n{body}```\n")
    } else {
        body
    }
}

fn render_studio_html(token: &str, locale: Locale) -> String {
    let lang = if locale.is_ja() { "ja" } else { "en" };
    format!(
        r#"<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="jiku-studio-token" content="{token}"/>
<meta name="jiku-studio-locale" content="{lang}"/>
<title>Jiku Studio</title>
<style>
:root {{
  --st-bg: #f4f7fb;
  --st-surface: #ffffff;
  --st-surface-2: #f8fafc;
  --st-border: #dce4f0;
  --st-ink: #0f172a;
  --st-muted: #475569;
  --st-brand: #2449b9;
  --st-brand-soft: #eff4ff;
  --st-ok: #059669;
  --st-err: #dc2626;
}}
:root[data-theme="dark"] {{
  --st-bg: #0b1220;
  --st-surface: #0f172a;
  --st-surface-2: #172033;
  --st-border: #263449;
  --st-ink: #f8fafc;
  --st-muted: #94a3b8;
  --st-brand: #60a5fa;
  --st-brand-soft: #172a4a;
}}
*, *::before, *::after {{ box-sizing: border-box; }}
html, body {{ margin: 0; height: 100%; background: var(--st-bg); color: var(--st-ink); font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }}
#jiku-studio-app {{ display: flex; flex-direction: column; min-height: 100vh; }}
.st-header {{ display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 18px; background: var(--st-surface); border-bottom: 1px solid var(--st-border); }}
.st-brand {{ display: flex; align-items: center; gap: 8px; }}
.st-logo {{ font-weight: 800; font-size: 16px; color: var(--st-brand); letter-spacing: -0.02em; }}
.st-sub {{ font-weight: 600; font-size: 13px; color: var(--st-muted); }}
.st-root-pill {{ padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-family: ui-monospace, Menlo, monospace; background: var(--st-brand-soft); color: var(--st-brand); border: 1px solid var(--st-border); }}
.st-header-actions {{ display: flex; align-items: center; gap: 6px; }}
.st-btn {{ padding: 5px 11px; border-radius: 6px; border: 1px solid var(--st-border); background: var(--st-surface); color: var(--st-ink); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }}
.st-btn:hover {{ border-color: var(--st-brand); color: var(--st-brand); }}
.st-btn.is-primary {{ background: var(--st-brand); border-color: var(--st-brand); color: #ffffff; }}
.st-new-bar {{ display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 18px; background: var(--st-surface-2); border-bottom: 1px solid var(--st-border); }}
.st-input {{ padding: 6px 10px; border-radius: 6px; border: 1px solid var(--st-border); background: var(--st-surface); color: var(--st-ink); font: inherit; font-size: 12.5px; min-width: 0; }}
.st-layout {{ flex: 1; display: grid; grid-template-columns: 270px minmax(0, 1fr); min-height: 0; }}
@media (max-width: 860px) {{ .st-layout {{ grid-template-columns: minmax(0, 1fr); }} .st-sidebar {{ max-height: 220px; border-right: 0; border-bottom: 1px solid var(--st-border); }} }}
.st-sidebar {{ display: flex; flex-direction: column; background: var(--st-surface); border-right: 1px solid var(--st-border); overflow: hidden; }}
.st-sidebar-head {{ display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--st-border); }}
.st-sidebar-head .st-input {{ flex: 1; }}
.st-count {{ font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: var(--st-surface-2); color: var(--st-muted); border: 1px solid var(--st-border); }}
.st-file-list {{ flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; }}
.st-file-item {{ width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--st-ink); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer; }}
.st-file-item:hover {{ background: var(--st-surface-2); }}
.st-file-item.is-active {{ background: var(--st-brand-soft); border-color: var(--st-brand); color: var(--st-brand); font-weight: 600; }}
.st-file-name {{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }}
.st-file-meta {{ display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; }}
.st-kind {{ font-size: 10.5px; color: var(--st-muted); font-family: ui-monospace, Menlo, monospace; }}
.st-dirty-dot {{ color: #d97706; font-size: 11px; }}
.st-empty-list {{ padding: 14px; font-size: 12.5px; color: var(--st-muted); }}
.st-main {{ padding: 18px; overflow-y: auto; min-width: 0; }}
.st-placeholder {{ padding: 48px 20px; text-align: center; color: var(--st-muted); font-size: 14px; }}
.st-toast {{ position: fixed; right: 20px; bottom: 20px; padding: 10px 16px; border-radius: 8px; background: var(--st-ink); color: #fff; font-size: 13px; font-weight: 600; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.2); z-index: 100; }}
.st-toast[data-tone="ok"] {{ background: var(--st-ok); }}
.st-toast[data-tone="error"] {{ background: var(--st-err); }}
</style>
</head>
<body>
<div id="jiku-studio-app"><div id="studio-status" class="st-placeholder">Loading Jiku Studio...</div></div>
<script type="module" src="/assets/studio.js"></script>
</body>
</html>"#
    )
}

fn percent_decode(input: &str) -> Option<String> {
    let mut out = Vec::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hi = (bytes[i + 1] as char).to_digit(16)?;
                let lo = (bytes[i + 2] as char).to_digit(16)?;
                out.push(((hi << 4) | lo) as u8);
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

fn query_param(query: &str, name: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == name {
                return percent_decode(v);
            }
        }
    }
    None
}

fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    cache_control: &str,
    body: &[u8],
) {
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: {cache_control}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn write_json(stream: &mut TcpStream, status: u16, reason: &str, payload: &impl Serialize) {
    let body = serde_json::to_vec(payload).unwrap_or_else(|_| b"{}".to_vec());
    write_http_response(
        stream,
        status,
        reason,
        "application/json; charset=utf-8",
        "no-store",
        &body,
    );
}

fn write_json_err(stream: &mut TcpStream, status: u16, reason: &str, msg: &str) {
    #[derive(Serialize)]
    struct ErrBody<'a> {
        error: &'a str,
    }
    write_json(stream, status, reason, &ErrBody { error: msg });
}

fn handle_connection(mut stream: TcpStream, state: &StudioState) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

    let Ok(cloned) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(cloned);
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
        return;
    }
    let mut parts = req_line.split_whitespace();
    let Some(method) = parts.next() else {
        return;
    };
    let Some(target) = parts.next() else {
        return;
    };

    let mut headers: HashMap<String, String> = HashMap::new();
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                let trimmed = line.trim_end_matches(['\r', '\n']);
                if trimmed.is_empty() {
                    break;
                }
                if let Some((k, v)) = trimmed.split_once(':') {
                    headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
                }
            }
        }
    }

    let content_len: usize = headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if content_len > MAX_BODY_BYTES {
        write_json_err(&mut stream, 413, "Payload Too Large", "Payload too large");
        return;
    }
    let mut body_buf = vec![0u8; content_len];
    if content_len > 0 && reader.read_exact(&mut body_buf).is_err() {
        write_json_err(&mut stream, 400, "Bad Request", "Incomplete request body");
        return;
    }

    let (pathname, query) = target.split_once('?').unwrap_or((target, ""));

    match (method, pathname) {
        ("GET", "/" | "/index.html") => {
            write_http_response(
                &mut stream,
                200,
                "OK",
                "text/html; charset=utf-8",
                "no-store",
                state.index_html.as_bytes(),
            );
        }
        ("GET", "/assets/studio.js") => {
            write_http_response(
                &mut stream,
                200,
                "OK",
                "application/javascript; charset=utf-8",
                "no-cache",
                STUDIO_JS.as_bytes(),
            );
        }
        ("GET", "/assets/jiku_wasm.wasm") => {
            write_http_response(
                &mut stream,
                200,
                "OK",
                "application/wasm",
                "no-cache",
                STUDIO_WASM,
            );
        }
        ("GET", "/api/files") => {
            let files = scan_workspace_specs(&state.canonical_root);
            write_json(
                &mut stream,
                200,
                "OK",
                &FilesResponse {
                    root_name: &state.root_name,
                    files,
                },
            );
        }
        ("GET", "/api/file") => {
            let Some(rel_param) = query_param(query, "path") else {
                write_json_err(&mut stream, 403, "Forbidden", "Forbidden or invalid workspace path");
                return;
            };
            let Some((abs_path, rel_posix)) =
                resolve_workspace_path(&state.canonical_root, &rel_param, true)
            else {
                write_json_err(&mut stream, 403, "Forbidden", "Forbidden or invalid workspace path");
                return;
            };
            match fs::read_to_string(&abs_path) {
                Ok(source) => {
                    let baseline =
                        read_git_head_baseline(state.git_root.as_deref(), &abs_path);
                    write_json(
                        &mut stream,
                        200,
                        "OK",
                        &FileReadResponse {
                            path: rel_posix,
                            source,
                            baseline_source: baseline,
                        },
                    );
                }
                Err(e) => write_json_err(&mut stream, 500, "Internal Server Error", &e.to_string()),
            }
        }
        ("POST", "/api/file") => {
            let provided = headers
                .get("x-jiku-studio-token")
                .map(String::as_str)
                .unwrap_or("");
            if !ct_eq(&state.token, provided) {
                write_json_err(&mut stream, 403, "Forbidden", "Invalid or missing studio token");
                return;
            }
            let Ok(req) = serde_json::from_slice::<SaveFileRequest>(&body_buf) else {
                write_json_err(&mut stream, 400, "Bad Request", "Invalid JSON payload");
                return;
            };
            let Some((abs_path, rel_posix)) =
                resolve_workspace_path(&state.canonical_root, &req.path, false)
            else {
                write_json_err(&mut stream, 403, "Forbidden", "Forbidden or invalid workspace path");
                return;
            };
            if let Err(e) = write_file_atomic(&abs_path, &req.source) {
                write_json_err(&mut stream, 500, "Internal Server Error", &e.to_string());
                return;
            }
            #[derive(Serialize)]
            struct SaveOk {
                ok: bool,
                path: String,
                bytes: usize,
            }
            write_json(
                &mut stream,
                200,
                "OK",
                &SaveOk {
                    ok: true,
                    path: rel_posix,
                    bytes: req.source.len(),
                },
            );
        }
        ("POST", "/api/new") => {
            let provided = headers
                .get("x-jiku-studio-token")
                .map(String::as_str)
                .unwrap_or("");
            if !ct_eq(&state.token, provided) {
                write_json_err(&mut stream, 403, "Forbidden", "Invalid or missing studio token");
                return;
            }
            let Ok(req) = serde_json::from_slice::<NewFileRequest>(&body_buf) else {
                write_json_err(&mut stream, 400, "Bad Request", "Invalid JSON payload");
                return;
            };
            let Some((abs_path, rel_posix)) =
                resolve_workspace_path(&state.canonical_root, &req.path, false)
            else {
                write_json_err(
                    &mut stream,
                    403,
                    "Forbidden",
                    "Forbidden path or unsupported extension (.jiku / .md)",
                );
                return;
            };
            if abs_path.exists() {
                write_json_err(
                    &mut stream,
                    409,
                    "Conflict",
                    &format!("File already exists: {rel_posix}"),
                );
                return;
            }
            let source = starter_spec_template(&rel_posix, req.template.as_deref());
            if let Err(e) = write_file_atomic(&abs_path, &source) {
                write_json_err(&mut stream, 500, "Internal Server Error", &e.to_string());
                return;
            }
            #[derive(Serialize)]
            struct NewOk {
                ok: bool,
                path: String,
                source: String,
            }
            write_json(
                &mut stream,
                201,
                "Created",
                &NewOk {
                    ok: true,
                    path: rel_posix,
                    source,
                },
            );
        }
        _ => write_json_err(&mut stream, 404, "Not Found", "Not found"),
    }
}

fn try_open_browser(url: &str) {
    if env::var_os("CI").is_some() {
        return;
    }
    #[cfg(target_os = "macos")]
    let _ = Command::new("open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    #[cfg(target_os = "windows")]
    let _ = Command::new("cmd")
        .args(["/c", "start", "", url])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

pub fn run_studio(args: &[String]) -> ExitCode {
    let mut port: u16 = 4310;
    let mut no_open = false;
    let env_locale = env::var("JIKU_LOCALE").unwrap_or_else(|_| "en".to_string());
    let mut locale_str = env_locale.as_str();
    let mut target_dir: Option<PathBuf> = None;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--port" | "-p" => {
                i += 1;
                let Some(val) = args.get(i) else {
                    eprintln!("Invalid --port value: (missing)");
                    return ExitCode::from(2);
                };
                match val.parse::<u16>() {
                    Ok(p) => port = p,
                    Err(_) => {
                        eprintln!("Invalid --port value: {val} (expected integer 0-65535)");
                        return ExitCode::from(2);
                    }
                }
            }
            s if s.starts_with("--port=") => {
                let val = &s["--port=".len()..];
                match val.parse::<u16>() {
                    Ok(p) => port = p,
                    Err(_) => {
                        eprintln!("Invalid --port value: {val} (expected integer 0-65535)");
                        return ExitCode::from(2);
                    }
                }
            }
            "--locale" => {
                i += 1;
                if let Some(l) = args.get(i) {
                    locale_str = l.as_str();
                }
            }
            s if s.starts_with("--locale=") => {
                locale_str = &s["--locale=".len()..];
            }
            "--no-open" => no_open = true,
            s if s.starts_with('-') => {
                eprintln!("Unknown option: {s}");
                return ExitCode::from(2);
            }
            s => {
                if target_dir.is_some() {
                    eprintln!("jiku studio accepts at most one workspace directory.");
                    return ExitCode::from(2);
                }
                target_dir = Some(PathBuf::from(s));
            }
        }
        i += 1;
    }

    let locale = Locale::parse(locale_str);
    let raw_dir = target_dir.unwrap_or_else(|| PathBuf::from("."));
    let canonical_root = match raw_dir.canonicalize() {
        Ok(p) if p.is_dir() => p,
        Ok(p) => {
            eprintln!("Studio workspace is not a directory: {}", p.display());
            return ExitCode::from(1);
        }
        Err(e) => {
            eprintln!("{}: {e}", raw_dir.display());
            return ExitCode::from(1);
        }
    };

    let listener = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Failed to bind 127.0.0.1:{port}: {e}");
            return ExitCode::from(1);
        }
    };
    let actual_port = listener.local_addr().map(|a| a.port()).unwrap_or(port);
    let url = format!("http://127.0.0.1:{actual_port}");

    let root_name = canonical_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("workspace")
        .to_string();
    let files_count = scan_workspace_specs(&canonical_root).len();
    let token = generate_session_token();
    let index_html = render_studio_html(&token, locale);
    let git_root = find_git_root(&canonical_root);

    let state = Arc::new(StudioState {
        canonical_root: canonical_root.clone(),
        root_name,
        git_root,
        token,
        index_html,
    });

    if locale.is_ja() {
        println!("Jiku Studio 起動中: {url}");
        println!(
            "  ワークスペース: {} ({files_count} 件の仕様ファイル)",
            canonical_root.display()
        );
        println!("  Ctrl+C で終了します。");
    } else {
        println!("Jiku Studio running at {url}");
        println!(
            "  Workspace: {} ({files_count} spec file(s))",
            canonical_root.display()
        );
        println!("  Press Ctrl+C to stop.");
    }
    let _ = io::stdout().flush();

    if !no_open {
        try_open_browser(&url);
    }

    for incoming in listener.incoming() {
        let Ok(stream) = incoming else {
            continue;
        };
        let shared = Arc::clone(&state);
        thread::spawn(move || handle_connection(stream, &shared));
    }

    ExitCode::SUCCESS
}
