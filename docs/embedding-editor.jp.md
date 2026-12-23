# ビジュアルエディタ組み込みガイド（Web Components / Headless）

Jiku のビジュアル編集 UI は **フレームワーク非依存** で設計されています。React 19・Vue 3・Svelte・素の HTML・既存業務ツール（ADeT X 等）に数行で組み込み、0-Token 検証と CEGIS ワンクリック修復付きのエディタを提供できます。

```mermaid
flowchart LR
  HOST["外部サービス / Host App<br/>React 19 · Vue 3 · Svelte · HTML"]
  WC["@jiku-lang/jiku/editor-elements<br/>jiku-block-editor / jiku-spec-editor"]
  CORE["@jiku-lang/jiku/editor<br/>Headless Session · Undo/Redo · CEGIS"]
  WASM["@jiku-lang/jiku/wasm<br/>Pure Rust + WASM 検証エンジン"]
  HOST -->|".block / .source / --jiku-ed-*"| WC
  WC -->|"jiku-change / jiku-save"| HOST
  WC --> CORE
  CORE --> WASM
```

---

## 1. 組み込みパターンの選択

用途に合わせて 3 つのレイヤーから選べます。すべて **React 依存ゼロ・SSR セーフ** です。

| 用途 | 使うエントリポイント | 特徴 |
| --- | --- | --- |
| ローカルのリポジトリを 1 コマンドで視覚編集したい | `jiku studio [dir]`（Rust 単体バイナリ / npm CLI） | `127.0.0.1` 限定起動・CSRF 保護・ファイルツリー・Git `HEAD` 行動差分・アトミック保存を内蔵 |
| ページ内の 1 ブロックだけ編集したい（ADeT X・Wiki・管理画面） | `@jiku-lang/jiku/editor-elements` (`<jiku-block-editor>`) | `SpecBlock` JSON または `.jiku` を渡し、確定時に `jiku-save` で正規 `SpecBlock` とテキストを受け取る |
| `.jiku` / `.md` ファイル全体を編集したい（Studio・Playground） | `@jiku-lang/jiku/editor-elements` (`<jiku-spec-editor>`) | ブロック切替・分割表示・Markdown 本文保持・`baselineSource` との行動差分を内蔵 |
| 自社デザインシステムで UI をフルスクラッチしたい | `@jiku-lang/jiku/editor` | UI なしの不変リデューサー・セッション・Undo/Redo・CEGIS 修復・証明書計算のみ利用 |

---

## 2. クイックスタート（Vanilla HTML / JS）

ブラウザ環境では最初に `initJikuWasm()` で Rust/WASM エンジンを 1 回初期化し、`registerJikuEditorElements()` で Custom Elements を登録します。

```ts
import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { registerJikuEditorElements } from "@jiku-lang/jiku/editor-elements";

await initJikuWasm("/assets/jiku_wasm.wasm");
registerJikuEditorElements();

const el = document.createElement("jiku-block-editor");
el.setAttribute("locale", "ja");
el.block = existingSpecBlock;
el.addEventListener("jiku-save", (ev) => {
  const { block, source, certificate } = (ev as CustomEvent).detail;
  console.log("Verified:", certificate.verdict, block, source);
});
document.getElementById("mount")!.append(el);
```

---

## 3. フレームワーク別レシピ

### React 19

`useEffect` 内で `registerJikuEditorElements()` を呼び出し、`ref` 経由で `.block` プロパティと `jiku-save` イベントを接続します。

```tsx
import { useEffect, useRef } from "react";
import type { SpecBlock } from "@jiku-lang/jiku/document";
import {
  registerJikuEditorElements,
  type JikuBlockEditorElement,
  type JikuBlockSaveDetail,
} from "@jiku-lang/jiku/editor-elements";

export function JikuBlockModal({
  block,
  siblingBlocks,
  onSave,
}: {
  block: SpecBlock;
  siblingBlocks?: readonly SpecBlock[];
  onSave: (detail: JikuBlockSaveDetail) => void;
}) {
  const ref = useRef<JikuBlockEditorElement | null>(null);

  useEffect(() => {
    registerJikuEditorElements();
    const el = ref.current;
    if (!el) return;
    el.siblingBlocks = siblingBlocks;
    el.block = block;
    const handleSave = (ev: Event) => onSave((ev as CustomEvent<JikuBlockSaveDetail>).detail);
    el.addEventListener("jiku-save", handleSave);
    return () => el.removeEventListener("jiku-save", handleSave);
  }, [block, siblingBlocks, onSave]);

  return <jiku-block-editor ref={ref} locale="ja" spec-key="ORDER" />;
}
```

### Vue 3

Vite 設定で `jiku-*` タグを Custom Element として宣言すれば、テンプレートからそのまま利用できます。

```ts
// vite.config.ts
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("jiku-") } } });
```

```html
<jiku-spec-editor
  locale="ja"
  file-path="specs/order.md"
  :source.prop="markdownSource"
  :baselineSource.prop="headSource"
  @jiku-save="(e) => saveFile(e.detail.source)"
/>
```

### Headless API（独自 UI 実装）

独自コンポーネントライブラリ（MUI / Radix / shadcn 等）で UI を構築する場合は `@jiku-lang/jiku/editor` のみを使用します。

```ts
import { createBlockEditorSession } from "@jiku-lang/jiku/editor";

const session = createBlockEditorSession(block, { specKey: "SHOP", locale: "ja" });
session.subscribe((state) => renderCustomUi(state));
session.dispatch({ type: "dt_set_outcome", rowIndex: 2, colIndex: 0, value: "$7" });
session.applyRepair(session.getState().repairs[0]!.id);
```

---

## 4. 属性・プロパティ・イベント一覧

### 属性と JS プロパティ

| 対象 | 名前 | 種別 | 説明 |
| --- | --- | --- | --- |
| 共通 | `locale` | 属性 (`"ja"` \| `"en"`) | UI ラベル・診断メッセージの言語 |
| 共通 | `theme` | 属性 (`"light"` \| `"dark"`) | 内蔵ライト／ダークパレット切替 |
| 共通 | `mode` | 属性 (`"visual"` \| `"split"` \| `"code"`) | 初期表示モード（`<jiku-block-editor>` は `visual` / `code`） |
| 共通 | `read-only` | 真偽属性 | 閲覧専用モード（すべての編集・修復ボタンを無効化） |
| 共通 | `hide-actions` | 真偽属性 | 保存・キャンセルボタンを非表示（自動保存ホスト向け） |
| `<jiku-block-editor>` | `spec-key` / `block-id` | 属性 | ブロック単体検証時の `spec_key` と対象ブロック ID |
| `<jiku-block-editor>` | `.block` / `.siblingBlocks` / `.relatedDocs` | JS プロパティ | 編集対象 `SpecBlock` とクロスブロック検証用の周辺仕様 |
| `<jiku-spec-editor>` | `file-path` | 属性 | `.jiku` / `.md` 判定およびヘッダー表示用のファイルパス |
| `<jiku-spec-editor>` | `.source` / `.baselineSource` | JS プロパティ | 編集対象の全文と、行動差分比較用のベースライン全文 |

### Custom Events（すべて `bubbles: true, composed: true`）

| イベント名 | 発火タイミング | `event.detail` の主な中身 |
| --- | --- | --- |
| `jiku-change` | 編集・Undo/Redo・CEGIS 修復・整形のたび | `source`, `valid`, `warnings`, `certificate`, `repairs`, `behaviorDiff`, `dirty`（ブロック版は `block`, `blockId`, `blockSource` も含む） |
| `jiku-save` | 保存ボタン押下時（有効な仕様のみ） | `source`, `certificate`（ブロック版は `block`, `blockId`, `blockSource`、文書版は `document`） |
| `jiku-cancel` | キャンセルボタン押下時（`<jiku-block-editor>`） | `{ blockId }`（内部セッションは保存済状態へ自動リセット） |

---

## 5. CSS テーマカスタマイズ（`--jiku-ed-*`）

Shadow DOM によりホストアプリの CSS とは干渉せず、以下の CSS カスタムプロパティだけで自社デザインシステムに統合できます。

```css
jiku-block-editor,
jiku-spec-editor {
  --jiku-ed-bg: var(--surface);
  --jiku-ed-border: var(--border);
  --jiku-ed-text: var(--foreground);
  --jiku-ed-accent: var(--primary);
  --jiku-ed-radius: 8px;
}
```

### トークン一覧

| CSS 変数 | 用途 |
| --- | --- |
| `--jiku-ed-bg` / `--jiku-ed-surface` / `--jiku-ed-surface-muted` | 背景・ツールバー・補助カード背景 |
| `--jiku-ed-border` / `--jiku-ed-border-strong` | 枠線・強調枠線 |
| `--jiku-ed-text` / `--jiku-ed-text-muted` | 本文色・補助テキスト色 |
| `--jiku-ed-accent` / `--jiku-ed-accent-bg` / `--jiku-ed-accent-text` | 主ボタン・アクティブタブ・CEGIS ボタン |
| `--jiku-ed-ok` / `--jiku-ed-ok-bg` | 検証通過バッジ・許可（`allow`）表示 |
| `--jiku-ed-warn` / `--jiku-ed-warn-bg` | 警告・未網羅・条件付き（`conditional`）表示 |
| `--jiku-ed-error` / `--jiku-ed-error-bg` | 構文エラー・矛盾行・拒否（`deny`）表示 |
| `--jiku-ed-radius` / `--jiku-ed-font` / `--jiku-ed-mono` | 角丸半径・UI フォント・等幅フォント |

---

## 6. 関連ドキュメント

- [ツール連携仕様（CLI / LSP）](../spec/tooling.jp.md) — `jiku` コマンドと診断コード
- [形式意味論と検証証明書](../spec/semantics.jp.md) — CEGIS 修復と SHA-256 証明書の仕様
- [参照実装の構成](../ARCHITECTURE.jp.md) — 4 層アーキテクチャと Pure Rust + WASM の境界
