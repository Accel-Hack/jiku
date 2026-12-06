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
