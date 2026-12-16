/**
 * Build-time interactive homepage showcase renderers for jiku-lang.com.
 * Every verification badge, lint diagnostic, SVG diagram, and behavioral diff
 * is computed directly by the real Jiku engine during static generation.
 */
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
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
        label: { ja: "After（修正済み）", en: "After (Verified)" },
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
        label: { ja: "Markdown 抽出・検証", en: "Markdown Verified" },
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

function formatShowcaseWarningMessage(
  rule: string,
  rawMessage: string,
  blockId: string,
  locale: Locale,
): string {
  if (locale === "ja") return rawMessage;
  if (rule === "decision_table_conflict") {
    return `Rules #1 and #2 in #${blockId} overlap on (pro / < $50) — violates hit_policy = unique.`;
  }
  if (rule === "decision_table_gap") {
    return `1 of 4 declared domain combinations in #${blockId} is uncovered (e.g. free / >= $50).`;
  }
  if (rule === "state_invariant_violation") {
    return `Forbidden state (order=shipped, payment=unpaid) is reachable in #${blockId} via draft/unpaid → confirmed/unpaid → shipped/unpaid.`;
  }
  return rawMessage;
}

function renderVariantBody(variant: ShowcaseVariant, locale: Locale): string {
  const isJa = locale === "ja";
  const src = variant.source[locale];
  const validated = validateJikuInput(src, { filePath: variant.filePath });
  if (!validated.document) {
    throw new Error(`Homepage showcase failed to parse ${variant.filePath}`);
  }
  const warnings = collectSpecLintWarnings(validated.document);
  const block = validated.document.blocks[0];
  if (!block) {
    throw new Error(`Homepage showcase had no blocks in ${variant.filePath}`);
  }

  let svgHtml = "";
  if (block.type === "decision_table") {
    svgHtml = renderDecisionTableSvg(block);
  } else if (block.type === "state_transitions") {
    svgHtml = renderStateMachineSvg(block, { highlightIssues: true });
  }

  const copyLabel = isJa ? "コピー" : "Copy";
  const copiedLabel = isJa ? "コピー済み" : "Copied";

  const highlightedLines = renderHighlightedCodeLines({
    source: src,
    mode: variant.mode,
    addedLines: variant.addedLines ? new Set(variant.addedLines) : undefined,
    warnLines: variant.warnLines ? new Set(variant.warnLines) : undefined,
  });

  const statusHtml =
    warnings.length > 0
      ? `<div class="showcase-status is-warn">
          <div class="showcase-status-head">
            <span class="status-dot is-warn" aria-hidden="true"></span>
            <strong>${isJa ? `0-Token 検証: ${warnings.length} 件の欠陥を検出` : `0-Token Lint: ${warnings.length} issue${warnings.length > 1 ? "s" : ""} detected`}</strong>
          </div>
          <ul class="showcase-diag-list">${warnings
            .map(
              (w) =>
                `<li><code>${escapeHtml(w.rule)}</code><span>${escapeHtml(formatShowcaseWarningMessage(w.rule, w.message, w.blockId, locale))}</span></li>`,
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
                  ? "0-Token 検証合格 · 矛盾・ギャップ・禁止状態 0 件"
                  : "0-Token Verified · 0 conflicts, gaps, or violations"
            }</strong>
          </div>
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
      label: isJa ? "Native CLI" : "Native CLI",
      fileLabel: "terminal · macOS / Linux / Windows",
      code: `curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
jiku lint docs/order-spec.md`,
      note: isJa
        ? "Node.js / Bun 不要の Pure Rust 単体バイナリを 1 コマンドで配置し、Markdown と .jiku を即検証。"
        : "Zero-runtime Pure Rust binary for 5 platforms—validates both Markdown and .jiku files instantly.",
    },
    {
      id: "action",
      label: "GitHub Actions",
      fileLabel: ".github/workflows/spec.yml",
      code: `- uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
  with:
    paths: "docs/ specs/"`,
      note: isJa
        ? "PR ごとに決定論的 Lint と行動差分コメント（SVG HTML レポート）を自動投稿。"
        : "Posts deterministic lint findings and behavioral SVG diff summaries automatically on every PR.",
    },
    {
      id: "wasm",
      label: "Node / Bun / Workers",
      fileLabel: "terminal · @jiku-lang/jiku (Rust+WASM)",
      code: `curl -fsSL \\
  https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz \\
  -o /tmp/jiku.tgz
npm install -D /tmp/jiku.tgz && npx jiku lint docs/`,
      note: isJa
        ? "同一の Rust/WASM バイナリを TypeScript API・CI・ブラウザ・Cloudflare Workers から直接呼び出し。"
        : "Invoke the exact same Rust/WASM engine from Node.js 22+, Bun, browsers, or Cloudflare Workers.",
    },
    {
      id: "vscode",
      label: "VS Code (.vsix)",
      fileLabel: "terminal · .jiku & Markdown ```jiku LSP",
      code: `curl -fsSL \\
  https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-vscode.vsix \\
  -o /tmp/jiku-vscode.vsix
code --install-extension /tmp/jiku-vscode.vsix`,
      note: isJa
        ? ".jiku と Markdown 内 ```jiku のハイライト・LSP 診断/整形・ライブ SVG プレビューを 1 コマンド導入。"
        : "1-command install for .jiku & Markdown ```jiku syntax highlighting, LSP diagnostics/formatting, and live SVG preview.",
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
