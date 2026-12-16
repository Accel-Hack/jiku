/**
 * Zero-React static site builder for jiku-lang.com.
 * Uses pure TypeScript HTML templating, @jiku-lang/jiku/visual SVG renderers,
 * and site/src/mermaid-svg.ts for documentation diagrams.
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
  DOC_ITEMS,
  GITHUB_REPO_URL,
  SITE_ORIGIN,
  alternateLocalePath,
  localePath,
  type Locale,
} from "./i18n";
import { escapeHtml, renderMarkdownDocument } from "./markdown-html";
import { renderMermaidSourceToSvgTemplate } from "./mermaid-svg";

const SITE_ROOT = resolve(import.meta.dir, "..");
const REPO_ROOT = resolve(SITE_ROOT, "..");
const DEFAULT_OUT_DIR = join(SITE_ROOT, "dist");

function hashContent(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex").slice(0, 10);
}

const SITE_CSS = `:root{--bg:#f8fafc;--card:#fff;--border:#e2e8f0;--text:#0f172a;--muted:#475569;--accent:#2563eb;--accent-soft:#eff6ff;--ok:#15803d;--warn:#b45309;--err:#b91c1c}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);line-height:1.65}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.site-header{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--border)}
.header-inner,.container{max-width:1120px;margin:0 auto;padding:0 20px}
.header-inner{display:flex;align-items:center;justify-content:space-between;gap:16px;height:60px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;color:var(--text)}
.nav{display:flex;align-items:center;gap:18px;font-size:14px;flex-wrap:wrap}
.hero{padding:56px 0 36px;border-bottom:1px solid var(--border);background:linear-gradient(180deg,#eff6ff 0%,#f8fafc 100%)}
.hero h1{font-size:clamp(28px,4vw,44px);line-height:1.18;margin:0 0 12px}.hero p{max-width:740px;color:var(--muted);font-size:17px;margin:0 0 22px}
.btn-row{display:flex;gap:12px;flex-wrap:wrap}.btn{display:inline-block;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;border:1px solid var(--border);background:var(--card);color:var(--text)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.section{padding:40px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:18px}
.card h3{margin:0 0 8px;font-size:16px}.card p{margin:0;color:var(--muted);font-size:14px}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--accent-soft);color:var(--accent)}
.doc-diagram-figure,.home-diagram-card{margin:18px 0;padding:14px;background:var(--card);border:1px solid var(--border);border-radius:12px;overflow-x:auto}
.doc-layout{display:grid;grid-template-columns:230px minmax(0,1fr);gap:28px;padding:28px 0}
@media(max-width:860px){.doc-layout{grid-template-columns:1fr}}
.doc-sidebar{border-right:1px solid var(--border);padding-right:16px}.doc-sidebar a{display:block;padding:5px 8px;border-radius:6px;font-size:14px;color:var(--text)}
.doc-sidebar a.active{background:var(--accent-soft);color:var(--accent);font-weight:600}
.doc-article{min-width:0}.doc-article h1{margin-top:0}.table-wrap{overflow-x:auto;margin:16px 0}
.doc-table{width:100%;border-collapse:collapse;font-size:14px;background:var(--card)}
.doc-table th,.doc-table td{border:1px solid var(--border);padding:8px 10px;text-align:left;vertical-align:top}
.doc-table th{background:#eff6ff;color:#1e3a8a}
.code-block{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:10px;overflow-x:auto;font-size:13px;line-height:1.5}
.pg-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.pg-split{display:grid;grid-template-columns:1fr 1fr;gap:16px}@media(max-width:900px){.pg-split{grid-template-columns:1fr}}
.pg-editor{width:100%;min-height:480px;padding:14px;border:1px solid var(--border);border-radius:10px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:13px;line-height:1.5;background:var(--card)}
.pg-output{display:flex;flex-direction:column;gap:12px}.pg-card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:14px;overflow-x:auto}
.pg-ok{border-color:#86efac;background:#f0fdf4;color:var(--ok)}.pg-warnings{border-color:#fcd34d;background:#fffbeb;color:var(--warn)}.pg-errors{border-color:#fca5a5;background:#fef2f2;color:var(--err)}
.pg-tab{padding:6px 12px;border:1px solid var(--border);border-radius:8px;background:var(--card);cursor:pointer;font-size:13px}.pg-tab.active{background:var(--accent);border-color:var(--accent);color:#fff}
.site-footer{margin-top:48px;padding:24px 0;border-top:1px solid var(--border);color:var(--muted);font-size:13px}
`;

function renderShell(opts: {
  locale: Locale;
  pagePath: string;
  title: string;
  description: string;
  cssPath: string;
  body: string;
  extraScripts?: string[];
}): string {
  const canonical = `${SITE_ORIGIN}${localePath(opts.locale, opts.pagePath)}`;
  const altHref = alternateLocalePath(opts.locale, opts.pagePath);
  const altLabel = opts.locale === "ja" ? "English" : "日本語";
  const scripts = (opts.extraScripts ?? [])
    .map((src) => `<script type="module" src="${escapeHtml(src)}"></script>`)
    .join("");
  return `<!doctype html>
<html lang="${opts.locale}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.description)}"/>
<link rel="canonical" href="${escapeHtml(canonical)}"/>
<link rel="icon" href="/assets/jiku-icon.svg" type="image/svg+xml"/>
<link rel="stylesheet" href="${escapeHtml(opts.cssPath)}"/>
</head>
<body>
<header class="site-header">
  <div class="header-inner">
    <a class="brand" href="${escapeHtml(localePath(opts.locale, "/"))}">
      <img src="/assets/jiku-icon.svg" alt="Jiku" width="26" height="26"/>
      <span>Jiku</span>
    </a>
    <nav class="nav">
      <a href="${escapeHtml(localePath(opts.locale, "/docs/"))}">${opts.locale === "ja" ? "ドキュメント" : "Docs"}</a>
      <a href="${escapeHtml(localePath(opts.locale, "/examples/"))}">${opts.locale === "ja" ? "作例集" : "Examples"}</a>
      <a href="${escapeHtml(localePath(opts.locale, "/playground/"))}">Playground</a>
      <a href="${escapeHtml(GITHUB_REPO_URL)}" target="_blank" rel="noopener">GitHub</a>
      <a href="${escapeHtml(altHref)}">${altLabel}</a>
    </nav>
  </div>
</header>
<main>${opts.body}</main>
<footer class="site-footer">
  <div class="container">Jiku — Verifiable Spec &amp; Visual-Diff DSL (MIT License)</div>
</footer>
${scripts}
</body>
</html>
`;
}

async function renderHomePage(locale: Locale, cssPath: string): Promise<string> {
  const isJa = locale === "ja";
  const quickstartPath = join(
    REPO_ROOT,
    isJa ? "examples/verify-quickstart.jiku" : "examples/verify-quickstart.en.jiku",
  );
  const quickstartSrc = await readFile(quickstartPath, "utf8");
  const validated = validateJikuInput(quickstartSrc, { filePath: quickstartPath });
  const previewBlocks = (validated.document?.blocks ?? [])
    .map((b) => {
      if (b.type === "state_transitions") {
        return `<div class="card">${renderStateMachineSvg(b, { highlightIssues: true })}</div>`;
      }
      if (b.type === "decision_table") {
        return `<div class="card">${renderDecisionTableSvg(b)}</div>`;
      }
      return "";
    })
    .filter(Boolean)
    .join("");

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
  RUST["Pure Rust + WASM SSOT<br/>jiku-core & jiku-engine → jiku_wasm.wasm"]
  L1["Layer 1: core<br/>Thin TS Wrapper / Generic AST"]
  L2["Layer 2: protocol<br/>Envelope, URI & x-"]
  L3["Layer 3: catalog<br/>Core 4 + Contracts 2 + Packs"]
  L4["Layer 4: tools & visual<br/>CLI, LSP, SVG Diff, Action @v2"]
  L1 --> RUST
  L3 --> L2
  L3 --> RUST
  L4 --> L3
  L4 --> L1`;

  const manifestCards = blockManifest
    .map(
      (entry) =>
        `<div class="card"><span class="badge">${escapeHtml(entry.pack)}</span><h3><code>${escapeHtml(entry.type)}</code></h3><p>${escapeHtml(entry.statements.join(", "))}</p></div>`,
    )
    .join("");

  const quickStartHtml = isJa
    ? `<section class="section">
  <div class="container">
    <h2>1 コマンドで試す（v2.0 · Pure Rust &amp; WASM）</h2>
    <div class="grid">
      <div class="card">
        <span class="badge">Native CLI · Node/Bun 不要</span>
        <h3>Pure Rust 単体バイナリ</h3>
        <pre class="code-block"><code>curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku lint docs/order-spec.md</code></pre>
      </div>
      <div class="card">
        <span class="badge">GitHub Actions</span>
        <h3>PR 行動差分コメント</h3>
        <pre class="code-block"><code>- uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
  with:
    paths: "docs/ specs/"</code></pre>
      </div>
      <div class="card">
        <span class="badge">Node.js 22+ / Bun / Workers</span>
        <h3>Rust+WASM エンジン直結</h3>
        <pre class="code-block"><code>curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz
npm install -D /tmp/jiku.tgz &amp;&amp; npx jiku lint docs/</code></pre>
      </div>
    </div>
  </div>
</section>`
    : `<section class="section">
  <div class="container">
    <h2>Try in 1 Command (v2.0 · Pure Rust &amp; WASM)</h2>
    <div class="grid">
      <div class="card">
        <span class="badge">Native CLI · Zero Runtime</span>
        <h3>Pure Rust Standalone Binary</h3>
        <pre class="code-block"><code>curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku lint docs/order-spec.md</code></pre>
      </div>
      <div class="card">
        <span class="badge">GitHub Actions</span>
        <h3>Automated PR Behavioral Diff</h3>
        <pre class="code-block"><code>- uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
  with:
    paths: "docs/ specs/"</code></pre>
      </div>
      <div class="card">
        <span class="badge">Node.js 22+ / Bun / Workers</span>
        <h3>Rust+WASM Single Source of Truth</h3>
        <pre class="code-block"><code>curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz
npm install -D /tmp/jiku.tgz &amp;&amp; npx jiku lint docs/</code></pre>
      </div>
    </div>
  </div>
</section>`;

  const body = `
<section class="hero">
  <div class="container">
    <h1>${isJa ? "Markdown に埋め込める、0 トークン検証＆ビジュアル差分 DSL" : "Verifiable Spec & Visual-Diff DSL for Markdown and CI"}</h1>
    <p>${
      isJa
        ? "状態遷移・判定表・権限表・受入基準・HTTP API・データモデルの標準 6 ブロックと x- 拡張＋BlockPack を、Pure Rust + WASM 単一正本エンジンで 0 トークン決定論的に検証します。"
        : "Embed 6 standard verifiable blocks (state transitions, decision tables, permissions, acceptance criteria, APIs, data models) directly inside Markdown or standalone .jiku files—verified deterministically in 0 tokens by a Pure Rust + WASM engine."
    }</p>
    <div class="btn-row">
      <a class="btn primary" href="${escapeHtml(localePath(locale, "/playground/"))}">${isJa ? "Playground で試す" : "Try Playground"}</a>
      <a class="btn" href="${escapeHtml(localePath(locale, "/docs/"))}">${isJa ? "仕様ドキュメント" : "Read Docs"}</a>
      <a class="btn" href="${escapeHtml(localePath(locale, "/examples/"))}">${isJa ? "作例を見る" : "Browse Examples"}</a>
      <a class="btn" href="${escapeHtml(`${GITHUB_REPO_URL}/releases/latest`)}" target="_blank" rel="noopener">${isJa ? "リリースを取得" : "Download Release"}</a>
    </div>
  </div>
</section>
${quickStartHtml}
<section class="section">
  <div class="container">
    <h2>${isJa ? "全体フロー & レイヤー構成" : "Workflow & Architecture"}</h2>
    <figure class="home-diagram-card" data-home-diagram="workflow">${renderMermaidSourceToSvgTemplate(workflowMermaid)}</figure>
    <figure class="home-diagram-card" data-home-diagram="layers">${renderMermaidSourceToSvgTemplate(layersMermaid)}</figure>
  </div>
</section>
<section class="section">
  <div class="container">
    <h2>${isJa ? "標準 6 ブロック（Core 4 + Contracts 2）" : "6 Standard Blocks (4 Core + 2 Contracts)"}</h2>
    <div class="grid">${manifestCards}</div>
  </div>
</section>
<section class="section">
  <div class="container">
    <h2>${isJa ? "React ゼロの純 SVG プレビュー（@jiku-lang/jiku/visual）" : "Zero-React Pure SVG Preview (@jiku-lang/jiku/visual)"}</h2>
    <div class="grid">${previewBlocks}</div>
  </div>
</section>`;

  return renderShell({
    locale,
    pagePath: "/",
    title: isJa ? "Jiku v2 — 検証可能な仕様 & ビジュアル差分 DSL" : "Jiku v2 — Verifiable Spec & Visual-Diff DSL",
    description: isJa
      ? "Markdown 埋め込みと単体 .jiku に対応した Pure Rust + WASM 駆動の 0 トークン決定論的検証・ビジュアル差分 DSL。"
      : "Pure Rust + WASM verifiable spec & visual-diff DSL for Markdown-embedded and standalone .jiku files.",
    cssPath,
    body,
  });
}

function renderDocsIndex(locale: Locale, cssPath: string): string {
  const isJa = locale === "ja";
  const cards = DOC_ITEMS[locale]
    .map(
      (item) =>
        `<a class="card" href="${escapeHtml(localePath(locale, `/docs/${item.slug}/`))}"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p></a>`,
    )
    .join("");
  return renderShell({
    locale,
    pagePath: "/docs/",
    title: isJa ? "ドキュメント — Jiku" : "Documentation — Jiku",
    description: isJa ? "Jiku 言語仕様・設計ガイド一覧" : "Jiku language specifications and guides",
    cssPath,
    body: `<section class="section"><div class="container"><h1>${isJa ? "ドキュメント" : "Documentation"}</h1><div class="grid">${cards}</div></div></section>`,
  });
}

async function renderDocPage(
  locale: Locale,
  slug: string,
  cssPath: string,
): Promise<string> {
  const items = DOC_ITEMS[locale];
  const current = items.find((d) => d.slug === slug)!;
  const markdown = await readFile(join(REPO_ROOT, current.sourceFile), "utf8");
  const rendered = renderMarkdownDocument(markdown, current.sourceFile, locale);
  const sidebar = items
    .map(
      (item) =>
        `<a href="${escapeHtml(localePath(locale, `/docs/${item.slug}/`))}" class="${item.slug === slug ? "active" : ""}">${escapeHtml(item.shortTitle)}</a>`,
    )
    .join("");

  return renderShell({
    locale,
    pagePath: `/docs/${slug}/`,
    title: `${current.title} — Jiku`,
    description: current.description,
    cssPath,
    body: `<div class="container"><div class="doc-layout"><aside class="doc-sidebar">${sidebar}</aside><article class="doc-article">${rendered.html}</article></div></div>`,
  });
}

function renderExamplesIndex(locale: Locale, cssPath: string): string {
  const isJa = locale === "ja";
  const cards = EXAMPLE_ENTRIES.map(
    (ex) =>
      `<a class="card" href="/examples/${escapeHtml(ex.id)}.html"><span class="badge">${escapeHtml(ex.category)}</span><h3>${escapeHtml(ex.title[locale])}</h3><p>${escapeHtml(ex.summary[locale])}</p></a>`,
  ).join("");
  return renderShell({
    locale,
    pagePath: "/examples/",
    title: isJa ? "作例集 — Jiku" : "Examples — Jiku",
    description: isJa ? "Jiku v2 標準 6 ブロック・Markdown 埋め込み作例集" : "Jiku v2 examples covering all 6 standard blocks and Markdown embedding",
    cssPath,
    body: `<section class="section"><div class="container"><h1>${isJa ? "作例集" : "Examples"}</h1><div class="grid">${cards}</div></div></section>`,
  });
}

async function renderExampleDetailPage(
  entry: (typeof EXAMPLE_ENTRIES)[number],
  cssPath: string,
): Promise<{ html: string; source: string }> {
  const absPath = join(REPO_ROOT, entry.sourcePath);
  const source = await readFile(absPath, "utf8");
  const validated = validateJikuInput(source, { filePath: absPath });
  const warnings = validated.document ? collectSpecLintWarnings(validated.document) : [];

  const visuals = (validated.document?.blocks ?? [])
    .map((block) => {
      if (block.type === "state_transitions") {
        return `<div class="card">${renderStateMachineSvg(block, { highlightIssues: true })}</div>`;
      }
      if (block.type === "decision_table") {
        return `<div class="card">${renderDecisionTableSvg(block)}</div>`;
      }
      return `<div class="card"><h3>${escapeHtml(block.title)} <code>#${escapeHtml(block.id)}</code></h3><p><code>${escapeHtml(block.type)}</code></p></div>`;
    })
    .join("");

  const html = renderShell({
    locale: "ja",
    pagePath: `/examples/${entry.id}.html`,
    title: `${entry.title.ja} — Jiku`,
    description: entry.summary.ja,
    cssPath,
    body: `<section class="section"><div class="container">
      <p><a href="/examples/">← Examples</a></p>
      <h1>${escapeHtml(entry.title.ja)}</h1>
      <p>${escapeHtml(entry.summary.ja)}</p>
      <p><span class="badge">${validated.valid ? "0-Token Verified" : "Diagnostics"} (${warnings.length} warnings)</span></p>
      <div class="grid">${visuals}</div>
      <h2>Source</h2>
      <pre class="code-block"><code>${escapeHtml(source)}</code></pre>
    </div></section>`,
  });
  return { html, source };
}

function renderPlaygroundPage(
  locale: Locale,
  cssPath: string,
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
    cssPath,
    extraScripts: [playgroundJsPath],
    body: `<section class="section"><div class="container"><h1>Jiku Playground</h1><div id="jiku-playground-root" data-locale="${locale}" data-wasm="${wasmPath}"></div></div></section>`,
  });
}

export async function buildSite(outDir: string = DEFAULT_OUT_DIR): Promise<{
  outDir: string;
  pageCount: number;
  exampleCount: number;
}> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, "assets", "v"), { recursive: true });

  // Copy brand SVG assets
  for (const svg of ["jiku-logo.svg", "jiku-logo-dark.svg", "jiku-icon.svg"]) {
    await cp(join(REPO_ROOT, "assets", svg), join(outDir, "assets", svg));
  }

  // Write hashed CSS
  const cssHash = hashContent(SITE_CSS);
  const cssRel = `/assets/v/site.${cssHash}.css`;
  await writeFile(join(outDir, cssRel.slice(1)), SITE_CSS, "utf8");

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
    await emitHtml(`${prefix}index.html`, localePath(locale, "/"), await renderHomePage(locale, cssRel));
    await emitHtml(`${prefix}docs/index.html`, localePath(locale, "/docs/"), renderDocsIndex(locale, cssRel));
    await emitHtml(`${prefix}examples/index.html`, localePath(locale, "/examples/"), renderExamplesIndex(locale, cssRel));
    await emitHtml(
      `${prefix}playground/index.html`,
      localePath(locale, "/playground/"),
      renderPlaygroundPage(locale, cssRel, pgRel, wasmRel),
    );
    for (const item of DOC_ITEMS[locale]) {
      await emitHtml(
        `${prefix}docs/${item.slug}/index.html`,
        localePath(locale, `/docs/${item.slug}/`),
        await renderDocPage(locale, item.slug, cssRel),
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
      cssPath: cssRel,
      body: `<section class="section"><div class="container"><h1>404</h1><p>Page not found. <a href="/">Return home</a></p></div></section>`,
    }),
  );

  // Example detail pages & raw sources
  for (const ex of EXAMPLE_ENTRIES) {
    const built = await renderExampleDetailPage(ex, cssRel);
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
    `/ja / 301\n/spec /docs/ 301\n/en/spec /en/docs/ 301\n`,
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
