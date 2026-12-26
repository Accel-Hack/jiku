# Jiku for GitHub の Chrome ウェブストア申請手順

[English](README.en.md) · [日本語](README.jp.md) · [デベロッパー ダッシュボード](https://chrome.google.com/webstore/devconsole)

| 作業 | ダッシュボードでの操作 |
| --- | --- |
| 初回申請 | 公開元のアカウントで **New item** → 拡張機能の ZIP をアップロード |
| 実装・同梱ファイルの更新 | 既存の **Jiku for GitHub** → **Package** → **Upload new package**。同じアイテム ID を使う |
| 説明文・画像だけの変更 | 既存アイテムの **Store listing** を編集。パッケージの更新は不要 |
| 審査中 | アイテムのステータスと登録メールを確認。審査への提出と公開完了は別の段階 |

## 1. 申請前の準備

- [ ] 初回は[開発者登録](https://developer.chrome.com/docs/webstore/register)と登録料の支払いを済ませ、Google アカウントの 2 段階認証を有効にする。
- [ ] 公開元、操作権限、連絡先メールを確認する。本人・組織確認や事業者区分の申告を求められた場合は、ダッシュボードの案内に従う。
- [ ] 本人確認書類、決済情報、認証情報、非公開リポジトリの内容は Git に入れない。必要な証明書類は Google の指定画面に直接提出する。

## 2. 配布 ZIP を作る

リポジトリのルートで、[package.json](../../../package.json) 指定の Bun と Node.js 22 以上、Chrome を使う。Chromium の場合は `CHROME_PATH` に実行ファイルのパスを設定する。

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test:chrome
unzip -t .work/release/jiku-chrome.zip
unzip -p .work/release/jiku-chrome.zip manifest.json
```

`bun run test:chrome` は `bun run pack:chrome` で ZIP を作り、拡張機能のメッセージ通信を模擬して検証する。ビルドだけなら `bun run pack:chrome` を使う。

| 確認点 | 合格条件 |
| --- | --- |
| アップロード対象 | `.work/release/jiku-chrome.zip` の直下に `manifest.json` があり、Manifest V3、名前、バージョンが正しい。掲載用の画像・説明文は ZIP に含めない |
| バージョン | [ビルドスクリプト](../../../scripts/build-chrome.ts) が本体のバージョンに第 4 成分を付ける。拡張単独の更新ではこの番号を上げ、ダッシュボードの前回値を超えることを確認する |
| 実機確認 | `chrome://extensions` でデベロッパー モードを有効化し、展開したフォルダを読み込む。更新時は拡張機能と GitHub のタブを再読み込みし、下記の操作を試す |

## 3. 掲載情報と素材

**Store listing** には各ファイルを個別に指定する。ここでの分類と言語は入力例。掲載欄の必須表示と[公式の画像要件](https://developer.chrome.com/docs/webstore/images)を提出時に確認する。

| 入力欄 | 用意するもの |
| --- | --- |
| 名前・概要 | [manifest.json](../manifest.json) の `name` と `description`。変更時は再ビルド |
| Category / Language / Description | Tools / English / [英語の説明文](description-en.txt)。[日本語文案](description-ja.txt)は日本語欄を利用できる場合に使用 |
| Store icon | [icon.png](../icon.png) · 128 × 128 px |
| Screenshots | 1〜5 枚。1280 × 800 または 640 × 400 px。JPEG または透過なし 24 ビット PNG。[掲載用 5 枚](screenshots/)は 1280 × 800 の英語サンプル |
| Small promo tile | [小型プロモーション画像](promo-440x280.png) · 440 × 280 px。専用欄に指定 |
| ホームページ・サポート | [Jiku 公式サイト](https://jiku-lang.com/) · [GitHub Issues](https://github.com/Accel-Hack/jiku/issues) |

画像のサイズエラーが出たら、`screenshots/` の PNG を原寸でダウンロードし直す。アイコン、小型画像、GitHub の縮小プレビューを Screenshots に入れると寸法が合わない。

## 4. プライバシーと審査用の説明

**Privacy practices** の回答は、提出する版のコードと照合する。英語の記入例は [Submission notes](submission-notes.en.md) にまとめている。

| 項目 | 確認内容 |
| --- | --- |
| 単一目的 | github.com で .jiku 仕様をプレビューし、PR の変更点を確認する |
| サイトへのアクセス | `https://github.com/*` でコンテンツスクリプトを起動。GitHub 内のページ遷移を検出し、ファイル・Blame・PR の対象画面に表示を追加する |
| リモートコード | 現行版の JS と WebAssembly は ZIP に同梱。GitHub から取得した本文はデータとして扱う |
| データ利用と申告 | ファイル内容、パス、比較対象のコミット、GitHub へのリクエストを確認する。データ区分、利用目的、制限付き使用の宣誓は実装に沿って回答する |
| プライバシーポリシー | [掲載文案](privacy.md)を公開元が確認し、マージ後に [公開 URL](https://github.com/Accel-Hack/jiku/blob/main/editors/chrome/store/privacy.md) をログアウト状態で開けることを確認して登録する |

## 5. 動作確認から公開まで

1. [公開サンプル](https://github.com/Accel-Hack/jiku/blob/main/examples/verify-quickstart.en.jiku)で **Jiku** を選び、表と状態遷移図を確認する。**Code** と **Blame** に戻れることを確認する。
2. [公開 PR #222 の変更ファイル](https://github.com/Accel-Hack/jiku/pull/222/changes)で [shipping.jiku](shipping.jiku) を展開する。**Jiku preview** で送料表、**Jiku diff** で追加ブロック、Esc で元の差分を確認する。審査用には対象 PR の URL を添える。
3. **Distribution** で料金区分、公開範囲、対象地域を確認する。未入力項目を解消し、承認後の自動公開か手動公開かを選んで **Submit for review** を確定する。
4. アイテム ID、提出バージョン、コミット、提出日、公開設定、審査結果をリリース記録に残す。手動公開は承認後に **Publish** を実行する。
5. 差し戻し時は指摘された項目を修正して同じアイテムから再提出する。公開後はストアからインストールし、再度ファイルと PR を確認する。

[初回公開](https://developer.chrome.com/docs/webstore/publish) · [掲載情報](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) · [プライバシー申告](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [更新](https://developer.chrome.com/docs/webstore/update)
