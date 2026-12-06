use rquickjs::{CatchResultExt, Context, Module, Runtime, WriteOptions};
use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    let entry = "../src/tools/lint-page.ts";
    for path in [
        entry,
        "../src/core",
        "../src/specs",
        "../src/text.ts",
        "../package.json",
        "../bun.lock",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let bundle = out.join("lint-page.mjs");
    let status = Command::new("bun")
        .args([
            "build",
            entry,
            "--target=node",
            "--production",
            "--format=esm",
            "--outfile",
        ])
        .arg(&bundle)
        .arg(format!(
            "--metafile={}",
            out.join("lint-inputs.json").display()
        ))
        .status()
        .expect("install the Bun version in package.json to build adetx-lint");
    assert!(
        status.success(),
        "run bun install --frozen-lockfile at the repository root"
    );

    // Compile once on the build host. All release targets are little-endian.
    let runtime = Runtime::new().unwrap();
    Context::full(&runtime).unwrap().with(|ctx| {
        let module = Module::declare(ctx.clone(), "lint-page", fs::read(bundle).unwrap())
            .catch(&ctx)
            .expect("compile bundled Jiku schema");
        let bytes = module
            .write(WriteOptions {
                strip_source: true,
                strip_debug: true,
                ..Default::default()
            })
            .unwrap();
        let mut fingerprint = blake3::Hasher::new();
        fingerprint.update(&bytes);
        for path in ["Cargo.lock", "src/schema.rs", "src/cache.rs"] {
            println!("cargo:rerun-if-changed={path}");
            fingerprint.update(&fs::read(path).unwrap());
        }
        fs::write(out.join("cache-key"), fingerprint.finalize().as_bytes()).unwrap();
        fs::write(out.join("lint-page.qbc"), bytes).unwrap();
    });
}
