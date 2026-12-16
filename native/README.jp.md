# 純 Rust ワークスペース & WASM（`native/`）

[English](README.en.md) · [日本語](README.jp.md)

Jiku v2.0 のネイティブ実装は **QuickJS や JS ランタイムを一切使わない 100% 純 Rust** ワークスペースです。Layer 1 構文解析、Layer 2/3 検証、区間判定表、BFS 状態機械モデル検査、行動差分、SVG 生成、WASM C-ABI バインディングを完結して提供します。

```mermaid
flowchart LR
  CORE["jiku-core<br/>依存ゼロ L1 パーサー・整形・AST差分・MD抽出"]
  ENGINE["jiku-engine<br/>L2/L3検証・区間判定・BFS・行動差分・SVG"]
  WASM["jiku-wasm<br/>JSON + 線形メモリ C-ABI (cdylib)"]
  CLI["jiku CLI<br/>lint, fmt, diff, tbd, svg"]
  ENGINE --> CORE
  WASM --> ENGINE
  CLI --> ENGINE
  CLI --> CORE
```

## クレート構成

| クレート | パス | 依存 | 役割 |
| --- | --- | --- | --- |
| `jiku-core` | `native/jiku-core` | **ゼロ** | Layer 1 字句・構文解析・正規形・AST 意味差分・Markdown ` ```jiku ` 抽出＆行逆写像 |
| `jiku-engine` | `native/jiku-engine` | `jiku-core`, `serde`, `serde_json` | 標準 6 ブロック + `x-` 変換、区間判定表、BFS モデル検査（`set_flags`/`sync`/`invariants`）、12 lint ルール、行動差分、純 Rust SVG 生成 |
| `jiku-wasm` | `native/jiku-wasm` | `jiku-engine`, `serde_json` | JSON API および `extern "C"` 線形メモリ ABI（`jiku_validate`, `jiku_validate_markdown`, `jiku_format`, `jiku_diff`, `jiku_render_svg`）を公開する WASM 対応 `cdylib` |
| `jiku` | `native/` | `jiku-core`, `jiku-engine`, `serde_json` | `lint` / `fmt` / `diff` / `tbd` / `svg` を提供する単体ネイティブバイナリ |

## ビルドとテスト

```sh
# ワークスペース全 4 クレートをテスト
cargo test --workspace --manifest-path native/Cargo.toml

# ネイティブ CLI の実行
cargo run --manifest-path native/Cargo.toml -- lint examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- svg examples/verify-quickstart.jiku -o .work/svg
```
