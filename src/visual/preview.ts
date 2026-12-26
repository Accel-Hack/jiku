#!/usr/bin/env bun
/**
 * Zero-React standalone HTML preview generator used by editor integrations
 * (e.g. VS Code live preview). Powered by `@jiku-lang/jiku/visual`.
 */
import { readFile, writeFile } from "node:fs/promises";
import { collectSpecLintWarnings } from "../specs/lint";
import { parseJikuInput } from "../specs/jiku/document";
import { renderCharts, renderDecisionTableSvg, renderStateMachineSvg } from "./index";

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderSpecPreviewHtml(
  source: string,
  filePath?: string,
): string {
  const doc = parseJikuInput(source, filePath ? { filePath } : undefined);
  const warnings = collectSpecLintWarnings(doc);

  const hasExtensions = doc.blocks.some(block => block.type.startsWith("x-"));
  const warnSection =
    warnings.length > 0
      ? `<section class="card warn"><h2>0-Token Findings (${warnings.length})</h2><ul>${warnings
          .map(
            (w) =>
              `<li><code>${escapeHtml(w.rule)}</code> <strong>#${escapeHtml(w.blockId)}</strong>: ${escapeHtml(w.message)}</li>`,
          )
          .join("")}</ul></section>`
      : hasExtensions
      ? `<section class="card">${doc.lang?.startsWith("ja") ? "拡張ブロックの内容は標準の検証対象外です。" : "Standard checks exclude extension contents."}</section>`
      : `<section class="card ok"><strong>0-Token Verified</strong> — ${doc.blocks.length} blocks, 0 warnings.</section>`;

  const charts = renderCharts(doc);
  const blocksHtml = doc.blocks
    .map((block) => {
      if (block.type === "state_transitions") {
        return `<section class="card" id="${escapeHtml(block.id)}">${renderStateMachineSvg(block, { highlightIssues: true })}</section>`;
      }
      if (block.type === "decision_table") {
        return `<section class="card" id="${escapeHtml(block.id)}">${renderDecisionTableSvg(block)}</section>`;
      }
      const chart = charts.get(block.id);
      if (chart?.svg) return `<section class="card" id="${escapeHtml(block.id)}">${chart.svg}</section>`;
      const warning = chart?.error ? `<p class="warn">${escapeHtml(chart.error)}</p>`
        : `<p>${doc.lang?.startsWith("ja") ? "専用の表示に未対応です。" : "No dedicated preview available."}</p>`;
      return `<section class="card" id="${escapeHtml(block.id)}"><h2>${escapeHtml(block.title)} <small>#${escapeHtml(block.id)} (${escapeHtml(block.type)})</small></h2>${warning}<pre>${escapeHtml(JSON.stringify(block, null, 2))}</pre></section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="${escapeHtml(doc.lang ?? "ja")}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"/>
<title>${escapeHtml(doc.title)}</title>
<style>
body{margin:0;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.5}
.wrap{max-width:960px;margin:0 auto}
header{margin-bottom:16px}h1{margin:0 0 4px;font-size:22px}.meta{color:#475569;font-size:13px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:14px;overflow-x:auto}
.ok{background:#f0fdf4;border-color:#86efac;color:#15803d}
.warn{background:#fffbeb;border-color:#fcd34d;color:#b45309}
pre{background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;overflow-x:auto;font-size:12px}
</style>
</head>
<body>
<div class="wrap">
<header>
  <h1>${escapeHtml(doc.title)}</h1>
  <div class="meta">${escapeHtml(doc.spec_key)}</div>
</header>
${warnSection}
${blocksHtml}
</div>
</body>
</html>
`;
}

import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

function isDirectEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(entry));
  } catch {
    return fileURLToPath(import.meta.url) === resolve(entry);
  }
}

if (isDirectEntry()) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    process.stderr.write("Usage: preview.ts <input.jiku|input.md> <output.html>\n");
    process.exit(2);
  }
  const source = await readFile(inputPath, "utf8");
  const html = renderSpecPreviewHtml(source, inputPath);
  await writeFile(outputPath, html, "utf8");
}
