# Jiku オフライン lint

[English](README.en.md) · [日本語](README.jp.md)

`jiku-lint` はファイルの収集、並列処理、診断結果のキャッシュを担当します。ページの診断は TypeScript のルールをビルド時に QuickJS バイトコードとして埋め込みます。

リポジトリのルートで Bun、Rust と C コンパイラーを使ってビルドします。

```sh
bun install --frozen-lockfile
cargo build --locked --release --manifest-path native/Cargo.toml
native/target/release/jiku-lint examples/spec-catalog
bun native/test/compatibility.ts native/target/release/jiku-lint
```

Windows ではバイナリ名に `.exe` を付けます。ビルドしたバイナリは JavaScript ランタイムのインストールなしで動作します。

`--format json` を付けると、[ツール連携仕様 第 3.3 節](../spec/tooling.jp.md#33-json-レポート) の JSON レポートを標準出力へ 1 行で書きます。各診断に安定したコードが付きます。終了ステータスはテキスト形式と同じです。

入力がプロジェクトの一部だけ（1 ページだけを取り出した場合など）のときは `--partial` を付けます。入力にないページへの参照は報告せず、入力にあるページの未定義アンカーは引き続き報告します（[参照と名前解決 第 7 節](../spec/references.jp.md#7-プロジェクトと解決規則) 規則 4）。

## 純 Rust Layer 1 コアライブラリ（`jiku-core`）

`native/jiku-core` は外部クレート依存ゼロで Jiku Layer 1（字句解析・構文解析・コメント保持・正規形フォーマット・AST 意味差分）を実装した純 Rust ライブラリです。言語非依存の Layer 1 適合テスト（`spec/conformance/core/{valid,invalid,diff}.json`）すべてに合格します。

```sh
cargo test --locked --manifest-path native/Cargo.toml -p jiku-core
```
