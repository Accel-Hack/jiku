mod cache;
mod schema;

use std::{
    collections::{HashMap, HashSet},
    env, fs, io,
    path::{Component, Path, PathBuf},
    process::ExitCode,
};

const USAGE: &str = "使い方: jiku-lint [--no-cache] [--] <.jiku ファイルまたはディレクトリ>...";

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

fn lint(files: &[PathBuf], cache: Option<&cache::Cache>) -> Result<ExitCode, String> {
    let mut documents: Vec<(&PathBuf, schema::Page)> = Vec::new();
    let mut by_key = HashMap::<String, usize>::new();
    let mut errors = Vec::new();
    let mut warning_count = 0;
    for (file, inspected) in files.iter().zip(schema::inspect_files(files, cache)?) {
        match inspected {
            Err(error) => errors.push(format!("{}: {error}", file.display())),
            Ok(page) => {
                if let Some(&index) = by_key.get(&page.key) {
                    let (existing, _) = &documents[index];
                    errors.push(format!(
                        "{}: 仕様キー {} が {} と重複しています。",
                        file.display(),
                        page.key,
                        existing.display()
                    ));
                } else {
                    by_key.insert(page.key.clone(), documents.len());
                    documents.push((file, page));
                }
            }
        }
    }
    for (file, page) in &documents {
        for warning in &page.warnings {
            eprintln!("警告: {}: {warning}", file.display());
            warning_count += 1;
        }
        for reference in &page.references {
            let found = by_key.get(&reference.key).is_some_and(|&index| {
                reference
                    .anchor
                    .as_ref()
                    .is_none_or(|anchor| documents[index].1.anchors.contains(anchor))
            });
            if !found {
                let message = format!(
                    "{}: 入力内に参照先が見つかりません（{}）。",
                    file.display(),
                    reference.href
                );
                if reference.key == page.key {
                    errors.push(message);
                } else {
                    eprintln!("警告: {message}");
                    warning_count += 1;
                }
            }
        }
    }
    for error in &errors {
        eprintln!("エラー: {error}");
    }
    println!(
        "{} ファイル、エラー {} 件、警告 {warning_count} 件",
        files.len(),
        errors.len()
    );
    Ok(if errors.is_empty() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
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
    for arg in env::args_os().skip(1) {
        if options && arg == "--" {
            options = false;
        } else if options && (arg == "--help" || arg == "-h") {
            println!("{USAGE}");
            return Ok(ExitCode::SUCCESS);
        } else if options && arg == "--no-cache" {
            use_cache = false;
        } else if options && arg == "--version" {
            println!("jiku-lint {}", env!("CARGO_PKG_VERSION"));
            return Ok(ExitCode::SUCCESS);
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
    lint(&files, cache.as_ref())
}

fn main() -> ExitCode {
    run().unwrap_or_else(|error| {
        eprintln!("{error}");
        ExitCode::FAILURE
    })
}
