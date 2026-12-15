import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { JikuLoader } from "./ui/loader";

export type BuildPlaygroundOptions = {
  title?: string;
};

export type BuildPlaygroundResult = {
  html: string;
  scriptSha256: string;
  bundleBytes: number;
};

let cachedClientBundle: string | undefined;
let cachedUiControlsCss: string | undefined;

async function readUiControlsCss(): Promise<string> {
  if (cachedUiControlsCss) return cachedUiControlsCss;
  cachedUiControlsCss = await readFile(
    join(import.meta.dir, "ui", "controls.css"),
    "utf8",
  );
  return cachedUiControlsCss;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function sanitizeInlineScript(code: string): string {
  return code.replaceAll(/<\/script/gi, "<\\/script");
}

async function bundlePlaygroundClient(): Promise<string> {
  if (cachedClientBundle) return cachedClientBundle;
  const entry = join(import.meta.dir, "playground-client.ts");
  const built = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!built.success || built.outputs.length === 0) {
    const reasons = built.logs.map((l) => l.message).join("\n");
    throw new Error(`Playground クライアントのバンドルに失敗しました: ${reasons}`);
  }
  const raw = await built.outputs[0]!.text();
  cachedClientBundle = sanitizeInlineScript(raw);
  return cachedClientBundle;
}

const PLAYGROUND_CSS = `:root {
  color-scheme: light dark;
  --bg: #f8fafc;
  --surface: #ffffff;
  --border: #cbd5e1;
  --text: #0f172a;
  --muted: #475569;
  --accent: #2563eb;
  --ok: #15803d;
  --warn: #b45309;
  --err: #b91c1c;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f172a;
    --surface: #1e293b;
    --border: #334155;
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #60a5fa;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
.pg-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.pg-header h1 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
}
.pg-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  margin-left: auto;
}
.pg-toolbar select,
.pg-toolbar button {
  font: inherit;
  font-size: 0.85rem;
  padding: 0.35rem 0.65rem;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}
.pg-toolbar button:hover { border-color: var(--accent); }
.pg-status {
  font-size: 0.8rem;
  padding: 0.25rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--muted);
}
.pg-status[data-valid="true"] { color: var(--ok); border-color: var(--ok); }
.pg-status[data-valid="false"] { color: var(--err); border-color: var(--err); }
.pg-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-height: calc(100vh - 58px);
}
@media (max-width: 820px) {
  .pg-main { grid-template-columns: minmax(0, 1fr); }
}
.pg-editor-pane {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border);
  min-width: 0;
}
@media (max-width: 820px) {
  .pg-editor-pane { border-right: none; border-bottom: 1px solid var(--border); }
}
#jiku-pg-editor {
  flex: 1;
  width: 100%;
  min-height: 360px;
  padding: 1rem;
  border: none;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.875rem;
  line-height: 1.55;
  background: var(--surface);
  color: var(--text);
}
.pg-output-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.pg-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  padding: 0.5rem 0.75rem;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.pg-tabs button {
  font: inherit;
  font-size: 0.85rem;
  padding: 0.35rem 0.7rem;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.pg-tabs button.is-active {
  color: var(--accent);
  border-color: var(--accent);
  font-weight: 600;
}
.pg-panel {
  padding: 1rem;
  overflow-x: auto;
}
.pg-cover {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.9rem 1rem;
  margin-bottom: 0.9rem;
}
.pg-cover-top { display: flex; gap: 0.5rem; align-items: center; margin-bottom: 0.25rem; }
.pg-spec-key { font-family: ui-monospace, monospace; font-weight: 700; color: var(--accent); }
.pg-status-pill { font-size: 0.75rem; padding: 0.1rem 0.45rem; border-radius: 999px; border: 1px solid var(--border); }
.pg-doc-title { margin: 0.2rem 0; font-size: 1.2rem; }
.pg-doc-desc { margin: 0.25rem 0 0; color: var(--muted); font-size: 0.9rem; }
.pg-block {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 0.85rem 1rem;
  margin-bottom: 0.75rem;
}
.pg-block-header { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-bottom: 0.5rem; }
.pg-badge { font-size: 0.75rem; padding: 0.1rem 0.45rem; border-radius: 4px; background: var(--bg); border: 1px solid var(--border); }
.pg-block-id { font-size: 0.8rem; color: var(--muted); }
.pg-block-title { margin: 0; font-size: 1rem; }
.pg-meta { margin: 0.35rem 0; font-size: 0.85rem; color: var(--muted); }
.pg-prose { margin: 0.35rem 0; white-space: pre-wrap; }
.pg-ext-note { margin: 0.25rem 0 0.5rem; font-size: 0.85rem; color: var(--warn); }
.pg-table-wrap { overflow-x: auto; }
.pg-table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
.pg-table th, .pg-table td { border: 1px solid var(--border); padding: 0.35rem 0.5rem; text-align: left; }
.pg-list { margin: 0.35rem 0; padding-left: 1.25rem; font-size: 0.875rem; }
.pg-pre {
  margin: 0.4rem 0 0;
  padding: 0.75rem;
  border-radius: 6px;
  background: var(--bg);
  border: 1px solid var(--border);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8rem;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.pg-diag-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; }
.pg-diag { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: baseline; padding: 0.55rem 0.75rem; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); font-size: 0.85rem; }
.pg-diag-error { border-left: 4px solid var(--err); }
.pg-diag-warning { border-left: 4px solid var(--warn); }
.pg-diag-sev { font-weight: 700; font-size: 0.75rem; }
.pg-diag-code { font-family: ui-monospace, monospace; font-size: 0.8rem; }
.pg-diag-loc { font-family: ui-monospace, monospace; font-size: 0.75rem; color: var(--muted); }
.pg-error-box { padding: 0.85rem; border-radius: 8px; border: 1px solid var(--err); color: var(--err); background: var(--surface); }
.pg-ok-note { color: var(--ok); font-weight: 600; }
.pg-loading-panel { display: flex; align-items: center; justify-content: center; min-height: 280px; padding: 2rem 1rem; }
[data-ui-loader] {
  --jiku-loader-accent: var(--accent);
  --jiku-loader-muted: var(--muted);
  --jiku-loader-track: var(--border);
  --jiku-loader-surface: var(--surface);
}
`;

/**
 * Builds a completely self-contained, offline-capable, strict-CSP Jiku
 * browser playground HTML file (zero network dependencies, works over `file://`).
 */
export async function buildPlaygroundHtml(
  options: BuildPlaygroundOptions = {},
): Promise<BuildPlaygroundResult> {
  const title = options.title ?? "Jiku Interactive Playground";
  const [script, uiControlsCss] = await Promise.all([
    bundlePlaygroundClient(),
    readUiControlsCss(),
  ]);
  const inlineStatusLoader = renderToStaticMarkup(
    <JikuLoader variant="inline" size={14} label="読み込み中..." />,
  );
  const previewLoader = renderToStaticMarkup(
    <div className="pg-loading-panel">
      <JikuLoader
        variant="full"
        size={76}
        label="Jiku エンジンを読み込み中..."
        phases={["文章", "判定表", "状態遷移"]}
      />
    </div>,
  );
  const scriptSha256 = createHash("sha256").update(script, "utf8").digest("base64");
  const csp = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src 'sha256-${scriptSha256}'`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");

  const html = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">
<title>${escapeHtml(title)}</title>
<style>${uiControlsCss}\n${PLAYGROUND_CSS}</style>
</head>
<body>
<header class="pg-header">
  <h1>${escapeHtml(title)}</h1>
  <span id="jiku-pg-status" class="pg-status" aria-live="polite">${inlineStatusLoader}</span>
  <div class="pg-toolbar">
    <label for="jiku-pg-preset">サンプル:</label>
    <select id="jiku-pg-preset" aria-label="サンプル仕様を選択"></select>
    <button id="jiku-pg-format" type="button">正規化 (Format)</button>
    <button id="jiku-pg-snapshot" type="button">差分ベース更新</button>
  </div>
</header>
<main class="pg-main">
  <section class="pg-editor-pane" aria-label="Jiku エディタ">
    <textarea id="jiku-pg-editor" spellcheck="false" aria-label="Jiku ソースコード"></textarea>
  </section>
  <section class="pg-output-pane" aria-label="解析結果">
    <div class="pg-tabs" role="tablist">
      <button type="button" role="tab" data-pg-tab="preview" aria-selected="true" class="is-active">Preview</button>
      <button type="button" role="tab" data-pg-tab="diagnostics" aria-selected="false">Diagnostics (<span id="jiku-pg-diag-count">0</span>)</button>
      <button type="button" role="tab" data-pg-tab="oracle" aria-selected="false">Test Oracle</button>
      <button type="button" role="tab" data-pg-tab="diff" aria-selected="false">Diff</button>
    </div>
    <div id="jiku-pg-panel-preview" class="pg-panel" role="tabpanel">${previewLoader}</div>
    <div id="jiku-pg-panel-diagnostics" class="pg-panel" role="tabpanel" hidden></div>
    <div id="jiku-pg-panel-oracle" class="pg-panel" role="tabpanel" hidden><pre id="jiku-pg-oracle-json" class="pg-pre"></pre></div>
    <div id="jiku-pg-panel-diff" class="pg-panel" role="tabpanel" hidden><pre id="jiku-pg-diff-output" class="pg-pre"></pre></div>
  </section>
</main>
<script>${script}</script>
</body>
</html>
`;

  return {
    html,
    scriptSha256,
    bundleBytes: Buffer.byteLength(script, "utf8"),
  };
}

/** Writes the standalone Jiku browser playground HTML file to `outFile`. */
export async function writePlaygroundFile(
  outFile: string,
  options: BuildPlaygroundOptions = {},
): Promise<BuildPlaygroundResult & { outFile: string }> {
  const abs = resolve(outFile);
  const built = await buildPlaygroundHtml(options);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, built.html, "utf8");
  return { ...built, outFile: abs };
}
