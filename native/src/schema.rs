use crate::cache::Cache;
use rquickjs::{
    Array, CatchResultExt, CaughtError, Context, Ctx, FromJs, Function, Module, Object, Runtime,
    Value,
};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fs, path::PathBuf, thread};

// Node replaces each unpaired UTF-16 surrogate when writing UTF-8 or parsing URLs.
fn utf8_text(value: rquickjs::String<'_>) -> rquickjs::Result<String> {
    if let Ok(text) = value.to_string() {
        return Ok(text);
    }
    let normalize: Function = value.ctx().eval("s => s.toWellFormed()")?;
    normalize.call((value,))
}

fn text_items<T: FromIterator<String>>(object: &Object<'_>, key: &str) -> rquickjs::Result<T> {
    let items: Array = object.get(key)?;
    items
        .iter::<rquickjs::String>()
        .map(|item| utf8_text(item?))
        .collect()
}

#[derive(Serialize, Deserialize)]
pub struct Reference {
    pub href: String,
    pub key: String,
    pub anchor: Option<String>,
}

impl<'js> FromJs<'js> for Reference {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        Ok(Self {
            href: object.get("href")?,
            key: object.get("key")?,
            anchor: object.get("anchor")?,
        })
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Position {
    pub line: u32,
    pub col: u32,
    pub offset: u32,
}

impl<'js> FromJs<'js> for Position {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        Ok(Self {
            line: object.get("line")?,
            col: object.get("col")?,
            offset: object.get("offset")?,
        })
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Span {
    pub start: Position,
    pub end: Position,
}

impl<'js> FromJs<'js> for Span {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        Ok(Self {
            start: object.get("start")?,
            end: object.get("end")?,
        })
    }
}

/// A page-level finding with its stable code (tooling.md 3.1), before the file is attached.
#[derive(Serialize, Deserialize)]
pub struct Diagnostic {
    pub code: String,
    pub message: String,
    pub span: Option<Span>,
    pub path: Option<String>,
}

impl<'js> FromJs<'js> for Diagnostic {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        Ok(Self {
            code: object.get("code")?,
            message: utf8_text(object.get("message")?)?,
            span: object.get("span")?,
            path: object.get("path")?,
        })
    }
}

#[derive(Serialize, Deserialize)]
pub struct Page {
    pub key: String,
    pub anchors: HashSet<String>,
    pub references: Vec<Reference>,
    pub warnings: Vec<Diagnostic>,
}

/// Why a file produced no page: the errors to report and their text form.
pub struct Failure {
    pub message: String,
    pub errors: Vec<Diagnostic>,
}

impl Failure {
    fn input_read(message: String) -> Self {
        Self {
            errors: vec![Diagnostic {
                code: "JIKU_INPUT_READ".to_owned(),
                message: message.clone(),
                span: None,
                path: None,
            }],
            message,
        }
    }
}

/// The result of `inspectLintPageDiagnostics` for one source.
enum Inspected {
    Page(Page),
    Invalid(Failure),
}

impl<'js> FromJs<'js> for Inspected {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        if object.get("ok")? {
            Ok(Self::Page(Page {
                key: object.get("key")?,
                anchors: text_items(&object, "anchors")?,
                references: object.get("references")?,
                warnings: object.get("warnings")?,
            }))
        } else {
            Ok(Self::Invalid(Failure {
                message: utf8_text(object.get("message")?)?,
                errors: object.get("errors")?,
            }))
        }
    }
}

fn message(error: CaughtError<'_>) -> String {
    if let CaughtError::Exception(exception) = &error
        && let Ok(message) = exception.get("message").and_then(utf8_text)
    {
        return message;
    }
    error.to_string()
}

fn inspector<'js>(ctx: &Ctx<'js>) -> rquickjs::Result<Function<'js>> {
    // The shared schema uses the WHATWG URL.canParse API for HTTP references.
    let url = Object::new(ctx.clone())?;
    url.set(
        "canParse",
        Function::new(ctx.clone(), |href: rquickjs::String| {
            utf8_text(href).map(|text| url::Url::parse(&text).is_ok())
        })?,
    )?;
    ctx.globals().set("URL", url)?;

    // SAFETY: build.rs produced these immutable bytes with the same pinned engine.
    let module = unsafe {
        Module::load(
            ctx.clone(),
            include_bytes!(concat!(env!("OUT_DIR"), "/lint-page.qbc")),
        )?
    };
    let (module, ready) = module.eval()?;
    ready.finish::<()>()?;
    module.get("inspectLintPageDiagnostics")
}

fn open_context() -> Result<Context, String> {
    let runtime = Runtime::new().map_err(|error| error.to_string())?;
    // A page creates many short-lived token and AST objects. Reference counting
    // frees those directly; avoid scanning them repeatedly for cycles mid-parse.
    runtime.set_gc_threshold(16 * 1024 * 1024);
    let context = Context::full(&runtime).map_err(|error| error.to_string())?;
    context.with(|ctx| {
        let inspect = inspector(&ctx).catch(&ctx).map_err(message)?;
        ctx.globals()
            .set("inspectLintPageDiagnostics", inspect)
            .catch(&ctx)
            .map_err(message)
    })?;
    Ok(context)
}

/// A file's outcome. An `Err` from a batch is an internal failure that stops the run.
pub type FileResult = Result<Page, Failure>;

fn inspect_batch(files: &[PathBuf], cache: Option<&Cache>) -> Result<Vec<FileResult>, String> {
    let context = std::cell::OnceCell::new();
    let mut results = Vec::with_capacity(files.len());
    for file in files {
        let bytes = match fs::read(file) {
            Ok(bytes) => bytes,
            Err(error) => {
                results.push(Err(Failure::input_read(error.to_string())));
                continue;
            }
        };
        let entry = cache.and_then(|cache| cache.entry(file, &bytes));
        if let Some(page) = entry.as_ref().and_then(|entry| entry.read()) {
            results.push(Ok(page));
            continue;
        }
        let Ok(source) = std::str::from_utf8(&bytes) else {
            results.push(Err(Failure::input_read(
                "UTF-8 として読み取れません。".to_owned(),
            )));
            continue;
        };
        let context = context
            .get_or_init(open_context)
            .as_ref()
            .map_err(Clone::clone)?;
        let inspected = context.with(|ctx| {
            let inspect: Function = ctx
                .globals()
                .get("inspectLintPageDiagnostics")
                .catch(&ctx)
                .map_err(message)?;
            inspect
                .call::<_, Inspected>((source,))
                .catch(&ctx)
                .map_err(message)
        })?;
        results.push(match inspected {
            Inspected::Page(page) => {
                if let Some(entry) = entry {
                    let _ = entry.store(&page);
                }
                Ok(page)
            }
            Inspected::Invalid(failure) => Err(failure),
        });
    }
    Ok(results)
}

pub fn inspect_files(files: &[PathBuf], cache: Option<&Cache>) -> Result<Vec<FileResult>, String> {
    // Each worker owns a schema runtime. Bound their memory use on large hosts
    // and reuse each runtime across files. Collect in input order for diagnostics.
    let workers = thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(8);
    if files.len() == 1 || workers == 1 {
        return inspect_batch(files, cache);
    }
    thread::scope(|scope| {
        let mut handles = Vec::new();
        for chunk in files.chunks(files.len().div_ceil(workers)) {
            handles.push(
                thread::Builder::new()
                    .spawn_scoped(scope, || inspect_batch(chunk, cache))
                    .map_err(|error| error.to_string())?,
            );
        }
        let mut pages = Vec::with_capacity(files.len());
        for handle in handles {
            pages.extend(
                handle
                    .join()
                    .map_err(|_| "検証スレッドが異常終了しました。")??,
            );
        }
        Ok(pages)
    })
}
