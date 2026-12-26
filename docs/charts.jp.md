# 表を参照してグラフを描く

[English](charts.en.md) · [3種類を試せる原稿](../examples/charts.jiku)

| `type` | 向いている比較 | `series` |
| --- | --- | --- |
| `bar` | 同じ項目の数値を横に並べて比較 | 1〜8 列。負数はゼロの下に表示 |
| `line` | 表の行順で推移をたどる | 1〜8 列。日付や数値による並べ替えなし |
| `pie` | 1 列の構成比 | 1 列。各値は 0 以上、合計は正 |

## 書き方

元表の数値を変更すると、同じ表を参照するグラフに反映されます。Playground の「表からグラフを描く」で試せます。

```jiku
[spec DELIVERY] "配送"
version = 1

[[decision_table #rates]] "料金表"
hit_policy = unique
| "エリア" => "通常便" | "速達便" |
| --- => --- | --- |
| "近距離" => "480" | "720" |
| "遠距離" => "890" | "1250" |

[[x-chart #prices]] "料金比較（円）"
type = bar
source = &DELIVERY#rates
series = ["通常便", "速達便"]
```

| 設定 | 指定方法 |
| --- | --- |
| `source` | 同じページの `&ページキー#ブロックID` または短縮形 `&#ブロックID`。表を後ろに書くことも可能。別ファイルへの通信なし |
| `series` | 数値列の名前を表示順に指定。重複、空欄、通貨記号付きの値や条件式は不可 |
| `label` | 省略時は先頭列。別の列を使う場合は `label = "エリア"` のように指定。1 行につき値は 1 つ |
| 表示位置 | グラフは `[[x-chart]]` を書いた位置。元表は元の位置に残る |

## 参照できる表

| 元表 | データの取り方 |
| --- | --- |
| `decision_table` | 条件列と名前付き結果列。ルールは評価せず、表に書いたセルを使用 |
| `columns` と `rows` を持つ拡張 | `columns = ["月", "件数"]`、`rows = [["4月", 12], ["5月", 15]]`。任意の `unit` は図に表示 |
| `x-ah.divisions` | `"列"` と事業部ごとの数値配列。先頭列は「事業部」 |
| `x-ah.engineers` | `"列"` と `"担当別"` の数値配列。先頭列は「担当」 |

4 形式とも Rust で描画します。npm 版・Playground・Chrome 拡張は WASM 経由で同じ処理を使います。事業部別・担当別の表は記載順を保ち、二重計上を防ぐため「合計」を除外します。「単位」があれば表示します。

判定表で結果列の見出しを省略した場合も、名前のある条件列はグラフに使えます。名前のない結果列は選択できません。

## プレビューと検証

```sh
bun src/cli.ts fmt --check examples/charts.jiku
bun src/cli.ts lint examples/charts.jiku
bun src/visual/preview.ts examples/charts.jiku charts.html
cargo run --manifest-path native/Cargo.toml -- svg examples/charts.jiku -o .work/charts
```

- GitHub のファイルと Blame では「Jiku」、PR では「Jiku で表示」を選択します。「Jiku 差分」では元表だけが変わった図に「参照先の変更」が付きます。
- `fmt` は `type = bar` を `type = "bar"` に、`source = &#rates` を `source = "spec://DELIVERY#rates"` に整形します。どちらの原稿からも同じ図が生成されます。
- 参照先や値に問題がある場合、プレビューに理由と設定を残します。未対応の設定や子セクションも同様です。未決値 `?` を含む原稿は描画を保留します。
- `lint` は拡張の存在を警告し、警告だけなら終了コードは 0 です。描画の確認には上記のネイティブ版 `svg` を使います。描画に失敗するとファイルを書き出す前に終了コード 1 を返します。
- 表は 1〜100 行。1 ページのグラフは 64 件、合計 8 MiB まで。ラベル・系列名・単位は各 512 バイトまで。数値は 0 または絶対値が `1e-12` 以上 `9007199254740991` 以下です。
- `x-chart` は [拡張ブロック](../spec/governance.jp.md) の表示機能です。`JIKU_EXTENSION_BLOCK` は従来どおり 1 件ずつ出ます。標準の参照検証と影響分析の対象外で、マージはブロック単位です。lint は文字列の不可視文字を検査し、グラフ固有の設定は描画時に確認します。

## Rust 版と npm 版の互換性を確認する

`bun run build:wasm` に続いて `bun run test:parity` を実行します。配布用の npm 版をビルドし、診断・整形結果・グラフの SVG を Rust CLI と比較します。CI でも同じ検査を実行します。

ヘッダーを省略した Markdown では、ファイル名の英字の大小を保って Rust がページキーを補完します。以前の大文字のキーを維持するには、先頭の YAML に `jiku_spec_key` を明記してください。
