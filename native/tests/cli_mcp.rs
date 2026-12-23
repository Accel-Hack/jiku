//! End-to-end integration test for the Pure Rust `jiku mcp` stdio server.

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_jiku");

fn send_ndjson<W: Write>(writer: &mut W, msg: &Value) {
    let line = serde_json::to_string(msg).unwrap();
    writeln!(writer, "{line}").unwrap();
    writer.flush().unwrap();
}

fn read_ndjson<R: BufRead>(reader: &mut R) -> Value {
    let mut line = String::new();
    let n = reader.read_line(&mut line).unwrap();
    assert!(n > 0, "unexpected EOF from jiku mcp");
    serde_json::from_str(line.trim()).unwrap()
}

#[test]
fn native_mcp_serves_all_five_tools_over_stdio() {
    let mut child = Command::new(BIN)
        .arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("failed to spawn jiku mcp");

    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    // 1. Initialize & notifications/initialized
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "test-client", "version": "1.0.0" }
            }
        }),
    );
    let init = read_ndjson(&mut stdout);
    assert_eq!(init["id"], 1);
    assert_eq!(init["result"]["protocolVersion"], "2024-11-05");
    assert_eq!(init["result"]["serverInfo"]["name"], "jiku");

    send_ndjson(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
    );

    // 2. Ping
    send_ndjson(&mut stdin, &json!({ "jsonrpc": "2.0", "id": 2, "method": "ping" }));
    let ping = read_ndjson(&mut stdout);
    assert_eq!(ping["id"], 2);
    assert!(ping["result"].is_object());

    // 3. tools/list
    send_ndjson(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }),
    );
    let list = read_ndjson(&mut stdout);
    let tool_names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(
        tool_names,
        vec![
            "jiku_lint",
            "jiku_verify",
            "jiku_diff",
            "jiku_format",
            "jiku_export",
            "jiku_render_svg"
        ]
    );

    // 4. jiku_lint on Markdown with a conflict
    let md_conflict = "# Shipping\n\n```jiku\n[[decision_table #fee]] \"Shipping\"\nhit_policy = unique\n| \"tier\" | \"total\" => \"fee\" |\n| --- | --- => --- |\n| \"pro\" | \"*\" => \"0\" |\n| \"*\" | \"< 50\" => \"5\" |\n```\n";
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "jiku_lint",
                "arguments": { "source": md_conflict, "filename": "shipping.md" }
            }
        }),
    );
    let lint_resp = read_ndjson(&mut stdout);
    assert_eq!(lint_resp["result"]["isError"], false);
    let lint_json: Value =
        serde_json::from_str(lint_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(lint_json["valid"], true);
    assert!(lint_json["warnings"]
        .as_array()
        .unwrap()
        .iter()
        .any(|w| w["rule"] == "decision_table_conflict"));

    // 4b. jiku_verify on Markdown with a conflict returns verdict = failed + repairs
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 40,
            "method": "tools/call",
            "params": {
                "name": "jiku_verify",
                "arguments": { "source": md_conflict, "filename": "shipping.md" }
            }
        }),
    );
    let verify_resp = read_ndjson(&mut stdout);
    assert_eq!(verify_resp["result"]["isError"], false);
    assert_eq!(verify_resp["result"]["structuredContent"]["verdict"], "failed");
    assert!(!verify_resp["result"]["structuredContent"]["repairs"]
        .as_array()
        .unwrap()
        .is_empty());

    // 5. jiku_diff
    let before = "[spec S] \"S\"\nversion = 1\n\n[[decision_table #fee]] \"Fee\"\nhit_policy = unique\n| \"tier\" => \"fee\" |\n| --- => --- |\n| \"pro\" => \"0\" |\n";
    let after = "[spec S] \"S\"\nversion = 1\n\n[[decision_table #fee]] \"Fee\"\nhit_policy = unique\n| \"tier\" => \"fee\" |\n| --- => --- |\n| \"pro\" => \"0\" |\n| \"free\" => \"5\" |\n";
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {
                "name": "jiku_diff",
                "arguments": { "before": before, "after": after }
            }
        }),
    );
    let diff_resp = read_ndjson(&mut stdout);
    assert_eq!(diff_resp["result"]["isError"], false);
    let diff_json: Value =
        serde_json::from_str(diff_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(diff_json["has_changes"], true);

    // 6. jiku_format on Markdown
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {
                "name": "jiku_format",
                "arguments": {
                    "source": "# Doc\n\n```jiku\n[[decision_table #fee]]   \"Fee\"\nhit_policy=unique\n|\"tier\"=>\"fee\"|\n|---=>---|\n|\"pro\"=>\"0\"|\n```\n",
                    "filename": "doc.md"
                }
            }
        }),
    );
    let fmt_resp = read_ndjson(&mut stdout);
    assert_eq!(fmt_resp["result"]["isError"], false);
    let formatted = fmt_resp["result"]["content"][0]["text"].as_str().unwrap();
    assert!(formatted.starts_with("# Doc\n\n```jiku\n"));
    assert!(formatted.contains("hit_policy = unique"));

    // 7. jiku_export (oracle)
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 7,
            "method": "tools/call",
            "params": {
                "name": "jiku_export",
                "arguments": { "source": after, "target": "oracle" }
            }
        }),
    );
    let exp_resp = read_ndjson(&mut stdout);
    assert_eq!(exp_resp["result"]["isError"], false);
    let oracle_json: Value =
        serde_json::from_str(exp_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(oracle_json["specKey"], "S");

    // 8. jiku_render_svg
    send_ndjson(
        &mut stdin,
        &json!({
            "jsonrpc": "2.0",
            "id": 8,
            "method": "tools/call",
            "params": {
                "name": "jiku_render_svg",
                "arguments": { "source": after }
            }
        }),
    );
    let svg_resp = read_ndjson(&mut stdout);
    assert_eq!(svg_resp["result"]["isError"], false);
    let svgs: Value =
        serde_json::from_str(svg_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert!(svgs[0]["svg"].as_str().unwrap().contains("<svg "));

    drop(stdin);
    let status = child.wait().unwrap();
    assert!(status.success());
}
