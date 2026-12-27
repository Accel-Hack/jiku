//! End-to-end integration tests for the Pure Rust `jiku` binary:
//! - `jiku export --target openapi|sql|oracle` on `.jiku` and Markdown `.md`
//! - `jiku fmt` on Markdown-embedded ```jiku files
//! - `jiku lsp` stdio JSON-RPC session (initialize, didOpen, diagnostics, symbols, hover, completion, formatting, shutdown/exit)

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_jiku");

fn send_lsp<W: Write>(writer: &mut W, msg: &Value) {
    let body = serde_json::to_vec(msg).unwrap();
    write!(writer, "Content-Length: {}\r\n\r\n", body.len()).unwrap();
    writer.write_all(&body).unwrap();
    writer.flush().unwrap();
}

fn read_lsp<R: BufRead>(reader: &mut R) -> Value {
    let mut len: Option<usize> = None;
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line).unwrap();
        assert!(n > 0, "unexpected EOF from jiku lsp");
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                len = Some(v.trim().parse().unwrap());
            }
        }
    }
    let mut body = vec![0u8; len.expect("missing Content-Length")];
    reader.read_exact(&mut body).unwrap();
    serde_json::from_slice(&body).unwrap()
}

#[test]
fn native_export_openapi_sql_and_oracle() {
    let dir = std::env::temp_dir().join(format!("jiku-native-export-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();

    let spec_path = dir.join("contracts.jiku");
    std::fs::write(
        &spec_path,
        r#"[spec CONTRACTS] "Order API & DB"
version = 1

[[api_operation #create_order]] "Create Order"
method = POST
path = "/orders"

[request_body] "Order payload"
content."application/json".schema = {
  type = "object",
  required = ["customer_id"],
  properties = { customer_id = { type = "string" } },
}

[response "201"] "Created"
content."application/json".schema = {
  type = "object",
  required = ["id"],
  properties = { id = { type = "string" } },
}

[[data_model #orders_db]] "Orders DB"
mode = physical

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
| customer_id | uuid | false | "Customer ID" |

[index #idx_customer]
columns = [customer_id]
unique = false

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |
"#,
    )
    .unwrap();

    let openapi = Command::new(BIN)
        .args(["export", "--target", "openapi", "--format", "yaml"])
        .arg(&spec_path)
        .output()
        .unwrap();
    assert!(openapi.status.success(), "stderr: {}", String::from_utf8_lossy(&openapi.stderr));
    let yaml_out = String::from_utf8(openapi.stdout).unwrap();
    assert!(yaml_out.contains("openapi: 3.1.0"), "got:\n{yaml_out}");
    assert!(yaml_out.contains("/orders:"), "got:\n{yaml_out}");
    assert!(yaml_out.contains("operationId: create_order"), "got:\n{yaml_out}");

    let sql = Command::new(BIN)
        .args(["export", "--target", "sql"])
        .arg(&spec_path)
        .output()
        .unwrap();
    assert!(sql.status.success(), "stderr: {}", String::from_utf8_lossy(&sql.stderr));
    let sql_out = String::from_utf8(sql.stdout).unwrap();
    assert!(sql_out.contains("CREATE TABLE orders"), "got:\n{sql_out}");
    assert!(sql_out.contains("id uuid NOT NULL"), "got:\n{sql_out}");
    assert!(sql_out.contains("PRIMARY KEY (id)"), "got:\n{sql_out}");
    assert!(sql_out.contains("CREATE INDEX idx_customer ON orders (customer_id);"), "got:\n{sql_out}");
    assert!(sql_out.contains("COMMENT ON COLUMN orders.id IS 'Order ID';"), "got:\n{sql_out}");

    let oracle = Command::new(BIN)
        .args(["export", "--target", "oracle"])
        .arg(&spec_path)
        .output()
        .unwrap();
    assert!(oracle.status.success(), "stderr: {}", String::from_utf8_lossy(&oracle.stderr));
    let oracle_json: Value = serde_json::from_slice(&oracle.stdout).unwrap();
    assert_eq!(oracle_json["specKey"], "CONTRACTS");
    assert_eq!(oracle_json["decisionTables"].as_array().unwrap().len(), 1);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn charts_distinguish_extension_warnings_from_render_failures() {
    let dir = std::env::temp_dir().join(format!("jiku-native-charts-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("Report.md");
    let source = r#"# Report

```jiku
[[x-table #totals]] "Totals"
columns = ["Month", "Units"]
rows = [["May", 12]]
```

Keep this paragraph.

```jiku
[[x-chart #view]] "Units"
type = bar
source = &#totals
series = ["Units"]
```
"#;
    std::fs::write(&path, source).unwrap();
    let run = |command: &str| Command::new(BIN).arg(command).arg(&path).output().unwrap();
    assert!(run("fmt").status.success());
    let formatted = std::fs::read_to_string(&path).unwrap();
    assert!(formatted.contains("Keep this paragraph."));
    assert!(formatted.contains("source = \"spec://Report#totals\""));
    assert!(Command::new(BIN).args(["fmt", "--check"]).arg(&path).status().unwrap().success());
    let svg = run("svg");
    assert!(svg.status.success());
    assert!(String::from_utf8_lossy(&svg.stdout).contains("May: Units 12"));

    std::fs::write(&path, formatted.replace("Report#totals", "Report#missing")).unwrap();
    assert!(run("lint").status.success());
    let svg = run("svg");
    assert_eq!(svg.status.code(), Some(1));
    assert!(svg.stdout.is_empty());
    assert!(String::from_utf8_lossy(&svg.stderr).contains("Report#missing"));

    std::fs::write(&path, source.replace("type = bar", "type = bar\nlabel = ?")).unwrap();
    for command in ["preview", "svg", "fmt"] {
        let rejected = run(command);
        assert_eq!(rejected.status.code(), Some(1), "{command}");
        assert!(String::from_utf8_lossy(&rejected.stderr).contains("JIKU_UNRESOLVED_TBD"));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn native_fmt_formats_markdown_embedded_jiku_in_place() {
    let dir = std::env::temp_dir().join(format!("jiku-native-mdfmt-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let md_path = dir.join("spec.md");
    std::fs::write(
        &md_path,
        "# Title\n\nKeep prose untouched.\n\n```jiku\n[[decision_table #fee]]   \"Fee\"\nhit_policy=unique\n|\"tier\"=>\"fee\"|\n|---=>---|\n|\"pro\"=>\"0\"|\n```\n",
    )
    .unwrap();

    let check_before = Command::new(BIN)
        .args(["fmt", "--check"])
        .arg(&md_path)
        .output()
        .unwrap();
    assert!(!check_before.status.success());

    let fmt_run = Command::new(BIN).arg("fmt").arg(&md_path).output().unwrap();
    assert!(fmt_run.status.success());

    let updated = std::fs::read_to_string(&md_path).unwrap();
    assert!(updated.starts_with("# Title\n\nKeep prose untouched.\n\n```jiku\n"));
    assert!(updated.contains("hit_policy = unique"), "got:\n{updated}");

    let check_after = Command::new(BIN)
        .args(["fmt", "--check"])
        .arg(&md_path)
        .output()
        .unwrap();
    assert!(check_after.status.success());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn native_lsp_handles_jiku_and_markdown_diagnostics_symbols_hover_completion_and_formatting() {
    let mut child = Command::new(BIN)
        .arg("lsp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("failed to spawn jiku lsp");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "processId": null, "rootUri": null, "capabilities": {} }
        }),
    );
    let init = read_lsp(&mut stdout);
    assert_eq!(init["id"], 1);
    assert_eq!(init["result"]["capabilities"]["documentFormattingProvider"], true);
    assert_eq!(init["result"]["capabilities"]["hoverProvider"], true);
    assert_eq!(init["result"]["serverInfo"]["name"], "jiku-native-lsp");

    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }));

    // Open a .jiku document with a decision table conflict
    let jiku_uri = "file:///tmp/demo.jiku";
    let jiku_text = r#"[spec DEMO]   "Demo"
version=1

[[decision_table #shipping]] "Shipping"
hit_policy = unique
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "*" | "< 50" => "5" |
"#;
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": jiku_uri,
                    "languageId": "jiku",
                    "version": 1,
                    "text": jiku_text,
                }
            }
        }),
    );
    let diag_msg = read_lsp(&mut stdout);
    assert_eq!(diag_msg["method"], "textDocument/publishDiagnostics");
    let diags = diag_msg["params"]["diagnostics"].as_array().unwrap();
    assert!(
        diags.iter().any(|d| d["code"] == "JIKU_LINT_DECISION_TABLE_CONFLICT"),
        "expected conflict diagnostic, got: {diags:?}"
    );

    // Document symbols
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "textDocument/documentSymbol",
            "params": { "textDocument": { "uri": jiku_uri } }
        }),
    );
    let syms = read_lsp(&mut stdout);
    assert_eq!(syms["id"], 2);
    assert_eq!(syms["result"][0]["children"][0]["name"], "Shipping");

    // Hover on decision_table
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "textDocument/hover",
            "params": {
                "textDocument": { "uri": jiku_uri },
                "position": { "line": 3, "character": 4 }
            }
        }),
    );
    let hover = read_lsp(&mut stdout);
    assert!(hover["result"]["contents"]["value"].as_str().unwrap().contains("decision_table"));

    // Completion
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "textDocument/completion",
            "params": {
                "textDocument": { "uri": jiku_uri },
                "position": { "line": 0, "character": 0 }
            }
        }),
    );
    let comp = read_lsp(&mut stdout);
    assert!(comp["result"].as_array().unwrap().len() >= 6);

    // Formatting .jiku
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "textDocument/formatting",
            "params": { "textDocument": { "uri": jiku_uri }, "options": {} }
        }),
    );
    let fmt_resp = read_lsp(&mut stdout);
    let new_text = fmt_resp["result"][0]["newText"].as_str().unwrap();
    assert!(new_text.starts_with("[spec DEMO] \"Demo\"\nversion = 1\n"));

    // Open a Markdown-embedded document and verify diagnostics + formatting
    let md_uri = "file:///tmp/order-spec.md";
    let md_text = "# Order\n\n```jiku\n[[decision_table #fee]] \"Fee\"\nhit_policy=unique\n| \"tier\" => \"fee\" |\n| --- => --- |\n| \"pro\" => \"0\" |\n```\n";
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": md_uri,
                    "languageId": "markdown",
                    "version": 1,
                    "text": md_text,
                }
            }
        }),
    );
    let md_diag = read_lsp(&mut stdout);
    assert_eq!(md_diag["params"]["uri"], md_uri);
    assert!(md_diag["params"]["diagnostics"].as_array().unwrap().is_empty());

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "textDocument/formatting",
            "params": { "textDocument": { "uri": md_uri }, "options": {} }
        }),
    );
    let md_fmt = read_lsp(&mut stdout);
    let md_new = md_fmt["result"][0]["newText"].as_str().unwrap();
    assert!(md_new.contains("hit_policy = unique"));
    assert!(md_new.starts_with("# Order\n\n```jiku\n"));

    // Clean shutdown
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "id": 7, "method": "shutdown", "params": null }));
    let shut = read_lsp(&mut stdout);
    assert_eq!(shut["id"], 7);
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "method": "exit", "params": null }));
    drop(stdin);

    let status = child.wait().unwrap();
    assert!(status.success(), "jiku lsp exited with {status}");
}

#[test]
fn native_preview_renders_jiku_and_markdown_html() {
    let dir = std::env::temp_dir().join(format!("jiku-native-preview-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();

    let jiku_path = dir.join("flow.jiku");
    std::fs::write(
        &jiku_path,
        r#"[spec ORDER] "Order Lifecycle"
version = 1

[[state_transitions #order_flow]] "Order Flow"
mode = single
initial = draft
terminal = [shipped]
[transitions]
draft -> paid : "pay"
paid -> shipped : "ship"

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |
"#,
    )
    .unwrap();

    let out_html = dir.join("flow.html");
    let run = Command::new(BIN)
        .args(["preview"])
        .arg(&jiku_path)
        .arg(&out_html)
        .output()
        .unwrap();
    assert!(run.status.success(), "stderr: {}", String::from_utf8_lossy(&run.stderr));
    let html = std::fs::read_to_string(&out_html).unwrap();
    assert!(html.starts_with("<!doctype html>"), "got:\n{html}");
    assert!(html.contains("Order Lifecycle"));
    assert!(html.contains("<svg "));
    assert!(html.contains("0-Token Verified"));

    let md_path = dir.join("spec.md");
    std::fs::write(
        &md_path,
        "# Checkout Spec\n\n```jiku\n[[decision_table #fee]] \"Fee\"\nhit_policy = unique\n| \"tier\" => \"fee\" |\n| --- => --- |\n| \"pro\" => \"0\" |\n```\n",
    )
    .unwrap();
    let md_run = Command::new(BIN)
        .args(["preview"])
        .arg(&md_path)
        .output()
        .unwrap();
    assert!(md_run.status.success(), "stderr: {}", String::from_utf8_lossy(&md_run.stderr));
    let md_html = String::from_utf8(md_run.stdout).unwrap();
    assert!(md_html.starts_with("<!doctype html>"));
    assert!(md_html.contains("Checkout Spec"));
    assert!(md_html.contains("<svg "));

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn native_lsp_cross_file_definition_references_rename_and_broken_ref_diagnostics() {
    let dir = std::env::temp_dir().join(format!("jiku-native-lsp-xref-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();

    let core_path = dir.join("core.jiku");
    std::fs::write(
        &core_path,
        r#"[spec CORE] "Core Rules"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
"#,
    )
    .unwrap();

    let consumer_path = dir.join("consumer.md");
    let consumer_text = r#"# Consumer Spec

```jiku
[[acceptance_criteria #ac]] "Checkout AC"
[scenario] "Free shipping"
given = "Pro tier"
when = "Checkout"
then = "Fee is 0"
ref = &CORE#shipping
broken = &CORE#missing

[[x-chart #price]] "Price"
source = &CORE#chart_missing
series = ["fee"]
type = bar

[[x-opaque #item]] "Settings"
url = "spec://CORE#also_missing"
```
"#;
    std::fs::write(&consumer_path, consumer_text).unwrap();

    let root_uri = format!("file://{}", dir.to_string_lossy().replace('\\', "/"));
    let core_uri = format!("file://{}", core_path.to_string_lossy().replace('\\', "/"));
    let consumer_uri = format!("file://{}", consumer_path.to_string_lossy().replace('\\', "/"));

    let mut child = Command::new(BIN)
        .arg("lsp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("failed to spawn jiku lsp");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "processId": null, "rootUri": root_uri, "capabilities": {} }
        }),
    );
    let init = read_lsp(&mut stdout);
    assert_eq!(init["result"]["capabilities"]["definitionProvider"], true);
    assert_eq!(init["result"]["capabilities"]["referencesProvider"], true);
    assert_eq!(
        init["result"]["capabilities"]["renameProvider"]["prepareProvider"],
        true
    );
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }));

    // Open consumer.md only — core.jiku is discovered from sibling/workspace on disk!
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": consumer_uri,
                    "languageId": "markdown",
                    "version": 1,
                    "text": consumer_text,
                }
            }
        }),
    );
    let diag_msg = read_lsp(&mut stdout);
    let diags = diag_msg["params"]["diagnostics"].as_array().unwrap();
    let ref_errors: Vec<&Value> = diags
        .iter()
        .filter(|d| d["code"] == "JIKU_REF_NOT_FOUND")
        .collect();
    assert_eq!(
        ref_errors.len(),
        1,
        "expected exactly 1 broken ref (&CORE#missing), got: {diags:?}"
    );
    assert!(ref_errors[0]["message"].as_str().unwrap().contains("CORE#missing"));

    // Line 8 (0-indexed): `ref = &CORE#shipping` -> col 14 is inside `shipping`
    let ref_pos = json!({ "line": 8, "character": 14 });

    // 1. Go to definition -> core.jiku
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "textDocument/definition",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
            }
        }),
    );
    let def_resp = read_lsp(&mut stdout);
    assert_eq!(def_resp["result"]["uri"], core_uri);
    assert_eq!(def_resp["result"]["range"]["start"]["line"], 3);

    // 2. Hover on &CORE#shipping shows target title
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "textDocument/hover",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
            }
        }),
    );
    let hover_resp = read_lsp(&mut stdout);
    assert!(hover_resp["result"]["contents"]["value"]
        .as_str()
        .unwrap()
        .contains("Shipping Fee"));

    // 3. References across workspace -> declaration in core.jiku + usage in consumer.md
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "textDocument/references",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
                "context": { "includeDeclaration": true },
            }
        }),
    );
    let refs_resp = read_lsp(&mut stdout);
    let refs_arr = refs_resp["result"].as_array().unwrap();
    assert_eq!(refs_arr.len(), 2, "expected 2 locations, got: {refs_arr:?}");
    assert!(refs_arr.iter().any(|l| l["uri"] == core_uri));
    assert!(refs_arr.iter().any(|l| l["uri"] == consumer_uri));

    // 4. Prepare rename
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "textDocument/prepareRename",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
            }
        }),
    );
    let prep_resp = read_lsp(&mut stdout);
    assert_eq!(prep_resp["result"]["placeholder"], "shipping");

    // 5. Cross-file rename -> updates both core.jiku and consumer.md
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "textDocument/rename",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
                "newName": "shipping_v2",
            }
        }),
    );
    let rename_resp = read_lsp(&mut stdout);
    let changes = rename_resp["result"]["changes"].as_object().unwrap();
    assert_eq!(changes[&core_uri][0]["newText"], "shipping_v2");
    assert_eq!(changes[&consumer_uri][0]["newText"], "shipping_v2");

    // 6. Reject invalid identifier on rename
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "textDocument/rename",
            "params": {
                "textDocument": { "uri": consumer_uri },
                "position": ref_pos,
                "newName": "123-invalid",
            }
        }),
    );
    let bad_rename = read_lsp(&mut stdout);
    assert_eq!(bad_rename["error"]["code"], -32602);

    // Shutdown
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "id": 8, "method": "shutdown", "params": null }));
    let _ = read_lsp(&mut stdout);
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "method": "exit", "params": null }));
    drop(stdin);
    let status = child.wait().unwrap();
    assert!(status.success());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn native_lsp_cegis_quickfix_and_formal_hover_completions() {
    let mut child = Command::new(BIN)
        .arg("lsp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("failed to spawn jiku lsp");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "locale": "en" }
        }),
    );
    let init = read_lsp(&mut stdout);
    assert_eq!(
        init["result"]["capabilities"]["codeActionProvider"]["codeActionKinds"][0],
        "quickfix"
    );

    send_lsp(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }),
    );

    let buggy = r#"[spec CEGIS-NATIVE] "Order"
version = 1

[[state_transitions #flow]] "Order Flow"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #ship-requires-payment] "Payment required before shipping"
precedence.target.axes.order = [shipped]
precedence.requires.axes.payment = [captured]
"#;
    let uri = "file:///tmp/cegis-native.jiku";
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": uri,
                    "languageId": "jiku",
                    "version": 1,
                    "text": buggy,
                }
            }
        }),
    );
    let diag_msg = read_lsp(&mut stdout);
    let diags = diag_msg["params"]["diagnostics"].as_array().unwrap();
    assert!(
        diags
            .iter()
            .any(|d| d["code"] == "JIKU_LINT_STATE_INVARIANT_VIOLATION"),
        "expected invariant violation diagnostic, got: {diags:?}"
    );

    // Hover on `precedence`
    let prec_line = buggy
        .lines()
        .position(|l| l.starts_with("precedence.target"))
        .unwrap();
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "textDocument/hover",
            "params": {
                "textDocument": { "uri": uri },
                "position": { "line": prec_line, "character": 3 }
            }
        }),
    );
    let hover = read_lsp(&mut stdout);
    assert!(hover["result"]["contents"]["value"]
        .as_str()
        .unwrap()
        .contains("precedence"));

    // Completions include temporal & cross-block properties
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "textDocument/completion",
            "params": {
                "textDocument": { "uri": uri },
                "position": { "line": prec_line, "character": 0 }
            }
        }),
    );
    let comp = read_lsp(&mut stdout);
    let labels: Vec<&str> = comp["result"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["label"].as_str())
        .collect();
    assert!(labels.contains(&"precedence.target"));
    assert!(labels.contains(&"decision_ref = "));
    assert!(labels.contains(&"allowed_roles = ["));

    // Request CEGIS quick fixes
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "textDocument/codeAction",
            "params": {
                "textDocument": { "uri": uri },
                "range": {
                    "start": { "line": 3, "character": 0 },
                    "end": { "line": 19, "character": 0 }
                },
                "context": { "diagnostics": [], "only": ["quickfix"] }
            }
        }),
    );
    let ca_resp = read_lsp(&mut stdout);
    let actions = ca_resp["result"].as_array().unwrap();
    let preferred = actions
        .iter()
        .find(|a| a["isPreferred"] == true && a["title"].as_str().unwrap().contains("[Jiku CEGIS ✓]"))
        .expect("expected verified preferred CEGIS quickfix");
    let edit = &preferred["edit"]["changes"][uri][0];
    let edit_line = edit["range"]["start"]["line"].as_u64().unwrap() as usize;
    let new_text = edit["newText"].as_str().unwrap();
    assert!(new_text.contains("requires.axes.payment = [captured]"));

    // Apply the edit and verify invariant violation disappears!
    let mut fixed_lines: Vec<String> = buggy.lines().map(str::to_string).collect();
    fixed_lines[edit_line] = new_text.to_string();
    let fixed_doc = format!("{}\n", fixed_lines.join("\n"));
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didChange",
            "params": {
                "textDocument": { "uri": uri, "version": 2 },
                "contentChanges": [{ "text": fixed_doc }]
            }
        }),
    );
    let after_diag = read_lsp(&mut stdout);
    let after_diags = after_diag["params"]["diagnostics"].as_array().unwrap();
    assert!(
        !after_diags
            .iter()
            .any(|d| d["code"] == "JIKU_LINT_STATE_INVARIANT_VIOLATION"),
        "expected violation to be cleared after quickfix, got: {after_diags:?}"
    );

    send_lsp(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 5, "method": "shutdown", "params": null }),
    );
    let _ = read_lsp(&mut stdout);
    send_lsp(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "method": "exit", "params": null }),
    );
    drop(stdin);
    let status = child.wait().unwrap();
    assert!(status.success());
}

#[test]
fn lsp_tbd_spec_links_diagnostics_hover_and_quickfix() {
    let dir = std::env::temp_dir().join(format!(
        "jiku-lsp-tbd-test-{}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();

    let payment_path = dir.join("payment.jiku");
    std::fs::write(
        &payment_path,
        r#"[spec PAYMENT] "Payment"
version = 1

[[decision_table #rules]] "Payment Rules"
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
"#,
    )
    .unwrap();

    let order_path = dir.join("order.jiku");
    let order_text = r#"[spec ORDER] "Order"
version = 1

[[acceptance_criteria #ac]] "Checkout AC"
[scenario] "TBD checks"
given = "spec://PAYMENT?tbd= spec://PAYMENT?tbdx spec://?tbd#retry spec://PAYMENT?foo"
when = "Pay"
then = "Result"
ref = &PAYMENT?tbd=担当:田中🚀#rules

[case #c1]
input.k = "v"
expected = "ok"
requirement_ref = &FUTURE?tbd=pending_spec

[case #c2]
input.k = "v2"
expected = "ok"
requirement_ref = "spec://?tbd=payment%20error"

[case #c3]
input.k = "v3"
expected = "ok"
requirement_ref = &PAYMENT?あ#rules

[case #c4]
input.k = "v4"
expected = "ok"
requirement_ref = "spec://PAYMENT?tbd=a,b#rules"
"#;
    std::fs::write(&order_path, order_text).unwrap();

    let root_uri = format!("file://{}", dir.to_string_lossy().replace('\\', "/"));
    let order_uri = format!("file://{}", order_path.to_string_lossy().replace('\\', "/"));

    let mut child = Command::new(BIN)
        .arg("lsp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("failed to spawn jiku lsp");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": { "processId": null, "rootUri": root_uri, "capabilities": {} }
        }),
    );
    let _ = read_lsp(&mut stdout);
    send_lsp(&mut stdin, &json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} }));

    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": order_uri,
                    "languageId": "jiku",
                    "version": 1,
                    "text": order_text,
                }
            }
        }),
    );
    let diag_msg = read_lsp(&mut stdout);
    let diags = diag_msg["params"]["diagnostics"].as_array().unwrap();
    assert!(
        !diags.iter().any(|d| d["code"] == "JIKU_REF_NOT_FOUND"),
        "expected no JIKU_REF_NOT_FOUND for ?tbd or malformed query links, got: {diags:?}"
    );
    let resolved: Vec<&Value> = diags
        .iter()
        .filter(|d| d["code"] == "JIKU_REF_TBD_RESOLVED" && d["severity"] == 2)
        .collect();
    let pending: Vec<&Value> = diags
        .iter()
        .filter(|d| d["code"] == "JIKU_REF_TBD" && d["severity"] == 2)
        .collect();
    assert_eq!(resolved.len(), 2, "expected 2 resolved TBD diags, got: {diags:?}");
    assert_eq!(pending.len(), 2, "expected 2 pending TBD diags, got: {diags:?}");
    assert!(
        pending
            .iter()
            .any(|d| d["message"].as_str().unwrap_or("").contains("payment error")),
        "expected percent-decoded TBD note in diagnostic, got: {pending:?}"
    );

    // Request quickfix on line 8 (`ref = &PAYMENT?tbd=担当:田中🚀#rules`) — tests Japanese + colon + surrogate-pair UTF-16 range!
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "textDocument/codeAction",
            "params": {
                "textDocument": { "uri": order_uri },
                "range": {
                    "start": { "line": 8, "character": 0 },
                    "end": { "line": 8, "character": 40 }
                },
                "context": { "diagnostics": [], "only": ["quickfix"] }
            }
        }),
    );
    let action_resp = read_lsp(&mut stdout);
    let actions = action_resp["result"].as_array().unwrap();
    let fix = actions
        .iter()
        .find(|a| a["title"].as_str().unwrap_or("").contains("spec://PAYMENT#rules"))
        .expect("expected quickfix to remove ?tbd for resolved link");
    let edit = &fix["edit"]["changes"][&order_uri][0];
    assert_eq!(edit["newText"], "");
    let line8 = order_text.lines().nth(8).unwrap();
    let line8_utf16: Vec<u16> = line8.encode_utf16().collect();
    let start_c = edit["range"]["start"]["character"].as_u64().unwrap() as usize;
    let end_c = edit["range"]["end"]["character"].as_u64().unwrap() as usize;
    let mut patched = Vec::new();
    patched.extend_from_slice(&line8_utf16[..start_c]);
    patched.extend_from_slice(&line8_utf16[end_c..]);
    assert_eq!(String::from_utf16(&patched).unwrap(), "ref = &PAYMENT#rules");

    // Hover on percent-encoded keyless link (`requirement_ref = "spec://?tbd=payment%20error"`, line 18)
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "textDocument/hover",
            "params": {
                "textDocument": { "uri": order_uri },
                "position": { "line": 18, "character": 24 }
            }
        }),
    );
    let hover_resp = read_lsp(&mut stdout);
    assert!(
        hover_resp["result"]["contents"]["value"]
            .as_str()
            .unwrap_or("")
            .contains("payment error"),
        "expected percent-decoded note in hover, got: {hover_resp:?}"
    );

    // QuickFix on comma-in-TbdNote URI (`requirement_ref = "spec://PAYMENT?tbd=a,b#rules"`, line 28)
    send_lsp(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "textDocument/codeAction",
            "params": {
                "textDocument": { "uri": order_uri },
                "range": {
                    "start": { "line": 28, "character": 0 },
                    "end": { "line": 28, "character": 55 }
                },
                "context": { "diagnostics": [], "only": ["quickfix"] }
            }
        }),
    );
    let comma_action_resp = read_lsp(&mut stdout);
    let comma_actions = comma_action_resp["result"].as_array().unwrap();
    let comma_fix = comma_actions
        .iter()
        .find(|a| a["title"].as_str().unwrap_or("").contains("spec://PAYMENT#rules"))
        .expect("expected quickfix for comma-in-TbdNote resolved link");
    let comma_edit = &comma_fix["edit"]["changes"][&order_uri][0];
    let line28 = order_text.lines().nth(28).unwrap();
    let cs = comma_edit["range"]["start"]["character"].as_u64().unwrap() as usize;
    let ce = comma_edit["range"]["end"]["character"].as_u64().unwrap() as usize;
    let line28_patched = format!("{}{}", &line28[..cs], &line28[ce..]);
    assert_eq!(line28_patched, r#"requirement_ref = "spec://PAYMENT#rules""#);

    send_lsp(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 5, "method": "shutdown", "params": null }),
    );
    let _ = read_lsp(&mut stdout);
    send_lsp(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "method": "exit", "params": null }),
    );
    drop(stdin);
    let status = child.wait().unwrap();
    assert!(status.success());
    let _ = std::fs::remove_dir_all(&dir);
}



