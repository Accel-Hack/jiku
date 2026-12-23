use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

const JIKU_BIN: &str = env!("CARGO_BIN_EXE_jiku");

fn http_request(port: u16, raw_req: &str) -> (u16, Vec<u8>) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect loopback studio");
    stream.write_all(raw_req.as_bytes()).expect("write request");
    stream.flush().expect("flush");
    let mut buf = Vec::new();
    stream.read_to_end(&mut buf).expect("read response");
    let split = buf
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("http header separator");
    let head = std::str::from_utf8(&buf[..split]).expect("utf8 headers");
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .expect("http status code");
    (status, buf[split + 4..].to_vec())
}

#[test]
fn pure_rust_jiku_studio_serves_assets_enforces_security_and_saves_atomically() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("jiku-rust-studio-{}-{stamp}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let sample = r#"[spec SHOP] "Shipping"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "pro" => "free" |
| "free" => "$5" |
"#;
    fs::write(dir.join("shipping.jiku"), sample).unwrap();

    let mut child = Command::new(JIKU_BIN)
        .args(["studio", "--port", "0", "--no-open"])
        .arg(&dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn native jiku studio");

    let stdout = child.stdout.take().unwrap();
    let mut reader = BufReader::new(stdout);
    let mut first_line = String::new();
    reader.read_line(&mut first_line).unwrap();
    assert!(
        first_line.contains("http://127.0.0.1:"),
        "expected loopback banner, got: {first_line}"
    );
    let port: u16 = first_line
        .trim()
        .rsplit(':')
        .next()
        .unwrap()
        .parse()
        .expect("parse port from banner");

    // 1. Fetch HTML & extract per-session CSRF token
    let (status, html_bytes) = http_request(port, "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    assert_eq!(status, 200);
    let html = String::from_utf8(html_bytes).unwrap();
    let marker = r#"name="jiku-studio-token" content=""#;
    let start = html.find(marker).expect("token meta") + marker.len();
    let end = html[start..].find('"').unwrap() + start;
    let token = &html[start..end];
    assert_eq!(token.len(), 32);

    // 2. Embedded studio.js & jiku_wasm.wasm served directly from Rust binary
    let (js_status, js_bytes) = http_request(port, "GET /assets/studio.js HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    assert_eq!(js_status, 200);
    assert!(js_bytes.len() > 10_000);

    let (wasm_status, wasm_bytes) = http_request(port, "GET /assets/jiku_wasm.wasm HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    assert_eq!(wasm_status, 200);
    assert_eq!(&wasm_bytes[..4], b"\0asm");

    // 3. List files & read file
    let (list_status, list_bytes) = http_request(port, "GET /api/files HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    assert_eq!(list_status, 200);
    let list_str = String::from_utf8(list_bytes).unwrap();
    assert!(list_str.contains("shipping.jiku"));

    let (read_status, read_bytes) = http_request(
        port,
        "GET /api/file?path=shipping.jiku HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
    );
    assert_eq!(read_status, 200);
    assert!(String::from_utf8(read_bytes).unwrap().contains("#shipping"));

    // 4. Reject traversal & missing CSRF token with 403
    let (trav_status, _) = http_request(
        port,
        "GET /api/file?path=..%2Fetc%2Fpasswd HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
    );
    assert_eq!(trav_status, 403);

    let updated = sample.replace("$5", "$9");
    let body = serde_json::json!({ "path": "shipping.jiku", "source": updated }).to_string();
    let unauth_req = format!(
        "POST /api/file HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
        body.len(),
        body
    );
    let (unauth_status, _) = http_request(port, &unauth_req);
    assert_eq!(unauth_status, 403);

    // 5. Authenticated save succeeds and writes to disk
    let auth_req = format!(
        "POST /api/file HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nX-Jiku-Studio-Token: {token}\r\nContent-Length: {}\r\n\r\n{}",
        body.len(),
        body
    );
    let (save_status, _) = http_request(port, &auth_req);
    assert_eq!(save_status, 200);
    assert_eq!(fs::read_to_string(dir.join("shipping.jiku")).unwrap(), updated);

    let _ = child.kill();
    let _ = child.wait();
    let _ = fs::remove_dir_all(&dir);
}
