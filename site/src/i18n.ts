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
      title: "ブロックの書き方（標準 40 種）",
      shortTitle: "ブロックの書き方",
      description:
        "base 15 種・software 24 種・embedded 1 種の全標準ブロック記述リファレンス。",
      sourceFile: "spec/blocks.jp.md",
    },
    {
      slug: "lowering",
      group: "catalog",
      title: "変換・カタログ仕様（Lowering）",
      shortTitle: "変換・カタログ仕様",
      description:
        "Layer 1 AST から Layer 2/3 JSON への 4 区分変換規則と設計品質 lint 19 ルール。",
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
        "TypeScript 参照実装・純 Rust Layer 1（jiku-core）・Layer 4 プラグイン・ミューテーションテストと E2E の構成。",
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
      title: "Writing Pages & Blocks (40 Standard Blocks)",
      shortTitle: "Writing Blocks",
      description:
        "Authoring reference for all 40 standard blocks across base (15), software (24), and embedded (1) packs.",
      sourceFile: "spec/blocks.en.md",
    },
    {
      slug: "lowering",
      group: "catalog",
      title: "Lowering & Catalog Semantics",
      shortTitle: "Lowering & Catalog",
      description:
        "Four lowering categories from Layer 1 AST to JSON plus all 19 design-quality lint rules.",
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
        "TypeScript 4-layer map, zero-dependency pure Rust Layer 1 (jiku-core), Layer 4 plugins, mutation testing, and E2E.",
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
      lead: "Jiku（.jiku）は、Markdown の背景説明と宣言的な業務ルール（状態遷移・判定表・権限・API・DB）を 1 ファイルにまとめるオープンソース仕様 IR です。0 トークンの決定論的モデル検査と反例ステップ再生、具体例つきの振る舞い差分を備え、複数人や複数の AI エージェントが並走編集しても壊れず統合できます。",
      ctaPrimary: "Playground で試す",
      ctaSecondary: "作例を見る",
      ctaDocs: "言語仕様を読む",
      stats: [
        { value: "0 Token", label: "決定論的モデル検査 & 衝突検知" },
        { value: "19", label: "設計品質・ロジック Lint ルール" },
        { value: "40", label: "標準仕様ブロック（3 パック）" },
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
      title: "人間が生ソースを読まずに判断でき、複数人・複数 AI で衝突せず並走編集できる。",
      lead: "AI が大量の仕様とコードを生成できる今、ボトルネックは「書くこと」でも「生テキスト差分を目視すること」でもありません。複数人や複数エージェントが同時に触っても壊れない構造と、変更による振る舞いの変化を 0 トークンで証明・提示する体験が要になります。",
      diffCaption: "WF-001.jiku — 並走編集しやすい 1 事実 1 行の遷移定義",
      beforeNote: "差し戻し後は出口遷移なし（モデル検査がデッドロック反例を検出）",
      afterNote: "1 事実の追加だけで自動マージしやすく、デッドロック解消と振る舞い差分を即座に検証",
      viewExample: "経費申請の仕様書カタログを開く",
      pillars: [
        {
          tag: "0-Token Verify",
          title: "決定論的モデル検査 & 反例ステップ再生",
          body: "確率的な LLM チェックに頼らず、多軸状態遷移のデッドロック・禁止状態 [invariant #id] 違反・判定表の衝突と閉ドメイン網羅漏れを 19 ルールで 0 トークン検出。最短の反例経路を図表上でステップ再生し、実装へリプレイできるテストオラクルを出力します。",
        },
        {
          tag: "Behavioral Diff",
          title: "生コードを読まずに判断できる振る舞い提示",
          body: "人間が構文 diff を 1 行ずつ追う代わりに、「どの具体入力で結果が変わるか」「どのデッドロックが解消されたか」を PR 向けテーブルで自動提示。What-If 判定シミュレーターと衝突インスペクターで 10 秒で妥当性を確認できます。",
        },
        {
          tag: "Concurrent Merge",
          title: "複数人・複数 AI でも衝突しない並走編集構造",
          body: "インデント 0・1 事実 1 行・正規形・不変 #id・要素レベル 3-Way マージを採用。複数のメンバーや AI エージェントが同時にルール修正・改題・並べ替えを行っても、空白コンフリクトや参照リンク切れを起こさず安全に統合できます。",
        },
        {
          tag: "Standard Bridge",
          title: "Markdown / OpenAPI / SQL / コードと双方向ブリッジ",
          body: "全面移行は不要です。既存の Markdown に ```jiku ブロックを部分埋め込みして jiku import で取り込み、OpenAPI 3.1・SQL DDL・テストオラクルを出力。jiku drift と code:// 行範囲検証で実装との乖離を継続検知します。",
        },
      ],
    },
    formats: {
      kicker: "BRIDGE WITH STANDARD FORMATS",
      title: "既存の Markdown・OpenAPI・SQL・JSON と共存し、検証の溝を埋める",
      lead: "Jiku は既存標準を置き換えるのではなく、自然言語の散文と実装契約のあいだにある「検証・提示・並走編集」のギャップを埋める仕様 IR です。",
      items: [
        {
          id: "jiku",
          name: "Jiku（仕様 IR）",
          lang: "jiku",
          snippet:
            '[[state_transitions #states]] "業務上の状態"\nmode = single\ninitial = "下書き"\nterminal = ["承認済み"]\n"下書き" -> "申請中" : "申請者が提出"\n"差し戻し" -> "申請中" : "申請者が修正して再提出"',
          useCase: "0 トークン検証・振る舞い提示・並走編集",
          summary:
            "背景の Markdown と検証可能な業務ルールを 1 原稿に統合。複数人／複数 AI の 3-Way マージ、デッドロック／衝突検査、反例ステップ再生、OpenAPI・SQL DDL・テストオラクル出力まで完結。",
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
            "文章の流れで読ませるのに最適。普段どおり Markdown で書きつつ、壊れやすいルールだけを ```jiku で埋め込めば jiku import で検証済みブロックへ自動昇格できます。",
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
            "インデント依存のため複数人・複数 AI の並走編集でマージ競合が広がりやすい。OpenAPI 3.1 とは jiku import / export / drift で双方向同期できます。",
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
            "設定ファイルには明快ですが、null や複数行テーブルの制約があり、状態遷移・判定表・ER 関係・型付き参照の記述には冗長になります。",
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
            "機械処理に最適ですがコメント不可で複数人編集には不向き。Jiku は Layer 2 で 100% 決定論的に JSON Schema 準拠の JSON へ変換できます。",
          specLabel: "RFC 8259",
          specHref: "https://www.rfc-editor.org/rfc/rfc8259",
        },
      ] as readonly FormatComparisonItem[],
    },
    architecture: {
      kicker: "4 LAYERS + 40 STANDARD BLOCKS",
      title: "小さく凍結された核と、40 種の標準ブロックカタログ",
      lead: "Jiku の言語仕様は厳格な 4 層 + 外部語彙レジストリで構成されています。コア構文（Layer 1）はわずか 4 種の汎用文に凍結され、TypeScript 参照実装に加えてゼロ依存・純 Rust 実装（jiku-core）でも 100% 適合テストを実証しています。",
      layers: [
        {
          number: "L1",
          name: "Core Syntax",
          badge: "4 汎用文に凍結 · TS & Pure Rust",
          summary:
            "property・edge（-> / --）・pipe_row・pipe_sep の 4 プリミティブのみ。ドメイン語彙ゼロで字句解析・正規形・意味差分を完結。ゼロ依存の純 Rust クレート jiku-core も適合テスト 100% 準拠。",
          details: ["Zero-Indent", "Canonical Format", "Pure Rust jiku-core"],
          docSlug: "grammar",
        },
        {
          number: "L2",
          name: "Document Protocol",
          badge: "封筒 + 参照 + 拡張",
          summary:
            "ページメタデータ（version / lang / doc_status）、URI 参照規約（spec:// / ref:// / code://）、独自拡張ブロック（x-*）の契約を規定。",
          details: ["SpecDocument JSON", "x-* Extensions", "JSON Schema"],
          docSlug: "lowering",
        },
        {
          number: "L3",
          name: "Standard Block Catalog",
          badge: "base 15 · software 24 · embedded 1",
          summary:
            "パック間依存ゼロの 40 標準ブロックと 60 種のクラウドサービス語彙。状態不変条件 [invariant #id]・判定表ドメイン／複数値セル・API Schema 検証を含む 19 種の設計品質 lint を搭載。",
          details: ["State Invariants", "Condition Domains", "19 Lint Rules"],
          docSlug: "blocks",
        },
        {
          number: "L4",
          name: "Tools & Renderer",
          badge: "jiku CLI · LSP · Plugins · Rust",
          summary:
            "統合 jiku CLI（import / lint / diff / tbd / export / drift / build / playground）、全 LSP 連携＋VS Code ライブプレビュー／Neovim／Tree-sitter、実行可能オラクルランナー、x- プラグインフック、Rust jiku-lint。",
          details: ["Unified jiku CLI", "OpenAPI / SQL Drift", "x-* Plugins"],
          docSlug: "tooling",
        },
      ] as readonly LayerInfo[],
      catalogTitle: "標準 40 ブロック一覧（blockManifest 直結）",
      catalogLead:
        "すべてのブロックは単一の正本マニフェストから生成され、JSON Schema・変換仕様・3-way マージ・レンダラーと自動で整合します。",
      filterAll: "すべて",
      packLabels: {
        base: "base（汎用 15）",
        software: "software（設計 24）",
        embedded: "embedded（組込 1）",
      },
      loweringLabels: {
        flat: "flat",
        item_list: "item_list",
        nested_map: "nested_map",
        diagram_matrix: "diagram_matrix",
      },
      mergeLabel: "要素マージ",
      viewCatalogLink: "全 40 種のレンダリング作例を見る",
    },
    quickstart: {
      kicker: "GET STARTED & ECOSYSTEM",
      title: "取り込み・0 トークン検証・振る舞い差分・契約出力をひとつの CLI で。",
      lead: "統合 jiku CLI で既存 Markdown（埋め込み ```jiku 含む）／OpenAPI／SQL の取り込み、0 トークン検証、具体例つきの振る舞い差分、TBD ゲート、契約ドリフト検知、対話型サイト生成まで一気通貫。さらに LSP・VS Code／Neovim／Tree-sitter・Layer 4 x- プラグイン・純 Rust jiku-core まで揃っています。",
      installTitle: "統合 jiku CLI クイックスタート",
      codeTitle: "TypeScript から検証・テストオラクル実行・契約出力",
      copyLabel: "コピー",
      copiedLabel: "コピー済み",
      toolingCards: [
        {
          title: "コア構文 & 純 Rust jiku-core",
          entry: "@jiku-lang/jiku/core · native/jiku-core",
          description:
            "TypeScript（parseJikuCore / diffJikuAst）に加え、外部依存ゼロの純 Rust Layer 1 クレート jiku-core を同梱。全コア適合テスト（valid / invalid / diff）に 100% 準拠。",
          code: "cargo test --locked --manifest-path native/Cargo.toml -p jiku-core",
          docSlug: "grammar",
        },
        {
          title: "宣言的ロジック・不変条件 & 19 Lint",
          entry: "@jiku-lang/jiku/spec-blocks · /lint · /logic",
          description:
            "状態不変条件 [invariant #id]、判定表 condition_domains・複数値セル、API/Event JSON Schema 例検証、用語集禁止語まで 19 ルールで検証。",
          code: 'import { analyzeStateMachine, extractSpecTestOracle } from "@jiku-lang/jiku/logic";',
          docSlug: "lowering",
        },
        {
          title: "統合 jiku CLI・取込・ビジュアル差分 HTML・静的サイト",
          entry: "jiku import · lint · diff --format html · tbd · build",
          description:
            "既存 Markdown（埋め込み ```jiku 含む）／OpenAPI／SQL の取り込み、図表・判定表・権限表のビジュアル差分 HTML と PR 向け Markdown 行動差分、tbd --strict ゲート、静的 HTML サイトを生成。",
          code: "bun x jiku diff --git main..HEAD --format html -o diff.html",
          docSlug: "ci-integration",
        },
        {
          title: "OpenAPI / SQL 出力・ドリフト検知・オラクル実行",
          entry: "@jiku-lang/jiku/exporters · /tools/drift · /tools/oracle-runner",
          description:
            "仕様から OpenAPI 3.1・SQL DDL（Postgres/MySQL/SQLite）を出力し、外部契約との乖離検知・code:// 行範囲検証・実装関数へのテストオラクル直接リプレイを実行。",
          code: "bun x jiku drift --openapi openapi.json specs/",
          docSlug: "tooling",
        },
        {
          title: "インタラクティブ LSP・VS Code・Neovim・Tree-sitter",
          entry: "jiku lsp · editors/vscode · editors/neovim · tree-sitter-jiku",
          description:
            "正確な行/列 span 付き診断・補完・ホバー・定義ジャンプ・参照検索・クロスファイルリネーム・アウトラインに加え、VS Code ライブプレビューと純 L1 シンタックスを提供。",
          code: "bun x jiku lsp   # VS Code / Neovim 言語サーバー",
          docSlug: "tooling",
        },
        {
          title: "React レンダラー & Layer 4 x- 拡張プラグイン",
          entry: "@jiku-lang/jiku/renderer · /tools/extension-validators",
          description:
            "DocumentView の extensionRenderers（R-2 安全フォールバック付き）と lintSources の JSON Schema 拡張バリデータで、独自 x-* ブロックを安全に拡張可能。",
          code: 'import { createJsonSchemaExtensionValidator } from "@jiku-lang/jiku/tools/extension-validators";',
          docSlug: "architecture",
        },
      ] as readonly ToolingCard[],
    },
    featuredExamples: {
      kicker: "LIVE RENDERED EXAMPLES",
      title: "本物の Jiku レンダラーで生成した実作例",
      lead: "モック画像ではなく、このサイトのビルド時に @jiku-lang/jiku 自身で .jiku ファイルから生成した対話型 HTML です。開いて図表の探索・シミュレーター・文書間リンクを体験できます。",
      viewAll: "全作例ギャラリーを見る",
      openHtml: "HTML を開く",
      editInPlayground: "Playground で開く",
    },
    cta: {
      title: "仕様書を、読んで・比較して・検証できるテキストへ。",
      lead: "インストール不要のブラウザ Playground で今すぐ書き心地を試せます。",
      primary: "Playground を開く",
      secondary: "GitHub リポジトリ",
    },
    playground: {
      title: "Jiku Playground",
      lead: "Markdown（埋め込み ```jiku 含む）・OpenAPI・SQL DDL の取り込み、19 種の 0 トークン決定論的検証、反例ステップ再生、ライブ振る舞い差分（Behavioral Diff）、テストオラクル抽出までブラウザ上で即座に体験できます。",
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
      loadingMessage: "Jiku エンジンを読み込み中...",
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
      lead: "すべてのページはビルド時にリポジトリ内の実際の .jiku ファイルから @jiku-lang/jiku でレンダリングされています。対話型シミュレーター、画面遷移探索、文書間リンクをそのまま操作できます。",
      openHtml: "レンダリング HTML を開く",
      editInPlayground: "Playground で編集",
      viewSource: "GitHub 原稿",
      blocksUnit: "ブロック",
      catalogBannerTitle: "経費精算 12 文書仕様書カタログ（文書間リンク対応）",
      catalogBannerBody:
        "同じ経費承認操作をワークフロー・ユースケース・業務ルール・画面・API・DB・エラー・バッチ・イベント・非機能・運用・テストの 12 文書で記述。&RULE-001#approval のような型付き参照をクリックして文書間を自由に行き来できます。",
      catalogOpenBtn: "CATALOG.html から探索を始める",
    },
    docsPage: {
      title: "Jiku 仕様書・ドキュメント",
      lead: "言語仕様（v1.0）・4 層レイヤー設計・40 標準ブロック・変換と lint・ツール連携・参照実装アーキテクチャのすべてを日本語と英語で公開しています。",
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
        "自然言語とコードをつなぎ、0 トークン検証・振る舞い提示・複数人／複数 AI での並走編集を支えるオープンソース仕様 IR。",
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
      lead: "Jiku (.jiku) is an open-source specification IR that pairs Markdown rationale with declarative business rules (state machines, decision tables, permissions, APIs, and schemas). Catch deadlocks, invariant violations, and rule conflicts in 0 tokens, review concrete behavioral diffs instead of raw syntax, and merge concurrent edits from teams and AI agents cleanly.",
      ctaPrimary: "Try the Playground",
      ctaSecondary: "Browse Examples",
      ctaDocs: "Read the Spec",
      stats: [
        { value: "0 Token", label: "Deterministic model & rule checks" },
        { value: "19", label: "Design & logic lint rules" },
        { value: "40", label: "Standard spec blocks (3 packs)" },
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
      title: "Review concrete behavior instead of raw syntax—and merge concurrent team & AI edits cleanly.",
      lead: "Now that AI can generate huge specs and code in seconds, the bottleneck isn't reading raw text diffs—it's letting multiple engineers and AI agents edit concurrently without collisions while proving behavioral changes in 0 tokens.",
      diffCaption: "WF-001.jiku — One-fact-per-line transition designed for conflict-free merging",
      beforeNote: "Returned claims have no exit transition (model checker flags a deadlock counterexample)",
      afterNote:
        "Adding one fact auto-merges cleanly, resolves the deadlock, and updates behavioral diffs immediately",
      viewExample: "Open the 12-document Expense Spec Catalog",
      pillars: [
        {
          tag: "0-Token Verify",
          title: "0-Token Model Checking & Counterexample Replay",
          body: "Instead of probabilistic LLM checks, Jiku deterministically catches multi-axis deadlocks, forbidden [invariant #id] violations, decision-table conflicts, and closed-domain gaps across 19 rules—replaying shortest counterexamples step-by-step on diagrams and exporting executable test oracles.",
        },
        {
          tag: "Behavioral Diff",
          title: "Review Concrete Behavior, Not Raw Syntax",
          body: "Skip hand-reading raw syntax diffs. jiku diff turns edits into PR-ready tables of exact inputs whose outcomes changed and deadlocks resolved—paired with interactive What-If simulators and conflict inspectors so reviewers verify intent in seconds.",
        },
        {
          tag: "Concurrent Merge",
          title: "Conflict-Free Multi-Person & Multi-Agent Editing",
          body: "Zero-indent framing, one-fact-per-line canonical formatting, immutable #id anchors, and element-level 3-way merge let multiple engineers and AI agents edit rules, rename headings, and reorder blocks concurrently without whitespace conflicts or broken links.",
        },
        {
          tag: "Standard Bridge",
          title: "Bidirectional Bridge with Markdown, OpenAPI & SQL",
          body: "No big-bang rewrite needed. Embed ```jiku blocks inside existing Markdown files and lift them with jiku import, export deterministic OpenAPI 3.1 and SQL DDL, and catch implementation drift via jiku drift and code:// checks.",
        },
      ],
    },
    formats: {
      kicker: "BRIDGE WITH STANDARD FORMATS",
      title: "Coexist with Markdown, OpenAPI, SQL, and JSON—bridge the verification gap",
      lead: "Jiku doesn't ask you to abandon standard formats. It bridges the gap between free-form prose and runtime contracts with 0-token verification, behavioral presentation, and conflict-free concurrent editing.",
      items: [
        {
          id: "jiku",
          name: "Jiku (Spec IR)",
          lang: "jiku",
          snippet:
            '[[state_transitions #states]] "Approval States"\nmode = single\ninitial = "Draft"\nterminal = ["Approved"]\n"Draft" -> "Pending" : "Employee submits"\n"Returned" -> "Pending" : "Employee edits and resubmits"',
          useCase: "0-token verification, behavioral review & concurrent editing",
          summary:
            "Pairs Markdown rationale with verifiable rules in one file. Supports multi-person/AI 3-way merge, deadlock & conflict checks, counterexample step replay, and OpenAPI, SQL DDL, and test-oracle export.",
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
            "Great for human prose. Keep writing in Markdown and embed ```jiku blocks only for fragile logic—jiku import lifts them directly into verified Jiku blocks.",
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
            "Indentation-sensitive hierarchies amplify merge conflicts when multiple people or AI agents edit concurrently. Sync bidirectionally with OpenAPI 3.1 via jiku import, export, and drift.",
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
            "Clean for flat key-value settings, but lacks null and multiline inline tables, making state graphs, decision tables, ER relationships, and typed references verbose.",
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
            "Ideal for APIs and tooling, but lacks comments and ergonomic collaborative editing. Every Jiku page lowers 100% losslessly to schema-validated JSON at Layer 2.",
          specLabel: "RFC 8259",
          specHref: "https://www.rfc-editor.org/rfc/rfc8259",
        },
      ] as readonly FormatComparisonItem[],
    },
    architecture: {
      kicker: "4 LAYERS + 40 STANDARD BLOCKS",
      title: "A tiny frozen core, backed by 40 standard specification blocks",
      lead: "Jiku enforces strict 4-layer separation plus an external Cloud Service Registry. Layer 1 freezes just 4 domain-free statement primitives—proven across both the TypeScript reference implementation and the zero-dependency pure Rust jiku-core crate.",
      layers: [
        {
          number: "L1",
          name: "Core Syntax",
          badge: "4 frozen primitives · TS & Pure Rust",
          summary:
            "Only property, edge (-> / --), pipe_row, and pipe_sep. Zero domain vocabulary; handles lexing, lossless comments, canonical formatting, and AST diff—verified 100% in both TypeScript and pure Rust (jiku-core).",
          details: ["Zero-Indent", "Canonical Format", "Pure Rust jiku-core"],
          docSlug: "grammar",
        },
        {
          number: "L2",
          name: "Document Protocol",
          badge: "Envelope + Refs + x-*",
          summary:
            "Defines page metadata (version, lang, doc_status), URI reference contracts (spec://, ref://, code://), and namespaced x-* extension blocks.",
          details: ["SpecDocument JSON", "x-* Extensions", "JSON Schema"],
          docSlug: "lowering",
        },
        {
          number: "L3",
          name: "Standard Block Catalog",
          badge: "base 15 · software 24 · embedded 1",
          summary:
            "40 blocks across three zero-cross-dependency packs plus 60 cloud service icons, state invariants ([invariant #id]), closed decision-table domains & multi-value cells, JSON Schema payload checks, and 19 lint rules.",
          details: ["State Invariants", "Condition Domains", "19 Lint Rules"],
          docSlug: "blocks",
        },
        {
          number: "L4",
          name: "Tools & Renderer",
          badge: "jiku CLI · LSP · Plugins · Rust",
          summary:
            "Unified jiku CLI (import, lint, diff, tbd, export, drift, build, playground), interactive LSP + VS Code Live Preview / Neovim / Tree-sitter, executable oracle runner, x- extension plugins, and native Rust jiku-lint.",
          details: ["Unified jiku CLI", "OpenAPI / SQL Drift", "x-* Plugins"],
          docSlug: "tooling",
        },
      ] as readonly LayerInfo[],
      catalogTitle: "All 40 Standard Blocks (generated from blockManifest)",
      catalogLead:
        "Every entry is derived directly from Jiku's single-source-of-truth manifest—kept mechanically in sync with JSON Schema, lowering docs, 3-way merge, and the renderer.",
      filterAll: "All",
      packLabels: {
        base: "base (15)",
        software: "software (24)",
        embedded: "embedded (1)",
      },
      loweringLabels: {
        flat: "flat",
        item_list: "item_list",
        nested_map: "nested_map",
        diagram_matrix: "diagram_matrix",
      },
      mergeLabel: "Element merge",
      viewCatalogLink: "Open the 40-block rendered catalog",
    },
    quickstart: {
      kicker: "GET STARTED & ECOSYSTEM",
      title: "Import, verify, diff behavior, export contracts, and publish with one CLI.",
      lead: "Use the unified jiku CLI to import existing Markdown/OpenAPI/SQL, run 0-token logic lint, compute concrete behavioral Git diffs, enforce strict TBD gates, check contract drift, and publish interactive docs—backed by LSP, VS Code/Neovim/Tree-sitter, Layer 4 x- plugins, and pure Rust jiku-core.",
      installTitle: "Unified jiku CLI Quick Start",
      codeTitle: "Validate, replay test oracles & export in TypeScript",
      copyLabel: "Copy",
      copiedLabel: "Copied",
      toolingCards: [
        {
          title: "Core Syntax & Pure Rust jiku-core",
          entry: "@jiku-lang/jiku/core · native/jiku-core",
          description:
            "Alongside TypeScript (parseJikuCore / diffJikuAst), native/jiku-core implements Layer 1 in zero-dependency pure Rust passing 100% of core conformance fixtures (valid, invalid, diff).",
          code: "cargo test --locked --manifest-path native/Cargo.toml -p jiku-core",
          docSlug: "grammar",
        },
        {
          title: "Declarative Logic, Invariants & 19 Lint Rules",
          entry: "@jiku-lang/jiku/spec-blocks · /lint · /logic",
          description:
            "Verify state-machine [invariant #id] reachability, closed condition_domains & multi-value cells, API/Event JSON Schema examples, and cross-page glossary terms across 19 rules.",
          code: 'import { analyzeStateMachine, extractSpecTestOracle } from "@jiku-lang/jiku/logic";',
          docSlug: "lowering",
        },
        {
          title: "Unified jiku CLI, Import, Visual Diff HTML & Static Site",
          entry: "jiku import · lint · diff --format html · tbd · build",
          description:
            "Import Markdown (with embedded ```jiku blocks), OpenAPI, or SQL DDL; generate standalone visual HTML diffs (SVG + tables + matrices) and PR Markdown behavioral diffs, tbd --strict CI gates, and searchable multi-page HTML sites.",
          code: "bun x jiku diff --git main..HEAD --format html -o diff.html",
          docSlug: "ci-integration",
        },
        {
          title: "OpenAPI / SQL Export, Drift & Oracle Runner",
          entry: "@jiku-lang/jiku/exporters · /tools/drift · /tools/oracle-runner",
          description:
            "Export deterministic OpenAPI 3.1 and SQL DDL (Postgres/MySQL/SQLite), detect contract drift, verify code:// line bounds, and replay extracted test oracles against live code.",
          code: "bun x jiku drift --openapi openapi.json specs/",
          docSlug: "tooling",
        },
        {
          title: "Interactive LSP, VS Code, Neovim & Tree-sitter",
          entry: "jiku lsp · editors/vscode · editors/neovim · tree-sitter-jiku",
          description:
            "Full span-accurate diagnostics, completion, hover, definition, references, cross-file rename, and outline—plus VS Code Live Preview and pure Layer 1 TextMate/Tree-sitter/Vim grammars.",
          code: "bun x jiku lsp   # VS Code / Neovim language server",
          docSlug: "tooling",
        },
        {
          title: "React Renderer & Layer 4 x- Extension Plugins",
          entry: "@jiku-lang/jiku/renderer · /tools/extension-validators",
          description:
            "Customize rendering via DocumentView extensionRenderers (preserving R-2 safe fallback) and enforce custom x-* schemas with createJsonSchemaExtensionValidator.",
          code: 'import { createJsonSchemaExtensionValidator } from "@jiku-lang/jiku/tools/extension-validators";',
          docSlug: "architecture",
        },
      ] as readonly ToolingCard[],
    },
    featuredExamples: {
      kicker: "LIVE RENDERED EXAMPLES",
      title: "Real specifications verified and rendered by Jiku itself",
      lead: "Not static mockups—every example below is verified and rendered from its real .jiku source using @jiku-lang/jiku during site build. Explore counterexample replay, interactive simulators, and cross-document references.",
      viewAll: "Browse all examples",
      openHtml: "Open HTML",
      editInPlayground: "Open in Playground",
    },
    cta: {
      title: "Bridge natural language and code with verifiable specifications.",
      lead: "Import Markdown/OpenAPI/SQL or try 0-token verification & behavioral diffs right in your browser.",
      primary: "Open Playground",
      secondary: "View on GitHub",
    },
    playground: {
      title: "Jiku Playground",
      lead: "Import existing Markdown (including embedded ```jiku blocks), OpenAPI, or SQL DDL—then run 19 deterministic 0-token checks, step-replay counterexamples, inspect live behavioral diffs, and extract test oracles directly in your browser.",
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
      loadingMessage: "Loading Jiku engine...",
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
      lead: "Every page is compiled at build time from real .jiku files in the repository using @jiku-lang/jiku. Explore interactive simulators, counterexample replay, ER diagrams, screen flows, and cross-document references.",
      openHtml: "Open Rendered HTML",
      editInPlayground: "Edit in Playground",
      viewSource: "GitHub Source",
      blocksUnit: "blocks",
      catalogBannerTitle: "12-Document Expense Approval Catalog (Cross-Linked)",
      catalogBannerBody:
        "The same approval operation specified from 12 perspectives—workflow, use case, business rules, UI, API, DB, errors, batch job, events, NFR, runbook, and tests—connected via live typed references like &RULE-001#approval.",
      catalogOpenBtn: "Explore from CATALOG.html",
    },
    docsPage: {
      title: "Jiku Specification & Guides",
      lead: "Complete v1.0 language specification, 4-layer architecture, 40-block authoring reference, lowering & lint rules, tooling contracts, and reference implementation guides in English and Japanese.",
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
        "An open-source verifiable specification IR bridging natural language, 0-token logic checks, and conflict-free concurrent editing.",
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
