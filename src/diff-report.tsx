import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import type { SpecDocument } from "@jiku-lang/jiku/document";
import {
  SpecVisualDiffView,
  type VisualDiffPageEntry,
} from "@jiku-lang/jiku/renderer";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { renderToStaticMarkup } from "react-dom/server";
import type { DiffSourceEntry, SpecProjectDiffResult } from "./tools/diff";

export type BuildSpecDiffHtmlOptions = {
  title?: string;
  subtitle?: string;
  locale?: "ja" | "en";
  diagramStyle?: DiagramStyle;
};

export type BuildSpecDiffHtmlResult = {
  html: string;
  policy: string;
  scriptSha256: string;
};

const cssCache = new Map<string, Promise<string>>();

function readBundledCss(specifier: string): Promise<string> {
  const existing = cssCache.get(specifier);
  if (existing) return existing;
  const pending = readFile(import.meta.resolveSync(specifier), "utf8").catch(
    (err) => {
      cssCache.delete(specifier);
      throw err;
    },
  );
  cssCache.set(specifier, pending);
  return pending;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseDocumentsByKey(
  sources: readonly DiffSourceEntry[],
): Map<string, SpecDocument> {
  const map = new Map<string, SpecDocument>();
  for (const entry of sources) {
    const res = validateJikuInput(entry.source, {
      allowTbd: true,
      filePath: entry.file,
    });
    if (!res.document) continue;
    const key =
      res.ast.header?.specKey ??
      res.document.spec_key ??
      basename(entry.file, ".jiku");
    if (!map.has(key)) map.set(key, res.document);
  }
  return map;
}

const STANDALONE_SHELL_CSS = `
:root {
  color-scheme: light;
  --bg: #f6f8fc;
  --surface: #ffffff;
  --line: #dce4f0;
  --ink: #0f172a;
  --quiet: #566582;
  --accent: #2449b9;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: "Noto Sans JP", system-ui, -apple-system, sans-serif;
  line-height: 1.65;
  overflow-x: clip;
}
.vdiff-shell {
  max-width: 1120px;
  margin: 0 auto;
  padding: clamp(16px, 3vw, 32px);
}
.vdiff-footer {
  margin-top: 24px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 0.78rem;
  color: var(--quiet);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
@media print {
  body { background: #ffffff; }
  .vdiff-shell { max-width: none; padding: 0; }
}
`;

const FILTER_SCRIPT = `(()=>{const bar=document.querySelector('[data-vdiff-filter-bar]');if(!bar)return;const pages=[...document.querySelectorAll('[data-vdiff-page]')];const buttons=[...bar.querySelectorAll('[data-vdiff-filter]')];const apply=(mode)=>{for(const btn of buttons){const active=btn.getAttribute('data-vdiff-filter')===mode;btn.setAttribute('aria-pressed',String(active));btn.classList.toggle('is-active',active);}for(const page of pages){if(mode==='all'){page.hidden=false;}else if(mode==='behavior'){page.hidden=page.getAttribute('data-vdiff-has-behavior')!=='true';}else if(mode==='blocks'){page.hidden=page.getAttribute('data-vdiff-has-blocks')!=='true';}}};bar.addEventListener('click',(ev)=>{const target=ev.target instanceof Element?ev.target.closest('[data-vdiff-filter]'):null;if(!target||!bar.contains(target))return;apply(target.getAttribute('data-vdiff-filter')||'all');});})();`;

/**
 * Builds a self-contained, strict-CSP visual diff HTML report (`jiku diff --format html`)
 * that renders highlighted SVG state-transition diffs, concrete decision-table impact tables,
 * Role × Action permission diff matrices, and rendered block cards offline.
 */
export async function buildSpecDiffHtml(
  diff: SpecProjectDiffResult,
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
  options: BuildSpecDiffHtmlOptions = {},
): Promise<BuildSpecDiffHtmlResult> {
  const locale = options.locale ?? "ja";
  const title =
    options.title ??
    (locale === "ja"
      ? "Jiku 仕様ビジュアル差分レポート"
      : "Jiku Visual Specification Diff Report");
  const subtitle = options.subtitle;
  const diagramStyle = options.diagramStyle ?? defaultDiagramStyle;

  const beforeDocs = parseDocumentsByKey(beforeSources);
  const afterDocs = parseDocumentsByKey(afterSources);

  const pages: VisualDiffPageEntry[] = diff.pages.map((page) => ({
    specKey: page.specKey,
    action: page.action,
    beforeTitle: page.beforeTitle,
    afterTitle: page.afterTitle,
    beforeFile: page.beforeFile,
    afterFile: page.afterFile,
    beforeDocument: beforeDocs.get(page.specKey),
    afterDocument: afterDocs.get(page.specKey),
    headerChanges: page.semantic?.headerChanges,
    blockOrderChanged: page.semantic?.blockOrderChanged,
    blockChanges: page.semantic?.blockChanges,
    tbdChanges: page.semantic?.tbdChanges,
    behavior: page.behavior,
  }));

  const [controlsCss, typographyCss, documentCss] = await Promise.all([
    readBundledCss("@jiku-lang/jiku/ui/controls.css"),
    readBundledCss("@jiku-lang/jiku/renderer/typography.css"),
    readBundledCss("@jiku-lang/jiku/renderer/document.css"),
  ]);

  const bodyMarkup = renderToStaticMarkup(
    <main className="vdiff-shell spec-document">
      <SpecVisualDiffView
        pages={pages}
        impactedReferences={diff.impactedReferences}
        locale={locale}
        title={title}
        subtitle={subtitle}
        diagramStyle={diagramStyle}
        showFilterBar={pages.length > 0}
      />
      <footer className="vdiff-footer">
        <span>Jiku Visual Diff Report</span>
        <span>
          {locale === "ja"
            ? "0-Token 検証・行動差分レンダラー（完全オフライン HTML）"
            : "0-Token Verification & Visual Behavioral Diff (Offline HTML)"}
        </span>
      </footer>
    </main>,
  );

  const scriptSha256 = createHash("sha256")
    .update(FILTER_SCRIPT)
    .digest("base64");
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${scriptSha256}'; base-uri 'none'; form-action 'none'`;
  const styleText = `${controlsCss}\n${typographyCss}\n${documentCss}\n${STANDALONE_SHELL_CSS}`;

  const html = [
    "<!doctype html>",
    `<html lang="${locale}">`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(policy)}">`,
    `<title>${escapeHtml(title)}</title>`,
    `<style>${styleText}</style>`,
    "</head>",
    "<body>",
    bodyMarkup,
    `<script>${FILTER_SCRIPT}</script>`,
    "</body>",
    "</html>",
  ].join("");

  return { html, policy, scriptSha256 };
}

/** Builds and writes a standalone visual diff HTML file, creating parent directories if needed. */
export async function writeSpecDiffHtml(
  outPath: string,
  diff: SpecProjectDiffResult,
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
  options: BuildSpecDiffHtmlOptions = {},
): Promise<{ outPath: string; policy: string; scriptSha256: string }> {
  const built = await buildSpecDiffHtml(
    diff,
    beforeSources,
    afterSources,
    options,
  );
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, built.html, "utf8");
  return { outPath, policy: built.policy, scriptSha256: built.scriptSha256 };
}
