import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import { stripInlineMarkdown } from "@jiku-lang/jiku/inline-markdown";
import { parseJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { renderFile } from "./render";
import { listJikuInputs, readUtf8File } from "./tools/inputs";

export type BuildSpecSiteOptions = {
  title?: string;
  showSource?: boolean;
  diagramTonePrefix?: string;
};

export type SiteSearchEntry = {
  specKey: string;
  title: string;
  description?: string;
  docStatus?: string;
  groupKey?: string;
  parentKey?: string;
  sortOrder?: number;
  href: string;
  blocks: { id: string; title: string; type: string }[];
  glossaryTerms: string[];
};

export type BuildSpecSiteResult = {
  outDir: string;
  indexHtml: string;
  searchIndexJson: string;
  pages: SiteSearchEntry[];
};

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

function comparePages(a: SiteSearchEntry, b: SiteSearchEntry): number {
  const orderA = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const orderB = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  if (a.specKey < b.specKey) return -1;
  if (a.specKey > b.specKey) return 1;
  return 0;
}

function buildNavTreeHtml(entries: readonly SiteSearchEntry[]): string {
  const byKey = new Map(entries.map((e) => [e.specKey, e]));
  const childrenByParent = new Map<string, SiteSearchEntry[]>();
  const roots: SiteSearchEntry[] = [];

  for (const entry of entries) {
    if (entry.parentKey && byKey.has(entry.parentKey) && entry.parentKey !== entry.specKey) {
      const list = childrenByParent.get(entry.parentKey);
      if (list) list.push(entry);
      else childrenByParent.set(entry.parentKey, [entry]);
    } else {
      roots.push(entry);
    }
  }
  roots.sort(comparePages);
  for (const list of childrenByParent.values()) list.sort(comparePages);

  const renderNode = (entry: SiteSearchEntry, visited: Set<string>): string => {
    if (visited.has(entry.specKey)) return "";
    visited.add(entry.specKey);
    const kids = childrenByParent.get(entry.specKey) ?? [];
    const childHtml =
      kids.length > 0
        ? `<ul>${kids.map((k) => renderNode(k, visited)).join("")}</ul>`
        : "";
    return `<li><a href="${escapeHtml(entry.href)}"><span class="nav-key">${escapeHtml(entry.specKey)}</span><span class="nav-title">${escapeHtml(entry.title)}</span></a>${childHtml}</li>`;
  };

  // Group roots by groupKey (preserving deterministic order).
  const groups = new Map<string, SiteSearchEntry[]>();
  for (const root of roots) {
    const group = root.groupKey ?? "";
    const list = groups.get(group);
    if (list) list.push(root);
    else groups.set(group, [root]);
  }
  const groupKeys = [...groups.keys()].sort();
  const visited = new Set<string>();
  return groupKeys
    .map((group) => {
      const list = groups.get(group)!;
      const heading = group
        ? `<div class="nav-group-label">${escapeHtml(group)}</div>`
        : "";
      return `<div class="nav-group">${heading}<ul>${list.map((item) => renderNode(item, visited)).join("")}</ul></div>`;
    })
    .join("");
}

const SITE_INDEX_STYLE = `
:root {
  --bg: #ffffff;
  --surface: #f8fafc;
  --border: #e2e8f0;
  --ink: #0f172a;
  --muted: #475569;
  --accent: #2563eb;
  --accent-bg: #eff6ff;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--ink); font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.6; }
.site-shell { display: grid; grid-template-columns: 280px minmax(0, 1fr); min-height: 100vh; }
.site-sidebar { border-right: 1px solid var(--border); background: var(--surface); padding: 20px 16px; overflow-x: hidden; }
.site-brand { font-size: 18px; font-weight: 700; margin: 0 0 12px; color: var(--ink); }
.site-search { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 6px; font-size: 14px; background: #fff; color: var(--ink); margin-bottom: 16px; }
.nav-group { margin-bottom: 14px; }
.nav-group-label { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); padding: 4px 6px; }
.site-sidebar ul { list-style: none; margin: 0; padding: 0; }
.site-sidebar ul ul { padding-left: 14px; border-left: 1px solid var(--border); margin-left: 8px; }
.site-sidebar a { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 6px; text-decoration: none; color: var(--ink); font-size: 13px; }
.site-sidebar a:hover { background: var(--accent-bg); color: var(--accent); }
.nav-key { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); }
.nav-title { font-weight: 500; word-break: break-word; }
.site-main { padding: 28px 32px; max-width: 980px; width: 100%; min-width: 0; }
.site-header h1 { margin: 0 0 6px; font-size: 26px; }
.site-header p { margin: 0 0 20px; color: var(--muted); font-size: 14px; }
.site-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
.site-card { display: block; border: 1px solid var(--border); border-radius: 10px; padding: 16px; text-decoration: none; color: inherit; background: #fff; transition: border-color 0.15s; min-width: 0; }
.site-card:hover { border-color: var(--accent); }
.site-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.site-badge { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 600; color: var(--accent); background: var(--accent-bg); padding: 2px 7px; border-radius: 4px; }
.site-status { font-size: 11px; color: var(--muted); border: 1px solid var(--border); padding: 1px 6px; border-radius: 999px; }
.site-card h2 { margin: 0 0 6px; font-size: 16px; word-break: break-word; }
.site-card-desc { margin: 0 0 10px; font-size: 13px; color: var(--muted); }
.site-card-meta { font-size: 12px; color: var(--muted); }
.site-empty { padding: 24px; border: 1px dashed var(--border); border-radius: 8px; color: var(--muted); text-align: center; }
@media (max-width: 768px) {
  .site-shell { grid-template-columns: 1fr; }
  .site-sidebar { border-right: none; border-bottom: 1px solid var(--border); }
  .site-main { padding: 20px 16px; }
  .site-grid { grid-template-columns: 1fr; }
}
`;

const SITE_SEARCH_SCRIPT = `(function () {
  var input = document.getElementById("jiku-site-search");
  var grid = document.getElementById("jiku-site-grid");
  var countEl = document.getElementById("jiku-site-count");
  var dataEl = document.getElementById("jiku-site-index");
  if (!input || !grid || !dataEl) return;
  var pages = [];
  try { pages = JSON.parse(dataEl.textContent || "[]"); } catch (e) { return; }
  var cards = Array.from(grid.querySelectorAll("[data-spec-key]"));
  var empty = document.getElementById("jiku-site-empty");
  function haystack(p) {
    var parts = [p.specKey, p.title, p.description || "", p.groupKey || ""];
    for (var i = 0; i < p.blocks.length; i++) parts.push(p.blocks[i].id, p.blocks[i].title, p.blocks[i].type);
    for (var j = 0; j < p.glossaryTerms.length; j++) parts.push(p.glossaryTerms[j]);
    return parts.join(" ").toLowerCase();
  }
  var byKey = {};
  for (var i = 0; i < pages.length; i++) byKey[pages[i].specKey] = haystack(pages[i]);
  input.addEventListener("input", function () {
    var q = input.value.trim().toLowerCase();
    var terms = q ? q.split(/\\s+/) : [];
    var shown = 0;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var key = card.getAttribute("data-spec-key") || "";
      var text = byKey[key] || "";
      var ok = true;
      for (var t = 0; t < terms.length; t++) {
        if (text.indexOf(terms[t]) === -1) { ok = false; break; }
      }
      card.hidden = !ok;
      if (ok) shown++;
    }
    if (countEl) countEl.textContent = shown + " / " + cards.length + " ページ";
    if (empty) empty.hidden = shown > 0;
  });
})();`;

const PAGE_SITE_BAR_STYLE = `
.jiku-site-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #2563eb;
  text-decoration: none;
  padding: 5px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
}
.jiku-site-back:hover { background: #eff6ff; border-color: #2563eb; }
`;

function renderIndexHtml(
  siteTitle: string,
  entries: readonly SiteSearchEntry[],
): string {
  const hash = createHash("sha256").update(SITE_SEARCH_SCRIPT).digest("base64");
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'`;
  const navHtml = buildNavTreeHtml(entries);
  const cardsHtml = entries
    .map((entry) => {
      const statusBadge = entry.docStatus
        ? `<span class="site-status">${escapeHtml(entry.docStatus)}</span>`
        : "";
      const desc = entry.description
        ? `<p class="site-card-desc">${escapeHtml(entry.description)}</p>`
        : "";
      return `<a class="site-card" data-spec-key="${escapeHtml(entry.specKey)}" href="${escapeHtml(entry.href)}">
  <div class="site-card-head"><span class="site-badge">${escapeHtml(entry.specKey)}</span>${statusBadge}</div>
  <h2>${escapeHtml(entry.title)}</h2>
  ${desc}
  <div class="site-card-meta">${entry.blocks.length} ブロック</div>
</a>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtml(siteTitle)}</title>
<style>${SITE_INDEX_STYLE}</style>
</head>
<body>
<div class="site-shell">
  <aside class="site-sidebar" aria-label="仕様書ナビゲーション">
    <div class="site-brand">${escapeHtml(siteTitle)}</div>
    <input id="jiku-site-search" class="site-search" type="search" placeholder="仕様・ブロック・用語を検索..." aria-label="仕様を検索">
    <nav>${navHtml}</nav>
  </aside>
  <main class="site-main">
    <header class="site-header">
      <h1>${escapeHtml(siteTitle)}</h1>
      <p id="jiku-site-count">${entries.length} / ${entries.length} ページ</p>
    </header>
    <div id="jiku-site-grid" class="site-grid">
${cardsHtml}
    </div>
    <div id="jiku-site-empty" class="site-empty" hidden>該当する仕様ページが見つかりません。</div>
  </main>
</div>
<script type="application/json" id="jiku-site-index">${safeJsonForHtmlScript(entries)}</script>
<script>${SITE_SEARCH_SCRIPT}</script>
</body>
</html>
`;
}

/**
 * Generates a self-contained multi-page static documentation site (index page,
 * sidebar hierarchy from `group_key`/`parent_key`/`sort_order`, client-side
 * search, and cross-page HTML links) from an explicit non-recursive input set.
 */
export async function buildSpecSite(
  paths: string | readonly string[],
  outDir: string,
  options: BuildSpecSiteOptions = {},
): Promise<BuildSpecSiteResult> {
  const files = await listJikuInputs(paths);
  const absOutDir = resolve(outDir);
  const pagesDir = join(absOutDir, "pages");
  await mkdir(pagesDir, { recursive: true });

  const loaded: { file: string; doc: SpecDocument }[] = [];
  const seenKeys = new Set<string>();
  for (const file of files) {
    const source = await readUtf8File(file);
    const doc = parseJikuInput(source, { filePath: file });
    if (seenKeys.has(doc.spec_key)) {
      throw new Error(`仕様キー ${doc.spec_key} が重複しています（${file}）。`);
    }
    seenKeys.add(doc.spec_key);
    loaded.push({ file, doc });
  }

  // Every page lives in `<outDir>/pages/<spec_key>.html`, so cross-page links resolve to `./<KEY>.html`.
  const externalSpecLinks: Record<string, string> = {};
  for (const { doc } of loaded) {
    externalSpecLinks[doc.spec_key] = `./${encodeURIComponent(doc.spec_key)}.html`;
  }

  const entries: SiteSearchEntry[] = [];
  for (const { file, doc } of loaded) {
    const pageFilename = `${encodeURIComponent(doc.spec_key)}.html`;
    const pageOutPath = join(pagesDir, pageFilename);
    await renderFile(file, pageOutPath, {
      showSource: options.showSource ?? false,
      diagramTonePrefix: options.diagramTonePrefix,
      externalSpecLinks,
      extraStyles: PAGE_SITE_BAR_STYLE,
      coverActions: (
        <a className="jiku-site-back" href="../index.html">
          ← 仕様書一覧
        </a>
      ),
    });

    const glossaryTerms: string[] = [];
    for (const block of doc.blocks) {
      if (block.type === "glossary_items") {
        for (const item of block.items) {
          glossaryTerms.push(item.term);
        }
      }
    }

    entries.push({
      specKey: doc.spec_key,
      title: stripInlineMarkdown(doc.title),
      ...(doc.description
        ? { description: stripInlineMarkdown(doc.description) }
        : {}),
      ...(doc.doc_status ? { docStatus: doc.doc_status } : {}),
      ...(doc.group_key ? { groupKey: doc.group_key } : {}),
      ...(doc.parent_key ? { parentKey: doc.parent_key } : {}),
      ...(doc.sort_order !== undefined ? { sortOrder: doc.sort_order } : {}),
      href: `./pages/${pageFilename}`,
      blocks: doc.blocks.map((b) => ({
        id: b.id,
        title: b.title,
        type: b.type,
      })),
      glossaryTerms,
    });
  }

  entries.sort(comparePages);
  const siteTitle = options.title?.trim() || "Jiku Specifications";
  const indexHtml = join(absOutDir, "index.html");
  const searchIndexJson = join(absOutDir, "search-index.json");
  await writeFile(indexHtml, renderIndexHtml(siteTitle, entries), "utf8");
  await writeFile(
    searchIndexJson,
    `${JSON.stringify({ version: 1, title: siteTitle, pages: entries }, null, 2)}\n`,
    "utf8",
  );

  return {
    outDir: absOutDir,
    indexHtml,
    searchIndexJson,
    pages: entries,
  };
}
