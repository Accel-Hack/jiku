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
        "Layer 1 AST から Layer 2/3 JSON への変換規則と設計品質 lint 17 ルール。",
      sourceFile: "spec/lowering.jp.md",
    },
    {
      slug: "semantics",
      group: "catalog",
      title: "形式意味論と検証証明書（Semantics）",
      shortTitle: "形式意味論・証明書",
      description:
        "記号判定表分割・時相不変条件（ROBDD/CTL）・クロスブロック証明・CEGIS 修復・SHA-256 検証証明書の規範仕様。",
      sourceFile: "spec/semantics.jp.md",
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
      slug: "embedding-editor",
      group: "operations",
      title: "ビジュアルエディタ組み込みガイド",
      shortTitle: "エディタ組み込み",
      description:
        "フレームワーク非依存の Web Components（<jiku-block-editor> / <jiku-spec-editor>）と Headless API を外部サービスへ組み込む手順。",
      sourceFile: "docs/embedding-editor.jp.md",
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
        "Lowering rules from Layer 1 AST to JSON plus all 17 design-quality lint rules.",
      sourceFile: "spec/lowering.en.md",
    },
    {
      slug: "semantics",
      group: "catalog",
      title: "Formal Semantics & Verification Certificates",
      shortTitle: "Formal Semantics",
      description:
        "Normative semantics for symbolic decision tables, ROBDD/CTL temporal invariants, cross-block proofs, CEGIS repairs, and SHA-256 certificates.",
      sourceFile: "spec/semantics.en.md",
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
      slug: "embedding-editor",
      group: "operations",
      title: "Embedding the Visual Editor",
      shortTitle: "Embedding Editor",
      description:
        "Embed framework-agnostic Web Components (<jiku-block-editor> / <jiku-spec-editor>) or the headless API into React, Vue, Svelte, or plain HTML.",
      sourceFile: "docs/embedding-editor.en.md",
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
    tagline: "AI時代の仕様検証言語",
    headline: ["何が変わるのか。", "何が壊れるのか。"],
    lead: "AI が変更した仕様で、誰の送料が増えるのか。未決済の注文を出荷できてしまうのか。Markdown に書いたルールを検証し、具体例で示します。",
    motto: "AIが書き、機械が検証し、人が決める。",
    pillars: [
      ["AI-Native", "いつもの文書で提案", "Markdown にルールを一つ追加。固定 ID で AI と人の編集を追えます。"],
      ["Verifiable", "違反を再現", "決済前に出荷できてしまう操作の順序を、LLM を使わずに探します。"],
      ["Reviewable", "影響を判断", "判定や権限が変わる具体例と、比較できなかった範囲を確認します。"],
      ["Executable", "実装と照合", "期待値をテストに渡し、接続した関数が返す結果と比べます。"],
    ],
  },
  en: {
    tagline: "The Specification Language for the AI Era",
    headline: ["See what changes.", "Catch what breaks."],
    lead: "Review AI edits to rules in Markdown. See which customers pay more or which steps let an unpaid order ship.",
    motto: "AI writes. Machines verify. Humans decide.",
    pillars: [
      ["AI-Native", "Propose a rule", "Start in Markdown. Stable IDs keep edits by people and agents traceable."],
      ["Verifiable", "Reproduce a failure", "Find a sequence that lets an unpaid order ship. No LLM is required for checks."],
      ["Reviewable", "Assess the impact", "Inspect changed outcomes, permissions and any inputs that could not be compared."],
      ["Executable", "Test real code", "Send expected results to your tests and compare them with the functions you connect."],
    ],
  },
} as const;
