# Native Pure Rust Workspace & WASM (`native/`)

[English](README.en.md) · [日本語](README.jp.md)

Jiku v2.0 uses this **100% Pure Rust** workspace as the **single source of truth (SSOT)** for both the native CLI and the TypeScript/Node.js/Bun/Browser runtime via `wasm/jiku_wasm.wasm` (zero QuickJS, zero `wasm-bindgen`). TypeScript modules in `src/core/*`, `src/specs/logic.ts`, and `src/specs/json-schema-check.ts` are thin typed wrappers over the Rust WASM binary.

```mermaid
flowchart LR
  CORE["jiku-core<br/>Zero-dep L1 parser, format, comments, AST diff, MD"]
  ENGINE["jiku-engine<br/>Symbolic tables, ROBDD, cross-block, CEGIS, SHA-256 certs, SVG"]
  WASM["jiku-wasm<br/>wasm32 cdylib (jiku_invoke + direct C-ABI)"]
  TS["TypeScript Wrappers<br/>Node 22+ / Bun / Browser (@jiku-lang/jiku/wasm)"]
  CLI["jiku Native CLI<br/>lint, verify, fmt, diff, tbd, svg, mcp, lsp"]
  ENGINE --> CORE
  WASM --> ENGINE
  WASM --> CORE
  TS --> WASM
  CLI --> ENGINE
  CLI --> CORE
```

## Crates

| Crate | Path | Dependencies | Purpose |
| --- | --- | --- | --- |
| `jiku-core` | `native/jiku-core` | **Zero** | Layer 1 lexer, parser, canonical formatter, comment attachment/transfer, semantic AST diff, and Markdown ` ```jiku ` extraction/remapping |
| `jiku-engine` | `native/jiku-engine` | `jiku-core`, `serde`, `serde_json` | Layer 2/3 lowering, JSON Schema subtyping, symbolic decision-table partitioning, ROBDD/BFS temporal model checker (`forbid`/`precedence`/`eventually`/`irreversible`), cross-block verification, stateful MBT & CEGIS repair synthesis, FIPS 180-4 SHA-256 certificates, 17 lint rules, and pure Rust SVG renderer |
| `jiku-wasm` | `native/jiku-wasm` | `jiku-core`, `jiku-engine`, `serde`, `serde_json` | Zero-dependency `wasm32-unknown-unknown` `cdylib` built into `wasm/jiku_wasm.wasm` exposing `jiku_invoke` RPC plus direct C-ABI exports (`jiku_validate`, `jiku_validate_markdown`, `jiku_format`, `jiku_diff`, `jiku_render_svg`) |
| `jiku` | `native/` | `jiku-core`, `jiku-engine`, `serde_json` | Standalone native binary supporting `lint`, `verify`, `fmt`, `diff`, `tbd`, `svg`, `mcp`, and `lsp` |

## Build & Test

```sh
# Test all 4 crates in the workspace
cargo test --workspace --manifest-path native/Cargo.toml

# Rebuild the single-source-of-truth WASM binary (wasm/jiku_wasm.wasm)
rustup target add wasm32-unknown-unknown
bun run build:wasm

# Run the native CLI directly (lint, formal certificates, SVG)
cargo run --manifest-path native/Cargo.toml -- lint examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- verify --certificate .work/cert.json examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- svg examples/verify-quickstart.jiku -o .work/svg
```
