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

#[derive(Serialize, Deserialize)]
pub struct Page {
    pub key: String,
    pub anchors: HashSet<String>,
    pub references: Vec<Reference>,
    pub warnings: Vec<String>,
}

impl<'js> FromJs<'js> for Page {
    fn from_js(ctx: &Ctx<'js>, value: Value<'js>) -> rquickjs::Result<Self> {
        let object = Object::from_js(ctx, value)?;
        Ok(Self {
            key: object.get("key")?,
            anchors: text_items(&object, "anchors")?,
            references: object.get("references")?,
            warnings: text_items(&object, "warnings")?,
        })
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
    module.get("inspectLintPage")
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
            .set("inspectLintPage", inspect)
            .catch(&ctx)
            .map_err(message)
    })?;
    Ok(context)
}

fn inspect_batch(files: &[PathBuf], cache: Option<&Cache>) -> Vec<Result<Page, String>> {
    let context = std::cell::OnceCell::new();
    files
        .iter()
        .map(|file| {
            let bytes = fs::read(file).map_err(|error| error.to_string())?;
            let entry = cache.and_then(|cache| cache.entry(file, &bytes));
            if let Some(page) = entry.as_ref().and_then(|entry| entry.read()) {
                return Ok(page);
            }
            let source = std::str::from_utf8(&bytes).map_err(|_| "UTF-8 として読み取れません。")?;
            let context = context
                .get_or_init(open_context)
                .as_ref()
                .map_err(Clone::clone)?;
            let page = context.with(|ctx| {
                let inspect: Function = ctx
                    .globals()
                    .get("inspectLintPage")
                    .catch(&ctx)
                    .map_err(message)?;
                inspect.call((source,)).catch(&ctx).map_err(message)
            })?;
            if let Some(entry) = entry {
                let _ = entry.store(&page);
            }
            Ok(page)
        })
        .collect()
}

pub fn inspect_files(
    files: &[PathBuf],
    cache: Option<&Cache>,
) -> Result<Vec<Result<Page, String>>, String> {
    // Each worker owns a schema runtime. Bound their memory use on large hosts
    // and reuse each runtime across files. Collect in input order for diagnostics.
    let workers = thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(8);
    if files.len() == 1 || workers == 1 {
        return Ok(inspect_batch(files, cache));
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
                    .map_err(|_| "検証スレッドが異常終了しました。")?,
            );
        }
        Ok(pages)
    })
}
