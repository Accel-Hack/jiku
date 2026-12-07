[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="140">
  </picture>
</p>

<p align="center">
  Jiku は仕様書を書くためのテキスト形式です。<br>
  業務ルールを Git でレビューし、同じ <code>.jiku</code> から判定表や状態遷移図を含む HTML を生成できます。
</p>

<p align="center">
  <a href="spec/grammar.jp.md">文法</a> ·
  <a href="spec/blocks.jp.md">ブロック一覧</a> ·
  <a href="examples/spec-catalog/README.jp.md">作例集</a>
</p>

<p align="center">
  <a href="examples/invite.jiku"><img src="assets/invitation-table.png" width="490" alt="招待リンクの判定表。期限内で宛先が一致すれば参加し、異なる場合はアカウントを切り替える。期限切れなら再発行を依頼する。"></a>
</p>

<details>
<summary>この判定表の Jiku 原稿を見る</summary>

```jiku
[spec INVITE-JA] "招待リンク"
lang = "ja"

[[decision_table #join]] "招待リンクを開いたら"
| "リンク" | "宛先と一致？" => "次の操作" |
| --- | --- => --- |
| "期限内" | "はい" => "参加する" |
| "期限内" | "いいえ" => "アカウントを切り替える" |
| "期限切れ" | "*" => "再発行を依頼する" |
```

`=>` の左が条件、右が結果です。最後の行の `"*"` はどのアドレスにも一致します。

</details>

## 判定表を試す

Bun で作例を HTML にします。`invite.html` をブラウザーで開き、リンクの期限とアドレスを選ぶと、該当する行を確認できます。

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run render:spec examples/invite.jiku invite.html
```

既存のプロジェクトには `bun add github:Accel-Hack/jiku` で追加できます。`@jiku-lang/jiku/spec-blocks` の `parseSpecJiku` で原稿を読み込めます。

[VS Code・Neovim](editors/README.jp.md) · [ネイティブ lint](native/README.jp.md) · [他の形式との比較](spec/grammar.jp.md#11-既存フォーマットとの比較yaml--json--toml--markdown) · [実装の構成](ARCHITECTURE.jp.md)
