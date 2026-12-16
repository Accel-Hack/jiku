//! End-to-end integration tests for the Pure Rust `jiku` binary:
//! - `jiku export --target openapi|sql|oracle` on `.jiku` and Markdown `.md`
//! - `jiku fmt` on Markdown-embedded ```jiku files
//! - `jiku lsp` stdio JSON-RPC session (initialize, didOpen, diagnostics, symbols, hover, completion, formatting, shutdown/exit)

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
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
