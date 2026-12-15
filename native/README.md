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

Add `--format json` to print the report of [tooling section 3.3](../spec/tooling.en.md#33-json-report) on one line of standard output, with a stable code for each diagnostic. The exit status is the same as in text form.

Add `--partial` when the input is only part of a project, such as a single page pulled from it. References to pages outside the input are not reported; missing anchors on pages in the input still are ([references section 7](../spec/references.en.md#7-projects-and-resolution-rules) rule 4).

## Pure Rust Layer 1 core library (`jiku-core`)

`native/jiku-core` is a zero-dependency pure Rust implementation of Jiku Layer 1 (lexer, parser, comment preservation, canonical formatter, and semantic AST diff). It passes the full language-agnostic Layer 1 conformance suite (`spec/conformance/core/{valid,invalid,diff}.json`).

```sh
cargo test --locked --manifest-path native/Cargo.toml -p jiku-core
```
