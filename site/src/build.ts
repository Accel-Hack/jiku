/**
 * Zero-React static site builder for jiku-lang.com.
 * Uses pure TypeScript HTML templating, @jiku-lang/jiku/visual SVG renderers,
 * site/src/mermaid-svg.ts for documentation diagrams, and site/src/site.css.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { blockManifest } from "@jiku-lang/jiku/block-manifest";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import {
  renderDecisionTableSvg,
  renderStateMachineSvg,
} from "@jiku-lang/jiku/visual";
import { EXAMPLE_ENTRIES } from "./examples-catalog";
import {
  renderBehavioralDiffShowcase,
  renderHeroShowcase,
  renderQuickStartConsole,
} from "./home-showcase";
import {
  DOC_ITEMS,
  GITHUB_REPO_URL,
  SITE_ORIGIN,
  alternateLocalePath,
  localePath,
  type Locale,
} from "./i18n";
import { renderHighlightedCodeLines } from "./jiku-highlight";
import { escapeHtml, renderMarkdownDocument } from "./markdown-html";
import { renderMermaidSourceToSvgTemplate } from "./mermaid-svg";

const SITE_ROOT = resolve(import.meta.dir, "..");
const REPO_ROOT = resolve(SITE_ROOT, "..");
const DEFAULT_OUT_DIR = join(SITE_ROOT, "dist");

type ActiveNav = "home" | "playground" | "examples" | "docs" | "none";

type SiteAssets = {
  cssPath: string;
  siteJsPath: string;
  jikuVersion: string;
};

function hashContent(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 10);
}

const ICONS = {
  github: (size = 19) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>`,
  globe: (size = 15) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M2.8 10h14.4"/><path d="M10 2.5a11 11 0 0 1 3 7.5 11 11 0 0 1-3 7.5 11 11 0 0 1-3-7.5 11 11 0 0 1 3-7.5Z"/></svg>`,
  menu: (size = 20) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
  copy: (size = 14) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="1.6"/><path d="M13 7V5.6A1.6 1.6 0 0 0 11.4 4H5.6A1.6 1.6 0 0 0 4 5.6v5.8A1.6 1.6 0 0 0 5.6 13H7"/></svg>`,
  arrowRight: (size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10h11"/><path d="m10.5 5 5 5-5 5"/></svg>`,
  externalLink: (size = 12) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4h5v5"/><path d="M16 4 9 11"/><path d="M14 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/></svg>`,
};

function renderCodeFrame(opts: {
  label: string;
  code: string;
  locale: Locale;
  lang?: string;
}): string {
  const copyLabel = opts.locale === "ja" ? "コピー" : "Copy";
  const copiedLabel = opts.locale === "ja" ? "コピー済み" : "Copied";
  const isJikuHighlight = opts.lang === "jiku" || opts.lang === "markdown";
  const codeBody = isJikuHighlight
    ? `<code class="jk-code">${renderHighlightedCodeLines({
        source: opts.code,
        mode: opts.lang === "markdown" ? "markdown" : "jiku",
      })}</code>`
    : `<code${opts.lang ? ` class="language-${escapeHtml(opts.lang)}"` : ""}>${escapeHtml(opts.code)}</code>`;
  return `<div class="code-frame">
  <div class="code-frame-head">
    <span class="code-frame-label">${escapeHtml(opts.label)}</span>
    <button type="button" class="copy-btn" data-copy-text="${escapeHtml(opts.code)}" data-copied-label="${escapeHtml(copiedLabel)}">${ICONS.copy()}<span>${escapeHtml(copyLabel)}</span></button>
  </div>
  <pre class="code-block${isJikuHighlight ? " is-highlighted" : ""}">${codeBody}</pre>
</div>`;
}

const BLOCK_DESCRIPTIONS: Record<string, { ja: string; en: string }> = {
  state_transitions: {
    ja: "単軸・多軸の状態遷移と禁止不変条件（forbid）。到達不能・デッドロック・不変条件違反を 0 トークン検査。",
    en: "Single- and multi-axis state machines with forbid invariants; checks unreachability, deadlocks, and invariant violations.",
  },
  decision_table: {
    ja: "条件ドメインと結果列の判定表。重複衝突（conflict）と未網羅ギャップ（gap）を決定論的に検出。",
    en: "Condition/outcome decision tables with hit policies; deterministically detects rule conflicts and coverage gaps.",
  },
  permission_matrix: {
    ja: "ロール × 操作の認可マトリクス。PR での権限昇格・剥奪を行動差分で可視化。",
    en: "Role-by-action authorization matrix with behavioral diff highlighting permission escalations and revocations.",
  },
  acceptance_criteria: {
    ja: "シナリオと具体入出力ケース。判定表との矛盾照合とテストオラクル JSON 自動抽出に対応。",
    en: "Executable scenarios and input/output cases cross-checked against decision tables and exported as test oracles.",
  },
  api_operation: {
    ja: "HTTP メソッド・パス・入出力契約。OpenAPI 3.1 YAML へのエクスポートとサンプル整合検証に対応。",
    en: "HTTP endpoints, payloads, and examples with OpenAPI 3.1 export and example schema consistency checks.",
  },
  data_model: {
    ja: "エンティティ・列・主キー・外部キー定義。PostgreSQL DDL への自動エクスポートに対応。",
    en: "Logical/physical tables, columns, primary keys, and foreign keys with PostgreSQL SQL DDL export.",
  },
};

function renderShell(opts: {
  locale: Locale;
  pagePath: string;
  title: string;
  description: string;
  activeNav: ActiveNav;
  assets: SiteAssets;
  body: string;
  extraScripts?: string[];
}): string {
  const isJa = opts.locale === "ja";
  const canonical = `${SITE_ORIGIN}${localePath(opts.locale, opts.pagePath)}`;
  const jaHref = `${SITE_ORIGIN}${localePath("ja", opts.pagePath)}`;
  const enHref = `${SITE_ORIGIN}${localePath("en", opts.pagePath)}`;
  const altHref = alternateLocalePath(opts.locale, opts.pagePath);
  const altLabel = isJa ? "English" : "日本語";
  const navLabels = isJa
    ? {
        overview: "概要",
        playground: "Playground",
        examples: "作例集",
        docs: "ドキュメント",
        menuOpen: "メニューを開く",
        skip: "本文へスキップ",
      }
    : {
        overview: "Overview",
        playground: "Playground",
        examples: "Examples",
        docs: "Docs",
        menuOpen: "Toggle menu",
        skip: "Skip to content",
      };

  const navClass = (nav: ActiveNav, base: string) =>
    opts.activeNav === nav ? `${base} is-active` : base;

  const scripts = [opts.assets.siteJsPath, ...(opts.extraScripts ?? [])]
    .map((src) => `<script type="module" src="${escapeHtml(src)}"></script>`)
    .join("\n");

  return `<!doctype html>
<html lang="${opts.locale}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.description)}"/>
<link rel="canonical" href="${escapeHtml(canonical)}"/>
<meta property="og:type" content="website"/>
<meta property="og:site_name" content="Jiku"/>
<meta property="og:url" content="${escapeHtml(canonical)}"/>
<meta property="og:title" content="${escapeHtml(opts.title)}"/>
<meta property="og:description" content="${escapeHtml(opts.description)}"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="theme-color" content="#2449B9"/>
<link rel="icon" href="/assets/jiku-icon.svg" type="image/svg+xml"/>
<link rel="alternate" hreflang="ja" href="${escapeHtml(jaHref)}"/>
<link rel="alternate" hreflang="en" href="${escapeHtml(enHref)}"/>
<link rel="alternate" hreflang="x-default" href="${escapeHtml(jaHref)}"/>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous"/>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Noto+Sans+JP:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"/>
<link rel="stylesheet" href="${escapeHtml(opts.assets.cssPath)}"/>
</head>
<body data-locale="${opts.locale}">
<a class="skip-link" href="#main-content">${escapeHtml(navLabels.skip)}</a>
<header class="site-header" id="site-header">
  <div class="container header-inner">
    <a class="brand-link" href="${escapeHtml(localePath(opts.locale, "/"))}" aria-label="Jiku Home">
      <img src="/assets/jiku-logo.svg" alt="Jiku" width="84" height="37" decoding="async"/>
    </a>
    <nav class="desktop-nav" aria-label="Primary">
      <a class="${navClass("home", "nav-link")}" href="${escapeHtml(localePath(opts.locale, "/"))}">${escapeHtml(navLabels.overview)}</a>
      <a class="${navClass("playground", "nav-link")}" href="${escapeHtml(localePath(opts.locale, "/playground/"))}">${escapeHtml(navLabels.playground)}</a>
      <a class="${navClass("examples", "nav-link")}" href="${escapeHtml(localePath(opts.locale, "/examples/"))}">${escapeHtml(navLabels.examples)}</a>
      <a class="${navClass("docs", "nav-link")}" href="${escapeHtml(localePath(opts.locale, "/docs/"))}">${escapeHtml(navLabels.docs)}</a>
    </nav>
    <div class="header-actions">
      <a class="lang-switch" href="${escapeHtml(altHref)}" hreflang="${isJa ? "en" : "ja"}" aria-label="${escapeHtml(altLabel)}">
        ${ICONS.globe(14)}
        <span>${escapeHtml(altLabel)}</span>
      </a>
      <a class="gh-link" href="${escapeHtml(GITHUB_REPO_URL)}" target="_blank" rel="noopener noreferrer" aria-label="Jiku on GitHub" title="GitHub">
        ${ICONS.github(19)}
      </a>
      <button type="button" class="mobile-menu-btn" id="mobile-menu-toggle" aria-expanded="false" aria-controls="mobile-nav-drawer" aria-label="${escapeHtml(navLabels.menuOpen)}">
        ${ICONS.menu(20)}
      </button>
    </div>
  </div>
  <div class="mobile-drawer" id="mobile-nav-drawer" hidden>
    <nav class="mobile-nav" aria-label="Mobile navigation">
      <a class="${navClass("home", "mobile-link")}" href="${escapeHtml(localePath(opts.locale, "/"))}">${escapeHtml(navLabels.overview)}</a>
      <a class="${navClass("playground", "mobile-link")}" href="${escapeHtml(localePath(opts.locale, "/playground/"))}">${escapeHtml(navLabels.playground)}</a>
      <a class="${navClass("examples", "mobile-link")}" href="${escapeHtml(localePath(opts.locale, "/examples/"))}">${escapeHtml(navLabels.examples)}</a>
      <a class="${navClass("docs", "mobile-link")}" href="${escapeHtml(localePath(opts.locale, "/docs/"))}">${escapeHtml(navLabels.docs)}</a>
      <div class="mobile-drawer-footer">
        <a class="mobile-sub-link" href="${escapeHtml(altHref)}">${ICONS.globe(15)}<span>${escapeHtml(altLabel)}</span></a>
        <a class="mobile-sub-link" href="${escapeHtml(GITHUB_REPO_URL)}" target="_blank" rel="noopener noreferrer">${ICONS.github(16)}<span>GitHub</span></a>
      </div>
    </nav>
  </div>
</header>
<main id="main-content">${opts.body}</main>
<footer class="site-footer">
  <div class="container">
    <div class="footer-grid">
      <div class="footer-brand">
        <a href="${escapeHtml(localePath(opts.locale, "/"))}" aria-label="Jiku Home">
          <img src="/assets/jiku-logo.svg" alt="Jiku" width="78" height="34" loading="lazy" decoding="async"/>
        </a>
        <p>${
          isJa
            ? "Markdown 埋め込みと単体 .jiku に対応した、Pure Rust + WASM 駆動の 0 トークン決定論的検証・ビジュアル差分 DSL。"
            : "Pure Rust + WASM verifiable specification & visual behavioral-diff DSL for Markdown and standalone .jiku files."
        }</p>
      </div>
      <div class="footer-col">
        <h3>${isJa ? "仕様を学ぶ" : "Learn"}</h3>
        <ul>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/grammar/"))}">${isJa ? "言語仕様（EBNF）" : "Language Syntax"}</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/layers/"))}">${isJa ? "4 層アーキテクチャ" : "4-Layer Architecture"}</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/blocks/"))}">${isJa ? "標準 6 ブロック" : "6 Standard Blocks"}</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/lowering/"))}">${isJa ? "変換・Lint 仕様" : "Lowering & Lint"}</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h3>${isJa ? "試す・見る" : "Explore"}</h3>
        <ul>
          <li><a href="${escapeHtml(localePath(opts.locale, "/playground/"))}">Playground</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/examples/"))}">${isJa ? "作例集" : "Examples"}</a></li>
          <li><a href="/examples/verify-quickstart.html">${isJa ? "クイックスタート作例" : "Verification Quickstart"}</a></li>
          <li><a href="/examples/jiku-showcase.html">${isJa ? "総合ショーケース" : "Jiku Showcase"}</a></li>
        </ul>
      </div>
      <div class="footer-col">
        <h3>${isJa ? "プロジェクト" : "Project"}</h3>
        <ul>
          <li><a href="${escapeHtml(GITHUB_REPO_URL)}" target="_blank" rel="noopener noreferrer">GitHub ${ICONS.externalLink(12)}</a></li>
          <li><a href="${escapeHtml(`${GITHUB_REPO_URL}/releases/latest`)}" target="_blank" rel="noopener noreferrer">${isJa ? "リリース一覧" : "Releases"} ${ICONS.externalLink(12)}</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/ci-integration/"))}">${isJa ? "CI/CD 連携ガイド" : "CI/CD Integration"}</a></li>
          <li><a href="${escapeHtml(localePath(opts.locale, "/docs/architecture/"))}">${isJa ? "参照実装の構成" : "Architecture"}</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <span>Jiku — Verifiable Spec &amp; Visual-Diff DSL (MIT License)</span>
      <span>@jiku-lang/jiku v${escapeHtml(opts.assets.jikuVersion)}</span>
    </div>
  </div>
</footer>
${scripts}
</body>
</html>
`;
}

async function renderHomePage(locale: Locale, assets: SiteAssets): Promise<string> {
  const isJa = locale === "ja";

  const workflowMermaid = isJa
    ? `flowchart LR
  MD["Markdown (.md)<br/>fenced jiku blocks"] --> LINT["jiku lint<br/>0-Token 決定論的検証"]
  JIKU["Standalone (.jiku)<br/>6 標準ブロック + x-"] --> LINT
  LINT --> DIFF["jiku diff --format html<br/>SVG 行動・意味差分"]
  LINT --> BRIDGE["OpenAPI / SQL / Oracle<br/>契約・テスト自動生成"]`
    : `flowchart LR
  MD["Markdown (.md)<br/>fenced jiku blocks"] --> LINT["jiku lint<br/>0-Token Verification"]
  JIKU["Standalone (.jiku)<br/>6 Standard Blocks + x-"] --> LINT
  LINT --> DIFF["jiku diff --format html<br/>SVG Behavioral Diff"]
  LINT --> BRIDGE["OpenAPI / SQL / Oracle<br/>Contracts & Test Oracles"]`;

  const layersMermaid = `flowchart LR
  L4["Layer 4: tools & visual<br/>CLI · LSP · SVG Diff · Action @v2"] --> L3["Layer 3: catalog<br/>Core 4 + Contracts 2 + Packs"]
  L4 --> L1["Layer 1: core<br/>Thin TS Wrapper / Generic AST"]
  L3 --> L2["Layer 2: protocol<br/>Envelope · URI · x- Extensions"]
  L3 --> RUST["Pure Rust + WASM SSOT<br/>jiku-core & jiku-engine → jiku_wasm.wasm"]
  L1 --> RUST`;

  const manifestCards = blockManifest
    .map((entry, idx) => {
      const desc = BLOCK_DESCRIPTIONS[entry.type]?.[locale] ?? "";
      const packClass = entry.pack === "contracts" ? "pack-tag is-contracts" : "pack-tag";
      const packLabel = entry.pack === "contracts" ? "Contracts" : "Core";
      const chips = entry.statements
        .map((st) => `<span class="stmt-chip">${escapeHtml(st)}</span>`)
        .join("");
      return `<article class="catalog-card">
        <div class="catalog-card-top">
          <span class="catalog-num">0${idx + 1}</span>
          <span class="${packClass}">${packLabel}</span>
        </div>
        <h3><code>${escapeHtml(entry.type)}</code></h3>
        <p>${escapeHtml(desc)}</p>
        <div class="stmt-chips">${chips}</div>
      </article>`;
    })
    .join("\n");

  const statsHtml = isJa
    ? `<dl class="hero-metrics">
      <div class="hero-metric"><dt>LLM 推論コスト</dt><dd>0 トークン</dd></div>
      <div class="hero-metric"><dt>単一正本エンジン</dt><dd>Pure Rust + WASM</dd></div>
      <div class="hero-metric"><dt>標準ブロック体系</dt><dd>6 標準 + x- 拡張</dd></div>
      <div class="hero-metric"><dt>描画アーキテクチャ</dt><dd>Zero React · 純 SVG</dd></div>
    </dl>`
    : `<dl class="hero-metrics">
      <div class="hero-metric"><dt>LLM Verification Cost</dt><dd>0 Tokens</dd></div>
      <div class="hero-metric"><dt>Single Engine SSOT</dt><dd>Pure Rust + WASM</dd></div>
      <div class="hero-metric"><dt>Block Architecture</dt><dd>6 Standard + x-</dd></div>
      <div class="hero-metric"><dt>Rendering Stack</dt><dd>Zero React · Pure SVG</dd></div>
    </dl>`;

  const quickStartChecklist = isJa
    ? `<ul class="qs-points">
        <li><strong>5 プラットフォーム単体バイナリ</strong> — macOS / Linux / Windows でランタイム不要</li>
        <li><strong>PR 自動レビュー</strong> — <code>@v2</code> Action が行動差分と Lint 結果をコメント投稿</li>
        <li><strong>ユニバーサル WASM</strong> — Node.js 22+・Bun・ブラウザ・Cloudflare Workers で同一挙動</li>
      </ul>`
    : `<ul class="qs-points">
        <li><strong>5-Platform Native Binary</strong> — zero runtime dependencies on macOS, Linux, and Windows</li>
        <li><strong>Automated PR Reviews</strong> — <code>@v2</code> Action posts behavioral SVG diffs on every pull request</li>
        <li><strong>Universal WASM Engine</strong> — identical semantics across Node 22+, Bun, browsers, and Workers</li>
      </ul>`;

  const body = `
<section class="hero">
  <div class="container">
    <div class="hero-intro">
      <h1>${
        isJa
          ? "Markdown に書ける、<br/>0 トークン検証＆差分 DSL。"
          : "Verifiable specs &amp; visual diffs,<br/>right inside Markdown."
      }</h1>
      <p class="hero-lead">${
        isJa
          ? "状態遷移・判定表・権限・受入基準・API・DB の 6 ブロックを Pure Rust + WASM エンジンで決定論的に検証。矛盾・デッドロック・PR の行動差分を純 SVG で可視化します。"
          : "Embed 6 verifiable spec blocks in Markdown or standalone .jiku files. A Pure Rust + WASM engine catches conflicts, deadlocks, and PR behavioral diffs in 0 tokens—rendered as pure SVG."
      }</p>
      <div class="hero-actions">
        <a class="btn primary btn-lg" href="${escapeHtml(localePath(locale, "/playground/"))}">${isJa ? "Playground で試す" : "Try Playground"} ${ICONS.arrowRight(15)}</a>
        <a class="btn btn-lg" href="${escapeHtml(localePath(locale, "/docs/"))}">${isJa ? "仕様ドキュメント" : "Read Docs"}</a>
        <a class="hero-release-link" href="${escapeHtml(`${GITHUB_REPO_URL}/releases/latest`)}" target="_blank" rel="noopener noreferrer">
          <span class="release-dot" aria-hidden="true"></span>
          <span>v${escapeHtml(assets.jikuVersion)} · MIT · Rust + WASM</span>
          ${ICONS.externalLink(12)}
        </a>
      </div>
    </div>
    ${renderHeroShowcase(locale)}
    ${statsHtml}
  </div>
</section>

<section class="section is-tinted">
  <div class="container">
    <div class="qs-layout">
      <div class="qs-copy">
        <span class="section-eyebrow">Quick Start</span>
        <h2>${isJa ? "1 コマンドで、すぐ検証を始める" : "Start Verifying in 1 Command"}</h2>
        <p class="section-lead">${
          isJa
            ? "既存の Markdown 設計書に <code>\`\`\`jiku</code> ブロックを添えるだけで、ローカル CLI・CI・ブラウザすべてで同一の検証が走ります。"
            : "Add fenced <code>\`\`\`jiku</code> blocks to existing Markdown docs and run the exact same verification locally, in CI, or in the browser."
        }</p>
        ${quickStartChecklist}
      </div>
      <div class="qs-console-wrap">
        ${renderQuickStartConsole(locale)}
      </div>
    </div>
  </div>
</section>

<section class="section">
  <div class="container">
    <div class="section-head">
      <span class="section-eyebrow">Behavioral Diff</span>
      <h2>${isJa ? "行差分ではなく、「振る舞いの差分」をレビューする" : "Review Behavioral Diffs, Not Just Text Lines"}</h2>
      <p class="section-lead">${
        isJa
          ? "テキスト差分では見落としがちなデッドロック解消・遷移追加・禁止状態への回帰を、<code>jiku diff</code> が純 SVG の行動差分として即座に描画します。"
          : "Instead of guessing impact from raw line diffs, <code>jiku diff</code> computes exact added transitions, deadlock changes, and invariant regressions as crisp vector SVG."
      }</p>
    </div>
    ${renderBehavioralDiffShowcase(locale)}
  </div>
</section>

<section class="section is-tinted">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head" style="margin-bottom:0">
        <span class="section-eyebrow">Standard Catalog</span>
        <h2>${isJa ? "仕様の要所だけを捉える標準 6 ブロック" : "6 Standard Blocks, Zero Bloat"}</h2>
        <p class="section-lead">${
          isJa
            ? "曖昧さがバグに直結する 6 領域（Core 4 + Contracts 2）を厳格化し、プロダクト固有の記法は <code>x-</code> 拡張と BlockPack に分離します。"
            : "Strict deterministic verification for the 6 highest-leverage domains (4 Core + 2 Contracts), while domain extensions live cleanly in <code>x-</code> blocks and BlockPacks."
        }</p>
      </div>
      <a class="section-more-link" href="${escapeHtml(localePath(locale, "/docs/blocks/"))}">${isJa ? "全ブロック仕様を見る" : "Explore block specs"} ${ICONS.arrowRight(14)}</a>
    </div>
    <div class="catalog-grid">${manifestCards}</div>
  </div>
</section>

<section class="section">
  <div class="container">
    <div class="section-head-row">
      <div class="section-head" style="margin-bottom:0">
        <span class="section-eyebrow">Architecture</span>
        <h2>${isJa ? "単一の Pure Rust + WASM エンジンで一貫処理" : "One Pure Rust + WASM Engine Everywhere"}</h2>
        <p class="section-lead">${
          isJa
            ? "Markdown / .jiku の解析・モデル検査・SVG 行動差分・OpenAPI/SQL/Oracle 生成を 4 層アーキテクチャで分離しています。"
            : "Parsing, model checking, behavioral SVG diffs, and OpenAPI/SQL/Oracle exports run through a clean 4-layer boundary backed by one Rust + WASM core."
        }</p>
      </div>
      <a class="section-more-link" href="${escapeHtml(localePath(locale, "/docs/layers/"))}">${isJa ? "4 層アーキテクチャを読む" : "Read 4-layer spec"} ${ICONS.arrowRight(14)}</a>
    </div>
    <div class="diagram-stack">
      <figure class="home-diagram-card" data-home-diagram="workflow">
        <div class="diagram-card-head">
          <span><strong class="diagram-index">01</strong> ${isJa ? "検証・行動差分・契約生成パイプライン" : "Verification, Behavioral Diff & Contract Pipeline"}</span>
          <span class="diagram-card-meta">pipeline · flowchart LR</span>
        </div>
        <div class="diagram-card-body">${renderMermaidSourceToSvgTemplate(workflowMermaid)}</div>
      </figure>
      <figure class="home-diagram-card" data-home-diagram="layers">
        <div class="diagram-card-head">
          <span><strong class="diagram-index">02</strong> ${isJa ? "4 層アーキテクチャ + Rust/WASM 単一正本" : "4-Layer Architecture + Rust/WASM SSOT"}</span>
          <span class="diagram-card-meta">dependency direction</span>
        </div>
        <div class="diagram-card-body">${renderMermaidSourceToSvgTemplate(layersMermaid)}</div>
      </figure>
    </div>
  </div>
</section>

<section class="cta-section">
  <div class="container">
    <div class="cta-band">
      <div class="cta-copy">
        <h2>${isJa ? 'ブラウザで、<span class="nowrap">0 トークン</span>検証を今すぐ体験。' : "Experience 0-Token Verification in Your Browser."}</h2>
        <p>${
          isJa
            ? "インストール不要。Pure Rust + WASM エンジンがブラウザ上で直接動き、矛盾検知・純 SVG 描画・OpenAPI/SQL 生成まで試せます。"
            : "No setup required. Run the Pure Rust + WASM engine locally in your browser to test lint checks, live SVG diagrams, and OpenAPI/SQL exports."
        }</p>
      </div>
      <div class="cta-actions">
        <a class="btn cta-btn-primary btn-lg" href="${escapeHtml(localePath(locale, "/playground/"))}">${isJa ? "Playground を開く" : "Open Playground"} ${ICONS.arrowRight(15)}</a>
        <a class="btn cta-btn-ghost btn-lg" href="${escapeHtml(localePath(locale, "/examples/"))}">${isJa ? "作例集を見る" : "Browse Examples"}</a>
      </div>
    </div>
  </div>
</section>`;

  return renderShell({
    locale,
    pagePath: "/",
    title: isJa ? "Jiku v2 — 検証可能な仕様 & ビジュアル差分 DSL" : "Jiku v2 — Verifiable Spec & Visual-Diff DSL",
    description: isJa
      ? "Markdown 埋め込みと単体 .jiku に対応した Pure Rust + WASM 駆動の 0 トークン決定論的検証・ビジュアル差分 DSL。"
      : "Pure Rust + WASM verifiable spec & visual-diff DSL for Markdown-embedded and standalone .jiku files.",
    activeNav: "home",
    assets,
    body,
  });
}

function renderDocsIndex(locale: Locale, assets: SiteAssets): string {
  const isJa = locale === "ja";
  const cards = DOC_ITEMS[locale]
    .map(
      (item) =>
        `<a class="card" href="${escapeHtml(localePath(locale, `/docs/${item.slug}/`))}"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></a>`,
    )
    .join("\n");
  return renderShell({
    locale,
    pagePath: "/docs/",
    title: isJa ? "ドキュメント — Jiku" : "Documentation — Jiku",
    description: isJa ? "Jiku 言語仕様・設計ガイド一覧" : "Jiku language specifications and guides",
    activeNav: "docs",
    assets,
    body: `<section class="section"><div class="container"><div class="section-head"><span class="section-eyebrow">Documentation</span><h1>${isJa ? "ドキュメント" : "Documentation"}</h1><p class="section-lead">${isJa ? "EBNF 文法・4 層アーキテクチャ・標準 6 ブロック・CI/CD 連携ガイドの公式リファレンス。" : "Official specifications covering EBNF grammar, 4-layer architecture, 6 standard blocks, and CI/CD integration."}</p></div><div class="grid">${cards}</div></div></section>`,
  });
}

async function renderDocPage(
  locale: Locale,
  slug: string,
  assets: SiteAssets,
): Promise<string> {
  const isJa = locale === "ja";
  const items = DOC_ITEMS[locale];
  const current = items.find((d) => d.slug === slug)!;
  const markdown = await readFile(join(REPO_ROOT, current.sourceFile), "utf8");
  const rendered = renderMarkdownDocument(markdown, current.sourceFile, locale);
  const sidebar = `<div class="doc-sidebar-label">${isJa ? "ドキュメント" : "Docs"}</div>${items
    .map(
      (item) =>
        `<a href="${escapeHtml(localePath(locale, `/docs/${item.slug}/`))}" class="${item.slug === slug ? "active" : ""}">${escapeHtml(item.shortTitle)}</a>`,
    )
    .join("")}`;

  const tocHtml =
    rendered.toc.length > 0
      ? `<aside class="doc-toc" aria-label="${isJa ? "目次" : "On this page"}"><div class="doc-toc-title">${isJa ? "このページの内容" : "On this page"}</div><ul>${rendered.toc
          .map(
            (h) =>
              `<li class="level-${h.level}"><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`,
          )
          .join("")}</ul></aside>`
      : "";

  const layoutCls = rendered.toc.length > 0 ? "doc-layout" : "doc-layout no-toc";

  return renderShell({
    locale,
    pagePath: `/docs/${slug}/`,
    title: `${current.title} — Jiku`,
    description: current.description,
    activeNav: "docs",
    assets,
    body: `<div class="container"><div class="${layoutCls}"><aside class="doc-sidebar" aria-label="Documentation sidebar">${sidebar}</aside><article class="doc-article">${rendered.html}</article>${tocHtml}</div></div>`,
  });
}

function renderExamplesIndex(locale: Locale, assets: SiteAssets): string {
  const isJa = locale === "ja";
  const cards = EXAMPLE_ENTRIES.map(
    (ex) =>
      `<a class="card" href="/examples/${escapeHtml(ex.id)}.html"><div><span class="badge">${escapeHtml(ex.category)}</span></div><h3>${escapeHtml(ex.title[locale])}</h3><p>${escapeHtml(ex.summary[locale])}</p></a>`,
  ).join("\n");
  return renderShell({
    locale,
    pagePath: "/examples/",
    title: isJa ? "作例集 — Jiku" : "Examples — Jiku",
    description: isJa
      ? "Jiku v2 標準 6 ブロック・Markdown 埋め込み作例集"
      : "Jiku v2 examples covering all 6 standard blocks and Markdown embedding",
    activeNav: "examples",
    assets,
    body: `<section class="section"><div class="container"><div class="section-head"><span class="section-eyebrow">Examples</span><h1>${isJa ? "作例集" : "Examples"}</h1><p class="section-lead">${isJa ? "Markdown 埋め込み・単体 .jiku・大規模データモデルなど、すべて 0 トークン検証済みの実例です。" : "Verified examples spanning Markdown-embedded specs, standalone .jiku files, and large data models."}</p></div><div class="grid">${cards}</div></div></section>`,
  });
}

async function renderExampleDetailPage(
  entry: (typeof EXAMPLE_ENTRIES)[number],
  assets: SiteAssets,
): Promise<{ html: string; source: string }> {
  const absPath = join(REPO_ROOT, entry.sourcePath);
  const source = await readFile(absPath, "utf8");
  const validated = validateJikuInput(source, { filePath: absPath });
  const warnings = validated.document ? collectSpecLintWarnings(validated.document) : [];

  const visualCards: string[] = [];
  const metaCards: string[] = [];
  for (const block of validated.document?.blocks ?? []) {
    if (block.type === "state_transitions") {
      visualCards.push(`<figure class="svg-showcase-card">
        <div class="diagram-card-head">
          <span>${escapeHtml(block.title)}</span>
          <span class="diagram-card-meta">state_transitions #${escapeHtml(block.id)}</span>
        </div>
        <div class="diagram-card-body">${renderStateMachineSvg(block, { highlightIssues: true })}</div>
      </figure>`);
    } else if (block.type === "decision_table") {
      visualCards.push(`<figure class="svg-showcase-card">
        <div class="diagram-card-head">
          <span>${escapeHtml(block.title)}</span>
          <span class="diagram-card-meta">decision_table #${escapeHtml(block.id)}</span>
        </div>
        <div class="diagram-card-body">${renderDecisionTableSvg(block)}</div>
      </figure>`);
    } else {
      metaCards.push(`<article class="card">
        <div><span class="badge">${escapeHtml(block.type)}</span></div>
        <h3>${escapeHtml(block.title)} <code>#${escapeHtml(block.id)}</code></h3>
      </article>`);
    }
  }

  const visualsSection = visualCards.length
    ? `<div class="visual-showcase-stack" style="margin-bottom:20px">${visualCards.join("\n")}</div>`
    : "";
  const metaSection = metaCards.length
    ? `<div class="grid" style="margin-bottom:28px">${metaCards.join("\n")}</div>`
    : "";

  const html = renderShell({
    locale: "ja",
    pagePath: `/examples/${entry.id}.html`,
    title: `${entry.title.ja} — Jiku`,
    description: entry.summary.ja,
    activeNav: "examples",
    assets,
    body: `<section class="section"><div class="container">
      <p style="margin-bottom:12px"><a href="/examples/">← 作例集へ戻る</a></p>
      <div class="section-head">
        <div style="margin-bottom:8px"><span class="badge ${validated.valid ? "is-ok" : ""}">${validated.valid ? "0-Token Verified" : "Diagnostics"} (${warnings.length} warnings)</span></div>
        <h1>${escapeHtml(entry.title.ja)}</h1>
        <p class="section-lead">${escapeHtml(entry.summary.ja)}</p>
      </div>
      ${visualsSection}
      ${metaSection}
      <div class="section-head" style="margin-top:32px"><h2>ソースコード</h2></div>
      ${renderCodeFrame({
        label: entry.sourcePath,
        code: source,
        locale: "ja",
        lang: entry.sourcePath.endsWith(".md") ? "markdown" : "jiku",
      })}
    </div></section>`,
  });
  return { html, source };
}

function renderPlaygroundPage(
  locale: Locale,
  assets: SiteAssets,
  playgroundJsPath: string,
  wasmPath: string,
): string {
  const isJa = locale === "ja";
  return renderShell({
    locale,
    pagePath: "/playground/",
    title: "Playground — Jiku",
    description: isJa
      ? "ブラウザ内で Jiku 仕様の 0 トークン検証・SVG 可視化・OpenAPI/SQL エクスポートを体験。"
      : "In-browser Jiku Playground for 0-token verification, SVG visualization, and OpenAPI/SQL export.",
    activeNav: "playground",
    assets,
    extraScripts: [playgroundJsPath],
    body: `<section class="section"><div class="container">
      <div class="section-head">
        <span class="section-eyebrow">Interactive Rust + WASM</span>
        <h1>Jiku Playground</h1>
        <p class="section-lead">${
          isJa
            ? "ブラウザ上で Pure Rust + WASM エンジンを直接実行し、0 トークン検証・純 SVG 描画・テストオラクル・OpenAPI/SQL 生成をリアルタイムに確認できます。"
            : "Run the Pure Rust + WASM engine directly in your browser for real-time 0-token verification, pure SVG rendering, test oracles, and OpenAPI/SQL export."
        }</p>
      </div>
      <div id="jiku-playground-root" data-locale="${locale}" data-wasm="${escapeHtml(wasmPath)}"></div>
    </div></section>`,
  });
}

export async function buildSite(outDir: string = DEFAULT_OUT_DIR): Promise<{
  outDir: string;
  pageCount: number;
  exampleCount: number;
}> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, "assets", "v"), { recursive: true });

  const pkgJson = JSON.parse(
    await readFile(join(REPO_ROOT, "package.json"), "utf8"),
  ) as { version?: string };
  const jikuVersion = pkgJson.version ?? "2.0.0";

  // Copy brand SVG assets
  for (const svg of ["jiku-logo.svg", "jiku-logo-dark.svg", "jiku-icon.svg"]) {
    await cp(join(REPO_ROOT, "assets", svg), join(outDir, "assets", svg));
  }

  // Write hashed CSS from site/src/site.css
  const siteCss = await readFile(join(import.meta.dir, "site.css"), "utf8");
  const cssHash = hashContent(siteCss);
  const cssRel = `/assets/v/site.${cssHash}.css`;
  await writeFile(join(outDir, cssRel.slice(1)), siteCss, "utf8");

  // Bundle lightweight site client JS (mobile menu + code copy buttons)
  const siteJsBuilt = await Bun.build({
    entrypoints: [join(import.meta.dir, "site-client.ts")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!siteJsBuilt.success || siteJsBuilt.outputs.length === 0) {
    throw new Error(
      `Site client bundle failed: ${siteJsBuilt.logs.map((l) => l.message).join("; ")}`,
    );
  }
  const siteJsCode = await siteJsBuilt.outputs[0]!.text();
  const siteJsHash = hashContent(siteJsCode);
  const siteJsRel = `/assets/v/site.${siteJsHash}.js`;
  await writeFile(join(outDir, siteJsRel.slice(1)), siteJsCode, "utf8");

  const assets: SiteAssets = {
    cssPath: cssRel,
    siteJsPath: siteJsRel,
    jikuVersion,
  };

  // Write hashed Rust/WASM engine binary
  const wasmBytes = await readFile(join(REPO_ROOT, "wasm", "jiku_wasm.wasm"));
  const wasmHash = hashContent(wasmBytes);
  const wasmRel = `/assets/v/jiku_wasm.${wasmHash}.wasm`;
  await writeFile(join(outDir, wasmRel.slice(1)), wasmBytes);

  // Bundle vanilla-TS playground client
  const bundled = await Bun.build({
    entrypoints: [join(import.meta.dir, "playground-client.ts")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!bundled.success || bundled.outputs.length === 0) {
    throw new Error(
      `Playground bundle failed: ${bundled.logs.map((l) => l.message).join("; ")}`,
    );
  }
  const pgCode = await bundled.outputs[0]!.text();
  const pgHash = hashContent(pgCode);
  const pgRel = `/assets/v/playground.${pgHash}.js`;
  await writeFile(join(outDir, pgRel.slice(1)), pgCode, "utf8");

  let pageCount = 0;
  const sitemapUrls: string[] = [];

  const emitHtml = async (relFile: string, urlPath: string, html: string) => {
    const target = join(outDir, relFile);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, html, "utf8");
    pageCount += 1;
    if (urlPath) sitemapUrls.push(`${SITE_ORIGIN}${urlPath}`);
  };

  for (const locale of ["ja", "en"] as const) {
    const prefix = locale === "en" ? "en/" : "";
    await emitHtml(`${prefix}index.html`, localePath(locale, "/"), await renderHomePage(locale, assets));
    await emitHtml(`${prefix}docs/index.html`, localePath(locale, "/docs/"), renderDocsIndex(locale, assets));
    await emitHtml(`${prefix}examples/index.html`, localePath(locale, "/examples/"), renderExamplesIndex(locale, assets));
    await emitHtml(
      `${prefix}playground/index.html`,
      localePath(locale, "/playground/"),
      renderPlaygroundPage(locale, assets, pgRel, wasmRel),
    );
    for (const item of DOC_ITEMS[locale]) {
      await emitHtml(
        `${prefix}docs/${item.slug}/index.html`,
        localePath(locale, `/docs/${item.slug}/`),
        await renderDocPage(locale, item.slug, assets),
      );
    }
  }

  // 404 page
  await emitHtml(
    "404.html",
    "",
    renderShell({
      locale: "en",
      pagePath: "/404.html",
      title: "404 — Jiku",
      description: "Page not found",
      activeNav: "none",
      assets,
      body: `<section class="section"><div class="container"><div class="section-head"><h1>404</h1><p class="section-lead">Page not found. <a href="/">Return home</a></p></div></div></section>`,
    }),
  );

  // Example detail pages & raw sources
  for (const ex of EXAMPLE_ENTRIES) {
    const built = await renderExampleDetailPage(ex, assets);
    const htmlPath = join(outDir, "examples", `${ex.id}.html`);
    await mkdir(dirname(htmlPath), { recursive: true });
    await writeFile(htmlPath, built.html, "utf8");
    const ext = ex.sourcePath.endsWith(".md") ? ".md" : ".jiku";
    const srcPath = join(outDir, "examples-source", `${ex.id}${ext}`);
    await mkdir(dirname(srcPath), { recursive: true });
    await writeFile(srcPath, built.source, "utf8");
    sitemapUrls.push(`${SITE_ORIGIN}/examples/${ex.id}.html`);
  }

  // Cloudflare Pages / static hosting metadata
  await writeFile(
    join(outDir, "_headers"),
    `/assets/v/*\n  Cache-Control: public, max-age=31536000, immutable\n`,
    "utf8",
  );
  await writeFile(
    join(outDir, "_redirects"),
    `/ja / 301\n/ja/ / 301\n/spec /docs/ 301\n/spec/ /docs/ 301\n/en/spec /en/docs/ 301\n/en/spec/ /en/docs/ 301\n`,
    "utf8",
  );
  await writeFile(
    join(outDir, "robots.txt"),
    `User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`,
    "utf8",
  );
  await writeFile(
    join(outDir, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
      .map((u) => `  <url><loc>${escapeHtml(u)}</loc></url>`)
      .join("\n")}\n</urlset>\n`,
    "utf8",
  );

  return {
    outDir,
    pageCount,
    exampleCount: EXAMPLE_ENTRIES.length,
  };
}

if (import.meta.main) {
  const result = await buildSite(DEFAULT_OUT_DIR);
  console.log(
    `[jiku-site] Built ${result.pageCount} pages + ${result.exampleCount} examples into ${result.outDir}`,
  );
}
