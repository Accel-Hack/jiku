//! Pure Rust native `jiku` CLI (zero QuickJS): lint, fmt, diff, tbd, svg, preview, export, lsp, mcp.

mod lsp;
mod mcp;
mod init;
mod studio;

use jiku_engine::{
    diff_jiku_inputs, export_openapi_json, export_openapi_yaml, export_sql_ddl, export_test_oracle_json,
    format_jiku, format_markdown_jiku_with_filename, list_tbd, render_preview_html,
    validate_jiku_with_locale, validate_markdown_jiku_with_locale, verify_certificate_auto,
    verify_certificates_project, Locale, ValidationResult, VerificationCertificate,
};
use serde::Serialize;
use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

const VERSION: &str = env!("CARGO_PKG_VERSION");

const HELP_EN: &str = "\
jiku (Pure Rust native CLI, zero QuickJS)

Usage:
  jiku lint    [--format text|json] [--allow-tbd] [--locale en|ja] <files/dirs...>
  jiku verify  [--format text|json] [--certificate <out.json>] [--allow-tbd] [--locale en|ja] <files/dirs...>
  jiku fmt     [--check] <files...>
  jiku init    [dir] [--review] [--locale en|ja]
  jiku studio  [dir] [--port 4310] [--no-open] [--locale en|ja]
  jiku demo    [--locale en|ja]
  jiku diff    [--locale en|ja] [--format text|json] <before> <after>
  jiku tbd     [--strict] [--format text|json] <files/dirs...>
  jiku svg     <file> [-o <dir>]
  jiku preview <file> [output.html]
  jiku export  --target openapi|sql|oracle [--format yaml|json] [-o <file>] <file>
  jiku lsp     (Language Server Protocol over stdio for .jiku & Markdown)
  jiku mcp     (Model Context Protocol server over stdio for AI coding agents)
  jiku --version | --help
";

const HELP_JA: &str = "\
jiku（純 Rust ネイティブ CLI・QuickJS 不使用）

使い方:
  jiku lint    [--format text|json] [--allow-tbd] [--locale en|ja] <ファイル/ディレクトリ...>
  jiku verify  [--format text|json] [--certificate <出力.json>] [--allow-tbd] [--locale en|ja] <ファイル/ディレクトリ...>
  jiku fmt     [--check] <ファイル...>
  jiku init    [dir] [--review] [--locale en|ja]
  jiku studio  [dir] [--port 4310] [--no-open] [--locale en|ja]
  jiku demo    [--locale en|ja]
  jiku diff    [--locale en|ja] [--format text|json] <変更前> <変更後>
  jiku tbd     [--strict] [--format text|json] <ファイル/ディレクトリ...>
  jiku svg     <ファイル> [-o <出力ディレクトリ>]
  jiku preview <ファイル> [出力.html]
  jiku export  --target openapi|sql|oracle [--format yaml|json] [-o <出力ファイル>] <ファイル>
  jiku lsp     (.jiku / Markdown 対応 stdio 言語サーバー)
  jiku mcp     (AI コーディングエージェント向け stdio MCP サーバー)
  jiku --version | --help
";

fn is_markdown(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref(),
        Some("md" | "markdown")
    )
}

fn collect_inputs(paths: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    for path in paths {
        let meta = fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
        if meta.is_file() {
            let real = path.canonicalize().unwrap_or_else(|_| path.clone());
            if seen.insert(real) {
                files.push(path.clone());
            }
        } else if meta.is_dir() {
            let mut dir_files = Vec::new();
            for entry in fs::read_dir(path).map_err(|e| format!("{}: {e}", path.display()))? {
                let entry = entry.map_err(|e| format!("{}: {e}", path.display()))?;
                let p = entry.path();
                if !entry.file_type().map_err(|e| e.to_string())?.is_file() {
                    continue;
                }
                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
                if ext == "jiku" {
                    dir_files.push(p);
                } else if ext == "md" || ext == "markdown" {
                    if let Ok(text) = fs::read_to_string(&p) {
                        if jiku_core::extract_embedded_jiku(&text).has_jiku {
                            dir_files.push(p);
                        }
                    }
                }
            }
            dir_files.sort();
            if dir_files.is_empty() {
                return Err(format!("{}: no .jiku or embedded-jiku Markdown files found.", path.display()));
            }
            for f in dir_files {
                let real = f.canonicalize().unwrap_or_else(|_| f.clone());
                if seen.insert(real) {
                    files.push(f);
                }
            }
        } else {
            return Err(format!("{}: expected file or directory.", path.display()));
        }
    }
    Ok(files)
}

fn validate_path(path: &Path, allow_tbd: bool) -> Result<ValidationResult, String> {
    validate_path_with_locale(path, allow_tbd, Locale::En)
}

fn validate_path_with_locale(
    path: &Path,
    allow_tbd: bool,
    locale: Locale,
) -> Result<ValidationResult, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if is_markdown(path) {
        Ok(validate_markdown_jiku_with_locale(
            &content,
            path.to_str(),
            allow_tbd,
            locale,
        ))
    } else {
        Ok(validate_jiku_with_locale(&content, allow_tbd, locale))
    }
}

#[derive(Serialize)]
struct LintJsonReport {
    version: u32,
    files: usize,
    diagnostics: Vec<LintJsonDiag>,
}

#[derive(Serialize)]
struct LintJsonDiag {
    file: String,
    code: String,
    severity: String,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    col: Option<usize>,
}

fn cmd_lint(args: &[String]) -> ExitCode {
    let mut format = "text";
    let mut allow_tbd = false;
    let env_locale = env::var("JIKU_LOCALE").unwrap_or_else(|_| "en".to_string());
    let mut locale = env_locale.as_str();
    let mut targets = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--format" => {
                i += 1;
                if let Some(f) = args.get(i) {
                    format = f.as_str();
                } else {
                    eprintln!("--format requires text or json");
                    return ExitCode::from(2);
                }
            }
            "--locale" => {
                i += 1;
                if let Some(l) = args.get(i) {
                    locale = l.as_str();
                }
            }
            s if s.starts_with("--locale=") => {
                locale = &s["--locale=".len()..];
            }
            "--allow-tbd" => allow_tbd = true,
            "--" => {
                targets.extend(args[i + 1..].iter().map(PathBuf::from));
                break;
            }
            s if s.starts_with('-') => {
                eprintln!("Unknown option: {s}");
                return ExitCode::from(2);
            }
            s => targets.push(PathBuf::from(s)),
        }
        i += 1;
    }

    let parsed_locale = Locale::parse(locale);
    if targets.is_empty() {
        eprint!("{}", if parsed_locale.is_ja() { HELP_JA } else { HELP_EN });
        return ExitCode::from(2);
    }

    let files = match collect_inputs(&targets) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };

    let mut report_diags = Vec::new();
    let mut has_error = false;
    for file in &files {
        let fname = file.display().to_string();
        match validate_path_with_locale(file, allow_tbd, parsed_locale) {
            Ok(res) => {
                for d in res.diagnostics {
                    if d.severity == "error" {
                        has_error = true;
                    }
                    report_diags.push(LintJsonDiag {
                        file: fname.clone(),
                        code: d.code,
                        severity: d.severity,
                        message: d.message,
                        line: d.span.as_ref().map(|s| s.start.line),
                        col: d.span.as_ref().map(|s| s.start.col),
                    });
                }
                for w in res.warnings {
                    report_diags.push(LintJsonDiag {
                        file: fname.clone(),
                        code: format!("JIKU_LINT_{}", w.rule.to_ascii_uppercase()),
                        severity: "warning".to_string(),
                        message: w.message,
                        line: None,
                        col: None,
                    });
                }
            }
            Err(e) => {
                has_error = true;
                report_diags.push(LintJsonDiag {
                    file: fname,
                    code: "JIKU_INPUT_READ".to_string(),
                    severity: "error".to_string(),
                    message: e,
                    line: None,
                    col: None,
                });
            }
        }
    }

    if format == "json" {
        let report = LintJsonReport {
            version: 1,
            files: files.len(),
            diagnostics: report_diags,
        };
        println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
    } else {
        for d in &report_diags {
            let loc = match (d.line, d.col) {
                (Some(l), Some(c)) => format!("{}:{l}:{c}", d.file),
                _ => d.file.clone(),
            };
            println!("{loc}: {} [{}] {}", d.severity, d.code, d.message);
        }
        let errors = report_diags.iter().filter(|d| d.severity == "error").count();
        let warns = report_diags.iter().filter(|d| d.severity == "warning").count();
        if parsed_locale.is_ja() {
            println!("検査完了: {} ファイル、エラー {} 件、警告 {} 件", files.len(), errors, warns);
        } else {
            println!("Checked {} file(s): {} error(s), {} warning(s)", files.len(), errors, warns);
        }
    }

    if has_error {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

fn cmd_fmt(args: &[String]) -> ExitCode {
    let mut check = false;
    let mut files = Vec::new();
    for a in args {
        if a == "--check" {
            check = true;
        } else {
            files.push(PathBuf::from(a));
        }
    }
    if files.is_empty() {
        eprintln!("jiku fmt requires at least one file.");
        return ExitCode::from(2);
    }
    let mut failed = false;
    for path in files {
        let src = match fs::read_to_string(&path) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("{}: {e}", path.display());
                failed = true;
                continue;
            }
        };
        let fmt_result = if is_markdown(&path) {
            format_markdown_jiku_with_filename(&src, path.to_str())
        } else {
            format_jiku(&src)
        };
        match fmt_result {
            Ok(formatted) => {
                if check {
                    if formatted != src {
                        println!("{}: unformatted", path.display());
                        failed = true;
                    }
                } else if formatted != src {
                    if let Err(e) = fs::write(&path, formatted) {
                        eprintln!("{}: {e}", path.display());
                        failed = true;
                    }
                }
            }
            Err(errs) => {
                for e in errs {
                    eprintln!("{}: [{}] {}", path.display(), e.code, e.message);
                }
                failed = true;
            }
        }
    }
    if failed { ExitCode::from(1) } else { ExitCode::SUCCESS }
}

fn print_review(diff: &jiku_engine::BehaviorDiffResult, ja: bool) {
    let review = &diff.review;
    let label = if ja { "判定" } else { "Review" };
    let approval = if ja { "要承認" } else { "Approval" };
    let unchecked = if ja { "未検査" } else { "Unchecked" };
    println!("{label} · {} · complete={}", review.impact, review.complete);
    println!("{approval} · {}", if review.approvals.is_empty() { "—".to_owned() } else { review.approvals.join(", ") });
    println!("{unchecked} · {}", review.unchecked.join(", "));
    let reasons: serde_json::Value = serde_json::from_str(include_str!("../../src/tools/reasons.ja.json")).unwrap();
    for f in &review.findings {
        let location = match (&f.file, f.line) {
            (Some(file), Some(line)) => format!("{file}:{line} "),
            _ => String::new(),
        };
        let label = if ja { reasons.get(&f.reason).and_then(|v| v.as_str()) } else { None };
        let description = label.map(|s| format!("{s} · ")).unwrap_or_default();
        println!("  {location}#{} {description}{} · {}", f.block_id, f.reason, f.example);
    }
}

fn cmd_diff(args: &[String], demo: bool) -> ExitCode {
    let mut format = "text";
    let mut pos = Vec::new();
    let mut ja = env::var("JIKU_LOCALE").as_deref() == Ok("ja");
    let mut args = args.iter().map(String::as_str);
    while let Some(arg) = args.next() {
        match arg {
            "--locale" | "--locale=en" | "--locale=ja" => {
                let locale = arg.strip_prefix("--locale=").or_else(|| args.next());
                match locale {
                    Some("en") => ja = false,
                    Some("ja") => ja = true,
                    _ => return ExitCode::from(2),
                }
            }
            "--format" if !demo => {
                format = args.next().unwrap_or("");
                if !matches!(format, "text" | "json") { return ExitCode::from(2); }
            }
            "--" => { pos.extend(args); break; }
            _ if arg.starts_with('-') => return ExitCode::from(2),
            _ => pos.push(arg),
        }
    }
    if demo && pos.is_empty() {
        for (name, before, after) in [
            ("shipping.md", include_str!("../../examples/review/approved/shipping.md"), include_str!("../../examples/review/proposed/shipping.md")),
            ("payment.md", include_str!("../../examples/review/approved/payment.md"), include_str!("../../examples/review/proposed/payment.md")),
        ] {
            println!("--- {name} ---");
            print_review(&diff_jiku_inputs(before, Some(name), after, Some(name)).0, ja);
        }
        return ExitCode::SUCCESS;
    }
    if demo || pos.len() != 2 {
        eprintln!("{}", if ja { "使い方: jiku demo / jiku diff <変更前> <変更後>" } else { "Usage: jiku demo / jiku diff <before> <after>" });
        return ExitCode::from(2);
    }
    let (Ok(before), Ok(after)) = (fs::read_to_string(pos[0]), fs::read_to_string(pos[1])) else {
        eprintln!("{}", if ja { "比較ファイルの読み込みに失敗しました" } else { "Failed to read comparison files" });
        return ExitCode::from(1);
    };
    let (diff, _, _) = diff_jiku_inputs(&before, Some(pos[0]), &after, Some(pos[1]));
    if format == "json" {
        println!("{}", serde_json::to_string_pretty(&diff).unwrap_or_default());
    } else {
        print_review(&diff, ja);
        if diff.has_changes { println!("{}", diff.ast_summary); }
    }
    ExitCode::SUCCESS
}

fn cmd_tbd(args: &[String]) -> ExitCode {
    let mut format = "text";
    let mut strict = false;
    let mut targets = Vec::new();
    let mut i = 0;
    while i < args.len() {
        if args[i] == "--format" {
            i += 1;
            if let Some(f) = args.get(i) {
                format = f.as_str();
            }
        } else if args[i] == "--strict" {
            strict = true;
        } else {
            targets.push(PathBuf::from(&args[i]));
        }
        i += 1;
    }
    let files = match collect_inputs(&targets) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };
    let mut all = Vec::new();
    for f in files {
        if let Ok(src) = fs::read_to_string(&f) {
            for item in list_tbd(&src) {
                all.push((f.display().to_string(), item));
            }
        }
    }
    if format == "json" {
        println!("{}", serde_json::to_string_pretty(&all).unwrap_or_default());
    } else if all.is_empty() {
        println!("No unresolved TBD (?) markers found.");
    } else {
        for (file, item) in &all {
            let note = item.note.as_deref().unwrap_or("");
            println!("{file}: {} {}", item.path, note);
        }
    }
    if strict && !all.is_empty() {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

fn cmd_svg(args: &[String]) -> ExitCode {
    if args.is_empty() {
        eprintln!("Usage: jiku svg <file> [-o <dir>]");
        return ExitCode::from(2);
    }
    let file = &args[0];
    let mut out_dir: Option<&str> = None;
    if args.len() >= 3 && args[1] == "-o" {
        out_dir = Some(&args[2]);
    }
    let result = match validate_path(Path::new(file), false) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };
    let Some(doc) = result.document else {
        for d in result.diagnostics {
            eprintln!("{file}: [{}] {}", d.code, d.message);
        }
        return ExitCode::from(1);
    };
    let (svgs, issues) = jiku_engine::svg::render_document_svgs_with_issues(&doc);
    if !issues.is_empty() {
        for issue in issues {
            eprintln!("{file}: {issue}");
        }
        return ExitCode::from(1);
    }
    if let Some(dir) = out_dir {
        if let Err(e) = fs::create_dir_all(dir) {
            eprintln!("Failed to create {dir}: {e}");
            return ExitCode::from(1);
        }
        for s in svgs {
            let out_path = Path::new(dir).join(format!("{}.svg", s.block_id));
            if let Err(e) = fs::write(&out_path, &s.svg) {
                eprintln!("Failed to write {}: {e}", out_path.display());
                return ExitCode::from(1);
            }
            println!("Wrote {}", out_path.display());
        }
    } else {
        for s in svgs {
            println!("<!-- {} ({}) -->\n{}", s.block_id, s.block_type, s.svg);
        }
    }
    ExitCode::SUCCESS
}

fn cmd_export(args: &[String]) -> ExitCode {
    let mut target: Option<&str> = None;
    let mut format = "yaml";
    let mut out_file: Option<&str> = None;
    let mut input_path: Option<PathBuf> = None;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--target" | "-t" => {
                i += 1;
                target = args.get(i).map(String::as_str);
            }
            "--format" | "-f" => {
                i += 1;
                if let Some(f) = args.get(i) {
                    format = f.as_str();
                }
            }
            "-o" | "--out" => {
                i += 1;
                out_file = args.get(i).map(String::as_str);
            }
            s if s.starts_with('-') => {
                eprintln!("Unknown option for export: {s}");
                return ExitCode::from(2);
            }
            s => input_path = Some(PathBuf::from(s)),
        }
        i += 1;
    }

    let (Some(target), Some(path)) = (target, input_path) else {
        eprintln!("Usage: jiku export --target openapi|sql|oracle [--format yaml|json] [-o <file>] <file>");
        return ExitCode::from(2);
    };

    let res = match validate_path(&path, true) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };

    let Some(doc) = res.document else {
        for d in &res.diagnostics {
            eprintln!("{}: [{}] {}", path.display(), d.code, d.message);
        }
        return ExitCode::from(1);
    };

    let rendered = match target {
        "openapi" => match format {
            "json" => format!(
                "{}\n",
                serde_json::to_string_pretty(&export_openapi_json(&doc)).unwrap_or_default()
            ),
            "yaml" | "yml" => export_openapi_yaml(&doc),
            other => {
                eprintln!("Unsupported OpenAPI format '{other}' (expected yaml or json).");
                return ExitCode::from(2);
            }
        },
        "sql" | "ddl" => export_sql_ddl(&doc),
        "oracle" => format!(
            "{}\n",
            serde_json::to_string_pretty(&export_test_oracle_json(&doc)).unwrap_or_default()
        ),
        other => {
            eprintln!("Unsupported export target '{other}' (expected openapi, sql, or oracle).");
            return ExitCode::from(2);
        }
    };

    if let Some(out_path) = out_file {
        if let Err(e) = fs::write(out_path, &rendered) {
            eprintln!("Failed to write {out_path}: {e}");
            return ExitCode::from(1);
        }
    } else {
        print!("{rendered}");
    }
    ExitCode::SUCCESS
}

fn cmd_preview(args: &[String]) -> ExitCode {
    if args.is_empty() {
        eprintln!("Usage: jiku preview <file> [output.html]");
        return ExitCode::from(2);
    }
    let input_path = PathBuf::from(&args[0]);
    let out_path = args.get(1).map(String::as_str);

    let res = match validate_path(&input_path, false) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };
    let Some(doc) = res.document else {
        for d in &res.diagnostics {
            eprintln!("{}: [{}] {}", input_path.display(), d.code, d.message);
        }
        return ExitCode::from(1);
    };

    let html = render_preview_html(&doc, &res.warnings);
    if let Some(target) = out_path {
        if let Err(e) = fs::write(target, &html) {
            eprintln!("Failed to write {target}: {e}");
            return ExitCode::from(1);
        }
    } else {
        print!("{html}");
    }
    ExitCode::SUCCESS
}

#[derive(Serialize)]
struct CertificateBundleEntry {
    file: String,
    certificate: VerificationCertificate,
}

#[derive(Serialize)]
struct CertificateBundle {
    certificate_version: u32,
    verdict: String,
    complete: bool,
    files: Vec<CertificateBundleEntry>,
}

fn cmd_verify(args: &[String]) -> ExitCode {
    let mut format = "text";
    let mut allow_tbd = false;
    let mut cert_out: Option<String> = None;
    let env_locale = env::var("JIKU_LOCALE").unwrap_or_else(|_| "en".to_string());
    let mut locale = env_locale.as_str();
    let mut targets = Vec::new();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--format" => {
                i += 1;
                if let Some(f) = args.get(i) {
                    format = f.as_str();
                } else {
                    eprintln!("--format requires text or json");
                    return ExitCode::from(2);
                }
            }
            s if s.starts_with("--format=") => {
                format = &s["--format=".len()..];
            }
            "--certificate" => {
                i += 1;
                if let Some(p) = args.get(i) {
                    cert_out = Some(p.clone());
                } else {
                    eprintln!("--certificate requires an output file path");
                    return ExitCode::from(2);
                }
            }
            s if s.starts_with("--certificate=") => {
                let p = &s["--certificate=".len()..];
                if p.is_empty() {
                    eprintln!("--certificate requires an output file path");
                    return ExitCode::from(2);
                }
                cert_out = Some(p.to_owned());
            }
            "--locale" => {
                i += 1;
                if let Some(l) = args.get(i) {
                    locale = l.as_str();
                } else {
                    eprintln!("--locale requires en or ja");
                    return ExitCode::from(2);
                }
            }
            s if s.starts_with("--locale=") => {
                locale = &s["--locale=".len()..];
            }
            "--allow-tbd" => allow_tbd = true,
            "--" => {
                targets.extend(args[i + 1..].iter().map(PathBuf::from));
                break;
            }
            s if s.starts_with('-') => {
                eprintln!("Unknown option: {s}");
                return ExitCode::from(2);
            }
            s => targets.push(PathBuf::from(s)),
        }
        i += 1;
    }

    if !matches!(format, "text" | "json") {
        eprintln!("Invalid --format value: {format} (expected text or json)");
        return ExitCode::from(2);
    }

    let parsed_locale = Locale::parse(locale);
    if targets.is_empty() {
        eprint!("{}", if parsed_locale.is_ja() { HELP_JA } else { HELP_EN });
        return ExitCode::from(2);
    }

    let files = match collect_inputs(&targets) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::from(1);
        }
    };

    let mut file_contents: Vec<(String, String)> = Vec::with_capacity(files.len());
    for file in &files {
        let content = match fs::read_to_string(file) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("{}: {e}", file.display());
                return ExitCode::from(1);
            }
        };
        file_contents.push((file.display().to_string(), content));
    }

    let certs: Vec<VerificationCertificate> = if file_contents.len() == 1 {
        let (fname, content) = &file_contents[0];
        vec![verify_certificate_auto(content, Some(fname.as_str()), allow_tbd)]
    } else {
        let refs: Vec<(&str, Option<&str>)> = file_contents
            .iter()
            .map(|(fname, content)| (content.as_str(), Some(fname.as_str())))
            .collect();
        verify_certificates_project(&refs, allow_tbd)
    };

    let entries: Vec<CertificateBundleEntry> = file_contents
        .into_iter()
        .zip(certs)
        .map(|((file, _), certificate)| CertificateBundleEntry { file, certificate })
        .collect();

    let any_failed = entries.iter().any(|e| e.certificate.verdict == "failed");
    let all_complete = entries.iter().all(|e| e.certificate.complete);
    let overall_verdict = if any_failed {
        "failed"
    } else if !all_complete {
        "incomplete"
    } else {
        "verified"
    };

    let json_payload = if entries.len() == 1 {
        serde_json::to_string_pretty(&entries[0].certificate).unwrap_or_default()
    } else {
        let bundle = CertificateBundle {
            certificate_version: jiku_engine::certificate::CERTIFICATE_VERSION,
            verdict: overall_verdict.to_owned(),
            complete: all_complete,
            files: entries
                .iter()
                .map(|e| CertificateBundleEntry {
                    file: e.file.clone(),
                    certificate: e.certificate.clone(),
                })
                .collect(),
        };
        serde_json::to_string_pretty(&bundle).unwrap_or_default()
    };

    if let Some(out_path) = &cert_out {
        let out_pb = PathBuf::from(out_path);
        if let Some(parent) = out_pb.parent().filter(|p| !p.as_os_str().is_empty()) {
            let _ = fs::create_dir_all(parent);
        }
        if let Err(e) = fs::write(&out_pb, format!("{json_payload}\n")) {
            eprintln!("Failed to write certificate to {out_path}: {e}");
            return ExitCode::from(1);
        }
    }

    if format == "json" {
        println!("{json_payload}");
    } else {
        for entry in &entries {
            let c = &entry.certificate;
            let key = c.spec_key.as_deref().unwrap_or("-");
            let status = c.verdict.to_ascii_uppercase();
            let cert_short = c.certificate_sha256.get(..12).unwrap_or(&c.certificate_sha256);
            if parsed_locale.is_ja() {
                println!(
                    "{} [{}] spec={} complete={} 判定表={} 状態機械={} クロスブロック違反={} cert={}",
                    entry.file,
                    status,
                    key,
                    c.complete,
                    c.decision_tables.len(),
                    c.state_machines.len(),
                    c.cross_block_findings,
                    cert_short,
                );
            } else {
                println!(
                    "{} [{}] spec={} complete={} decision_tables={} state_machines={} cross_block_findings={} cert={}",
                    entry.file,
                    status,
                    key,
                    c.complete,
                    c.decision_tables.len(),
                    c.state_machines.len(),
                    c.cross_block_findings,
                    cert_short,
                );
            }
            if !c.unchecked.is_empty() {
                if parsed_locale.is_ja() {
                    println!("  未検証: {}", c.unchecked.join(", "));
                } else {
                    println!("  unchecked: {}", c.unchecked.join(", "));
                }
            }
        }
        if let Some(out_path) = &cert_out {
            if parsed_locale.is_ja() {
                println!("検証証明書を {out_path} に出力しました。");
            } else {
                println!("Wrote verification certificate to {out_path}");
            }
        }
        if parsed_locale.is_ja() {
            println!(
                "形式検証完了: {} ファイル、総合判定={}、完全性={}",
                entries.len(),
                overall_verdict,
                all_complete,
            );
        } else {
            println!(
                "Verified {} file(s): verdict={}, complete={}",
                entries.len(),
                overall_verdict,
                all_complete,
            );
        }
    }

    if overall_verdict == "verified" {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        eprint!("{HELP_EN}");
        return ExitCode::from(2);
    }
    match args[0].as_str() {
        "--version" | "-V" | "version" => {
            println!("jiku {VERSION}");
            ExitCode::SUCCESS
        }
        "--help" | "-h" | "help" => {
            let ja = args.windows(2).any(|w| w[0] == "--locale" && w[1] == "ja");
            print!("{}", if ja { HELP_JA } else { HELP_EN });
            ExitCode::SUCCESS
        }
        "init" => init::run(&args[1..]),
        "studio" => studio::run_studio(&args[1..]),
        "lint" => cmd_lint(&args[1..]),
        "verify" => cmd_verify(&args[1..]),
        "fmt" => cmd_fmt(&args[1..]),
        "diff" | "demo" => cmd_diff(&args[1..], args[0] == "demo"),
        "tbd" => cmd_tbd(&args[1..]),
        "svg" => cmd_svg(&args[1..]),
        "preview" => cmd_preview(&args[1..]),
        "export" => cmd_export(&args[1..]),
        "lsp" => lsp::run_lsp(),
        "mcp" => mcp::run_mcp(),
        _ => cmd_lint(&args),
    }
}
