//! Integration tests for bilingual (`--locale en|ja`) engine diagnostics in the
//! Pure Rust `jiku` binary (`jiku lint`, `jiku mcp`, and `jiku lsp`).

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_jiku");

fn has_japanese(text: &str) -> bool {
    text.chars()
        .any(|c| ('\u{3040}'..='\u{30FF}').contains(&c) || ('\u{4E00}'..='\u{9FAF}').contains(&c))
}

const MULTI_ISSUE_SPEC: &str = r#"[spec I18N-TEST] "Bilingual Diagnostics Test"
version = 1

[[decision_table #shipping]] "Shipping"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= 50", "< 50"]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "0" |
| "*" | "< 50" => "5" |

[[state_transitions #order]] "Order"
mode = single
initial = draft
terminal = [done]
[transitions]
draft -> stuck : "freeze"
draft -> done : "complete"

[[api_operation #create_order]] "Create Order"
method = POST
path = "/orders"
[request_body] "Order payload"
content."application/json".schema = {
  type = "object",
  required = ["customer_id"],
  properties = { customer_id = { type = "string" } },
}
content."application/json".example = { customer_id = 123 }

[[data_model #db]] "Orders DB"
mode = physical
[group #orphan_grp] "Unused Group"
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "ID" |
"#;

#[test]
fn native_cli_lint_emits_localized_en_and_ja_diagnostics() {
    let dir = std::env::temp_dir().join(format!("jiku-native-i18n-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let spec_path = dir.join("multi.jiku");
    std::fs::write(&spec_path, MULTI_ISSUE_SPEC).unwrap();

    // English mode: 0 Japanese characters in all diagnostics!
    let en = Command::new(BIN)
        .args(["lint", "--locale", "en", "--format", "json"])
        .arg(&spec_path)
        .output()
        .unwrap();
    assert!(en.status.success(), "stderr: {}", String::from_utf8_lossy(&en.stderr));
    let en_json: Value = serde_json::from_slice(&en.stdout).unwrap();
    let en_diags = en_json["diagnostics"].as_array().unwrap();
    assert!(en_diags.len() >= 4, "expected >=4 warnings, got: {en_diags:?}");
    for d in en_diags {
        let msg = d["message"].as_str().unwrap();
        assert!(!has_japanese(msg), "unexpected Japanese in --locale en message: {msg}");
    }

    // Japanese mode: genuine Japanese messages for every warning!
    let ja = Command::new(BIN)
        .args(["lint", "--locale=ja", "--format", "json"])
        .arg(&spec_path)
        .output()
        .unwrap();
    assert!(ja.status.success(), "stderr: {}", String::from_utf8_lossy(&ja.stderr));
    let ja_json: Value = serde_json::from_slice(&ja.stdout).unwrap();
    let ja_diags = ja_json["diagnostics"].as_array().unwrap();
    assert_eq!(ja_diags.len(), en_diags.len());
    for d in ja_diags {
        let msg = d["message"].as_str().unwrap();
        assert!(has_japanese(msg), "expected Japanese in --locale=ja message: {msg}");
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn native_mcp_jiku_lint_respects_locale_argument() {
    let mut child = Command::new(BIN)
        .arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());

    let mut rpc = |msg: Value| -> Value {
        writeln!(stdin, "{}", serde_json::to_string(&msg).unwrap()).unwrap();
        stdin.flush().unwrap();
        let mut line = String::new();
        stdout.read_line(&mut line).unwrap();
        serde_json::from_str(line.trim()).unwrap()
    };

    let en_resp = rpc(json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {
            "name": "jiku_lint",
            "arguments": { "source": MULTI_ISSUE_SPEC, "locale": "en" }
        }
    }));
    let en_payload: Value =
        serde_json::from_str(en_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    for w in en_payload["warnings"].as_array().unwrap() {
        assert!(!has_japanese(w["message"].as_str().unwrap()));
    }

    let ja_resp = rpc(json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": "jiku_lint",
            "arguments": { "source": MULTI_ISSUE_SPEC, "locale": "ja" }
        }
    }));
    let ja_payload: Value =
        serde_json::from_str(ja_resp["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    for w in ja_payload["warnings"].as_array().unwrap() {
        assert!(has_japanese(w["message"].as_str().unwrap()));
    }

    drop(stdin);
    assert!(child.wait().unwrap().success());
}
