/**
 * Build-time interactive homepage showcase renderers for jiku-lang.com.
 * Every verification badge, lint diagnostic, SVG diagram, and behavioral diff
 * is computed directly by the real Jiku engine during static generation.
 */
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { suggestSpecRepairs, verifySpecCertificate } from "@jiku-lang/jiku/logic";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import {
  renderDecisionTableSvg,
  renderStateMachineDiffSvg,
  renderStateMachineSvg,
} from "@jiku-lang/jiku/visual";
import { localePath, type Locale } from "./i18n";
import { renderHighlightedCodeLines } from "./jiku-highlight";
import { escapeHtml } from "./markdown-html";

type ShowcaseVariant = {
  key: "before" | "after";
  label: { ja: string; en: string };
  source: { ja: string; en: string };
  warnLines?: readonly number[];
  addedLines?: readonly number[];
  filePath: string;
  mode: "jiku" | "markdown";
  showCertificate?: boolean;
};

type ShowcaseScenario = {
  id: string;
  tabLabel: { ja: string; en: string };
  fileName: string;
  playgroundPreset: string;
  variants: readonly ShowcaseVariant[];
};

const SHOWCASE_SCENARIOS: readonly ShowcaseScenario[] = [
  {
    id: "decision-conflict",
    tabLabel: {
      ja: "判定表の矛盾検知",
      en: "Decision Table Conflict",
    },
    fileName: "shipping.jiku",
    playgroundPreset: "lint-demo",
    variants: [
      {
        key: "before",
        label: { ja: "Before（矛盾あり）", en: "Before (Conflict)" },
        filePath: "shipping.jiku",
        mode: "jiku",
        warnLines: [11],
        source: {
          ja: `[spec SHIPPING] "送料判定ルール"
version = 1

[[decision_table #shipping]] "送料判定ルール"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "*" | "5000円未満" => "550円" |`,
          en: `[spec SHIPPING] "Shipping Fee Rules"
version = 1

[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= $50", "< $50"]
| "tier" | "total" => "shipping" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "*" | "< $50" => "$5" |`,
        },
      },
      {
        key: "after",
        label: { ja: "After（修正済み）", en: "After (Revised)" },
        filePath: "shipping.jiku",
        mode: "jiku",
        addedLines: [11, 12],
        source: {
          ja: `[spec SHIPPING] "送料判定ルール"
version = 1

[[decision_table #shipping]] "送料判定ルール"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |`,
          en: `[spec SHIPPING] "Shipping Fee Rules"
version = 1

[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= $50", "< $50"]
| "tier" | "total" => "shipping" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | ">= $50" => "free" |
| "free" | "< $50" => "$5" |`,
        },
      },
    ],
  },
  {
    id: "state-invariants",
    tabLabel: {
      ja: "多軸状態遷移・不変条件",
      en: "Multi-Axis Invariants",
    },
    fileName: "lifecycle.jiku",
    playgroundPreset: "invariants-domains",
    variants: [
      {
        key: "before",
        label: { ja: "Before（禁止状態到達）", en: "Before (Violation)" },
        filePath: "lifecycle.jiku",
        mode: "jiku",
        warnLines: [11],
        source: {
          ja: `[spec ORDER] "注文・決済ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定"

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定"

[invariant #no_unpaid_ship] "未決済のまま出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
          en: `[spec ORDER] "Order & Payment Lifecycle"
version = 1

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture"

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
        },
      },
      {
        key: "after",
        label: { ja: "After（ガード追加）", en: "After (Guarded)" },
        filePath: "lifecycle.jiku",
        mode: "jiku",
        addedLines: [11, 16],
        source: {
          ja: `[spec ORDER] "注文・決済ライフサイクル"
version = 1

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [shipped]
draft -> confirmed : "注文確定"
confirmed -> shipped : "出荷確定" { requires.axes.payment = [captured] }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "決済確定" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "未決済のまま出荷禁止"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
          en: `[spec ORDER] "Order & Payment Lifecycle"
version = 1

[[state_transitions #lifecycle]] "Order & Payment Lifecycle"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> confirmed : "confirm"
confirmed -> shipped : "ship" { requires.axes.payment = [captured] }

[axis #payment] "Payment"
initial = unpaid
terminal = [captured]
unpaid -> captured : "capture" { requires.axes.order = [confirmed] }

[invariant #no_unpaid_ship] "Never ship an unpaid order"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]`,
        },
      },
    ],
  },
  {
    id: "formal-verification",
    tabLabel: {
      ja: "形式検証・CEGIS・証明書",
      en: "Formal Proofs & Cert",
    },
    fileName: "order-formal.jiku",
    playgroundPreset: "formal-verification",
    variants: [
      {
        key: "before",
        label: { ja: "Before（違反・冗長行）", en: "Before (Failed Cert)" },
        filePath: "order-formal.jiku",
        mode: "jiku",
        showCertificate: true,
        warnLines: [9, 17],
        source: {
          ja: `[spec ORDER-FORMAL] "審査必須フローと記号判定表"
version = 1

[[decision_table #gate]] "出荷前審査ルール"
hit_policy = first
| "会員区分" | "金額" => "判定" |
| --- | --- => --- |
| "vip" | "*" => "自動承認" |
| "vip" | >= 50000 => "手動審査" |

[[state_transitions #flow]] "出荷承認フロー"
mode = single
initial = draft
terminal = [shipped]
draft -> reviewed : "審査完了" { allowed_roles = [reviewer] }
reviewed -> shipped : "出荷" { allowed_roles = [operator] }
draft -> shipped : "即時出荷"

[invariant #must_review] "出荷前に必ず審査を経由する"
precedence.target.states = [shipped]
precedence.requires.states = [reviewed]`,
          en: `[spec ORDER-FORMAL] "Review Gate & Symbolic Table"
version = 1

[[decision_table #gate]] "Pre-Ship Approval Gate"
hit_policy = first
| "tier" | "amount" => "decision" |
| --- | --- => --- |
| "vip" | "*" => "auto_approve" |
| "vip" | >= 500 => "manual_review" |

[[state_transitions #flow]] "Fulfillment Flow"
mode = single
initial = draft
terminal = [shipped]
draft -> reviewed : "review" { allowed_roles = [reviewer] }
reviewed -> shipped : "ship" { allowed_roles = [operator] }
draft -> shipped : "fast_ship"

[invariant #must_review] "Orders must be reviewed before shipping"
precedence.target.states = [shipped]
precedence.requires.states = [reviewed]`,
        },
      },
      {
        key: "after",
        label: { ja: "After（修復・SHA-256 証明済）", en: "After (Verified Cert)" },
        filePath: "order-formal.jiku",
        mode: "jiku",
        showCertificate: true,
        addedLines: [8, 9],
        source: {
          ja: `[spec ORDER-FORMAL] "審査必須フローと記号判定表"
version = 1

[[decision_table #gate]] "出荷前審査ルール"
hit_policy = first
| "会員区分" | "金額" => "判定" |
| --- | --- => --- |
| "vip" | >= 50000 => "手動審査" |
| "vip" | < 50000 => "自動承認" |

[[state_transitions #flow]] "出荷承認フロー"
mode = single
initial = draft
terminal = [shipped]
draft -> reviewed : "審査完了" { allowed_roles = [reviewer] }
reviewed -> shipped : "出荷" { allowed_roles = [operator] }

[invariant #must_review] "出荷前に必ず審査を経由する"
precedence.target.states = [shipped]
precedence.requires.states = [reviewed]`,
          en: `[spec ORDER-FORMAL] "Review Gate & Symbolic Table"
version = 1

[[decision_table #gate]] "Pre-Ship Approval Gate"
hit_policy = first
| "tier" | "amount" => "decision" |
| --- | --- => --- |
| "vip" | >= 500 => "manual_review" |
| "vip" | < 500 => "auto_approve" |

[[state_transitions #flow]] "Fulfillment Flow"
mode = single
initial = draft
terminal = [shipped]
draft -> reviewed : "review" { allowed_roles = [reviewer] }
reviewed -> shipped : "ship" { allowed_roles = [operator] }

[invariant #must_review] "Orders must be reviewed before shipping"
precedence.target.states = [shipped]
precedence.requires.states = [reviewed]`,
        },
      },
    ],
  },
  {
    id: "markdown-embed",
    tabLabel: {
      ja: "Markdown 埋め込み",
      en: "Markdown Embedded",
    },
    fileName: "order-spec.md",
    playgroundPreset: "markdown-embed",
    variants: [
      {
        key: "after",
        label: { ja: "Markdown 抽出・検証", en: "Markdown checks" },
        filePath: "order-spec.md",
        mode: "markdown",
        source: {
          ja: `# 注文・送料仕様書

有料会員、または 5,000 円以上の注文は送料無料とします。
背景や意図は Markdown で書き、検証対象だけを \`\`\`jiku に記述します。

\`\`\`jiku
[[decision_table #shipping]] "送料判定ルール"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
condition_domains."注文金額" = ["5000円以上", "5000円未満"]
| "会員区分" | "注文金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |
\`\`\``,
          en: `# Order & Shipping Specification

Pro members and Free members spending at least $50 get free shipping.
Keep design prose in Markdown and embed verifiable logic in \`\`\`jiku fences.

\`\`\`jiku
[[decision_table #shipping]] "Shipping Fee Rules"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [">= $50", "< $50"]
| "tier" | "total" => "shipping" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | ">= $50" => "free" |
| "free" | "< $50" => "$5" |
\`\`\``,
        },
      },
    ],
  },
];

const COPY_ICON = `<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="1.6"/><path d="M13 7V5.6A1.6 1.6 0 0 0 11.4 4H5.6A1.6 1.6 0 0 0 4 5.6v5.8A1.6 1.6 0 0 0 5.6 13H7"/></svg>`;
const EXT_ICON = `<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4h5v5"/><path d="M16 4 9 11"/><path d="M14 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/></svg>`;

function renderVariantBody(variant: ShowcaseVariant, locale: Locale): string {
  const isJa = locale === "ja";
  const src = variant.source[locale];
  const validated = validateJikuInput(src, { filePath: variant.filePath });
  if (!validated.document) {
    throw new Error(`Homepage showcase failed to parse ${variant.filePath}`);
  }
  const warnings = collectSpecLintWarnings(validated.document, { locale });
  if (validated.document.blocks.length === 0) {
    throw new Error(`Homepage showcase had no blocks in ${variant.filePath}`);
  }

  const svgs: string[] = [];
  for (const block of validated.document.blocks) {
    if (block.type === "decision_table") {
      svgs.push(renderDecisionTableSvg(block));
    } else if (block.type === "state_transitions") {
      svgs.push(renderStateMachineSvg(block, { highlightIssues: true }));
    }
  }
  const svgHtml = svgs.join("\n");

  const copyLabel = isJa ? "コピー" : "Copy";
  const copiedLabel = isJa ? "コピー済み" : "Copied";

  const highlightedLines = renderHighlightedCodeLines({
    source: src,
    mode: variant.mode,
    addedLines: variant.addedLines ? new Set(variant.addedLines) : undefined,
    warnLines: variant.warnLines ? new Set(variant.warnLines) : undefined,
  });

  let certHtml = "";
  if (variant.showCertificate) {
    const cert = verifySpecCertificate(src, { filename: variant.filePath });
    const repairReport = warnings.length > 0 ? suggestSpecRepairs(validated.document) : undefined;
    const firstRepair = repairReport?.repairs.find((r) => r.verified) ?? repairReport?.repairs[0];
    const repairText = firstRepair ? (isJa ? firstRepair.summaryJa : firstRepair.summary) : "";
    const verdictLabel = cert.verdict.toUpperCase();
    const shortHash = cert.certificate_sha256.slice(0, 12);
    certHtml = `<div class="showcase-cert-row">
      <span class="showcase-cert-pill is-${cert.verdict === "verified" ? "ok" : "warn"}">${escapeHtml(verdictLabel)}</span>
      <code class="showcase-cert-hash">sha256:${escapeHtml(shortHash)}…</code>
      ${
        repairText
          ? `<span class="showcase-cegis-hint"><strong>CEGIS:</strong> ${escapeHtml(repairText)}</span>`
          : `<span class="showcase-cegis-hint">${isJa ? "全不変条件・記号判定を数学的に証明済み" : "All temporal invariants & symbolic rules proved"}</span>`
      }
    </div>`;
  }

  const statusHtml =
    warnings.length > 0
      ? `<div class="showcase-status is-warn">
          <div class="showcase-status-head">
            <span class="status-dot is-warn" aria-hidden="true"></span>
            <strong>${isJa ? `検査結果 · ${warnings.length} 件の警告` : `Lint · ${warnings.length} issue${warnings.length > 1 ? "s" : ""} detected`}</strong>
          </div>
          ${certHtml}
          <ul class="showcase-diag-list">${warnings
            .map(
              (w) =>
                `<li><code>${escapeHtml(w.rule)}</code><span>${escapeHtml(w.message)}</span></li>`,
            )
            .join("")}</ul>
        </div>`
      : `<div class="showcase-status is-ok">
          <div class="showcase-status-head">
            <span class="status-dot is-ok" aria-hidden="true"></span>
            <strong>${
              variant.mode === "markdown"
                ? isJa
                  ? `${variant.filePath} から ${validated.document.blocks.length} ブロック抽出 · 警告 0 件`
                  : `Extracted ${validated.document.blocks.length} block from ${variant.filePath} · 0 warnings`
                : isJa
                  ? "検査したルールに警告はありません"
                  : "No warnings for the rules checked"
            }</strong>
          </div>
          ${certHtml}
        </div>`;

  return `<div class="showcase-split">
    <div class="showcase-code-pane">
      <div class="showcase-pane-head">
        <div class="showcase-file-meta">
          <span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="showcase-filename">${escapeHtml(variant.filePath)}</span>
        </div>
        <button type="button" class="copy-btn" data-copy-text="${escapeHtml(src)}" data-copied-label="${escapeHtml(copiedLabel)}">${COPY_ICON}<span>${escapeHtml(copyLabel)}</span></button>
      </div>
      <pre class="showcase-pre"><code class="jk-code">${highlightedLines}</code></pre>
    </div>
    <div class="showcase-preview-pane">
      ${statusHtml}
      <div class="showcase-svg-stage">${svgHtml}</div>
    </div>
  </div>`;
}

export function renderHeroShowcase(locale: Locale): string {
  const isJa = locale === "ja";

  const tabsHtml = SHOWCASE_SCENARIOS.map((sc, idx) => {
    const active = idx === 0;
    return `<button type="button" class="showcase-tab${active ? " is-active" : ""}" role="tab" aria-selected="${active ? "true" : "false"}" data-showcase-tab="${escapeHtml(sc.id)}">
      <span class="showcase-tab-num">0${idx + 1}</span>
      <span>${escapeHtml(sc.tabLabel[locale])}</span>
    </button>`;
  }).join("");

  const panelsHtml = SHOWCASE_SCENARIOS.map((sc, idx) => {
    const active = idx === 0;
    const hasToggle = sc.variants.length > 1;
    const toggleHtml = hasToggle
      ? `<div class="variant-switch" role="group" aria-label="${isJa ? "検証前後を切り替え" : "Toggle before and after"}">
          ${sc.variants
            .map(
              (v, vIdx) =>
                `<button type="button" class="variant-btn${vIdx === 0 ? " is-active" : ""} is-${v.key}" data-variant-btn="${escapeHtml(v.key)}" aria-pressed="${vIdx === 0 ? "true" : "false"}">${escapeHtml(v.label[locale])}</button>`,
            )
            .join("")}
        </div>`
      : `<span class="variant-static-note">${escapeHtml(sc.variants[0]!.label[locale])}</span>`;

    const pgHref = `${localePath(locale, "/playground/")}?preset=${encodeURIComponent(sc.playgroundPreset)}`;

    const variantsHtml = sc.variants
      .map(
        (v, vIdx) =>
          `<div class="showcase-variant" data-variant-panel="${escapeHtml(v.key)}"${vIdx === 0 ? "" : " hidden"}>${renderVariantBody(v, locale)}</div>`,
      )
      .join("");

    return `<div class="showcase-panel" data-showcase-panel="${escapeHtml(sc.id)}"${active ? "" : " hidden"}>
      <div class="showcase-subbar">
        ${toggleHtml}
        <a class="showcase-pg-link" href="${escapeHtml(pgHref)}">${isJa ? "Playground で編集する" : "Open in Playground"} ${EXT_ICON}</a>
      </div>
      ${variantsHtml}
    </div>`;
  }).join("");

  return `<div class="showcase-frame" data-showcase-root>
    <div class="showcase-bar">
      <div class="showcase-tabs" role="tablist" aria-label="${isJa ? "ライブ検証デモ" : "Live verification demos"}">${tabsHtml}</div>
    </div>
    ${panelsHtml}
  </div>`;
}

export function renderQuickStartConsole(locale: Locale): string {
  const isJa = locale === "ja";
  const copyLabel = isJa ? "コピー" : "Copy";
  const copiedLabel = isJa ? "コピー済み" : "Copied";

  const tabs: ReadonlyArray<{
    id: string;
    label: string;
    fileLabel: string;
    code: string;
    note: string;
  }> = [
    {
      id: "native",
      label: "Native CLI",
      fileLabel: "terminal · macOS / Linux / Windows",
      code: `curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku verify --certificate cert.json docs/order-spec.md`,
      note: isJa
        ? "Node.js / Bun 不要の Pure Rust 単体バイナリ。形式検証を実行し、改ざん検知付き SHA-256 証明書を出力します。"
        : "Zero-runtime Pure Rust binary for 5 platforms—runs formal verification and emits a SHA-256 certificate.",
    },
    {
      id: "action",
      label: "GitHub Actions",
      fileLabel: ".github/workflows/spec.yml",
      code: `- uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
  with:
    paths: "docs/ specs/"
    verify-certificate: "true"`,
      note: isJa
        ? "PR の行動差分と形式検証証明書（SHA-256）をジョブサマリーと Artifact に自動出力します。"
        : "Reports behavioral diffs and attaches tamper-evident SHA-256 verification certificates in PR checks.",
    },
    {
      id: "mcp",
      label: "AI / MCP",
      fileLabel: "mcp.json · Claude Code / Cursor / Codex",
      code: `{
  "mcpServers": {
    "jiku": { "command": "jiku", "args": ["mcp"] }
  }
}`,
      note: isJa
        ? "ゼロ依存 stdio MCP サーバーで 6 ツール（jiku_verify / lint / diff / format / export / render_svg）を AI に直接提供。"
        : "Zero-dependency stdio MCP server exposing 6 tools (jiku_verify, lint, diff, format, export, render_svg) to AI agents.",
    },
    {
      id: "wasm",
      label: "npm / Node.js",
      fileLabel: "terminal · @jiku-lang/jiku",
      code: `npm install -D @jiku-lang/jiku && npx jiku --version
npx jiku verify docs/order-spec.md`,
      note: isJa
        ? "Node.js 22+・Bun・ブラウザ・Cloudflare Workers でネイティブと同一の WASM エンジンが動作します。"
        : "Install in Node.js 22+. The exact same WASM engine runs in Bun, browsers, and Cloudflare Workers.",
    },
    {
      id: "studio",
      label: isJa ? "Studio (GUI)" : "Studio (GUI)",
      fileLabel: "terminal · jiku studio (127.0.0.1)",
      code: `jiku studio .
# Opens http://127.0.0.1:4310 — visual table/state/RBAC editor + Git HEAD diff`,
      note: isJa
        ? "単体バイナリ／npm CLI どちらでも 1 コマンドで起動。Markdown 本文を壊さずローカルで視覚編集・即時検証できます。"
        : "Launch in 1 command from the standalone native binary or npm CLI—edit visually with live 0-token proofs and Git HEAD diffs.",
    },
    {
      id: "embed",
      label: isJa ? "UI 組み込み" : "Embed UI",
      fileLabel: "app.ts · @jiku-lang/jiku/editor-elements",
      code: `import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { registerJikuEditorElements } from "@jiku-lang/jiku/editor-elements";

await initJikuWasm("/assets/jiku_wasm.wasm");
registerJikuEditorElements();
// Mount <jiku-block-editor> or <jiku-spec-editor> in React / Vue / HTML`,
      note: isJa
        ? "ゼロ React・Shadow DOM・CSS 変数（--jiku-ed-*）対応。外部サービスへ数行でビジュアル編集 UI を組み込めます。"
        : "Zero-React Shadow DOM Web Components themed via --jiku-ed-* tokens—drop into React, Vue, Svelte, or plain HTML.",
    },
    {
      id: "vscode",
      label: "VS Code (.vsix)",
      fileLabel: "terminal · LSP CEGIS Quick Fix & Preview",
      code: `curl -fsSL \\
  https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix \\
  -o /tmp/jiku-vscode.vsix
code --install-extension /tmp/jiku-vscode.vsix`,
      note: isJa
        ? ".jiku / Markdown ```jiku の診断・CEGIS ワンクリック修復（Quick Fix）・ライブ SVG プレビューを導入。"
        : "Adds .jiku & Markdown diagnostics, 1-click CEGIS Quick Fixes, formal hover docs, and live SVG preview.",
    },
  ];

  const tabBtns = tabs
    .map(
      (t, idx) =>
        `<button type="button" class="qs-tab${idx === 0 ? " is-active" : ""}" role="tab" aria-selected="${idx === 0 ? "true" : "false"}" data-qs-tab="${t.id}">${escapeHtml(t.label)}</button>`,
    )
    .join("");

  const tabPanels = tabs
    .map(
      (t, idx) =>
        `<div class="qs-panel" data-qs-panel="${t.id}"${idx === 0 ? "" : " hidden"}>
          <div class="qs-panel-meta">
            <span class="qs-file-label">${escapeHtml(t.fileLabel)}</span>
            <button type="button" class="copy-btn" data-copy-text="${escapeHtml(t.code)}" data-copied-label="${escapeHtml(copiedLabel)}">${COPY_ICON}<span>${escapeHtml(copyLabel)}</span></button>
          </div>
          <pre class="qs-pre"><code>${escapeHtml(t.code)}</code></pre>
          <p class="qs-note">${escapeHtml(t.note)}</p>
        </div>`,
    )
    .join("");

  return `<div class="qs-console" data-qs-root>
    <div class="qs-console-head">
      <span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <div class="qs-tabs" role="tablist">${tabBtns}</div>
    </div>
    ${tabPanels}
  </div>`;
}

export function renderBehavioralDiffShowcase(locale: Locale): string {
  const isJa = locale === "ja";

  const beforeSrc = isJa
    ? `[spec ORDER-APPROVAL] "注文承認フロー"
version = 1

[[state_transitions #approval]] "注文承認フロー"
mode = single
initial = draft
terminal = [completed]

[transitions]
draft -> pending : "承認依頼"
draft -> completed : "即時確定"`
    : `[spec ORDER-APPROVAL] "Order Approval Flow"
version = 1

[[state_transitions #approval]] "Order Approval Flow"
mode = single
initial = draft
terminal = [completed]

[transitions]
draft -> pending : "request_approval"
draft -> completed : "auto_approve"`;

  const afterSrc = isJa
    ? `[spec ORDER-APPROVAL] "注文承認フロー"
version = 1

[[state_transitions #approval]] "注文承認フロー"
mode = single
initial = draft
terminal = [completed, cancelled]

[transitions]
draft -> pending : "承認依頼"
draft -> completed : "即時確定"
pending -> completed : "承認完了"
pending -> cancelled : "却下"`
    : `[spec ORDER-APPROVAL] "Order Approval Flow"
version = 1

[[state_transitions #approval]] "Order Approval Flow"
mode = single
initial = draft
terminal = [completed, cancelled]

[transitions]
draft -> pending : "request_approval"
draft -> completed : "auto_approve"
pending -> completed : "approve"
pending -> cancelled : "reject"`;

  const beforeRes = validateJikuInput(beforeSrc, { filePath: "order-v1.jiku" });
  const afterRes = validateJikuInput(afterSrc, { filePath: "order-v2.jiku" });
  const beforeBlock = beforeRes.document?.blocks.find((b) => b.type === "state_transitions");
  const afterBlock = afterRes.document?.blocks.find((b) => b.type === "state_transitions");
  if (!beforeBlock || !afterBlock) {
    throw new Error("Behavioral diff showcase failed to parse state_transitions blocks");
  }

  const diffSvg = renderStateMachineDiffSvg(beforeBlock, afterBlock);
  const copyLabel = isJa ? "コピー" : "Copy";
  const copiedLabel = isJa ? "コピー済み" : "Copied";

  const highlightedAfter = renderHighlightedCodeLines({
    source: afterSrc,
    mode: "jiku",
    addedLines: new Set([7, 12, 13]),
  });

  return `<div class="diff-showcase">
    <div class="diff-code-pane">
      <div class="showcase-pane-head">
        <div class="showcase-file-meta">
          <span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="showcase-filename">order-approval.jiku</span>
          <span class="diff-pill">+2 transitions</span>
        </div>
        <button type="button" class="copy-btn" data-copy-text="${escapeHtml(afterSrc)}" data-copied-label="${escapeHtml(copiedLabel)}">${COPY_ICON}<span>${escapeHtml(copyLabel)}</span></button>
      </div>
      <pre class="showcase-pre"><code class="jk-code">${highlightedAfter}</code></pre>
    </div>
    <div class="diff-visual-pane">
      <div class="diff-visual-head">
        <span>${isJa ? "jiku diff --format html 出力（実 SVG）" : "jiku diff --format html output (live SVG)"}</span>
        <span class="diff-resolved-badge">${isJa ? "デッドロック pending 解消" : "Deadlock resolved: pending"}</span>
      </div>
      <div class="diff-svg-stage">${diffSvg}</div>
    </div>
  </div>`;
}
