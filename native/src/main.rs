mod cache;
mod schema;

use std::{
    collections::{HashMap, HashSet},
    env, fs, io,
    path::{Component, Path, PathBuf},
    process::ExitCode,
};

const USAGE: &str = "使い方: jiku-lint [--no-cache] [--partial] [--format text|json] [--] <.jiku ファイルまたはディレクトリ>...";

fn at_path(path: &Path, error: io::Error) -> String {
    format!("{}: {error}", path.display())
}

fn files_in(path: &Path) -> Result<Vec<PathBuf>, String> {
    let metadata = fs::metadata(path).map_err(|e| at_path(path, e))?;
    if metadata.is_file() {
        return Ok(vec![path.to_owned()]);
    }
    if !metadata.is_dir() {
        return Err(format!(
            "{}: ファイルまたはディレクトリを指定してください。",
            path.display()
        ));
    }
    // Match path.join in the Node CLI when expanding a directory argument.
    let mut directory = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir if directory.file_name().is_some() => {
                directory.pop();
            }
            Component::ParentDir if directory.has_root() => {}
            _ => directory.push(component),
        }
    }
    let mut files = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| at_path(path, e))? {
        let entry = entry.map_err(|e| at_path(path, e))?;
        if entry.file_name().as_encoded_bytes().ends_with(b".jiku")
            && entry
                .file_type()
                .map_err(|e| at_path(&entry.path(), e))?
                .is_file()
        {
            files.push(directory.join(entry.file_name()));
        }
    }
    if files.is_empty() {
        return Err(format!("{}: .jiku ファイルがありません。", path.display()));
    }
    // Node sorts paths by UTF-16 code units, including non-ASCII file names.
    files.sort_by(|a, b| {
        a.as_os_str()
            .to_string_lossy()
            .encode_utf16()
            .cmp(b.as_os_str().to_string_lossy().encode_utf16())
    });
    Ok(files)
}

fn list_inputs(paths: &[PathBuf]) -> Result<Vec<PathBuf>, String> {
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    for path in paths {
        for file in files_in(path)? {
            let real = file.canonicalize().map_err(|e| at_path(&file, e))?;
            if seen.insert(real) {
                files.push(file);
            }
        }
    }
    Ok(files)
}

/// One tool diagnostic (tooling.md 3.1).
#[derive(serde::Serialize)]
struct ToolDiagnostic {
    file: String,
    code: String,
    severity: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    span: Option<schema::Span>,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
}

impl ToolDiagnostic {
    fn new(file: &Path, severity: &'static str, diagnostic: &schema::Diagnostic) -> Self {
        Self {
            file: file.display().to_string(),
            code: diagnostic.code.clone(),
            severity,
            message: diagnostic.message.clone(),
            span: diagnostic.span.clone(),
            path: diagnostic.path.clone(),
        }
    }

    fn plain(
        file: &Path,
        severity: &'static str,
        code: &str,
        message: String,
        span: Option<schema::Span>,
    ) -> Self {
        Self {
            file: file.display().to_string(),
            code: code.to_owned(),
            severity,
            message,
            span,
            path: None,
        }
    }
}

/// The `--format json` report (tooling.md 3.3).
#[derive(serde::Serialize)]
struct Report {
    version: u32,
    files: usize,
    diagnostics: Vec<ToolDiagnostic>,
}

#[derive(Clone, Copy, PartialEq)]
enum Format {
    Text,
    Json,
}

/// Findings in the order the Node `lintSpecs` reports them. The text form has
/// one line per failed file; the JSON form lists every coded error.
#[derive(Default)]
struct Findings {
    error_lines: Vec<String>,
    warning_lines: Vec<String>,
    errors: Vec<ToolDiagnostic>,
    warnings: Vec<ToolDiagnostic>,
}

impl Findings {
    fn error(&mut self, file: &Path, code: &str, message: String, span: Option<schema::Span>) {
        self.error_lines
            .push(format!("{}: {message}", file.display()));
        self.errors
            .push(ToolDiagnostic::plain(file, "error", code, message, span));
    }

    fn warning(&mut self, file: &Path, code: &str, message: String, span: Option<schema::Span>) {
        self.warning_lines
            .push(format!("{}: {message}", file.display()));
        self.warnings
            .push(ToolDiagnostic::plain(file, "warning", code, message, span));
    }
}

fn lint(
    files: &[PathBuf],
    cache: Option<&cache::Cache>,
    format: Format,
    // The input is only part of a project: skip references to pages outside it
    // (references.md section 7 rule 4).
    partial: bool,
) -> Result<ExitCode, String> {
    let inspected = schema::inspect_files(files, cache)?;
    let mut documents: Vec<(&PathBuf, &schema::Page)> = Vec::new();
    let mut by_key = HashMap::<&str, usize>::new();
    let mut found = Findings::default();
    for (file, result) in files.iter().zip(&inspected) {
        match result {
            Err(failure) => {
                found
                    .error_lines
                    .push(format!("{}: {}", file.display(), failure.message));
                found.errors.extend(
                    failure
                        .errors
                        .iter()
                        .map(|diagnostic| ToolDiagnostic::new(file, "error", diagnostic)),
                );
            }
            Ok(page) => {
                if let Some(&index) = by_key.get(page.key.as_str()) {
                    let message = format!(
                        "仕様キー {} が {} と重複しています。",
                        page.key,
                        documents[index].0.display()
                    );
                    found.error(
                        file,
                        "JIKU_DUPLICATE_SPEC_KEY",
                        message,
                        page.header_span.clone(),
                    );
                } else {
                    by_key.insert(&page.key, documents.len());
                    documents.push((file, page));
                }
            }
        }
    }
    let page_refs: Vec<&schema::Page> = documents.iter().map(|(_, page)| *page).collect();
    let cross_page = schema::inspect_cross_page(&page_refs)?;
    for (file, page) in &documents {
        for warning in &page.warnings {
            found
                .warning_lines
                .push(format!("{}: {}", file.display(), warning.message));
            found
                .warnings
                .push(ToolDiagnostic::new(file, "warning", warning));
        }
        if let Some(extra_warnings) = cross_page.get(&page.key) {
            for warning in extra_warnings {
                found
                    .warning_lines
                    .push(format!("{}: {}", file.display(), warning.message));
                found
                    .warnings
                    .push(ToolDiagnostic::new(file, "warning", warning));
            }
        }
        for reference in &page.references {
            if partial && !by_key.contains_key(reference.key.as_str()) {
                continue;
            }
            let exists = by_key.get(reference.key.as_str()).is_some_and(|&index| {
                reference
                    .anchor
                    .as_ref()
                    .is_none_or(|anchor| documents[index].1.anchors.contains(anchor))
            });
            if !exists {
                let message = format!("入力内に参照先が見つかりません（{}）。", reference.href);
                if reference.key == page.key {
                    found.error(
                        file,
                        "JIKU_REF_NOT_FOUND",
                        message,
                        reference.span.clone(),
                    );
                } else {
                    found.warning(
                        file,
                        "JIKU_REF_NOT_FOUND",
                        message,
                        reference.span.clone(),
                    );
                }
            }
        }
    }
    let failed = !found.error_lines.is_empty();
    match format {
        Format::Json => {
            let report = Report {
                version: 1,
                files: files.len(),
                diagnostics: found.warnings.into_iter().chain(found.errors).collect(),
            };
            let json = serde_json::to_string(&report).map_err(|error| error.to_string())?;
            println!("{json}");
        }
        Format::Text => {
            for line in &found.warning_lines {
                eprintln!("警告: {line}");
            }
            for line in &found.error_lines {
                eprintln!("エラー: {line}");
            }
            println!(
                "{} ファイル、エラー {} 件、警告 {} 件",
                files.len(),
                found.error_lines.len(),
                found.warning_lines.len()
            );
        }
    }
    Ok(if failed {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    })
}

/// Exit status 2 marks a command-line usage error (tooling.md 2).
fn usage_error() -> ExitCode {
    eprintln!("{USAGE}");
    ExitCode::from(2)
}

fn run() -> Result<ExitCode, String> {
    let mut paths = Vec::new();
    let mut options = true;
    let mut use_cache = true;
    let mut format = Format::Text;
    let mut partial = false;
    let mut args = env::args_os().skip(1);
    while let Some(arg) = args.next() {
        if options && arg == "--" {
            options = false;
        } else if options && (arg == "--help" || arg == "-h") {
            println!("{USAGE}");
            return Ok(ExitCode::SUCCESS);
        } else if options && arg == "--no-cache" {
            use_cache = false;
        } else if options && arg == "--partial" {
            partial = true;
        } else if options && arg == "--version" {
            println!("jiku-lint {}", env!("CARGO_PKG_VERSION"));
            return Ok(ExitCode::SUCCESS);
        } else if options && arg == "--format" {
            format = match args.next().as_ref().and_then(|value| value.to_str()) {
                Some("text") => Format::Text,
                Some("json") => Format::Json,
                _ => return Ok(usage_error()),
            };
        } else if options && arg.as_encoded_bytes().starts_with(b"-") && arg != "-" {
            return Ok(usage_error());
        } else {
            paths.push(PathBuf::from(arg));
        }
    }
    if paths.is_empty() {
        return Ok(usage_error());
    }
    let files = list_inputs(&paths)?;
    let cache = if use_cache {
        cache::Cache::open()
    } else {
        None
    };
    lint(&files, cache.as_ref(), format, partial)
}

fn main() -> ExitCode {
    run().unwrap_or_else(|error| {
        eprintln!("{error}");
        ExitCode::FAILURE
    })
}
