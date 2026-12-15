# Native Pure Rust Workspace & WASM (`native/`)

[English](README.en.md) · [日本語](README.jp.md)

Jiku v2.0 ships a **100% Pure Rust** workspace with **zero QuickJS / JavaScript runtime dependencies**—covering Layer 1 parsing, Layer 2/3 validation, interval decision-table verification, BFS state-machine model checking, behavioral diff, SVG rendering, and WASM C-ABI bindings.

```mermaid
flowchart LR
  CORE["jiku-core<br/>Zero-dep L1 parser, format, AST diff, MD extract"]
  ENGINE["jiku-engine<br/>L2/L3 validator, intervals, BFS, diff, SVG"]
  WASM["jiku-wasm<br/>JSON + linear-memory C-ABI (cdylib)"]
  CLI["jiku CLI<br/>lint, fmt, diff, tbd, svg"]
  ENGINE --> CORE
  WASM --> ENGINE
  CLI --> ENGINE
  CLI --> CORE
```

## Crates

| Crate | Path | Dependencies | Purpose |
| --- | --- | --- | --- |
| `jiku-core` | `native/jiku-core` | **Zero** | Layer 1 lexer, parser, canonical formatter, semantic AST diff, and Markdown ` ```jiku ` extractor with span remapping |
| `jiku-engine` | `native/jiku-engine` | `jiku-core`, `serde`, `serde_json` | Layer 2/3 lowering for all 6 standard blocks + `x-`, interval decision tables, BFS state-machine checker (`set_flags`/`sync`/`invariants`), 12 lint rules, behavioral diff, pure Rust SVG renderer |
| `jiku-wasm` | `native/jiku-wasm` | `jiku-engine`, `serde_json` | WASM-ready `cdylib` exposing JSON & linear-memory `extern "C"` exports (`jiku_validate`, `jiku_validate_markdown`, `jiku_format`, `jiku_diff`, `jiku_render_svg`) |
| `jiku` | `native/` | `jiku-core`, `jiku-engine`, `serde_json` | Standalone native binary supporting `lint`, `fmt`, `diff`, `tbd`, and `svg` |

## Build & Test

```sh
# Test all 4 crates in the workspace
cargo test --workspace --manifest-path native/Cargo.toml

# Run the native CLI directly
cargo run --manifest-path native/Cargo.toml -- lint examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- svg examples/verify-quickstart.jiku -o .work/svg
```
