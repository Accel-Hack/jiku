# Offline linting for Jiku

[English](README.en.md) · [日本語](README.jp.md)

`jiku-lint` collects files, processes them in parallel, and caches diagnostics. The build embeds the TypeScript rules as QuickJS bytecode, so the compiled binary can check pages on a machine without a JavaScript runtime.

Build from the repository root using Bun, Rust, and a C compiler. The last two commands check the example catalog and run the compatibility suite.

```sh
bun install --frozen-lockfile
cargo build --locked --release --manifest-path native/Cargo.toml
native/target/release/jiku-lint examples/spec-catalog
bun native/test/compatibility.ts native/target/release/jiku-lint
```

On Windows, append `.exe` to the binary name.
