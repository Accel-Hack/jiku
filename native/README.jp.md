# 純 Rust ワークスペース & WASM（`native/`）

[English](README.en.md) · [日本語](README.jp.md)

Jiku v2.0 はこの **100% 純 Rust** ワークスペースを**唯一の正本（Single Source of Truth）**とし、ネイティブ CLI と `wasm/jiku_wasm.wasm`（QuickJS 不使用・`wasm-bindgen` 不使用）の双方を生成します。TypeScript 側の `src/core/*`・`src/specs/logic.ts`・`src/specs/json-schema-check.ts` は Rust WASM を呼び出す薄い型付きラッパーです。

```mermaid
flowchart LR
  CORE["jiku-core<br/>依存ゼロ L1 パーサー・整形・コメント・AST差分・MD"]
  ENGINE["jiku-engine<br/>記号判定表・ROBDD・クロスブロック・CEGIS・SHA-256証明書・SVG"]
  WASM["jiku-wasm<br/>wasm32 cdylib (jiku_invoke + 直接 C-ABI)"]
  TS["TypeScript 薄ラッパー<br/>Node 22+ / Bun / Browser (@jiku-lang/jiku/wasm)"]
  CLI["jiku ネイティブ CLI<br/>lint, verify, fmt, diff, tbd, svg, mcp, lsp"]
  ENGINE --> CORE
  WASM --> ENGINE
  WASM --> CORE
  TS --> WASM
  CLI --> ENGINE
  CLI --> CORE
```

## クレート構成

| クレート | パス | 依存 | 役割 |
| --- | --- | --- | --- |
| `jiku-core` | `native/jiku-core` | **ゼロ** | Layer 1 字句・構文解析・正規形・コメント付与/移送・AST 意味差分・Markdown ` ```jiku ` 抽出＆行逆写像 |
| `jiku-engine` | `native/jiku-engine` | `jiku-core`, `serde`, `serde_json` | 標準 6 ブロック + `x-` 変換、JSON Schema 部分型検証、記号判定表分割、ROBDD/BFS 時相モデル検査（`forbid`/`precedence`/`eventually`/`irreversible`）、クロスブロック検証、状態 MBT & CEGIS 修復、FIPS 180-4 SHA-256 検証証明書、17 lint ルール、純 Rust SVG 生成 |
| `jiku-wasm` | `native/jiku-wasm` | `jiku-core`, `jiku-engine`, `serde`, `serde_json` | `wasm/jiku_wasm.wasm` へビルドされる依存ゼロの `wasm32-unknown-unknown` `cdylib`（`jiku_invoke` RPC および `jiku_validate` 等の直接 C-ABI を公開） |
| `jiku` | `native/` | `jiku-core`, `jiku-engine`, `serde_json` | `lint` / `verify` / `fmt` / `diff` / `tbd` / `svg` / `mcp` / `lsp` を提供する単体ネイティブバイナリ |

## ビルドとテスト

```sh
# ワークスペース全 4 クレートをテスト
cargo test --workspace --manifest-path native/Cargo.toml

# 唯一の正本 WASM バイナリ（wasm/jiku_wasm.wasm）を再ビルド
rustup target add wasm32-unknown-unknown
bun run build:wasm

# ネイティブ CLI の実行（lint / 形式検証証明書 / SVG）
cargo run --manifest-path native/Cargo.toml -- lint examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- verify --certificate .work/cert.json examples/verify-quickstart.jiku examples/order-spec.md
cargo run --manifest-path native/Cargo.toml -- svg examples/verify-quickstart.jiku -o .work/svg
```
