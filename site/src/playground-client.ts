/**
 * Zero-React interactive browser playground for Jiku v2.
 * Uses @jiku-lang/jiku/spec-blocks, /lint, /logic, /exporters, and /visual directly.
 */
import { exportSpecToOpenApi, exportSpecToSqlDdl } from "@jiku-lang/jiku/exporters";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import {
  renderDecisionTableSvg,
  renderStateMachineSvg,
} from "@jiku-lang/jiku/visual";
import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { PLAYGROUND_PRESETS } from "./playground-presets";

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function mountPlayground(): Promise<void> {
  const root = document.getElementById("jiku-playground-root");
  if (!root) return;
  const locale = root.dataset.locale === "en" ? "en" : "ja";
  const wasmUrl = root.dataset.wasm ?? "/assets/v/jiku_wasm.wasm";
  root.innerHTML = `<p class="pg-muted">${locale === "en" ? "Loading Rust/WASM engine..." : "Rust/WASM エンジンを読み込み中..."}</p>`;
  try {
    await initJikuWasm(wasmUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    root.innerHTML = `<div class="pg-card pg-errors"><h3>WASM Initialization Error</h3><p>${esc(msg)}</p></div>`;
    return;
  }

  const presetOptions = PLAYGROUND_PRESETS.map(
    (p) => `<option value="${esc(p.id)}">${esc(p.label[locale])}</option>`,
  ).join("");

  root.innerHTML = `
    <div class="pg-toolbar">
      <label class="pg-label">
        <span>${locale === "en" ? "Preset" : "プリセット"}</span>
        <select id="pg-preset">${presetOptions}</select>
      </label>
      <div class="pg-tabs" role="tablist">
        <button type="button" data-tab="visual" class="pg-tab active">${locale === "en" ? "Visual & Lint" : "ビジュアル & 検証"}</button>
        <button type="button" data-tab="oracle" class="pg-tab">${locale === "en" ? "Test Oracle" : "テストオラクル"}</button>
        <button type="button" data-tab="contracts" class="pg-tab">OpenAPI / SQL</button>
      </div>
    </div>
    <div class="pg-split">
      <textarea id="pg-editor" class="pg-editor" spellcheck="false"></textarea>
      <div id="pg-output" class="pg-output"></div>
    </div>
  `;

  const select = document.getElementById("pg-preset") as HTMLSelectElement;
  const editor = document.getElementById("pg-editor") as HTMLTextAreaElement;
  const output = document.getElementById("pg-output") as HTMLDivElement;
  const tabButtons = [...root.querySelectorAll<HTMLButtonElement>(".pg-tab")];
  let activeTab: "visual" | "oracle" | "contracts" = "visual";

  const render = () => {
    const src = editor.value;
    const isMd = /^\s*#/m.test(src) && src.includes("```jiku");
    const res = validateJikuInput(src, {
      allowTbd: true,
      filePath: isMd ? "playground.md" : "playground.jiku",
    });

    const errorHtml = res.diagnostics.length
      ? `<div class="pg-card pg-errors"><h3>${locale === "en" ? "Diagnostics" : "構文・スキーマ診断"} (${res.diagnostics.length})</h3><ul>${res.diagnostics
          .map((d) => `<li><code>${esc(d.code)}</code> ${esc(d.message)}</li>`)
          .join("")}</ul></div>`
      : "";

    if (!res.document) {
      output.innerHTML =
        errorHtml || `<p class="pg-muted">${locale === "en" ? "Invalid specification." : "仕様を解析できませんでした。"}</p>`;
      return;
    }

    const doc = res.document;
    const warnings = collectSpecLintWarnings(doc);

    if (activeTab === "oracle") {
      const oracle = extractSpecTestOracle(doc);
      output.innerHTML = `${errorHtml}<pre class="code-block"><code>${esc(JSON.stringify(oracle, null, 2))}</code></pre>`;
      return;
    }

    if (activeTab === "contracts") {
      const openapi = exportSpecToOpenApi(doc, { format: "yaml" }).text;
      const sql = exportSpecToSqlDdl(doc, { dialect: "postgres" }).sql;
      output.innerHTML = `${errorHtml}
        <div class="pg-card"><h3>OpenAPI 3.1 (YAML)</h3><pre class="code-block"><code>${esc(openapi)}</code></pre></div>
        <div class="pg-card"><h3>SQL DDL (PostgreSQL)</h3><pre class="code-block"><code>${esc(sql)}</code></pre></div>`;
      return;
    }

    const warnHtml = warnings.length
      ? `<div class="pg-card pg-warnings"><h3>${locale === "en" ? "0-Token Verification Findings" : "0-Token 検証結果"} (${warnings.length})</h3><ul>${warnings
          .map((w) => `<li><code>${esc(w.rule)}</code> <strong>#${esc(w.blockId)}</strong> — ${esc(w.message)}</li>`)
          .join("")}</ul></div>`
      : `<div class="pg-card pg-ok"><strong>${locale === "en" ? "0-Token Verified" : "0-Token 検証合格"}</strong> — ${doc.blocks.length} ${locale === "en" ? "blocks, 0 warnings." : "ブロック、警告 0 件。"}</div>`;

    const visuals = doc.blocks
      .map((block) => {
        if (block.type === "state_transitions") {
          return `<div class="pg-card">${renderStateMachineSvg(block, { highlightIssues: true })}</div>`;
        }
        if (block.type === "decision_table") {
          return `<div class="pg-card">${renderDecisionTableSvg(block)}</div>`;
        }
        return `<div class="pg-card"><h3>${esc(block.title)} <small>#${esc(block.id)} (${esc(block.type)})</small></h3></div>`;
      })
      .join("");

    output.innerHTML = `${errorHtml}${warnHtml}${visuals}`;
  };

  const loadPreset = (id: string) => {
    const preset = PLAYGROUND_PRESETS.find((p) => p.id === id) ?? PLAYGROUND_PRESETS[0]!;
    editor.value = preset.source[locale];
    render();
  };

  select.addEventListener("change", () => loadPreset(select.value));
  editor.addEventListener("input", render);
  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      activeTab = (btn.dataset.tab as typeof activeTab) ?? "visual";
      for (const b of tabButtons) b.classList.toggle("active", b === btn);
      render();
    });
  }

  const params = new URLSearchParams(window.location.search);
  const requestedPreset = params.get("preset");
  const initialPreset =
    PLAYGROUND_PRESETS.find((p) => p.id === requestedPreset)?.id ??
    PLAYGROUND_PRESETS[0]!.id;
  select.value = initialPreset;
  loadPreset(initialPreset);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountPlayground);
  } else {
    mountPlayground();
  }
}
