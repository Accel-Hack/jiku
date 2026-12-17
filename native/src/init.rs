use std::fs::{OpenOptions, create_dir_all};
use std::io::{self, ErrorKind, Write};
use std::path::Path;
use std::process::ExitCode;

pub fn run(args: &[String]) -> ExitCode {
    let mut args = args.iter().map(String::as_str);
    let mut path = None;
    let mut review = false;
    let default = std::env::var("JIKU_LOCALE").unwrap_or_default();
    let mut locale = if default == "ja" { "ja" } else { "en" };
    while let Some(arg) = args.next() {
        match arg {
            "--review" => review = true,
            "--locale" | "--locale=en" | "--locale=ja" => {
                match arg.strip_prefix("--locale=").or_else(|| args.next()) {
                    Some(lang @ ("en" | "ja")) => locale = lang,
                    _ => return ExitCode::from(2),
                }
            }
            dir if !dir.starts_with('-') && path.is_none() => path = Some(dir),
            _ => {
                eprintln!("Usage: jiku init [dir] [--review] [--locale en|ja]");
                return ExitCode::from(2);
            }
        }
    }
    match create(Path::new(path.unwrap_or(".")), locale, review) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("init: {err}");
            ExitCode::FAILURE
        }
    }
}

fn create(root: &Path, locale: &str, review: bool) -> io::Result<()> {
    let starter: serde_json::Value =
        serde_json::from_str(include_str!("../../src/tools/starter.json"))?;
    let mut files = vec![
        (
            "jiku.json",
            &starter[if review { "reviewConfig" } else { "jiku.json" }],
        ),
        ("specs/SPEC-001.jiku", &starter["sample"][locale]),
    ];
    if review {
        for (name, value) in starter["reviewFiles"].as_object().unwrap() {
            files.push((name.as_str(), value));
        }
    }
    for (name, content) in files {
        let path = root.join(name);
        create_dir_all(path.parent().unwrap())?;
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                file.write_all(content.as_str().unwrap().as_bytes())?;
                println!(
                    "{} {}",
                    if locale == "ja" { "作成" } else { "Created" },
                    path.display()
                );
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                println!(
                    "{} {}",
                    if locale == "ja" {
                        "既存ファイルを保持"
                    } else {
                        "Preserved"
                    },
                    path.display()
                );
            }
            Err(e) => return Err(e),
        }
    }
    Ok(())
}
