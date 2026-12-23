/**
 * Zero-React interactive browser playground for Jiku v2.
 * Uses @jiku-lang/jiku/core, /highlight, /spec-blocks, /lint, /logic, /exporters,
 * and /visual directly on top of the Pure Rust + WASM engine.
 */
import {
  extractEmbeddedJiku,
  formatJikuCore,
  parseJikuCore,
  replaceMarkdownJikuFences,
} from "@jiku-lang/jiku/core";
import {
  registerJikuEditorElements,
  type JikuSpecChangeDetail,
  type JikuSpecEditorElement,
} from "@jiku-lang/jiku/editor-elements";
import { exportSpecToOpenApi, exportSpecToSqlDdl } from "@jiku-lang/jiku/exporters";
import { highlightJikuAutoHtml } from "@jiku-lang/jiku/highlight";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import approved from "../../examples/review/approved/shipping.md" with { type: "text" };
import {
  diffSpecBehavior,
  extractSpecTestOracle,
  suggestSpecRepairs,
  verifySpecCertificate,
} from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import {
  renderDecisionTableSvg,
  renderStateMachineSvg,
} from "@jiku-lang/jiku/visual";
import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { mountComparison } from "./comparison";
import { PLAYGROUND_PRESETS } from "./playground-presets";

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function isMarkdownSource(src: string): boolean {
  return /(?:^|\n)\s*(?:`{3,}|~{3,})\s*jiku\b/i.test(src);
}

async function mountPlayground(): Promise<void> {
  const root = document.getElementById("jiku-playground-root");
  if (!root) return;
  const locale = root.dataset.locale === "en" ? "en" : "ja";
  const isJa = locale === "ja";
  const wasmUrl = root.dataset.wasm ?? "/assets/v/jiku_wasm.wasm";
  root.innerHTML = `<p class="pg-muted">${isJa ? "Rust/WASM エンジンを読み込み中..." : "Loading Rust/WASM engine..."}</p>`;
  try {
    await initJikuWasm(wasmUrl);
    registerJikuEditorElements();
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
        <span>${isJa ? "プリセット" : "Preset"}</span>
        <select id="pg-preset">${presetOptions}</select>
      </label>
      <div class="pg-tabs" role="group" aria-label="${isJa ? "出力" : "Output"}">
        <button type="button" data-tab="visual" class="pg-tab active" aria-pressed="true">${isJa ? "ビジュアル & 検証" : "Visual & Lint"}</button>
        <button type="button" data-tab="edit" class="pg-tab" aria-pressed="false">${isJa ? "ビジュアル編集" : "Visual Edit"}</button>
        <button type="button" data-tab="oracle" class="pg-tab" aria-pressed="false">${isJa ? "テストオラクル" : "Test Oracle"}</button>
        <button type="button" data-tab="contracts" class="pg-tab" aria-pressed="false">OpenAPI / SQL</button>
      </div>
    </div>
    <div class="pg-split">
      <div class="pg-editor-shell">
        <div class="pg-editor-head">
          <div class="showcase-file-meta">
            <span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            <span id="pg-mode-label" class="showcase-filename">playground.jiku</span>
            <span id="pg-mode-pill" class="pg-mode-pill">.jiku</span>
          </div>
          <div class="pg-editor-actions">
            <button type="button" id="pg-format-btn" class="copy-btn">${isJa ? "整形 (fmt)" : "Format"}</button>
          </div>
        </div>
        <div class="pg-editor-body">
          <div id="pg-gutter" class="pg-gutter" aria-hidden="true"></div>
          <div class="pg-editor-stage">
            <pre id="pg-highlight" class="pg-highlight" aria-hidden="true"></pre>
            <textarea id="pg-editor" class="pg-editor-input" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="${isJa ? "Jiku ソースエディタ" : "Jiku source editor"}"></textarea>
          </div>
        </div>
      </div>
      <div id="pg-output" class="pg-output"></div>
    </div>
  `;

  const select = document.getElementById("pg-preset") as HTMLSelectElement;
  const editor = document.getElementById("pg-editor") as HTMLTextAreaElement;
  const highlightPre = document.getElementById("pg-highlight") as HTMLPreElement;
  const gutter = document.getElementById("pg-gutter") as HTMLDivElement;
  const modeLabel = document.getElementById("pg-mode-label") as HTMLSpanElement;
  const modePill = document.getElementById("pg-mode-pill") as HTMLSpanElement;
  const formatBtn = document.getElementById("pg-format-btn") as HTMLButtonElement;
  const output = document.getElementById("pg-output") as HTMLDivElement;
  const tabButtons = [...root.querySelectorAll<HTMLButtonElement>(".pg-tab")];
  let activeTab: "visual" | "edit" | "oracle" | "contracts" = "visual";
  let specEditorEl: JikuSpecEditorElement | null = null;

  const syncScroll = () => {
    highlightPre.scrollTop = editor.scrollTop;
    highlightPre.scrollLeft = editor.scrollLeft;
    gutter.scrollTop = editor.scrollTop;
  };

  const renderHighlight = (src: string, isMd: boolean) => {
    const highlighted = highlightJikuAutoHtml(src, isMd ? "markdown" : "jiku");
    highlightPre.innerHTML = src.endsWith("\n") ? `${highlighted} ` : highlighted;
    const lineCount = src.split("\n").length;
    const nums: string[] = [];
    for (let i = 1; i <= lineCount; i += 1) {
      nums.push(`<span>${i}</span>`);
    }
    gutter.innerHTML = nums.join("");
    modeLabel.textContent = isMd ? "playground.md" : "playground.jiku";
    modePill.textContent = isMd ? "Markdown + ```jiku" : "Standalone .jiku";
    syncScroll();
  };

  const baseline = validateJikuInput(approved, { filePath: "playground.md" }).document!;
  const render = () => {
    const src = editor.value;
    const isMd = isMarkdownSource(src);
    renderHighlight(src, isMd);

    if (activeTab === "edit") {
      const nextPath = isMd ? "playground.md" : "playground.jiku";
      const nextBaseline = select.value === "shipping-review" ? approved : undefined;
      if (!specEditorEl || !output.contains(specEditorEl)) {
        specEditorEl = document.createElement("jiku-spec-editor") as JikuSpecEditorElement;
        specEditorEl.className = "pg-visual-editor";
        specEditorEl.setAttribute("locale", locale);
        specEditorEl.setAttribute("file-path", nextPath);
        specEditorEl.setAttribute("hide-actions", "");
        specEditorEl.addEventListener("jiku-change", (event: Event) => {
          const detail = (event as CustomEvent<JikuSpecChangeDetail>).detail;
          if (!detail || detail.source === editor.value) return;
          editor.value = detail.source;
          renderHighlight(detail.source, isMarkdownSource(detail.source));
        });
        output.replaceChildren(specEditorEl);
      }
      if (specEditorEl.getAttribute("file-path") !== nextPath) {
        specEditorEl.setAttribute("file-path", nextPath);
      }
      specEditorEl.baselineSource = nextBaseline;
      specEditorEl.source = src;
      return;
    }

    specEditorEl = null;

    const res = validateJikuInput(src, {
      allowTbd: true,
      filePath: isMd ? "playground.md" : "playground.jiku",
    });

    const errorHtml = res.diagnostics.length
      ? `<div class="pg-card pg-errors"><h3>${isJa ? "構文・スキーマ診断" : "Diagnostics"} (${res.diagnostics.length})</h3><ul>${res.diagnostics
          .map((d) => `<li><code>${esc(d.code)}</code> ${esc(d.message)}</li>`)
          .join("")}</ul></div>`
      : "";

    if (!res.document) {
      output.innerHTML =
        errorHtml || `<p class="pg-muted">${isJa ? "仕様を解析できませんでした。" : "Invalid specification."}</p>`;
      return;
    }

    const doc = res.document;
    const warnings = collectSpecLintWarnings(doc, { locale });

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

    let impact = "";
    if (select.value === "shipping-review") {
      const title = isJa ? "承認済みの $50 条件との差分" : "Compared with the approved $50 threshold";
      const next = doc.blocks.find((b) => b.id === "shipping" && b.type === "decision_table");
      const table = diffSpecBehavior(baseline, doc).decisionTables.find((t) => t.blockId === "shipping");
      let detail: string;
      if (!next || table?.comparable === false || res.diagnostics.length || res.tbdItems.length) {
        detail = isJa ? "比較不能。#shipping の列、入力範囲、未決値を確認してください。" : "Cannot compare. Check #shipping, its columns, domains and unresolved values.";
      } else if (table) {
        type Row = [string[], string[][], string[][]];
        const rows: Row[] = [
          ...table.changedOutcomes.map((x): Row => [x.inputs, x.beforeOutcomes, x.afterOutcomes]),
          ...table.newlyCovered.map((x): Row => [x.inputs, [], x.afterOutcomes]),
          ...table.newlyUncovered.map((x): Row => [x.inputs, x.beforeOutcomes, []]),
        ];
        detail = rows.length
          ? `<ul>${rows.slice(0, 8).map(([input, before, after]) =>
              `<li><code>${esc(input.join(", "))}</code> · ${esc(before.join(", ") || "—")} → <strong>${esc(after.join(", ") || "—")}</strong></li>`,
            ).join("")}</ul>`
          : (isJa ? "ルールの衝突を確認してください。" : "Review the rule conflicts.");
      } else {
        detail = isJa ? "検査した入力に送料の変更はありません。" : "No fee changes found for the checked inputs.";
      }
      impact = `<div class="pg-card" data-review-impact><h3>${title}</h3>${detail}<p>${isJa ? "判定表の代表例のみ。本文と実装は未検査です。" : "Examples from the decision table only. Prose and code are unchecked."}</p></div>`;
    }
    const warnHtml = warnings.length
      ? `<div class="pg-card pg-warnings"><h3>${isJa ? "検査結果" : "Findings"} (${warnings.length})</h3><ul>${warnings
          .map((w) => `<li><code>${esc(w.rule)}</code> <strong>#${esc(w.blockId)}</strong> — ${esc(w.message)}</li>`)
          .join("")}</ul></div>`
      : `<div class="pg-card pg-ok"><strong>${isJa ? "ルール検査" : "Rule checks"}</strong> — ${doc.blocks.length} ${isJa ? "ブロック、警告 0 件。" : "blocks, 0 warnings."}</div>`;

    const cert = verifySpecCertificate(src, {
      filename: isMd ? "playground.md" : "playground.jiku",
      allowTbd: true,
    });
    const certTone = cert.verdict === "verified" ? "pg-cert-ok" : "pg-cert-warn";
    const verdictLabel = cert.verdict.toUpperCase();
    const certSummary = isJa
      ? `判定表 ${cert.decision_tables.length} / 状態機械 ${cert.state_machines.length} / クロスブロック指摘 ${cert.cross_block_findings}`
      : `${cert.decision_tables.length} table(s) · ${cert.state_machines.length} machine(s) · ${cert.cross_block_findings} cross-block finding(s)`;
    const certHtml = `<div class="pg-card ${certTone}" data-verify-certificate="${esc(cert.verdict)}"><strong>${isJa ? "検証証明書" : "Verification Certificate"}</strong> · <code>${esc(verdictLabel)}</code> · <code>cert=${esc(cert.certificate_sha256.slice(0, 12))}</code> · <code>spec=${esc(cert.source_sha256.slice(0, 12))}</code><p class="pg-muted">${esc(certSummary)}</p></div>`;

    const repairReport = suggestSpecRepairs(doc);
    const repairsHtml = repairReport.repairs.length
      ? `<div class="pg-card" data-cegis-repairs><h3>${isJa ? "CEGIS 修復ヒント" : "CEGIS Repair Hints"} (${repairReport.repairs.length})</h3><ul>${repairReport.repairs
          .map((r) => {
            const badge = r.verified ? "✓ " : "";
            const text = isJa ? r.summaryJa : r.summary;
            return `<li><strong>${badge}<code>${esc(r.action)}</code></strong> — ${esc(text)}<br/><code>${esc(r.snippet)}</code></li>`;
          })
          .join("")}</ul></div>`
      : "";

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

    output.innerHTML = `${errorHtml}${impact}${certHtml}${warnHtml}${repairsHtml}${visuals}`;
  };

  const loadPreset = (id: string) => {
    const preset = PLAYGROUND_PRESETS.find((p) => p.id === id) ?? PLAYGROUND_PRESETS[0]!;
    editor.value = preset.source[locale];
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    render();
  };

  formatBtn.addEventListener("click", () => {
    const src = editor.value;
    if (isMarkdownSource(src)) {
      const extracted = extractEmbeddedJiku(src);
      if (extracted.fences.length > 0) {
        const replacements = extracted.fences.map((fence) => {
          const parsed = parseJikuCore(fence.rawBody);
          if (parsed.diagnostics.some((d) => d.severity === "error")) return fence.rawBody;
          return formatJikuCore(parsed.ast).replace(/\n$/, "");
        });
        editor.value = replaceMarkdownJikuFences(src, extracted.fences, replacements);
      }
    } else {
      const parsed = parseJikuCore(src);
      if (!parsed.diagnostics.some((d) => d.severity === "error")) {
        editor.value = formatJikuCore(parsed.ast);
      }
    }
    render();
  });

  editor.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.value = `${editor.value.slice(0, start)}  ${editor.value.slice(end)}`;
      editor.selectionStart = editor.selectionEnd = start + 2;
      render();
    }
  });

  editor.addEventListener("scroll", syncScroll);
  select.addEventListener("change", () => loadPreset(select.value));
  editor.addEventListener("input", render);
  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      activeTab = (btn.dataset.tab as typeof activeTab) ?? "visual";
      for (const b of tabButtons) {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-pressed", String(b === btn));
      }
      render();
    });
  }

  const params = new URLSearchParams(window.location.search);
  const requestedTab = params.get("tab");
  if (
    requestedTab === "visual" ||
    requestedTab === "edit" ||
    requestedTab === "oracle" ||
    requestedTab === "contracts"
  ) {
    activeTab = requestedTab;
    for (const b of tabButtons) {
      const isActive = b.dataset.tab === activeTab;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-pressed", String(isActive));
    }
  }
  const requestedPreset = params.get("preset");
  const initialPreset =
    PLAYGROUND_PRESETS.find((p) => p.id === requestedPreset)?.id ??
    PLAYGROUND_PRESETS[0]!.id;
  select.value = initialPreset;
  loadPreset(initialPreset);
  mountComparison(root, isJa, params.get("compare"), isMarkdownSource);
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountPlayground);
  } else {
    mountPlayground();
  }
}
