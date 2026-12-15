import {
  diffJikuAst,
  formatJikuCore,
  formatJikuDiffSummary,
  parseJikuCore,
} from "./core/index";
import type { SpecBlock, SpecDocument } from "./specs/document";
import { formatSpecJiku, validateSpecJiku } from "./specs/jiku/index";
import { collectSpecLintWarnings } from "./specs/lint";
import { diffSpecBehavior, extractSpecTestOracle } from "./specs/logic";
import { isExtensionBlock } from "./specs/protocol";

type PlaygroundPreset = {
  id: string;
  label: string;
  source: string;
};

const PRESETS: readonly PlaygroundPreset[] = [
  {
    id: "logic",
    label: "注文・送料ルール（判定表＋状態遷移＋不変条件）",
    source: `[spec ORDER-PLAYGROUND] "注文・送料ルール"
version = 1
doc_status = active
description = "ブラウザ上で Jiku の判定表・状態遷移・不変条件・テストオラクルを即時検証できます。"

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |

[[state_transitions #lifecycle]] "注文・決済ライフサイクル"
mode = multi

[flag #cancelled] "キャンセル済"
default = false

[axis #order] "注文"
initial = draft
terminal = [shipped]
* -> draft : "注文作成"
draft -> confirmed : "注文確定" { requires.flags.cancelled = false }
confirmed -> shipped : "出荷確定" { requires.axes.payment = [captured], requires.flags.cancelled = false }

[axis #payment] "決済"
initial = unpaid
terminal = [captured]
unpaid -> captured : "課金確定" { requires.axes.order = [confirmed], requires.flags.cancelled = false }

[invariant #no_unpaid_ship] "未決済のまま出荷してはならない"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]

[[acceptance_criteria #ac]] "受入基準"
[scenario] "送料の計算"
given = "会員区分と購入金額が与えられる"
when = "送料を計算する"
then = "規定の送料を返す"
ref = &ORDER-PLAYGROUND#shipping

[case #AC-1]
input."会員" = "有料"
input."金額" = "5000円未満"
expected = "無料"

[case #AC-2]
input."会員" = "無料"
input."金額" = "5000円未満"
expected = "550円"
`,
  },
  {
    id: "api",
    label: "API 仕様＋物理データモデル",
    source: `[spec API-DEMO] "注文 API とデータ定義"
version = 1
doc_status = proposed

[[api_operation #create_order]] "注文を作成する"
method = POST
path = "/v1/orders"
authentication = "Bearer JWT"

[request_body] "注文リクエスト"
required = true
content."application/json".schema = { type = "object", required = ["sku"], properties = { sku = { type = "string" } } }
content."application/json".example = { sku = "SKU-001" }

[response "201"] "作成成功"
content."application/json".schema = { type = "object", required = ["id"], properties = { id = { type = "string" } } }
content."application/json".example = { id = "ord_01" }

[[data_model #orders_db]] "注文テーブル"
mode = physical

[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "注文ID" |
| sku | text | false | "商品コード" |
`,
  },
  {
    id: "extension",
    label: "x- 拡張ブロックサンプル",
    source: `[spec EXT-DEMO] "拡張ブロック検証"
version = 1

[[markdown #overview]] "概要"
body = "Layer 2 で定義済みの x- 名前空間ブロックを記述し、Layer 4 プラグインで拡張できます。"

[[x-acme.milestone #release]] "リリース計画"
owner = "platform-team"
target_quarter = "2026-Q4"
`,
  },
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderBlockPreview(block: SpecBlock): HTMLElement {
  const card = el("section", "pg-block");
  card.setAttribute("data-block-id", block.id);
  card.setAttribute("data-block-type", block.type);

  const head = el("header", "pg-block-header");
  head.append(
    el("span", "pg-badge", block.type),
    el("code", "pg-block-id", `#${block.id}`),
    el("h3", "pg-block-title", block.title),
  );
  card.append(head);

  if (isExtensionBlock(block)) {
    card.append(
      el(
        "p",
        "pg-ext-note",
        `拡張ブロック ${block.type}（Layer 4 レンダラーで専用表示を登録可能）`,
      ),
    );
    if (block.properties) {
      card.append(el("pre", "pg-pre", JSON.stringify(block.properties, null, 2)));
    }
    return card;
  }

  switch (block.type) {
    case "markdown":
    case "callout":
      card.append(el("p", "pg-prose", block.body));
      break;
    case "decision_table": {
      const meta = el("div", "pg-meta", `hit_policy: ${block.hit_policy ?? "first"}`);
      card.append(meta);
      const wrap = el("div", "pg-table-wrap");
      const table = el("table", "pg-table");
      const thead = el("thead");
      const headRow = el("tr");
      for (const c of block.conditions) headRow.append(el("th", "pg-cond", c));
      for (const o of block.outcome_columns ?? ["結果"]) headRow.append(el("th", "pg-out", o));
      thead.append(headRow);
      table.append(thead);
      const tbody = el("tbody");
      for (const rule of block.rules) {
        const tr = el("tr");
        for (const v of rule.values) {
          tr.append(el("td", undefined, Array.isArray(v) ? v.join(" | ") : v));
        }
        for (const o of rule.outcomes) tr.append(el("td", "pg-out-cell", o));
        tbody.append(tr);
      }
      table.append(tbody);
      wrap.append(table);
      card.append(wrap);
      break;
    }
    case "state_transitions": {
      const list = el("ul", "pg-list");
      const axes =
        block.mode === "multi"
          ? block.axes
          : [{ id: "main", title: block.title, initial: block.initial, transitions: block.transitions }];
      for (const axis of axes) {
        const li = el(
          "li",
          undefined,
          `${axis.title} (#${axis.id}, initial=${axis.initial ?? "-"}): ${axis.transitions.map((t) => `${t.from} -> ${t.to} (${t.event})`).join(", ")}`,
        );
        list.append(li);
      }
      card.append(list);
      if (block.invariants && block.invariants.length > 0) {
        card.append(
          el(
            "p",
            "pg-meta",
            `不変条件: ${block.invariants.map((inv) => `#${inv.id} ${inv.description}`).join(" / ")}`,
          ),
        );
      }
      break;
    }
    case "api_operation": {
      card.append(el("p", "pg-api-sig", `${block.method} ${block.path}`));
      const statuses = Object.entries(block.responses)
        .map(([code, res]) => `${code}: ${res.description}`)
        .join(" / ");
      card.append(el("p", "pg-meta", `Responses: ${statuses}`));
      break;
    }
    case "data_model": {
      if (block.mode === "physical") {
        for (const t of block.tables) {
          card.append(
            el(
              "p",
              "pg-meta",
              `table ${t.name} (PK: ${t.primary_key.join(", ")}) — ${t.columns.map((c) => `${c.name}:${c.type}`).join(", ")}`,
            ),
          );
        }
      } else {
        card.append(
          el("p", "pg-meta", `entities: ${block.entities.map((e) => e.title).join(", ")}`),
        );
      }
      break;
    }
    case "acceptance_criteria": {
      const list = el("ul", "pg-list");
      for (const sc of block.scenarios) {
        const count = sc.cases?.length ?? 0;
        list.append(el("li", undefined, `${sc.title}（ケース ${count} 件）`));
      }
      card.append(list);
      break;
    }
    default:
      card.append(el("pre", "pg-pre", JSON.stringify(block, null, 2)));
  }

  return card;
}

function renderDocumentPreview(container: HTMLElement, doc: SpecDocument): void {
  container.replaceChildren();
  const cover = el("div", "pg-cover");
  const topRow = el("div", "pg-cover-top");
  topRow.append(el("span", "pg-spec-key", doc.spec_key));
  if (doc.doc_status) topRow.append(el("span", "pg-status-pill", doc.doc_status));
  cover.append(topRow, el("h2", "pg-doc-title", doc.title));
  if (doc.description) cover.append(el("p", "pg-doc-desc", doc.description));
  container.append(cover);

  for (const block of doc.blocks) {
    container.append(renderBlockPreview(block));
  }
}

function bootPlayground(): void {
  const editor = document.getElementById("jiku-pg-editor") as HTMLTextAreaElement | null;
  const presetSelect = document.getElementById("jiku-pg-preset") as HTMLSelectElement | null;
  const formatBtn = document.getElementById("jiku-pg-format") as HTMLButtonElement | null;
  const snapshotBtn = document.getElementById("jiku-pg-snapshot") as HTMLButtonElement | null;
  const statusEl = document.getElementById("jiku-pg-status");
  const previewEl = document.getElementById("jiku-pg-panel-preview");
  const diagsEl = document.getElementById("jiku-pg-panel-diagnostics");
  const oraclePre = document.getElementById("jiku-pg-oracle-json");
  const diffPre = document.getElementById("jiku-pg-diff-output");
  const diagTabBadge = document.getElementById("jiku-pg-diag-count");

  if (!editor || !presetSelect || !formatBtn || !snapshotBtn || !statusEl || !previewEl || !diagsEl || !oraclePre || !diffPre) {
    return;
  }

  for (const preset of PRESETS) {
    const opt = el("option", undefined, preset.label);
    opt.value = preset.id;
    presetSelect.append(opt);
  }

  let baselineSource = PRESETS[0]!.source;
  editor.value = PRESETS[0]!.source;

  const tabButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-pg-tab]")];
  const panels: Record<string, HTMLElement> = {
    preview: previewEl,
    diagnostics: diagsEl,
    oracle: document.getElementById("jiku-pg-panel-oracle")!,
    diff: document.getElementById("jiku-pg-panel-diff")!,
  };

  function activateTab(tabName: string): void {
    for (const btn of tabButtons) {
      const active = btn.dataset.pgTab === tabName;
      btn.setAttribute("aria-selected", active ? "true" : "false");
      btn.classList.toggle("is-active", active);
    }
    for (const [name, panel] of Object.entries(panels)) {
      panel.hidden = name !== tabName;
    }
  }

  for (const btn of tabButtons) {
    btn.addEventListener("click", () => {
      if (btn.dataset.pgTab) activateTab(btn.dataset.pgTab);
    });
  }

  function evaluate(): void {
    const source = editor!.value;
    const validated = validateSpecJiku(source, { allowTbd: true });
    const diags: { severity: string; code: string; line?: number; col?: number; message: string }[] =
      validated.diagnostics.map((d) => ({
        severity: d.severity,
        code: d.code,
        line: d.span?.start.line,
        col: d.span?.start.col,
        message: d.message,
      }));

    if (validated.valid && validated.document) {
      for (const w of collectSpecLintWarnings(validated.document)) {
        diags.push({
          severity: "warning",
          code: `JIKU_LINT_${w.rule.toUpperCase()}`,
          message: w.message,
        });
      }
      renderDocumentPreview(previewEl!, validated.document);
      const oracle = extractSpecTestOracle(validated.document);
      oraclePre!.textContent = JSON.stringify(oracle, null, 2);
    } else {
      previewEl!.replaceChildren(
        el(
          "div",
          "pg-error-box",
          "構文またはスキーマエラーがあるためプレビューを更新できません。Diagnostics タブを確認してください。",
        ),
      );
      oraclePre!.textContent = "// 仕様が有効になるとテストオラクル JSON が表示されます。";
    }

    // Render diagnostics list
    diagsEl!.replaceChildren();
    if (diags.length === 0) {
      diagsEl!.append(el("p", "pg-ok-note", "エラー・警告はありません。"));
    } else {
      const ul = el("ul", "pg-diag-list");
      for (const d of diags) {
        const li = el("li", `pg-diag pg-diag-${d.severity}`);
        li.setAttribute("data-diag-code", d.code);
        const loc = d.line ? `L${d.line}:${d.col ?? 1}` : "doc";
        li.append(
          el("span", "pg-diag-sev", d.severity.toUpperCase()),
          el("code", "pg-diag-code", d.code),
          el("span", "pg-diag-loc", loc),
          el("span", "pg-diag-msg", d.message),
        );
        ul.append(li);
      }
      diagsEl!.append(ul);
    }

    const errCount = diags.filter((d) => d.severity === "error").length;
    const warnCount = diags.filter((d) => d.severity === "warning").length;
    if (diagTabBadge) diagTabBadge.textContent = String(diags.length);
    statusEl!.textContent =
      errCount > 0
        ? `エラー ${errCount} 件 / 警告 ${warnCount} 件`
        : `有効（${validated.document?.blocks.length ?? 0} ブロック / 警告 ${warnCount} 件）`;
    statusEl!.setAttribute("data-valid", errCount === 0 ? "true" : "false");

    // Semantic + behavioral diff against baseline snapshot
    const baseCore = parseJikuCore(baselineSource);
    const curCore = parseJikuCore(source);
    const semDiff = diffJikuAst(baseCore.ast, curCore.ast);
    const summary = formatJikuDiffSummary(semDiff);
    const lines: string[] = [];
    if (summary) {
      lines.push("=== Semantic Diff ===", summary);
    }
    const baseVal = validateSpecJiku(baselineSource, { allowTbd: true });
    if (baseVal.valid && baseVal.document && validated.valid && validated.document) {
      const beh = diffSpecBehavior(baseVal.document, validated.document);
      if (
        beh.decisionTables.length > 0 ||
        beh.stateMachines.length > 0 ||
        beh.permissionMatrices.length > 0
      ) {
        lines.push("", "=== Behavioral Diff ===", JSON.stringify(beh, null, 2));
      }
    }
    diffPre!.textContent =
      lines.length > 0 ? lines.join("\n") : "ベースラインからの意味的・行動的な変更はありません。";
  }

  presetSelect.addEventListener("change", () => {
    const chosen = PRESETS.find((p) => p.id === presetSelect.value) ?? PRESETS[0]!;
    baselineSource = chosen.source;
    editor.value = chosen.source;
    evaluate();
  });

  formatBtn.addEventListener("click", () => {
    const validated = validateSpecJiku(editor.value, { allowTbd: false });
    if (validated.valid && validated.document) {
      editor.value = formatSpecJiku(validated.document);
      evaluate();
      return;
    }
    const core = parseJikuCore(editor.value);
    if (core.diagnostics.length === 0) {
      editor.value = formatJikuCore(core.ast);
      evaluate();
    }
  });

  snapshotBtn.addEventListener("click", () => {
    baselineSource = editor.value;
    evaluate();
  });

  editor.addEventListener("input", evaluate);
  activateTab("preview");
  evaluate();
}

bootPlayground();
