/**
 * Pure HTML template renderers for `<jiku-block-editor>` and `<jiku-spec-editor>`.
 * Kept DOM-free so every visual editor view can be unit-tested directly in Bun/Node
 * and rendered inside Shadow DOM in browsers with zero external UI frameworks.
 */
import type { BlockOf, SpecBlock } from "@jiku-lang/jiku/document";
import { analyzeDecisionTableSymbolic } from "@jiku-lang/jiku/formal";
import {
  detectDecisionTableConflicts,
  detectDecisionTableGaps,
} from "@jiku-lang/jiku/logic";
import { renderStateMachineSvg } from "@jiku-lang/jiku/visual";
import type { BlockEditorState, SpecEditorState } from "./index";

export type EditorViewLocale = "ja" | "en";
export type BlockEditorViewMode = "visual" | "code";
export type SpecEditorViewMode = "visual" | "split" | "code";

export type BlockEditorViewOptions = {
  locale?: EditorViewLocale;
  theme?: "light" | "dark";
  mode?: BlockEditorViewMode;
  readOnly?: boolean;
  hideActions?: boolean;
  activeAxisId?: string;
};

export type SpecEditorViewOptions = {
  locale?: EditorViewLocale;
  theme?: "light" | "dark";
  mode?: SpecEditorViewMode;
  readOnly?: boolean;
  hideActions?: boolean;
  filePath?: string;
  activeAxisId?: string;
};

function esc(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtCell(cell: string | readonly string[] | undefined): string {
  if (cell === undefined) return "";
  return Array.isArray(cell) ? cell.join(", ") : String(cell);
}

function renderVerificationBar(
  state: Pick<BlockEditorState, "valid" | "diagnostics" | "warnings" | "certificate" | "repairs" | "behaviorDiff">,
  locale: EditorViewLocale,
  readOnly: boolean,
): string {
  const isJa = locale === "ja";
  const hasErrors = !state.valid || state.diagnostics.some((d) => d.severity === "error");
  const hasWarnings = state.warnings.length > 0;
  const tone = hasErrors ? "is-error" : hasWarnings ? "is-warn" : "is-ok";
  const verdict = state.certificate.verdict.toUpperCase();
  const shortHash = state.certificate.certificate_sha256.slice(0, 12);

  const impact = state.behaviorDiff?.review.impact;
  const diffBadge =
    impact && impact !== "unchanged"
      ? `<span class="je-badge ${impact === "breaking" ? "is-error" : "is-warn"}" data-diff-impact="${esc(impact)}">diff: ${esc(impact)}</span>`
      : "";

  const diagItems = [
    ...state.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => `<li><code>${esc(d.code)}</code><span>${esc(d.message)}</span></li>`),
    ...state.warnings.map(
      (w) => `<li><code>${esc(w.rule)}</code><span>#${esc(w.blockId)}: ${esc(w.message)}</span></li>`,
    ),
  ];

  const repairsHtml =
    !readOnly && state.repairs.length > 0
      ? `<div class="je-repairs" data-cegis-bar>${state.repairs
          .slice(0, 4)
          .map((r) => {
            const label = isJa ? r.summaryJa : r.summary;
            const prefix = r.verified ? "✓ CEGIS: " : "CEGIS: ";
            return `<button type="button" class="je-repair-btn" data-action="apply-repair" data-repair-id="${esc(r.id)}" title="${esc(r.snippet)}">${esc(prefix + label)}</button>`;
          })
          .join("")}</div>`
      : "";

  return `<div class="je-verify-bar ${tone}" data-verify-bar="${esc(state.certificate.verdict)}">
    <div class="je-verify-head">
      <span class="je-badge ${tone}" data-cert-verdict="${esc(state.certificate.verdict)}">${esc(verdict)}</span>
      <span class="je-badge">sha256:${esc(shortHash)}…</span>
      ${diffBadge}
      <span class="je-muted">${
        hasErrors
          ? isJa
            ? "構文・スキーマエラーを確認してください"
            : "Fix syntax or schema diagnostics"
          : hasWarnings
            ? isJa
              ? `0-Token 検証: ${state.warnings.length} 件の指摘`
              : `0-Token verification: ${state.warnings.length} finding(s)`
            : isJa
              ? "0-Token 検証通過（指摘 0 件）"
              : "0-Token verified (0 findings)"
      }</span>
    </div>
    ${diagItems.length > 0 ? `<ul class="je-diag-list">${diagItems.join("")}</ul>` : ""}
    ${repairsHtml}
  </div>`;
}

function renderDecisionTableEditor(
  block: BlockOf<"decision_table">,
  locale: EditorViewLocale,
  readOnly: boolean,
): string {
  const isJa = locale === "ja";
  const dis = readOnly ? " disabled" : "";
  const conflicts = detectDecisionTableConflicts(block);
  const gaps = detectDecisionTableGaps(block);
  const symbolic = analyzeDecisionTableSymbolic(block);
  const conflictRows = new Set<number>();
  for (const c of conflicts) {
    conflictRows.add(c.rowA);
    conflictRows.add(c.rowB);
  }
  const subsumedRows = new Set<number>(symbolic.subsumedRules.map((s) => s.ruleIndex));

  const outcomeCount = block.outcome_columns?.length ?? block.rules[0]?.outcomes.length ?? 1;
  const outcomeHeaders =
    block.outcome_columns && block.outcome_columns.length > 0
      ? block.outcome_columns
      : Array.from({ length: outcomeCount }, (_, i) => (outcomeCount === 1 ? "Outcome" : `Outcome ${i + 1}`));
  const policy = block.hit_policy ?? "first";

  const statusChips: string[] = [];
  if (conflicts.length > 0) {
    statusChips.push(`<span class="je-badge is-error">⚠ ${conflicts.length} conflict</span>`);
  }
  if (gaps.uncoveredCount > 0) {
    statusChips.push(`<span class="je-badge is-warn">○ ${gaps.uncoveredCount} gap</span>`);
  }
  if (subsumedRows.size > 0) {
    statusChips.push(`<span class="je-badge is-warn">⊘ ${subsumedRows.size} subsumed</span>`);
  }
  if (statusChips.length === 0) {
    statusChips.push(`<span class="je-badge is-ok">✓ ${isJa ? "検証済" : "verified"}</span>`);
  }

  const domainRow = block.conditions
    .map((col) => {
      const vals = block.condition_domains?.[col]?.join(", ") ?? "";
      return `<td><input class="je-cell-input" type="text" data-op="dt-domain" data-col="${esc(col)}" value="${esc(vals)}" placeholder="${isJa ? "ドメイン (例: pro, free)" : "domain (e.g. pro, free)"}"${dis}/></td>`;
    })
    .join("");

  const condHeadersHtml = block.conditions
    .map(
      (h, idx) => `<th>
        <div class="je-row-actions">
          <input class="je-cell-input" type="text" data-op="dt-cond-header" data-col-idx="${idx}" value="${esc(h)}"${dis}/>
          ${!readOnly && block.conditions.length > 1 ? `<button type="button" class="je-btn is-sm is-danger" data-action="dt-rm-cond" data-col-idx="${idx}" title="${isJa ? "条件列を削除" : "Remove condition"}">×</button>` : ""}
        </div>
      </th>`,
    )
    .join("");

  const outHeadersHtml = outcomeHeaders
    .map(
      (h, idx) => `<th class="is-outcome">
        <div class="je-row-actions">
          <input class="je-cell-input" type="text" data-op="dt-out-header" data-col-idx="${idx}" value="${esc(h)}"${dis}/>
          ${!readOnly && outcomeHeaders.length > 1 ? `<button type="button" class="je-btn is-sm is-danger" data-action="dt-rm-out" data-col-idx="${idx}" title="${isJa ? "結果列を削除" : "Remove outcome"}">×</button>` : ""}
        </div>
      </th>`,
    )
    .join("");

  const rowsHtml = block.rules
    .map((rule, rIdx) => {
      const isConflict = conflictRows.has(rIdx);
      const isSubsumed = !isConflict && subsumedRows.has(rIdx);
      const cls = isConflict ? "is-conflict" : isSubsumed ? "is-subsumed" : "";
      const rowBadge = isConflict
        ? `<span class="je-badge is-error" data-row-conflict="true">⚠ ${rIdx + 1}</span>`
        : isSubsumed
          ? `<span class="je-badge is-warn" data-row-subsumed="true">⊘ ${rIdx + 1}</span>`
          : `<span class="je-muted">${rIdx + 1}</span>`;

      const condCells = block.conditions
        .map(
          (_, cIdx) =>
            `<td><input class="je-cell-input" type="text" data-op="dt-cell" data-row="${rIdx}" data-col="${cIdx}" value="${esc(fmtCell(rule.values[cIdx]))}"${dis}/></td>`,
        )
        .join("");

      const outCells = outcomeHeaders
        .map(
          (_, oIdx) =>
            `<td><input class="je-cell-input" type="text" data-op="dt-outcome" data-row="${rIdx}" data-col="${oIdx}" value="${esc(rule.outcomes[oIdx] ?? "")}"${dis}/></td>`,
        )
        .join("");

      const actionsCell = readOnly
        ? ""
        : `<td><div class="je-row-actions">
            <button type="button" class="je-btn is-sm" data-action="dt-move-up" data-row="${rIdx}" ${rIdx === 0 ? "disabled" : ""} title="${isJa ? "上へ" : "Move up"}">↑</button>
            <button type="button" class="je-btn is-sm" data-action="dt-move-down" data-row="${rIdx}" ${rIdx === block.rules.length - 1 ? "disabled" : ""} title="${isJa ? "下へ" : "Move down"}">↓</button>
            <button type="button" class="je-btn is-sm is-danger" data-action="dt-rm-rule" data-row="${rIdx}" ${block.rules.length <= 1 ? "disabled" : ""} title="${isJa ? "行を削除" : "Delete rule"}">×</button>
          </div></td>`;

      return `<tr class="${cls}" data-rule-row="${rIdx}">
        <td>${rowBadge}</td>
        ${condCells}
        <td class="je-muted">⇒</td>
        ${outCells}
        ${actionsCell}
      </tr>`;
    })
    .join("");

  return `<div data-editor-kind="decision_table">
    <div class="je-controls-row" style="margin-bottom:10px">
      <label class="je-field-label">
        <span>hit_policy</span>
        <select class="je-select" data-op="dt-hit-policy"${dis}>
          ${(["first", "unique", "any", "collect"] as const)
            .map((p) => `<option value="${p}"${p === policy ? " selected" : ""}>${p}</option>`)
            .join("")}
        </select>
      </label>
      ${statusChips.join("")}
      ${
        readOnly
          ? ""
          : `<button type="button" class="je-btn is-sm" data-action="dt-add-rule">+ ${isJa ? "ルール行" : "Rule"}</button>
             <button type="button" class="je-btn is-sm" data-action="dt-add-cond">+ ${isJa ? "条件列" : "Condition"}</button>
             <button type="button" class="je-btn is-sm" data-action="dt-add-out">+ ${isJa ? "結果列" : "Outcome"}</button>`
      }
    </div>
    <div class="je-table-wrap">
      <table class="je-table">
        <thead>
          <tr>
            <th>#</th>
            ${condHeadersHtml}
            <th>⇒</th>
            ${outHeadersHtml}
            ${readOnly ? "" : `<th>${isJa ? "操作" : "Actions"}</th>`}
          </tr>
          <tr>
            <td class="je-muted" style="font-size:11px">domain</td>
            ${domainRow}
            <td></td>
            <td colspan="${outcomeHeaders.length + (readOnly ? 0 : 1)}" class="je-muted" style="font-size:11px">${
              isJa ? "条件ドメイン（カンマ区切り、空欄で未制約）" : "Condition domains (comma-separated, blank for open)"
            }</td>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </div>`;
}

function renderStateTransitionsEditor(
  block: BlockOf<"state_transitions">,
  locale: EditorViewLocale,
  theme: "light" | "dark",
  readOnly: boolean,
  activeAxisId?: string,
): string {
  const isJa = locale === "ja";
  const dis = readOnly ? " disabled" : "";
  const isMulti = block.mode === "multi";
  const activeAxis = isMulti
    ? (block.axes.find((a) => a.id === activeAxisId) ?? block.axes[0]!)
    : undefined;
  const currentAxisId = activeAxis?.id;

  const container = isMulti ? activeAxis! : block;
  const stateSet = new Set<string>();
  if (container.initial) stateSet.add(container.initial);
  for (const t of container.terminal ?? []) stateSet.add(t);
  for (const s of container.states ?? []) stateSet.add(s.name);
  for (const tr of container.transitions) {
    stateSet.add(tr.from);
    stateSet.add(tr.to);
  }
  const states = [...stateSet];
  const terminalSet = new Set(container.terminal ?? []);

  const svgHtml = renderStateMachineSvg(block, { theme, highlightIssues: true });

  const axisTabsHtml = isMulti
    ? `<div class="je-controls-row">
        <span class="je-field-label">${isJa ? "軸:" : "Axis:"}</span>
        ${block.axes
          .map(
            (ax) =>
              `<button type="button" class="je-btn is-sm${ax.id === currentAxisId ? " is-active" : ""}" data-action="st-select-axis" data-axis-id="${esc(ax.id)}">#${esc(ax.id)} (${esc(ax.title)})</button>`,
          )
          .join("")}
      </div>`
    : "";

  const transitionsRows = container.transitions
    .map((tr, idx) => {
      const roles = tr.allowed_roles?.join(", ") ?? "";
      return `<tr>
        <td><input class="je-cell-input" type="text" data-op="st-tr-from" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.from)}"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-to" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.to)}"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-event" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.event)}"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-guard" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.guard ?? "")}" placeholder="${isJa ? "ガード条件" : "guard"}"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-roles" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(roles)}" placeholder="reviewer, admin"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-dref" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.decision_ref ?? "")}" placeholder="&SPEC#gate"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="st-tr-dout" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" value="${esc(tr.decision_outcome ?? "")}" placeholder="approve"${dis}/></td>
        ${
          readOnly
            ? ""
            : `<td><button type="button" class="je-btn is-sm is-danger" data-action="st-rm-tr" data-idx="${idx}" data-axis="${esc(currentAxisId ?? "")}" ${container.transitions.length <= 1 ? "disabled" : ""}>×</button></td>`
        }
      </tr>`;
    })
    .join("");

  const invariantsHtml = (block.invariants ?? [])
    .map((inv) => {
      const kind = inv.precedence
        ? "precedence"
        : inv.eventually
          ? "eventually"
          : inv.irreversible
            ? "irreversible"
            : "forbid";
      return `<div class="je-controls-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--jiku-ed-border)">
        <div class="je-controls-row">
          <span class="je-badge">${esc(kind)}</span>
          <strong>#${esc(inv.id)}</strong>
          <span class="je-muted">${esc(inv.description ?? "")}</span>
        </div>
        ${readOnly ? "" : `<button type="button" class="je-btn is-sm is-danger" data-action="st-rm-inv" data-inv-id="${esc(inv.id)}">×</button>`}
      </div>`;
    })
    .join("");

  return `<div data-editor-kind="state_transitions" style="display:flex;flex-direction:column;gap:12px">
    <div class="je-svg-box">${svgHtml}</div>
    ${axisTabsHtml}
    <div class="je-section-card">
      <div class="je-controls-row">
        <label class="je-field-label">
          <span>initial</span>
          <select class="je-select" data-op="st-initial" data-axis="${esc(currentAxisId ?? "")}"${dis}>
            <option value="">(none)</option>
            ${states.map((s) => `<option value="${esc(s)}"${s === container.initial ? " selected" : ""}>${esc(s)}</option>`).join("")}
          </select>
        </label>
        <span class="je-field-label">terminal:</span>
        <div class="je-chips">
          ${states
            .map(
              (s) =>
                `<button type="button" class="je-chip${terminalSet.has(s) ? " is-selected" : ""}" data-action="st-toggle-term" data-state="${esc(s)}" data-axis="${esc(currentAxisId ?? "")}"${dis}>${terminalSet.has(s) ? "◉ " : "○ "}${esc(s)}</button>`,
            )
            .join("")}
        </div>
      </div>
    </div>

    <div class="je-section-card">
      <h4 class="je-section-title">
        <span>${isJa ? "遷移一覧 (Transitions)" : "Transitions"} (${container.transitions.length})</span>
      </h4>
      <div class="je-table-wrap">
        <table class="je-table">
          <thead>
            <tr>
              <th>from</th>
              <th>to</th>
              <th>event</th>
              <th>guard</th>
              <th>allowed_roles</th>
              <th>decision_ref</th>
              <th>decision_outcome</th>
              ${readOnly ? "" : "<th></th>"}
            </tr>
          </thead>
          <tbody>${transitionsRows}</tbody>
        </table>
      </div>
      ${
        readOnly
          ? ""
          : `<div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="st-from" placeholder="from" style="width:105px"/>
              <span class="je-muted">→</span>
              <input class="je-input is-mono" type="text" data-new="st-to" placeholder="to" style="width:105px"/>
              <input class="je-input" type="text" data-new="st-event" placeholder="event" style="width:120px"/>
              <button type="button" class="je-btn is-sm is-primary" data-action="st-add-tr" data-axis="${esc(currentAxisId ?? "")}">+ ${isJa ? "遷移追加" : "Add Transition"}</button>
            </div>`
      }
    </div>

    <div class="je-section-card">
      <h4 class="je-section-title">
        <span>${isJa ? "不変条件 (Invariants · ROBDD)" : "Temporal & Safety Invariants"} (${block.invariants?.length ?? 0})</span>
      </h4>
      ${invariantsHtml || `<span class="je-muted">${isJa ? "まだ不変条件がありません。" : "No invariants defined yet."}</span>`}
      ${
        readOnly
          ? ""
          : `<div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="inv-id" placeholder="inv_id" style="width:105px"/>
              <select class="je-select" data-new="inv-kind">
                <option value="forbid">forbid</option>
                <option value="precedence">precedence</option>
                <option value="eventually">eventually</option>
                <option value="irreversible">irreversible</option>
              </select>
              <input class="je-input is-mono" type="text" data-new="inv-a" placeholder="${isMulti ? "axis:state1,state2" : "target/when states"}" style="width:155px"/>
              <input class="je-input is-mono" type="text" data-new="inv-b" placeholder="${isMulti ? "axis:req_state (opt)" : "requires/after (opt)"}" style="width:155px"/>
              <button type="button" class="je-btn is-sm" data-action="st-add-inv">+ ${isJa ? "不変条件追加" : "Add Invariant"}</button>
            </div>`
      }
    </div>
  </div>`;
}

function renderPermissionMatrixEditor(
  block: BlockOf<"permission_matrix">,
  locale: EditorViewLocale,
  readOnly: boolean,
): string {
  const isJa = locale === "ja";
  const dis = readOnly ? " disabled" : "";

  const roleHeaders = block.roles
    .map(
      (role) => `<th>
        <div class="je-row-actions">
          <input class="je-cell-input" type="text" data-op="pm-role-title" data-role-id="${esc(role.id)}" value="${esc(role.title)}"${dis}/>
          ${!readOnly && block.roles.length > 1 ? `<button type="button" class="je-btn is-sm is-danger" data-action="pm-rm-role" data-role-id="${esc(role.id)}">×</button>` : ""}
        </div>
        <div class="je-muted" style="font-size:10.5px;font-family:var(--jiku-ed-mono)">#${esc(role.id)}</div>
      </th>`,
    )
    .join("");

  const rowsHtml = block.actions
    .map((act, aIdx) => {
      const cells = block.roles
        .map((role) => {
          const level = act.permissions[role.id] ?? "deny";
          const nextLevel =
            level === "allow" ? "conditional" : level === "conditional" ? "deny" : "allow";
          return `<td>
            <button type="button" class="je-perm-btn is-${level}" data-action="pm-cycle" data-action-idx="${aIdx}" data-role-id="${esc(role.id)}" data-next-level="${nextLevel}"${dis}>${esc(level)}</button>
          </td>`;
        })
        .join("");

      return `<tr>
        <td><input class="je-cell-input" type="text" data-op="pm-act-name" data-action-idx="${aIdx}" value="${esc(act.action)}"${dis}/></td>
        <td><input class="je-cell-input" type="text" data-op="pm-act-res" data-action-idx="${aIdx}" value="${esc(act.resource ?? "")}" placeholder="resource"${dis}/></td>
        ${cells}
        <td><input class="je-cell-input" type="text" data-op="pm-act-cond" data-action-idx="${aIdx}" value="${esc(act.condition ?? "")}" placeholder="${isJa ? "条件 (conditional時)" : "condition"}"${dis}/></td>
        ${
          readOnly
            ? ""
            : `<td><button type="button" class="je-btn is-sm is-danger" data-action="pm-rm-act" data-action-idx="${aIdx}" ${block.actions.length <= 1 ? "disabled" : ""}>×</button></td>`
        }
      </tr>`;
    })
    .join("");

  return `<div data-editor-kind="permission_matrix" style="display:flex;flex-direction:column;gap:10px">
    <div class="je-table-wrap">
      <table class="je-table">
        <thead>
          <tr>
            <th>${isJa ? "操作 (action)" : "Action"}</th>
            <th>${isJa ? "対象 (resource)" : "Resource"}</th>
            ${roleHeaders}
            <th>${isJa ? "条件" : "Condition"}</th>
            ${readOnly ? "" : "<th></th>"}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    ${
      readOnly
        ? ""
        : `<div class="je-controls-row">
            <div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="pm-role-id" placeholder="role_id" style="width:110px"/>
              <input class="je-input" type="text" data-new="pm-role-title" placeholder="${isJa ? "ロール名" : "Role title"}" style="width:120px"/>
              <button type="button" class="je-btn is-sm" data-action="pm-add-role">+ ${isJa ? "ロール追加" : "Add Role"}</button>
            </div>
            <div class="je-inline-form">
              <input class="je-input" type="text" data-new="pm-act-name" placeholder="${isJa ? "新しい操作名" : "New action"}" style="width:140px"/>
              <button type="button" class="je-btn is-sm is-primary" data-action="pm-add-act">+ ${isJa ? "操作追加" : "Add Action"}</button>
            </div>
          </div>`
    }
  </div>`;
}

function renderAcceptanceCriteriaEditor(
  block: BlockOf<"acceptance_criteria">,
  locale: EditorViewLocale,
  readOnly: boolean,
): string {
  const isJa = locale === "ja";
  const dis = readOnly ? " disabled" : "";

  const scenariosHtml = block.scenarios
    .map((sc, sIdx) => {
      const casesRows = (sc.cases ?? [])
        .map((c, cIdx) => {
          const inputsStr = c.inputs
            .map((inp) => `${inp.name}=${typeof inp.value === "string" ? inp.value : JSON.stringify(inp.value)}`)
            .join(", ");
          return `<tr>
            <td><input class="je-cell-input" type="text" data-op="ac-case-id" data-sc="${sIdx}" data-ci="${cIdx}" value="${esc(c.id)}"${dis}/></td>
            <td><input class="je-cell-input" type="text" data-op="ac-case-inputs" data-sc="${sIdx}" data-ci="${cIdx}" value="${esc(inputsStr)}"${dis}/></td>
            <td><input class="je-cell-input" type="text" data-op="ac-case-expected" data-sc="${sIdx}" data-ci="${cIdx}" value="${esc(c.expected)}"${dis}/></td>
            ${
              readOnly
                ? ""
                : `<td><button type="button" class="je-btn is-sm is-danger" data-action="ac-rm-case" data-sc="${sIdx}" data-ci="${cIdx}">×</button></td>`
            }
          </tr>`;
        })
        .join("");

      return `<div class="je-section-card" data-scenario-idx="${sIdx}">
        <div class="je-controls-row" style="justify-content:space-between">
          <input class="je-input" type="text" data-op="ac-sc-title" data-sc="${sIdx}" value="${esc(sc.title)}" style="font-weight:700;flex:1"${dis}/>
          ${!readOnly && block.scenarios.length > 1 ? `<button type="button" class="je-btn is-sm is-danger" data-action="ac-rm-sc" data-sc="${sIdx}">×</button>` : ""}
        </div>
        <div class="je-controls-row">
          <label class="je-field-label" style="flex:1"><span>Given</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-given" data-sc="${sIdx}" value="${esc(sc.given)}"${dis}/></label>
          <label class="je-field-label" style="flex:1"><span>When</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-when" data-sc="${sIdx}" value="${esc(sc.when)}"${dis}/></label>
          <label class="je-field-label" style="flex:1"><span>Then</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-then" data-sc="${sIdx}" value="${esc(sc.then)}"${dis}/></label>
        </div>
        <div class="je-table-wrap">
          <table class="je-table">
            <thead><tr><th>ID</th><th>Inputs (k=v, ...)</th><th>Expected</th>${readOnly ? "" : "<th></th>"}</tr></thead>
            <tbody>${casesRows || `<tr><td colspan="${readOnly ? 3 : 4}" class="je-muted">${isJa ? "ケース未登録" : "No cases yet"}</td></tr>`}</tbody>
          </table>
        </div>
        ${
          readOnly
            ? ""
            : `<div class="je-inline-form">
                <input class="je-input is-mono" type="text" data-new="ac-id-${sIdx}" placeholder="AC-${(sc.cases?.length ?? 0) + 1}" style="width:90px"/>
                <input class="je-input is-mono" type="text" data-new="ac-inputs-${sIdx}" placeholder="tier=free, total=30" style="width:190px"/>
                <input class="je-input" type="text" data-new="ac-expected-${sIdx}" placeholder="expected" style="width:120px"/>
                <button type="button" class="je-btn is-sm" data-action="ac-add-case" data-sc="${sIdx}">+ ${isJa ? "ケース追加" : "Add Case"}</button>
              </div>`
        }
      </div>`;
    })
    .join("");

  return `<div data-editor-kind="acceptance_criteria" style="display:flex;flex-direction:column;gap:10px">
    ${scenariosHtml}
    ${readOnly ? "" : `<div><button type="button" class="je-btn is-sm" data-action="ac-add-sc">+ ${isJa ? "シナリオ追加" : "Add Scenario"}</button></div>`}
  </div>`;
}

function renderVisualBlockBody(
  block: SpecBlock,
  blockSource: string,
  locale: EditorViewLocale,
  theme: "light" | "dark",
  readOnly: boolean,
  activeAxisId?: string,
): string {
  switch (block.type) {
    case "decision_table":
      return renderDecisionTableEditor(block, locale, readOnly);
    case "state_transitions":
      return renderStateTransitionsEditor(block, locale, theme, readOnly, activeAxisId);
    case "permission_matrix":
      return renderPermissionMatrixEditor(block, locale, readOnly);
    case "acceptance_criteria":
      return renderAcceptanceCriteriaEditor(block, locale, readOnly);
    default:
      return `<div data-editor-kind="code-fallback">
        <p class="je-muted" style="margin:0 0 8px">${
          locale === "ja"
            ? `${block.type} ブロックを正規 Jiku テキストで編集します。`
            : `Edit ${block.type} block directly in canonical Jiku syntax.`
        }</p>
        <textarea class="je-code-area" data-role="block-code"${readOnly ? " readonly" : ""}>${esc(blockSource)}</textarea>
        ${readOnly ? "" : `<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-block-code">${locale === "ja" ? "コードを反映" : "Apply Code"}</button></div>`}
      </div>`;
  }
}

/**
 * Renders the full Shadow DOM inner markup for `<jiku-block-editor>`.
 */
export function renderBlockEditorMarkup(
  state: BlockEditorState,
  opts: BlockEditorViewOptions = {},
): string {
  const locale = opts.locale ?? "en";
  const isJa = locale === "ja";
  const theme = opts.theme ?? "light";
  const mode = opts.mode ?? "visual";
  const readOnly = Boolean(opts.readOnly);
  const hideActions = Boolean(opts.hideActions);
  const dis = readOnly ? " disabled" : "";

  const bodyHtml =
    mode === "code"
      ? `<div>
          <textarea class="je-code-area" data-role="block-code"${readOnly ? " readonly" : ""}>${esc(state.blockSource)}</textarea>
          ${readOnly ? "" : `<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-block-code">${isJa ? "コードを反映" : "Apply Code"}</button></div>`}
        </div>`
      : renderVisualBlockBody(state.block, state.blockSource, locale, theme, readOnly, opts.activeAxisId);

  return `<div class="je-shell" data-block-editor="${esc(state.block.id)}">
    <div class="je-toolbar">
      <div class="je-toolbar-left">
        <input class="je-title-input" type="text" data-op="block-title" value="${esc(state.block.title)}" aria-label="${isJa ? "ブロックタイトル" : "Block title"}"${dis}/>
        <span class="je-badge">#${esc(state.block.id)}</span>
        <span class="je-badge">${esc(state.block.type)}</span>
      </div>
      <div class="je-toolbar-right">
        <div class="je-seg" role="group" aria-label="Mode">
          <button type="button" class="je-btn${mode === "visual" ? " is-active" : ""}" data-action="set-mode" data-mode="visual">${isJa ? "ビジュアル" : "Visual"}</button>
          <button type="button" class="je-btn${mode === "code" ? " is-active" : ""}" data-action="set-mode" data-mode="code">${isJa ? "コード" : "Code"}</button>
        </div>
        ${
          readOnly
            ? ""
            : `<button type="button" class="je-btn" data-action="undo" ${state.canUndo ? "" : "disabled"}>↩</button>
               <button type="button" class="je-btn" data-action="redo" ${state.canRedo ? "" : "disabled"}>↪</button>`
        }
        ${
          hideActions || readOnly
            ? ""
            : `<button type="button" class="je-btn" data-action="cancel">${isJa ? "キャンセル" : "Cancel"}</button>
               <button type="button" class="je-btn is-primary" data-action="save" ${state.valid ? "" : "disabled"}>${isJa ? "保存" : "Save"}</button>`
        }
      </div>
    </div>
    ${renderVerificationBar(state, locale, readOnly)}
    <div class="je-body">${bodyHtml}</div>
  </div>`;
}

/**
 * Renders the full Shadow DOM inner markup for `<jiku-spec-editor>`.
 */
export function renderSpecEditorMarkup(
  state: SpecEditorState,
  opts: SpecEditorViewOptions = {},
): string {
  const locale = opts.locale ?? "en";
  const isJa = locale === "ja";
  const theme = opts.theme ?? "light";
  const mode = opts.mode ?? "visual";
  const readOnly = Boolean(opts.readOnly);
  const hideActions = Boolean(opts.hideActions);
  const blocks = state.document?.blocks ?? [];
  const selected =
    blocks.find((b) => b.id === state.selectedBlockId) ?? blocks[0];

  const blockTabsHtml =
    blocks.length > 0
      ? `<div class="je-block-tabs" role="tablist">
          ${blocks
            .map(
              (b) =>
                `<button type="button" role="tab" class="je-btn is-sm${selected?.id === b.id ? " is-active" : ""}" data-action="select-block" data-block-id="${esc(b.id)}">#${esc(b.id)} · ${esc(b.title)}</button>`,
            )
            .join("")}
        </div>`
      : "";

  const visualPane = selected
    ? renderVisualBlockBody(selected, state.source, locale, theme, readOnly, opts.activeAxisId)
    : `<p class="je-muted">${isJa ? "編集可能なブロックが見つかりません。コードモードで修正してください。" : "No valid block found. Switch to Code mode to fix syntax."}</p>`;

  const codePane = `<div>
    <textarea class="je-code-area" data-role="spec-code"${readOnly ? " readonly" : ""}>${esc(state.source)}</textarea>
    ${readOnly ? "" : `<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-spec-code">${isJa ? "ソースを反映" : "Apply Source"}</button></div>`}
  </div>`;

  const bodyHtml =
    mode === "code"
      ? codePane
      : mode === "split"
        ? `<div class="je-split"><div>${visualPane}</div><div>${codePane}</div></div>`
        : visualPane;

  return `<div class="je-shell" data-spec-editor>
    <div class="je-toolbar">
      <div class="je-toolbar-left">
        <strong>${esc(state.document?.title ?? opts.filePath ?? "Jiku Spec")}</strong>
        ${opts.filePath ? `<span class="je-badge">${esc(opts.filePath)}</span>` : ""}
        ${state.dirty ? `<span class="je-badge is-warn">${isJa ? "未保存" : "unsaved"}</span>` : ""}
      </div>
      <div class="je-toolbar-right">
        <div class="je-seg" role="group" aria-label="Mode">
          <button type="button" class="je-btn${mode === "visual" ? " is-active" : ""}" data-action="set-mode" data-mode="visual">${isJa ? "ビジュアル" : "Visual"}</button>
          <button type="button" class="je-btn${mode === "split" ? " is-active" : ""}" data-action="set-mode" data-mode="split">${isJa ? "分割" : "Split"}</button>
          <button type="button" class="je-btn${mode === "code" ? " is-active" : ""}" data-action="set-mode" data-mode="code">${isJa ? "コード" : "Code"}</button>
        </div>
        ${
          readOnly
            ? ""
            : `<button type="button" class="je-btn" data-action="format">fmt</button>
               <button type="button" class="je-btn" data-action="undo" ${state.canUndo ? "" : "disabled"}>↩</button>
               <button type="button" class="je-btn" data-action="redo" ${state.canRedo ? "" : "disabled"}>↪</button>`
        }
        ${
          hideActions || readOnly
            ? ""
            : `<button type="button" class="je-btn is-primary" data-action="save" ${state.valid ? "" : "disabled"}>${isJa ? "保存" : "Save"}</button>`
        }
      </div>
    </div>
    ${renderVerificationBar(state, locale, readOnly)}
    ${mode !== "code" ? blockTabsHtml : ""}
    <div class="je-body">${bodyHtml}</div>
  </div>`;
}
