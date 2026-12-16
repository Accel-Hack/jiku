export type Locale = "ja" | "en";

export function localePrefix(locale: Locale): string {
  return locale === "en" ? "/en" : "";
}

export function localePath(locale: Locale, path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (locale === "ja") return normalized;
  return normalized === "/" ? "/en/" : `/en${normalized}`;
}

export function alternateLocalePath(locale: Locale, path: string): string {
  return localePath(locale === "ja" ? "en" : "ja", path);
}

export const SITE_ORIGIN = "https://jiku-lang.com";
export const GITHUB_REPO_URL = "https://github.com/Accel-Hack/jiku";

export type FormatComparisonItem = {
  id: string;
  name: string;
  snippet: string;
  lang: string;
  useCase: string;
  summary: string;
  specLabel: string;
  specHref: string;
  highlight?: boolean;
};

export type LayerInfo = {
  number: string;
  name: string;
  badge: string;
  summary: string;
  details: readonly string[];
  docSlug: string;
};

export type ToolingCard = {
  title: string;
  entry: string;
  description: string;
  code: string;
  docSlug: string;
};

export type DocNavItem = {
  slug: string;
  group: "core" | "catalog" | "operations" | "implementation";
  title: string;
  shortTitle: string;
  description: string;
  sourceFile: string;
};

export const DOC_ITEMS: Record<Locale, readonly DocNavItem[]> = {
  ja: [
    {
      slug: "grammar",
      group: "core",
      title: "言語仕様（構文と EBNF）",
      shortTitle: "言語仕様",
      description:
        "Layer 1 の字句・4 種の汎用文・リテラル・正規形規約と適合テスト形式。",
      sourceFile: "spec/grammar.jp.md",
    },
    {
      slug: "layers",
      group: "core",
      title: "レイヤー設計（4 層 + レジストリ）",
      shortTitle: "レイヤー設計",
      description:
        "Layer 1〜4 と外部語彙レジストリの責務境界、依存規則、要件 ID L-1〜L-16。",
      sourceFile: "spec/layers.jp.md",
    },
    {
      slug: "references",
      group: "core",
      title: "参照と名前解決",
      shortTitle: "参照と名前解決",
      description:
        "spec://・ref://・&SPEC#id・code:・asset: の参照構文とアンカー解決規則。",
      sourceFile: "spec/references.jp.md",
    },
    {
      slug: "i18n",
      group: "core",
      title: "国際化と言語の方針",
      shortTitle: "国際化と言語",
      description:
        "BCP 47 lang メタデータ、非 ASCII 識別子・ラベル、表示要件 R-15。",
      sourceFile: "spec/i18n.jp.md",
    },
    {
      slug: "blocks",
      group: "catalog",
      title: "ブロックの書き方（標準 6 種）",
      shortTitle: "ブロックの書き方",
      description:
        "core 4 種（状態機械・判定表・権限・受入）＋ contracts 2 種（API・データモデル）の標準リファレンス。",
      sourceFile: "spec/blocks.jp.md",
    },
    {
      slug: "lowering",
      group: "catalog",
      title: "変換・カタログ仕様（Lowering）",
      shortTitle: "変換・カタログ仕様",
      description:
        "Layer 1 AST から Layer 2/3 JSON への変換規則と設計品質 lint 12 ルール。",
      sourceFile: "spec/lowering.jp.md",
    },
    {
      slug: "tooling",
      group: "operations",
      title: "ツール連携仕様（CLI / LSP）",
      shortTitle: "ツール連携仕様",
      description:
        "統合 jiku CLI・インタラクティブ LSP・jiku.json・code:// 実体検査・x- 拡張バリデータの診断と終了コード規約。",
      sourceFile: "spec/tooling.jp.md",
    },
    {
      slug: "ci-integration",
      group: "operations",
      title: "CI/CD 連携ガイド（GitHub Actions）",
      shortTitle: "CI/CD 連携",
      description:
        "jiku.json・fmt --check・lint・tbd --strict・diff --git・静的サイト生成を GitHub Actions に組み込む手順。",
      sourceFile: "docs/ci-integration.jp.md",
    },
    {
      slug: "ai-agents",
      group: "operations",
      title: "AI コーディングエージェント & MCP ガイド",
      shortTitle: "AI エージェント / MCP",
      description:
        "Claude Code / Cursor / Codex 向けの公式 SKILL.md とゼロ依存 stdio MCP サーバー（jiku mcp）導入手順。",
      sourceFile: "docs/ai-agents.jp.md",
    },
    {
      slug: "governance",
      group: "operations",
      title: "適合性・Diff/Merge・運用仕様",
      shortTitle: "適合性・運用仕様",
      description:
        "バージョニング方針、意味差分・3-way マージ、セキュリティ、表示要件 R-1〜R-14。",
      sourceFile: "spec/governance.jp.md",
    },
    {
      slug: "rationale",
      group: "operations",
      title: "設計判断と非目標",
      shortTitle: "設計判断と非目標",
      description:
        "なぜインデント 0 なのか、なぜチューリング完全な式言語を入れないのか。",
      sourceFile: "spec/rationale.jp.md",
    },
    {
      slug: "migration",
      group: "operations",
      title: "移行ガイド",
      shortTitle: "移行ガイド",
      description: "旧記法から v1.0 汎用 4 プリミティブ構文への書き換え手順。",
      sourceFile: "spec/migration.jp.md",
    },
    {
      slug: "changelog",
      group: "operations",
      title: "仕様の変更履歴",
      shortTitle: "変更履歴",
      description: "言語仕様の破壊的変更・追加・変更・文書改訂の記録。",
      sourceFile: "spec/CHANGELOG.jp.md",
    },
    {
      slug: "architecture",
      group: "implementation",
      title: "参照実装の構成",
      shortTitle: "参照実装の構成",
      description:
        "Pure Rust + WASM 単一正本（jiku-core / jiku-engine）・薄 TS ラッパー・BlockPack・ミューテーションテストの構成。",
      sourceFile: "ARCHITECTURE.jp.md",
    },
    {
      slug: "layer-review-guide",
      group: "implementation",
      title: "レイヤー境界レビューガイド",
      shortTitle: "レビューガイド",
      description:
        "言語の思想をブレさせないための PR レビュー判断基準とチェックリスト。",
      sourceFile: "docs/layer-review-guide.jp.md",
    },
  ],
  en: [
    {
      slug: "grammar",
      group: "core",
      title: "Language Syntax & EBNF",
      shortTitle: "Language Syntax",
      description:
        "Layer 1 lexical grammar, 4 generic statements, literals, canonical formatting, and conformance suite.",
      sourceFile: "spec/grammar.en.md",
    },
    {
      slug: "layers",
      group: "core",
      title: "Layer Architecture (4 Layers + Registry)",
      shortTitle: "Layer Architecture",
      description:
        "Normative boundaries across Layers 1–4 and the Cloud Service Registry (requirements L-1 to L-16).",
      sourceFile: "spec/layers.en.md",
    },
    {
      slug: "references",
      group: "core",
      title: "References & Name Resolution",
      shortTitle: "References",
      description:
        "Typed reference literals (&SPEC#id, spec://, ref://, code:, asset:) and anchor resolution rules.",
      sourceFile: "spec/references.en.md",
    },
    {
      slug: "i18n",
      group: "core",
      title: "Internationalization & Language Policy",
      shortTitle: "Internationalization",
      description:
        "BCP 47 page metadata, Unicode labels, locale-independent diagnostics, and requirement R-15.",
      sourceFile: "spec/i18n.en.md",
    },
    {
      slug: "blocks",
      group: "catalog",
      title: "Writing Pages & Blocks (6 Standard Blocks)",
      shortTitle: "Writing Blocks",
      description:
        "Authoring reference for all 6 standard blocks across core (4) and contracts (2) packs.",
      sourceFile: "spec/blocks.en.md",
    },
    {
      slug: "lowering",
      group: "catalog",
      title: "Lowering & Catalog Semantics",
      shortTitle: "Lowering & Catalog",
      description:
        "Lowering rules from Layer 1 AST to JSON plus all 12 design-quality lint rules.",
      sourceFile: "spec/lowering.en.md",
    },
    {
      slug: "tooling",
      group: "operations",
      title: "Tooling Specification (CLI / LSP)",
      shortTitle: "Tooling",
      description:
        "Unified jiku CLI, interactive LSP, jiku.json, code:// verification, and Layer 4 x- extension validator contracts.",
      sourceFile: "spec/tooling.en.md",
    },
    {
      slug: "ci-integration",
      group: "operations",
      title: "CI/CD Integration Guide (GitHub Actions)",
      shortTitle: "CI/CD Guide",
      description:
        "Automate format checks, cross-page lint, strict TBD release gates, semantic+behavioral diffs, and static site builds.",
      sourceFile: "docs/ci-integration.en.md",
    },
    {
      slug: "ai-agents",
      group: "operations",
      title: "AI Coding Agents & MCP Guide",
      shortTitle: "AI Agents / MCP",
      description:
        "Connect Claude Code, Cursor, Codex, and Antigravity via the official SKILL.md and zero-dependency jiku mcp stdio server.",
      sourceFile: "docs/ai-agents.en.md",
    },
    {
      slug: "governance",
      group: "operations",
      title: "Conformance, Diff/Merge & Operations",
      shortTitle: "Conformance & Ops",
      description:
        "Versioning, canonical equivalence, semantic AST diff, 3-way merge, security, and renderer profile R-1–R-14.",
      sourceFile: "spec/governance.en.md",
    },
    {
      slug: "rationale",
      group: "operations",
      title: "Design Decisions & Non-Goals",
      shortTitle: "Design Rationale",
      description:
        "Why zero-indent syntax, why stable IDs, and why declarative verification without an expression language.",
      sourceFile: "spec/rationale.en.md",
    },
    {
      slug: "migration",
      group: "operations",
      title: "Migration Guide",
      shortTitle: "Migration Guide",
      description:
        "Step-by-step migration from legacy block syntax to the unified v1.0 4-primitive core.",
      sourceFile: "spec/migration.en.md",
    },
    {
      slug: "changelog",
      group: "operations",
      title: "Specification Changelog",
      shortTitle: "Changelog",
      description:
        "Breaking changes, additions, semantic updates, and documentation revisions across editions.",
      sourceFile: "spec/CHANGELOG.en.md",
    },
    {
      slug: "architecture",
      group: "implementation",
      title: "Reference Implementation Architecture",
      shortTitle: "Architecture",
      description:
        "Pure Rust + WASM single source of truth (jiku-core / jiku-engine), thin TS wrappers, BlockPack, and mutation testing.",
      sourceFile: "ARCHITECTURE.en.md",
    },
    {
      slug: "layer-review-guide",
      group: "implementation",
      title: "Layer Boundary Review Guide",
      shortTitle: "Review Guide",
      description:
        "Practical PR review guide for preserving Jiku's 4-layer boundaries and language philosophy.",
      sourceFile: "docs/layer-review-guide.en.md",
    },
  ],
};

export const SITE_COPY = {
  ja: {
    siteName: "Jiku",
    tagline: "自然言語とコードをつなぐ、0 トークン決定論的検証つきの仕様 IR",
    metaDescription:
      "Jiku は、Markdown の背景説明と宣言的な業務ルール（状態遷移・判定表・権限・API・DB）を 1 ファイルでつなぎ、0 トークンの決定論的モデル検査・反例ステップ再生・具体例つきの振る舞い差分・複数人／複数 AI での安全な並走編集を実現するオープンソース仕様 IR です。",
    nav: {
      overview: "概要",
      playground: "Playground",
      examples: "作例ギャラリー",
      docs: "仕様書",
      github: "GitHub",
      switchLangLabel: "English",
      menuOpen: "メニューを開く",
      menuClose: "メニューを閉じる",
      loadingPage: "ページを読み込み中...",
    },
    hero: {
      headline: "自然言語とコードのあいだに、検証できる仕様を。",
      lead: "Markdown の背景説明と検証可能な業務ルールを 1 ファイルでつなぐ仕様 IR。AI が書きやすく、複数人で安全にマージでき、0 トークン検証とビジュアル差分まで完結します。",
      ctaPrimary: "Playground で試す",
      ctaSecondary: "作例を見る",
      ctaDocs: "言語仕様を読む",
      stats: [
        { value: "0 Token", label: "決定論的モデル検査 & 衝突検知" },
        { value: "12", label: "設計品質・ロジック Lint ルール" },
        { value: "6", label: "標準仕様ブロック（2 パック）" },
        { value: "MIT", label: "TS & 純 Rust オープンソース" },
      ],
      previewTitle: "変更と同時に 0 トークン検証・振る舞い差分・対話型図表を更新",
      previewOpenPlayground: "Playground で編集",
      previewDiffLabel: "再提出ルールを適用（デッドロック解消）",
      previewSourceLabel: "仕様 IR (.jiku)",
      previewRenderedLabel: "検証・対話型プレビュー（Jiku エンジン）",
      previewLoadingLabel: "図表を描画中...",
    },
    story: {
      kicker: "WHY JIKU IN THE LLM ERA",
      title: "AI が書きやすく、複数人でマージでき、人は図表とビジュアル差分で判断する。",
      lead: "生テキスト差分を目視する代わりに、0 トークン検証と自動レンダリングで仕様の安全性を確認できます。",
      workflowTitle: "Jiku ワークフロー全体像（入力 → 仕様 IR → 検証・ビジュアル出力）",
      workflowBadge: "Built-in SVG",
      diffCaption: "WF-001.jiku — 1 事実 1 行の遷移定義（3-Way マージ＆ビジュアル差分対応）",
      beforeNote: "差し戻し後は出口遷移なし（モデル検査がデッドロック反例を検出）",
      afterNote: "1 行追加で自動マージ・デッドロック解消・ビジュアル差分更新まで完了",
      viewExample: "経費申請の仕様書カタログを開く",
      pillars: [
        {
          tag: "01 · AI Friendly",
          title: "AI が書きやすい",
          body: "インデント 0・1 事実 1 行・1 記法正規形。LLM が構造を崩さず安定して生成できます。",
        },
        {
          tag: "02 · Team Merge",
          title: "複数人・複数 AI でも使いやすい",
          body: "不変 #id と要素レベル 3-Way マージで、並走編集や改題をしても衝突やリンク切れを防ぎます。",
        },
        {
          tag: "03 · Visual Spec",
          title: "レンダリングしやすい ＝ 人が見やすい",
          body: "生ソースの代わりに、状態遷移図・判定表 What-If シミュレーター・反例ステップ再生を自動描画します。",
        },
        {
          tag: "04 · Visual Diff",
          title: "差分をビジュアル描画できる",
          body: "jiku diff --format html で状態遷移 SVG 差分・影響を受ける具体入力・Role×Action 権限差分をオフライン HTML 化します。",
        },
      ],
    },
    formats: {
      kicker: "BRIDGE WITH STANDARD FORMATS",
      title: "既存フォーマットと共存し、検証と可視化の溝を埋める",
      lead: "Markdown・OpenAPI・SQL を置き換えず、双方向ブリッジでつなぐ仕様 IR です。",
      matrixHeaders: [
        "形式",
        "AI 生成",
        "並走マージ",
        "0-Token 検証",
        "図表・差分描画",
        "主な役割",
      ] as readonly string[],
      matrixRows: [
        {
          format: "Jiku (.jiku)",
          highlight: true,
          cells: [
            { label: "◎ 1記法", tone: "strong" as const },
            { label: "◎ 要素3-Way", tone: "strong" as const },
            { label: "◎ 12ルール", tone: "strong" as const },
            { label: "◎ HTML/SVG", tone: "strong" as const },
          ],
          role: "背景＋検証可能な業務ルール IR",
        },
        {
          format: "Markdown",
          highlight: false,
          cells: [
            { label: "◎ 自由記述", tone: "strong" as const },
            { label: "△ 行単位", tone: "partial" as const },
            { label: "— 不可", tone: "weak" as const },
            { label: "△ 本文のみ", tone: "partial" as const },
          ],
          role: "背景・設計意図（jiku 埋込で段階導入）",
        },
        {
          format: "YAML / OpenAPI",
          highlight: false,
          cells: [
            { label: "△ 空白依存", tone: "partial" as const },
            { label: "△ 衝突しやすい", tone: "partial" as const },
            { label: "△ API契約のみ", tone: "partial" as const },
            { label: "△ API参照のみ", tone: "partial" as const },
          ],
          role: "API 実装契約（jiku import/export/drift）",
        },
        {
          format: "JSON / TOML",
          highlight: false,
          cells: [
            { label: "○ 厳密", tone: "partial" as const },
            { label: "△ 構造競合", tone: "partial" as const },
            { label: "△ スキーマのみ", tone: "partial" as const },
            { label: "— 機械向け", tone: "weak" as const },
          ],
          role: "機械処理・設定（L2 で JSON へ無損失変換）",
        },
      ],
      items: [
        {
          id: "jiku",
          name: "Jiku（仕様 IR）",
          lang: "jiku",
          snippet:
            '[[state_transitions #states]] "業務上の状態"\nmode = single\ninitial = "下書き"\nterminal = ["承認済み"]\n"下書き" -> "申請中" : "申請者が提出"\n"差し戻し" -> "申請中" : "申請者が修正して再提出"',
          useCase: "0 トークン検証・ビジュアル差分・並走編集",
          summary:
            "背景 Markdown と業務ルールを 1 ファイルに統合。3-Way マージ・モデル検査・ビジュアル差分・OpenAPI/SQL 出力まで完結。",
          specLabel: "ブロック仕様",
          specHref: "/docs/blocks/",
          highlight: true,
        },
        {
          id: "markdown",
          name: "Markdown（段階導入の入口）",
          lang: "markdown",
          snippet:
            "## 状態遷移\n\n申請者は差し戻された申請を再提出できる。\n\n```jiku\n[[state_transitions #states]] \"業務上の状態\"\n... \n```",
          useCase: "自然言語の背景説明＋埋め込み jiku ブロック",
          summary:
            "既存の Markdown に壊れやすいルールだけ ```jiku で埋め込み、jiku lint / diff でそのまま検証できます。",
          specLabel: "CommonMark",
          specHref: "https://spec.commonmark.org/0.31.2/",
        },
        {
          id: "yaml",
          name: "YAML / OpenAPI",
          lang: "yaml",
          snippet:
            'transitions:\n  - from: "差し戻し"\n    to: "申請中"\n    event: "申請者が修正して再提出"',
          useCase: "CI 定義・OpenAPI 契約の受け渡し",
          summary:
            "インデント依存で並走編集の競合が広がりやすい。OpenAPI 3.1 とは jiku import / export / drift で双方向同期。",
          specLabel: "YAML 1.2.2",
          specHref: "https://yaml.org/spec/1.2.2/",
        },
        {
          id: "toml",
          name: "TOML",
          lang: "toml",
          snippet:
            '[[transitions]]\nfrom = "差し戻し"\nto = "申請中"\nevent = "申請者が修正して再提出"',
          useCase: "アプリ・開発ツールの項目設定",
          summary:
            "フラットな設定には明快ですが、状態遷移・判定表・ER 関係・型付き参照の記述には冗長になります。",
          specLabel: "TOML 1.1.0",
          specHref: "https://toml.io/en/v1.1.0",
        },
        {
          id: "json",
          name: "JSON",
          lang: "json",
          snippet:
            '{\n  "transitions": [\n    { "from": "差し戻し", "to": "申請中", "event": "再提出" }\n  ]\n}',
          useCase: "API 通信・ツール間の機械処理",
          summary:
            "コメント不可で人手編集には不向き。Jiku は Layer 2 で 100% 決定論的に JSON Schema 準拠 JSON へ変換します。",
          specLabel: "RFC 8259",
          specHref: "https://www.rfc-editor.org/rfc/rfc8259",
        },
      ] as readonly FormatComparisonItem[],
    },
    architecture: {
      kicker: "4 LAYERS + 6 STANDARD BLOCKS",
      title: "4 層 + パック拡張構成と 6 種の標準ブロック",
      lead: "Pure Rust（jiku-core + jiku-engine）→ WASM を唯一の正本とし、TypeScript は薄い型付きラッパーとして提供します。",
      diagramTitle: "4 層 + 拡張パックの依存方向",
      diagramBadge: "spec/layers.jp.md",
      layers: [
        {
          number: "L1",
          name: "Core Syntax",
          badge: "4 汎用文 · Pure Rust & WASM SSOT",
          summary:
            "property・edge・pipe_row・pipe_sep のみ。依存ゼロの純 Rust jiku-core を WASM 経由で共有。",
          details: ["Zero-Indent", "Canonical Format", "Pure Rust + WASM"],
          docSlug: "grammar",
        },
        {
          number: "L2",
          name: "Document Protocol",
          badge: "封筒 + 参照 + 拡張",
          summary:
            "ページメタデータ・URI 参照（spec:// / ref:// / code://）・独自拡張ブロック（x-*）の契約を規定。",
          details: ["SpecDocument JSON", "x-* Extensions", "JSON Schema"],
          docSlug: "lowering",
        },
        {
          number: "L3",
          name: "Standard Block Catalog",
          badge: "core 4 · contracts 2 · JikuBlockPack",
          summary:
            "機械検証に直結する 6 標準ブロック＋プラグインパック機構。状態不変条件・区間判定表を含む 12 Lint を搭載。",
          details: ["State Invariants", "Interval Tables", "12 Lint Rules"],
          docSlug: "blocks",
        },
        {
          number: "L4",
          name: "Tools & Visual Diff",
          badge: "jiku CLI · LSP · Zero-React SVG",
          summary:
            "1 コマンド導入の純 Rust ネイティブ CLI・Node 22+ CLI・Zero-React SVG 差分・GitHub Action @v2・LSP を提供。",
          details: ["1-Command CLI", "OpenAPI / SQL Drift", "Zero-React SVG"],
          docSlug: "tooling",
        },
      ] as readonly LayerInfo[],
      catalogTitle: "標準 6 ブロック一覧（blockManifest 直結）",
      catalogLead:
        "単一の正本マニフェストから JSON Schema・仕様書・3-Way マージ・SVG 描画を自動整合しています。",
      filterAll: "すべて",
      packLabels: {
        core: "core（振る舞い 4）",
        contracts: "contracts（契約 2）",
      },
      loweringLabels: {
        nested_map: "nested_map",
        diagram_matrix: "diagram_matrix",
      },
      mergeLabel: "要素マージ",
      viewCatalogLink: "全 6 種の作例ギャラリーを見る",
    },
    quickstart: {
      kicker: "GET STARTED & ECOSYSTEM",
      title: "取込・0 トークン検証・ビジュアル差分・契約出力を 1 つの CLI で。",
      lead: "純 Rust 単体バイナリ・Node.js 22+ / Bun・WASM・GitHub Action @v2 まで標準同梱しています。",
      installTitle: "1 コマンド クイックスタート",
      codeTitle: "TypeScript / WASM から検証・テストオラクル実行・契約出力",
      copyLabel: "コピー",
      copiedLabel: "コピー済み",
      toolingCards: [
        {
          title: "Pure Rust & WASM 単一正本",
          entry: "@jiku-lang/jiku/wasm · native/jiku-core · jiku-engine",
          description:
            "純 Rust ワークスペースを WASM へコンパイルし、ネイティブ CLI・Node 22+・Bun・Cloudflare Workers・ブラウザで共有。",
          code: "curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh",
          docSlug: "architecture",
        },
        {
          title: "宣言的ロジック・不変条件 & 12 Lint",
          entry: "@jiku-lang/jiku/spec-blocks · /lint · /logic",
          description:
            "状態不変条件・区間判定表の衝突/網羅・API JSON Schema 例・受入クロス照合を 0 トークンで検証。",
          code: 'import { analyzeStateMachine, extractSpecTestOracle } from "@jiku-lang/jiku/logic";',
          docSlug: "lowering",
        },
        {
          title: "統合 jiku CLI・ビジュアル差分 HTML & GitHub Action",
          entry: "jiku lint · diff --format html · tbd · Action @v2",
          description:
            "Markdown 埋め込み / .jiku の検証、Zero-React ビジュアル差分 HTML、PR 行動差分コメントを自動化。",
          code: "jiku diff --git main..HEAD --format html -o diff.html specs/",
          docSlug: "ci-integration",
        },
        {
          title: "OpenAPI / SQL 出力・ドリフト検知・オラクル実行",
          entry: "@jiku-lang/jiku/exporters · /tools/drift · /tools/oracle-runner",
          description:
            "OpenAPI 3.1・SQL DDL 出力、契約ドリフト検知、code:// 行範囲検証、実装関数へのオラクルリプレイ。",
          code: "jiku drift --openapi openapi.json specs/",
          docSlug: "tooling",
        },
        {
          title: "インタラクティブ LSP & エディタ連携",
          entry: "jiku lsp · editors/vscode · editors/neovim · tree-sitter-jiku",
          description:
            "診断・補完・ホバー・定義ジャンプ・クロスファイルリネーム・VS Code ライブプレビューを提供。",
          code: "jiku lsp   # VS Code / Neovim 言語サーバー",
          docSlug: "tooling",
        },
        {
          title: "Zero-React SVG & BlockPack プラグイン",
          entry: "@jiku-lang/jiku/visual · /plugin · /tools/extension-validators",
          description:
            "依存ゼロの純 SVG 状態図・判定表描画と、JikuBlockPack / JSON Schema による安全な拡張ブロック登録。",
          code: 'import { renderStateMachineSvg } from "@jiku-lang/jiku/visual";',
          docSlug: "architecture",
        },
      ] as readonly ToolingCard[],
    },
    featuredExamples: {
      kicker: "LIVE RENDERED EXAMPLES",
      title: "本物の Jiku エンジンで生成した実作例",
      lead: "サイトのビルド時に実際の .jiku / Markdown 原稿から生成した Zero-React プレビューです。",
      viewAll: "全作例ギャラリーを見る",
      openHtml: "HTML を開く",
      editInPlayground: "Playground で開く",
    },
    cta: {
      title: "仕様書を、読んで・比較して・検証できるテキストへ。",
      lead: "インストール不要の WASM Playground または 1 コマンド CLI で今すぐ試せます。",
      primary: "Playground を開く",
      secondary: "GitHub リポジトリ",
    },
    playground: {
      title: "Jiku Playground",
      lead: "Markdown・OpenAPI・SQL 取込、12 種の 0 トークン検証、ビジュアル振る舞い差分、テストオラクル抽出を WASM エンジンで即体験。",
      presetLabel: "作例プリセット",
      formatBtn: "整形",
      shareBtn: "URL 共有",
      copiedUrl: "URL をコピーしました",
      downloadBtn: ".jiku 保存",
      tabPreview: "プレビュー",
      tabDiagnostics: "診断・Lint",
      tabDiff: "振る舞い差分",
      tabImport: "既存形式から取込",
      tabJson: "Layer 2 JSON",
      tabOracle: "テストオラクル",
      tabExport: "OpenAPI / SQL",
      statusValid: "有効",
      statusErrors: "エラー",
      statusWarnings: "警告",
      statusTbd: "未決 (?)",
      statusBlocks: "ブロック",
      emptyDiagnostics:
        "構文エラー・スキーマ違反・設計品質 lint の警告はありません。",
      loadingMessage: "Jiku WASM エンジンを読み込み中...",
      loadingPhases: ["文章", "判定表", "状態遷移"] as const,
      loadingExample: "作例を読み込み中...",
      editorLabel: "Jiku ソースエディタ",
      jumpToLine: "行へ移動",
      copyJson: "JSON をコピー",
      copyOutput: "出力をコピー",
      tbdHeading: "未決マーカー (?)",
      lintHeading: "設計品質・ロジック Lint",
      syntaxHeading: "構文・スキーマ診断",
    },
    examplesPage: {
      title: "作例ギャラリー",
      lead: "全ページをビルド時に実 .jiku / Markdown 原稿から生成。0 トークン検証と Zero-React SVG 描画を確認できます。",
      openHtml: "レンダリング HTML を開く",
      editInPlayground: "Playground で編集",
      viewSource: "GitHub 原稿",
      blocksUnit: "ブロック",
      catalogBannerTitle: "クロスリンク仕様書カタログ（API / DB / ルール）",
      catalogBannerBody:
        "業務ルール・API 契約・データモデルの 3 文書を &RULE-001#approval のような型付き参照で相互リンクした作例です。",
      catalogOpenBtn: "カタログ作例を見る",
    },
    docsPage: {
      title: "Jiku 仕様書・ドキュメント",
      lead: "言語仕様 v2.0・4 層設計・標準 6 ブロック（2 パック）＋ BlockPack・Pure Rust/WASM 実装をフロー図と表付きで公開しています。",
      groups: {
        core: "コア仕様（Layer 1–2）",
        catalog: "ブロックと変換（Layer 3）",
        operations: "ツール・適合性・運用",
        implementation: "参照実装とレビュー",
      },
      tocTitle: "このページの目次",
      onGitHub: "GitHub で原文を見る",
      prevLabel: "前へ",
      nextLabel: "次へ",
      readDoc: "読む",
    },
    notFound: {
      code: "404",
      title: "ページが見つかりませんでした",
      lead: "指定された URL は移動または削除された可能性があります。トップページや仕様書インデックスからお探しください。",
      backHome: "トップページへ戻る",
      openPlayground: "Playground を開く",
      openDocs: "仕様書一覧を見る",
    },
    footer: {
      description:
        "自然言語とコードをつなぎ、0 トークン検証・ビジュアル差分・並走編集を支えるオープンソース仕様 IR。",
      colLearn: "ドキュメント",
      colExplore: "体験・作例",
      colProject: "プロジェクト",
      license: "MIT License · Accel-Hack / Jiku",
      builtWith: "このサイトの作例とプレビューは @jiku-lang/jiku 自身で生成されています。",
    },
  },
  en: {
    siteName: "Jiku",
    tagline: "A verifiable specification IR bridging natural language and code",
    metaDescription:
      "Jiku is an open-source verifiable specification IR that pairs Markdown rationale with declarative business rules—delivering 0-token model checking, counterexample replay, concrete behavioral diffs, and conflict-free concurrent editing for teams and AI agents.",
    nav: {
      overview: "Overview",
      playground: "Playground",
      examples: "Examples",
      docs: "Specification",
      github: "GitHub",
      switchLangLabel: "日本語",
      menuOpen: "Open navigation menu",
      menuClose: "Close navigation menu",
      loadingPage: "Loading page...",
    },
    hero: {
      headline:
        "Verifiable specifications between natural language and code.",
      lead: "A Spec IR combining Markdown rationale with verifiable rules—easy for AI to write, conflict-free for teams to merge, with 0-token verification and visual diffs.",
      ctaPrimary: "Try the Playground",
      ctaSecondary: "Browse Examples",
      ctaDocs: "Read the Spec",
      stats: [
        { value: "0 Token", label: "Deterministic model & rule checks" },
        { value: "12", label: "Design & logic lint rules" },
        { value: "6", label: "Standard spec blocks (2 packs)" },
        { value: "MIT", label: "TS & Pure Rust open source" },
      ],
      previewTitle: "Live 0-token verification, behavioral diff & interactive rendering",
      previewOpenPlayground: "Open in Playground",
      previewDiffLabel: "Apply resubmission rule (resolves deadlock)",
      previewSourceLabel: "Spec IR (.jiku)",
      previewRenderedLabel: "Verified Interactive View (Jiku Engine)",
      previewLoadingLabel: "Rendering diagram...",
    },
    story: {
      kicker: "WHY JIKU IN THE LLM ERA",
      title: "Easy for AI to write, conflict-free to merge, and visual for humans to review.",
      lead: "Skip squinting at raw syntax diffs—prove behavior in 0 tokens and review rendered diagrams and visual diffs instead.",
      workflowTitle: "End-to-End Jiku Workflow (Inputs → Spec IR → Verification & Visual Outputs)",
      workflowBadge: "Built-in SVG",
      diffCaption: "WF-001.jiku — One-fact-per-line transition (3-way merge & visual diff ready)",
      beforeNote: "Returned claims have no exit transition (model checker flags a deadlock counterexample)",
      afterNote:
        "One added line auto-merges cleanly, resolves the deadlock, and updates visual diffs",
      viewExample: "Open the 12-document Expense Spec Catalog",
      pillars: [
        {
          tag: "01 · AI Friendly",
          title: "Easy for AI to Author",
          body: "Zero-indent framing, 1-fact-per-line, and one canonical notation let LLMs emit valid specs reliably.",
        },
        {
          tag: "02 · Team Merge",
          title: "Safe for Teams & Multi-AI Merges",
          body: "Immutable #id anchors and element-level 3-way merge keep concurrent edits and renames conflict-free.",
        },
        {
          tag: "03 · Visual Spec",
          title: "Easy to Render = Easy for Humans",
          body: "Renders state graphs, What-If decision simulators, and step-by-step counterexample replay from one source.",
        },
        {
          tag: "04 · Visual Diff",
          title: "Visual Diff Rendering",
          body: "jiku diff --format html renders highlighted SVG state diffs, affected inputs, and Role × Action matrices offline.",
        },
      ],
    },
    formats: {
      kicker: "BRIDGE WITH STANDARD FORMATS",
      title: "Coexist with existing formats and bridge the verification gap",
      lead: "Keep Markdown, OpenAPI, and SQL—connect them through a verifiable Spec IR.",
      matrixHeaders: [
        "Format",
        "AI Authoring",
        "Team Merge",
        "0-Token Check",
        "Visuals & Diff",
        "Primary Role",
      ] as readonly string[],
      matrixRows: [
        {
          format: "Jiku (.jiku)",
          highlight: true,
          cells: [
            { label: "Best · 1 syntax", tone: "strong" as const },
            { label: "Best · 3-way", tone: "strong" as const },
            { label: "Best · 12 rules", tone: "strong" as const },
            { label: "Best · HTML/SVG", tone: "strong" as const },
          ],
          role: "Prose + verifiable business rules IR",
        },
        {
          format: "Markdown",
          highlight: false,
          cells: [
            { label: "Best · Freeform", tone: "strong" as const },
            { label: "Partial · Line", tone: "partial" as const },
            { label: "None", tone: "weak" as const },
            { label: "Partial · Prose", tone: "partial" as const },
          ],
          role: "Rationale & prose (embed jiku blocks)",
        },
        {
          format: "YAML / OpenAPI",
          highlight: false,
          cells: [
            { label: "Partial · Indent", tone: "partial" as const },
            { label: "Partial · Noisy", tone: "partial" as const },
            { label: "Partial · API", tone: "partial" as const },
            { label: "Partial · API", tone: "partial" as const },
          ],
          role: "API contracts (jiku import/export/drift)",
        },
        {
          format: "JSON / TOML",
          highlight: false,
          cells: [
            { label: "Strict", tone: "partial" as const },
            { label: "Partial · Tree", tone: "partial" as const },
            { label: "Partial · Schema", tone: "partial" as const },
            { label: "Machine-first", tone: "weak" as const },
          ],
          role: "Config & exchange (lossless L2 JSON)",
        },
      ],
      items: [
        {
          id: "jiku",
          name: "Jiku (Spec IR)",
          lang: "jiku",
          snippet:
            '[[state_transitions #states]] "Approval States"\nmode = single\ninitial = "Draft"\nterminal = ["Approved"]\n"Draft" -> "Pending" : "Employee submits"\n"Returned" -> "Pending" : "Employee edits and resubmits"',
          useCase: "0-token verification, visual diffs & concurrent editing",
          summary:
            "Combines Markdown rationale and verifiable rules in one file—3-way merge, model checks, visual diffs, and OpenAPI/SQL export.",
          specLabel: "Block Reference",
          specHref: "/en/docs/blocks/",
          highlight: true,
        },
        {
          id: "markdown",
          name: "Markdown (Incremental On-Ramp)",
          lang: "markdown",
          snippet:
            "## State Transitions\n\nEmployees can edit and resubmit returned claims.\n\n```jiku\n[[state_transitions #states]] \"Approval States\"\n...\n```",
          useCase: "Narrative rationale + embedded ```jiku rule blocks",
          summary:
            "Embed ```jiku blocks only for fragile rules inside existing Markdown and verify them directly with jiku lint & diff.",
          specLabel: "CommonMark",
          specHref: "https://spec.commonmark.org/0.31.2/",
        },
        {
          id: "yaml",
          name: "YAML / OpenAPI",
          lang: "yaml",
          snippet:
            'transitions:\n  - from: "Returned"\n    to: "Pending"\n    event: "Employee edits and resubmits"',
          useCase: "CI pipelines & OpenAPI contract exchange",
          summary:
            "Indent-sensitive trees amplify concurrent merge conflicts. Sync with OpenAPI 3.1 via jiku import, export, and drift.",
          specLabel: "YAML 1.2.2",
          specHref: "https://yaml.org/spec/1.2.2/",
        },
        {
          id: "toml",
          name: "TOML",
          lang: "toml",
          snippet:
            '[[transitions]]\nfrom = "Returned"\nto = "Pending"\nevent = "Employee edits and resubmits"',
          useCase: "Application & developer tool settings",
          summary:
            "Clean for flat settings, but verbose for state graphs, decision tables, ER relationships, and typed references.",
          specLabel: "TOML 1.1.0",
          specHref: "https://toml.io/en/v1.1.0",
        },
        {
          id: "json",
          name: "JSON",
          lang: "json",
          snippet:
            '{\n  "transitions": [\n    { "from": "Returned", "to": "Pending", "event": "Resubmit" }\n  ]\n}',
          useCase: "Machine-to-machine API exchange",
          summary:
            "No comments and brittle for collaborative editing. Jiku lowers losslessly to schema-validated JSON at Layer 2.",
          specLabel: "RFC 8259",
          specHref: "https://www.rfc-editor.org/rfc/rfc8259",
        },
      ] as readonly FormatComparisonItem[],
    },
    architecture: {
      kicker: "4 LAYERS + 6 STANDARD BLOCKS",
      title: "4 layers + pluggable packs, backed by 6 standard blocks",
      lead: "Pure Rust (jiku-core + jiku-engine) compiled to WASM is the single source of truth, with thin typed TypeScript wrappers.",
      diagramTitle: "4-Layer + Block Pack Dependency Flow",
      diagramBadge: "spec/layers.en.md",
      layers: [
        {
          number: "L1",
          name: "Core Syntax",
          badge: "4 primitives · Pure Rust & WASM SSOT",
          summary:
            "Only property, edge, pipe_row, and pipe_sep. Zero-dependency Pure Rust jiku-core shared via WASM.",
          details: ["Zero-Indent", "Canonical Format", "Pure Rust + WASM"],
          docSlug: "grammar",
        },
        {
          number: "L2",
          name: "Document Protocol",
          badge: "Envelope + Refs + x-*",
          summary:
            "Page metadata, URI references (spec://, ref://, code://), and namespaced x-* extension contracts.",
          details: ["SpecDocument JSON", "x-* Extensions", "JSON Schema"],
          docSlug: "lowering",
        },
        {
          number: "L3",
          name: "Standard Block Catalog",
          badge: "core 4 · contracts 2 · JikuBlockPack",
          summary:
            "6 verifiable standard blocks across 2 packs + pluggable JikuBlockPack registry, state invariants, interval tables, and 12 lint rules.",
          details: ["State Invariants", "Interval Tables", "12 Lint Rules"],
          docSlug: "blocks",
        },
        {
          number: "L4",
          name: "Tools & Visual Diff",
          badge: "jiku CLI · LSP · Zero-React SVG",
          summary:
            "1-command Pure Rust native CLI, Node 22+ CLI, zero-React SVG visual diffs, GitHub Action @v2, and interactive LSP.",
          details: ["1-Command CLI", "OpenAPI / SQL Drift", "Zero-React SVG"],
          docSlug: "tooling",
        },
      ] as readonly LayerInfo[],
      catalogTitle: "All 6 Standard Blocks (generated from blockManifest)",
      catalogLead:
        "Generated from one manifest—kept mechanically synced with JSON Schema, lowering docs, 3-way merge, and SVG rendering.",
      filterAll: "All",
      packLabels: {
        core: "core (4)",
        contracts: "contracts (2)",
      },
      loweringLabels: {
        nested_map: "nested_map",
        diagram_matrix: "diagram_matrix",
      },
      mergeLabel: "Element merge",
      viewCatalogLink: "Browse all 6-block examples",
    },
    quickstart: {
      kicker: "GET STARTED & ECOSYSTEM",
      title: "Import, verify, render visual diffs, and export with one CLI.",
      lead: "Ships standalone Pure Rust binaries, Node.js 22+ / Bun, WASM, and GitHub Action @v2.",
      installTitle: "1-Command Quick Start",
      codeTitle: "Validate, replay test oracles & export in TypeScript / WASM",
      copyLabel: "Copy",
      copiedLabel: "Copied",
      toolingCards: [
        {
          title: "Pure Rust & WASM Single Source of Truth",
          entry: "@jiku-lang/jiku/wasm · native/jiku-core · jiku-engine",
          description:
            "Pure Rust workspace compiled to WASM—shared across native CLI, Node 22+, Bun, Cloudflare Workers, and browsers.",
          code: "curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh",
          docSlug: "architecture",
        },
        {
          title: "Declarative Logic, Invariants & 12 Lint Rules",
          entry: "@jiku-lang/jiku/spec-blocks · /lint · /logic",
          description:
            "Verify [invariant #id] reachability, interval decision tables, JSON Schema examples, and acceptance cross-checks in 0 tokens.",
          code: 'import { analyzeStateMachine, extractSpecTestOracle } from "@jiku-lang/jiku/logic";',
          docSlug: "lowering",
        },
        {
          title: "Unified jiku CLI, Visual Diff HTML & GitHub Action",
          entry: "jiku lint · diff --format html · tbd · Action @v2",
          description:
            "Lint Markdown-embedded & .jiku specs, render standalone zero-React visual diff HTML, and post PR behavioral diffs.",
          code: "jiku diff --git main..HEAD --format html -o diff.html specs/",
          docSlug: "ci-integration",
        },
        {
          title: "OpenAPI / SQL Export, Drift & Oracle Runner",
          entry: "@jiku-lang/jiku/exporters · /tools/drift · /tools/oracle-runner",
          description:
            "Export OpenAPI 3.1 & SQL DDL, detect contract drift, check code:// line bounds, and replay test oracles.",
          code: "jiku drift --openapi openapi.json specs/",
          docSlug: "tooling",
        },
        {
          title: "Interactive LSP & Editor Support",
          entry: "jiku lsp · editors/vscode · editors/neovim · tree-sitter-jiku",
          description:
            "Span-accurate diagnostics, completion, hover, go-to-definition, cross-file rename, and VS Code Live Preview.",
          code: "jiku lsp   # VS Code / Neovim language server",
          docSlug: "tooling",
        },
        {
          title: "Zero-React SVG & BlockPack Plugins",
          entry: "@jiku-lang/jiku/visual · /plugin · /tools/extension-validators",
          description:
            "Zero-dependency pure SVG state/decision diagrams and pluggable JikuBlockPack / JSON Schema extension validation.",
          code: 'import { renderStateMachineSvg } from "@jiku-lang/jiku/visual";',
          docSlug: "architecture",
        },
      ] as readonly ToolingCard[],
    },
    featuredExamples: {
      kicker: "LIVE RENDERED EXAMPLES",
      title: "Real specifications verified and rendered by Jiku itself",
      lead: "Compiled from real .jiku and Markdown files during site build with zero-React SVG rendering.",
      viewAll: "Browse all examples",
      openHtml: "Open HTML",
      editInPlayground: "Open in Playground",
    },
    cta: {
      title: "Bridge natural language and code with verifiable specifications.",
      lead: "Try 0-token verification right in the WASM Playground or install the native CLI in 1 command.",
      primary: "Open Playground",
      secondary: "View on GitHub",
    },
    playground: {
      title: "Jiku Playground",
      lead: "Import Markdown, OpenAPI, or SQL—run 12 deterministic checks, inspect visual behavioral diffs, and extract test oracles via WASM.",
      presetLabel: "Preset",
      formatBtn: "Format",
      shareBtn: "Share URL",
      copiedUrl: "URL copied",
      downloadBtn: ".jiku Save",
      tabPreview: "Preview",
      tabDiagnostics: "Diagnostics & Lint",
      tabDiff: "Behavioral Diff",
      tabImport: "Import Bridge",
      tabJson: "Layer 2 JSON",
      tabOracle: "Test Oracle",
      tabExport: "OpenAPI / SQL",
      statusValid: "Valid",
      statusErrors: "Errors",
      statusWarnings: "Warnings",
      statusTbd: "TBD (?)",
      statusBlocks: "Blocks",
      emptyDiagnostics:
        "No syntax errors, schema issues, or design-quality lint warnings.",
      loadingMessage: "Loading Jiku WASM engine...",
      loadingPhases: ["Prose", "Decision Table", "State Flow"] as const,
      loadingExample: "Loading example...",
      editorLabel: "Jiku source editor",
      jumpToLine: "Jump to line",
      copyJson: "Copy JSON",
      copyOutput: "Copy output",
      tbdHeading: "Pending Values (?)",
      lintHeading: "Design Quality & Logic Lint",
      syntaxHeading: "Syntax & Schema Diagnostics",
    },
    examplesPage: {
      title: "Examples Gallery",
      lead: "Compiled at build time from real .jiku and Markdown files—explore 0-token verification and zero-React SVG diagrams.",
      openHtml: "Open Rendered HTML",
      editInPlayground: "Edit in Playground",
      viewSource: "GitHub Source",
      blocksUnit: "blocks",
      catalogBannerTitle: "Cross-Linked Spec Catalog (API / DB / Rules)",
      catalogBannerBody:
        "3 specs—business rules, API contract, and data model—connected via live typed references like &RULE-001#approval.",
      catalogOpenBtn: "Explore Catalog Examples",
    },
    docsPage: {
      title: "Jiku Specification & Guides",
      lead: "Complete v2.0 specification, 4-layer architecture, 6 standard blocks (2 packs) + BlockPack, and Pure Rust/WASM guides.",
      groups: {
        core: "Core Specification (Layer 1–2)",
        catalog: "Blocks & Lowering (Layer 3)",
        operations: "Tooling, Conformance & Ops",
        implementation: "Reference Implementation",
      },
      tocTitle: "On this page",
      onGitHub: "View source on GitHub",
      prevLabel: "Previous",
      nextLabel: "Next",
      readDoc: "Read",
    },
    notFound: {
      code: "404",
      title: "Page not found",
      lead: "The requested URL could not be found. Return to the homepage or browse the specification index.",
      backHome: "Back to Home",
      openPlayground: "Open Playground",
      openDocs: "Browse Specs",
    },
    footer: {
      description:
        "An open-source verifiable Spec IR for 0-token checks, visual diffs, and conflict-free concurrent editing.",
      colLearn: "Documentation",
      colExplore: "Explore",
      colProject: "Project",
      license: "MIT License · Accel-Hack / Jiku",
      builtWith:
        "Every live preview and example page on this site is rendered by @jiku-lang/jiku itself.",
    },
  },
} as const;

export const BLOCK_EN_LABELS: Record<string, string> = {
  markdown: "Markdown Prose",
  table: "Table",
  callout: "Callout",
  links: "Related Links",
  image: "Annotated Image",
  glossary_items: "Glossary",
  disclosure: "Disclosure",
  compare: "Comparison",
  code_tabs: "Code Tabs",
  html: "HTML Mock",
  embedded_diagram: "Embedded Diagram (5 modes)",
  diagram: "Mermaid Diagram",
  screen_flow: "Screen Flow",
  screen_layout: "Screen Layout",
  split_view: "Split View",
  state_transitions: "State Transitions",
  use_case: "Use Case",
  field_definitions: "Field Definitions",
  acceptance_criteria: "Acceptance Criteria",
  decision_table: "Decision Table",
  permission_matrix: "Permission Matrix",
  decision_record: "Decision Record (ADR)",
  open_questions: "Open Questions",
  checklist: "Checklist",
  api_operation: "HTTP API Operation",
  data_model: "Data Model (ER)",
  error_definition: "Error Definitions",
  event_contract: "Event Contract",
  config_definitions: "Config Definitions",
  runbook: "Runbook",
  slo_targets: "SLO Targets",
  requirements: "Requirements",
  architecture: "Architecture & Deployment",
  swimlane: "Swimlane",
  job_flow: "Job & Batch Flow",
  impact_analysis: "Impact Analysis",
  crud_matrix: "CRUD Matrix",
  record_layout: "Record Layout",
  data_flow: "Data Flow",
  report_layout: "Report Layout",
};
