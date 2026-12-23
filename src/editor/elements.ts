/**
 * `@jiku-lang/jiku/editor-elements` — Zero-dependency, framework-agnostic
 * embeddable visual editor Web Components (`<jiku-block-editor>` and
 * `<jiku-spec-editor>`).
 *
 * Works in Vanilla HTML, React 19, Vue 3, Svelte, ADeT X, `jiku studio`, and
 * browser playgrounds via Shadow DOM encapsulation, `--jiku-ed-*` CSS custom
 * properties, and standard `jiku-change` / `jiku-save` / `jiku-cancel` events.
 * SSR-safe: importing in Node.js / Bun / Next.js never touches DOM globals.
 */
import type { SpecBlock, SpecDocument } from "@jiku-lang/jiku/document";
import type { RepairHint, VerificationCertificate } from "@jiku-lang/jiku/formal";
import type { SpecLintWarning } from "@jiku-lang/jiku/lint";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { renderStateMachineSvg } from "@jiku-lang/jiku/visual";
import type { SpecProjectDiffResult } from "../tools/diff";
import {
  createBlockEditorSession,
  createSpecEditorSession,
  type BlockEditorSession,
  type BlockEditorState,
  type JikuBlockEditOp,
  type SpecEditorSession,
  type SpecEditorState,
  type StateConditionEditInput,
} from "./index";
import {
  analyzeDecisionTableRowStates,
  renderBlockEditorMarkup,
  renderDecisionRowGutterHtml,
  renderDecisionTableStatusChips,
  renderSpecEditorMarkup,
  renderVerificationBar,
  type BlockEditorViewMode,
  type BlockEditorViewOptions,
  type EditorViewLocale,
  type SpecEditorViewMode,
  type SpecEditorViewOptions,
} from "./renderers";
import { JIKU_EDITOR_CSS, JIKU_EDITOR_THEME_TOKENS } from "./styles";

export {
  JIKU_EDITOR_CSS,
  JIKU_EDITOR_THEME_TOKENS,
  renderBlockEditorMarkup,
  renderSpecEditorMarkup,
  type BlockEditorViewMode,
  type BlockEditorViewOptions,
  type EditorViewLocale,
  type SpecEditorViewMode,
  type SpecEditorViewOptions,
};

export type JikuBlockChangeDetail = {
  block: SpecBlock;
  blockId: string;
  source: string;
  blockSource: string;
  valid: boolean;
  warnings: SpecLintWarning[];
  certificate: VerificationCertificate;
  repairs: RepairHint[];
  behaviorDiff?: SpecProjectDiffResult;
  dirty: boolean;
};

export type JikuBlockSaveDetail = {
  block: SpecBlock;
  blockId: string;
  source: string;
  blockSource: string;
  certificate: VerificationCertificate;
};

export type JikuSpecChangeDetail = {
  source: string;
  document?: SpecDocument;
  selectedBlockId: string | null;
  valid: boolean;
  warnings: SpecLintWarning[];
  certificate: VerificationCertificate;
  repairs: RepairHint[];
  behaviorDiff?: SpecProjectDiffResult;
  dirty: boolean;
};

export type JikuSpecSaveDetail = {
  source: string;
  document?: SpecDocument;
  certificate: VerificationCertificate;
};

function parseCsv(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseInputsString(raw: string): { name: string; value: unknown }[] {
  return raw
    .split(",")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq < 0) return { name: pair, value: "" };
      const name = pair.slice(0, eq).trim();
      const rawVal = pair.slice(eq + 1).trim();
      if (rawVal === "true") return { name, value: true };
      if (rawVal === "false") return { name, value: false };
      if (rawVal === "null") return { name, value: null };
      if (/^-?\d+(?:\.\d+)?$/.test(rawVal)) return { name, value: Number(rawVal) };
      return { name, value: rawVal };
    })
    .filter((entry) => entry.name.length > 0);
}

function parseConditionText(raw: string, multi: boolean): StateConditionEditInput | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!multi) {
    const states = parseCsv(trimmed);
    return states.length > 0 ? { states } : undefined;
  }
  const axes: Record<string, string[]> = {};
  for (const seg of trimmed.split(";")) {
    const part = seg.trim();
    if (!part) continue;
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const axis = part.slice(0, colon).trim();
    const vals = parseCsv(part.slice(colon + 1));
    if (axis && vals.length > 0) axes[axis] = vals;
  }
  return Object.keys(axes).length > 0 ? { axes } : undefined;
}

function mapInputChangeToOp(
  target: HTMLInputElement | HTMLSelectElement,
  block: SpecBlock,
): JikuBlockEditOp | null {
  const op = target.dataset.op;
  if (!op) return null;
  const val = target.value;
  switch (op) {
    case "block-title":
      return { type: "set_title", title: val };
    case "dt-hit-policy":
      return { type: "dt_set_hit_policy", hitPolicy: val as "first" | "unique" | "any" | "collect" };
    case "dt-cond-header":
      return { type: "dt_set_condition_header", colIndex: Number(target.dataset.colIdx), header: val };
    case "dt-out-header":
      return { type: "dt_set_outcome_header", colIndex: Number(target.dataset.colIdx), header: val };
    case "dt-domain": {
      const colIdx = target.dataset.colIdx;
      const col =
        (block.type === "decision_table" && colIdx !== undefined
          ? block.conditions[Number(colIdx)]
          : undefined) ??
        target.dataset.col ??
        "";
      const list = parseCsv(val);
      return { type: "dt_set_condition_domain", column: col, values: list.length > 0 ? list : null };
    }
    case "dt-cell": {
      const multi = val.includes(",") ? parseCsv(val) : val;
      return {
        type: "dt_set_cell",
        rowIndex: Number(target.dataset.row),
        colIndex: Number(target.dataset.col),
        value: multi,
      };
    }
    case "dt-outcome":
      return {
        type: "dt_set_outcome",
        rowIndex: Number(target.dataset.row),
        colIndex: Number(target.dataset.col),
        value: val,
      };
    case "st-initial":
      return {
        type: "st_set_initial",
        state: val || null,
        axisId: target.dataset.axis || undefined,
      };
    case "st-tr-from":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { from: val },
      };
    case "st-tr-to":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { to: val },
      };
    case "st-tr-event":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { event: val },
      };
    case "st-tr-guard":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { guard: val || null },
      };
    case "st-tr-roles": {
      const list = parseCsv(val);
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { allowedRoles: list.length > 0 ? list : null },
      };
    }
    case "st-tr-dref":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { decisionRef: val || null },
      };
    case "st-tr-dout":
      return {
        type: "st_update_transition",
        index: Number(target.dataset.idx),
        axisId: target.dataset.axis || undefined,
        patch: { decisionOutcome: val || null },
      };
    case "pm-role-title":
      return { type: "pm_update_role", roleId: target.dataset.roleId ?? "", title: val };
    case "pm-act-name":
      return { type: "pm_update_action", actionIndex: Number(target.dataset.actionIdx), patch: { action: val } };
    case "pm-act-res":
      return { type: "pm_update_action", actionIndex: Number(target.dataset.actionIdx), patch: { resource: val || null } };
    case "pm-act-cond":
      return { type: "pm_update_action", actionIndex: Number(target.dataset.actionIdx), patch: { condition: val || null } };
    case "ac-sc-title":
      return { type: "ac_update_scenario", scenarioIndex: Number(target.dataset.sc), patch: { title: val } };
    case "ac-sc-given":
      return { type: "ac_update_scenario", scenarioIndex: Number(target.dataset.sc), patch: { given: val } };
    case "ac-sc-when":
      return { type: "ac_update_scenario", scenarioIndex: Number(target.dataset.sc), patch: { when: val } };
    case "ac-sc-then":
      return { type: "ac_update_scenario", scenarioIndex: Number(target.dataset.sc), patch: { then: val } };
    case "ac-case-id":
      return { type: "ac_update_case", scenarioIndex: Number(target.dataset.sc), caseIndex: Number(target.dataset.ci), patch: { id: val } };
    case "ac-case-inputs":
      return {
        type: "ac_update_case",
        scenarioIndex: Number(target.dataset.sc),
        caseIndex: Number(target.dataset.ci),
        patch: { inputs: parseInputsString(val) },
      };
    case "ac-case-expected":
      return { type: "ac_update_case", scenarioIndex: Number(target.dataset.sc), caseIndex: Number(target.dataset.ci), patch: { expected: val } };
    default: {
      void block;
      return null;
    }
  }
}

function mapActionClickToOp(
  btn: HTMLElement,
  shadow: ShadowRoot,
  block: SpecBlock,
): JikuBlockEditOp | null {
  const action = btn.dataset.action;
  if (!action) return null;
  const valOf = (sel: string): string =>
    (shadow.querySelector<HTMLInputElement | HTMLSelectElement>(sel)?.value ?? "").trim();

  switch (action) {
    case "dt-add-rule":
      return { type: "dt_add_rule" };
    case "dt-add-cond":
      return { type: "dt_add_condition_column", header: `cond_${(block.type === "decision_table" ? block.conditions.length : 0) + 1}` };
    case "dt-rm-cond":
      return { type: "dt_remove_condition_column", colIndex: Number(btn.dataset.colIdx) };
    case "dt-add-out":
      return { type: "dt_add_outcome_column", header: "Outcome" };
    case "dt-rm-out":
      return { type: "dt_remove_outcome_column", colIndex: Number(btn.dataset.colIdx) };
    case "dt-rm-rule":
      return { type: "dt_remove_rule", rowIndex: Number(btn.dataset.row) };
    case "dt-move-up": {
      const r = Number(btn.dataset.row);
      return r > 0 ? { type: "dt_move_rule", fromIndex: r, toIndex: r - 1 } : null;
    }
    case "dt-move-down": {
      const r = Number(btn.dataset.row);
      return { type: "dt_move_rule", fromIndex: r, toIndex: r + 1 };
    }
    case "st-toggle-term":
      return {
        type: "st_toggle_terminal",
        state: btn.dataset.state ?? "",
        axisId: btn.dataset.axis || undefined,
      };
    case "st-rm-tr":
      return {
        type: "st_remove_transition",
        index: Number(btn.dataset.idx),
        axisId: btn.dataset.axis || undefined,
      };
    case "st-add-tr": {
      const from = valOf('[data-new="st-from"]');
      const to = valOf('[data-new="st-to"]');
      const event = valOf('[data-new="st-event"]');
      if (!from || !to || !event) return null;
      return {
        type: "st_add_transition",
        from,
        to,
        event,
        axisId: btn.dataset.axis || undefined,
      };
    }
    case "st-rm-inv":
      return { type: "st_remove_invariant", invariantId: btn.dataset.invId ?? "" };
    case "st-add-inv": {
      const id = valOf('[data-new="inv-id"]');
      const kind = (valOf('[data-new="inv-kind"]') || "forbid") as
        | "forbid"
        | "precedence"
        | "eventually"
        | "irreversible";
      const multi = block.type === "state_transitions" && block.mode === "multi";
      const condA = parseConditionText(valOf('[data-new="inv-a"]'), multi);
      const condB = parseConditionText(valOf('[data-new="inv-b"]'), multi);
      if (!id || !condA) return null;
      if (kind === "forbid") {
        return { type: "st_upsert_invariant", invariant: { id, kind, forbid: condA } };
      }
      if (kind === "precedence" && condB) {
        return {
          type: "st_upsert_invariant",
          invariant: { id, kind, precedence: { target: condA, requires: condB } },
        };
      }
      if (kind === "eventually" && condB) {
        return {
          type: "st_upsert_invariant",
          invariant: { id, kind, eventually: { from: condA, target: condB } },
        };
      }
      if (kind === "irreversible") {
        return {
          type: "st_upsert_invariant",
          invariant: { id, kind, irreversible: { when: condA, ...(condB ? { forbid_after: condB } : {}) } },
        };
      }
      return null;
    }
    case "pm-cycle":
      return {
        type: "pm_set_permission",
        actionIndex: Number(btn.dataset.actionIdx),
        roleId: btn.dataset.roleId ?? "",
        level: (btn.dataset.nextLevel ?? "deny") as "allow" | "conditional" | "deny",
      };
    case "pm-add-role": {
      const id = valOf('[data-new="pm-role-id"]');
      const title = valOf('[data-new="pm-role-title"]') || id;
      if (!id) return null;
      return { type: "pm_add_role", id, title };
    }
    case "pm-rm-role":
      return { type: "pm_remove_role", roleId: btn.dataset.roleId ?? "" };
    case "pm-add-act": {
      const act = valOf('[data-new="pm-act-name"]');
      if (!act) return null;
      return { type: "pm_add_action", action: act };
    }
    case "pm-rm-act":
      return { type: "pm_remove_action", actionIndex: Number(btn.dataset.actionIdx) };
    case "ac-add-sc":
      return {
        type: "ac_add_scenario",
        title: "New scenario",
        given: "Given precondition",
        when: "When action runs",
        then: "Then expected outcome holds",
      };
    case "ac-rm-sc":
      return { type: "ac_remove_scenario", scenarioIndex: Number(btn.dataset.sc) };
    case "ac-add-case": {
      const scIdx = Number(btn.dataset.sc);
      const id = valOf(`[data-new="ac-id-${scIdx}"]`) || `AC-${Date.now() % 1000}`;
      const inputs = parseInputsString(valOf(`[data-new="ac-inputs-${scIdx}"]`));
      const expected = valOf(`[data-new="ac-expected-${scIdx}"]`) || "expected";
      return { type: "ac_add_case", scenarioIndex: scIdx, id, inputs, expected };
    }
    case "ac-rm-case":
      return {
        type: "ac_remove_case",
        scenarioIndex: Number(btn.dataset.sc),
        caseIndex: Number(btn.dataset.ci),
      };
    default:
      return null;
  }
}

/**
 * Patches live verification chrome, row highlights, datalists, and SVG previews
 * in-place during text typing so focus, caret position, IME composition, and
 * pending button clicks are never disrupted by innerHTML replacement.
 */
function patchLiveChrome(
  shadow: ShadowRoot,
  state: Pick<
    BlockEditorState,
    "valid" | "diagnostics" | "warnings" | "certificate" | "repairs" | "behaviorDiff" | "dirty" | "canUndo" | "canRedo" | "source"
  >,
  block: SpecBlock | undefined,
  opts: { locale: EditorViewLocale; theme: "light" | "dark"; readOnly: boolean },
): void {
  const verifySlot = shadow.querySelector<HTMLElement>("[data-verify-slot]");
  if (verifySlot) {
    verifySlot.innerHTML = renderVerificationBar(state, opts.locale, opts.readOnly);
  }

  const dirtySlot = shadow.querySelector<HTMLElement>("[data-dirty-slot]");
  if (dirtySlot) {
    dirtySlot.innerHTML = state.dirty
      ? `<span class="je-badge is-warn">${opts.locale === "ja" ? "未保存" : "unsaved"}</span>`
      : "";
  }

  const undoBtn = shadow.querySelector<HTMLButtonElement>('[data-action="undo"]');
  if (undoBtn) undoBtn.disabled = !state.canUndo;
  const redoBtn = shadow.querySelector<HTMLButtonElement>('[data-action="redo"]');
  if (redoBtn) redoBtn.disabled = !state.canRedo;
  const saveBtn = shadow.querySelector<HTMLButtonElement>('[data-action="save"]');
  if (saveBtn) saveBtn.disabled = !state.valid;

  const specCode = shadow.querySelector<HTMLTextAreaElement>('[data-role="spec-code"]');
  if (specCode && shadow.activeElement !== specCode) {
    specCode.value = state.source;
  }

  if (block?.type === "decision_table") {
    const stats = analyzeDecisionTableRowStates(block);
    const statusSlot = shadow.querySelector<HTMLElement>("[data-dt-status-slot]");
    if (statusSlot) {
      statusSlot.innerHTML = renderDecisionTableStatusChips(
        {
          conflictCount: stats.conflictCount,
          uncoveredCount: stats.uncoveredCount,
          subsumedCount: stats.subsumedRows.size,
        },
        opts.locale,
      );
    }

    for (let rIdx = 0; rIdx < block.rules.length; rIdx += 1) {
      const rowEl = shadow.querySelector<HTMLTableRowElement>(`tr[data-rule-row="${rIdx}"]`);
      if (!rowEl) continue;
      const isConflict = stats.conflictRows.has(rIdx);
      const isSubsumed = !isConflict && stats.subsumedRows.has(rIdx);
      rowEl.classList.toggle("is-conflict", isConflict);
      rowEl.classList.toggle("is-subsumed", isSubsumed);
      const gutter = rowEl.querySelector<HTMLElement>(`[data-row-gutter="${rIdx}"]`);
      if (gutter) {
        gutter.innerHTML = renderDecisionRowGutterHtml(rIdx, isConflict, isSubsumed);
      }
    }

    // Keep condition column domain inputs and autocomplete datalists synchronized.
    block.conditions.forEach((col, cIdx) => {
      const domInput = shadow.querySelector<HTMLInputElement>(
        `input[data-op="dt-domain"][data-col-idx="${cIdx}"]`,
      );
      if (domInput) domInput.dataset.col = col;
      const dlId = `je-dl-${block.id}-${cIdx}`;
      const vals = block.condition_domains?.[col];
      let dl = shadow.querySelector<HTMLDataListElement>(`datalist[data-dl-col="${cIdx}"]`);
      if (vals && vals.length > 0) {
        if (!dl) {
          dl = document.createElement("datalist");
          dl.id = dlId;
          dl.dataset.dlCol = String(cIdx);
          shadow.querySelector('[data-editor-kind="decision_table"]')?.append(dl);
        }
        dl.innerHTML = [...vals, "*"]
          .map((v) => `<option value="${v.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></option>`)
          .join("");
        for (const cell of shadow.querySelectorAll<HTMLInputElement>(`input[data-op="dt-cell"][data-col="${cIdx}"]`)) {
          cell.setAttribute("list", dlId);
        }
      } else if (dl) {
        dl.remove();
        for (const cell of shadow.querySelectorAll<HTMLInputElement>(`input[data-op="dt-cell"][data-col="${cIdx}"]`)) {
          cell.removeAttribute("list");
        }
      }
    });
  } else if (block?.type === "state_transitions") {
    const svgBox = shadow.querySelector<HTMLElement>("[data-svg-preview]");
    if (svgBox) {
      svgBox.innerHTML = renderStateMachineSvg(block, { theme: opts.theme, highlightIssues: true });
    }
  }
}

function handleInlineFormEnter(ev: KeyboardEvent): boolean {
  if (ev.key !== "Enter") return false;
  const target = ev.target as HTMLElement | null;
  if (!target?.dataset.new) return false;
  const form = target.closest(".je-inline-form");
  const submitBtn = form?.querySelector<HTMLButtonElement>("button[data-action]");
  if (!submitBtn) return false;
  ev.preventDefault();
  submitBtn.click();
  return true;
}

const BaseHtmlElement = (
  typeof HTMLElement !== "undefined" ? HTMLElement : class {}
) as typeof HTMLElement;

/**
 * `<jiku-block-editor>` — Embeddable single-block visual editor Custom Element.
 * Accepts either `.block = specBlock` (+ optional `.siblingBlocks` / `.relatedDocs`)
 * or `.source = jikuOrMdSource` + `block-id="..."`.
 */
export class JikuBlockEditorElement extends BaseHtmlElement {
  static observedAttributes = [
    "locale",
    "theme",
    "mode",
    "read-only",
    "hide-actions",
    "spec-key",
    "block-id",
  ];

  private _session: BlockEditorSession | null = null;
  private _unsub: (() => void) | null = null;
  private _block: SpecBlock | null = null;
  private _siblingBlocks: readonly SpecBlock[] | undefined;
  private _relatedDocs: readonly Pick<SpecDocument, "spec_key" | "title" | "blocks">[] | undefined;
  private _source: string | null = null;
  private _mode: BlockEditorViewMode = "visual";
  private _activeAxisId: string | undefined;
  private _shadow: ShadowRoot | null = null;
  private _container: HTMLDivElement | null = null;
  private _composing = false;
  private _inPlaceUpdate = false;

  constructor() {
    super();
    if (typeof this.attachShadow === "function") {
      this._shadow = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = JIKU_EDITOR_CSS;
      this._container = document.createElement("div");
      this._shadow.append(style, this._container);
      this._shadow.addEventListener("compositionstart", () => {
        this._composing = true;
      });
      this._shadow.addEventListener("compositionend", (ev) => {
        this._composing = false;
        this.onTextInput(ev);
      });
      this._shadow.addEventListener("input", (ev) => {
        if (this._composing || (typeof InputEvent !== "undefined" && ev instanceof InputEvent && ev.isComposing)) {
          return;
        }
        this.onTextInput(ev);
      });
      this._shadow.addEventListener("change", (ev) => this.onChange(ev));
      this._shadow.addEventListener("click", (ev) => this.onClick(ev));
      this._shadow.addEventListener("keydown", (ev) => {
        if (ev instanceof KeyboardEvent) {
          handleInlineFormEnter(ev);
        }
      });
    }
  }

  get block(): SpecBlock | null {
    return this._session?.getState().block ?? this._block;
  }

  set block(value: SpecBlock | null) {
    this._block = value;
    this._source = null;
    this.initSession();
  }

  get siblingBlocks(): readonly SpecBlock[] | undefined {
    return this._siblingBlocks;
  }

  set siblingBlocks(value: readonly SpecBlock[] | undefined) {
    this._siblingBlocks = value;
    if (this._block) this.initSession();
  }

  get relatedDocs(): readonly Pick<SpecDocument, "spec_key" | "title" | "blocks">[] | undefined {
    return this._relatedDocs;
  }

  set relatedDocs(value: readonly Pick<SpecDocument, "spec_key" | "title" | "blocks">[] | undefined) {
    this._relatedDocs = value;
    if (this._block) this.initSession();
  }

  get source(): string | null {
    return this._session?.getState().source ?? this._source;
  }

  set source(value: string | null) {
    this._source = value;
    if (value) {
      const validated = validateJikuInput(value, { allowTbd: true });
      const targetId = this.getAttribute("block-id");
      const found =
        (targetId ? validated.document?.blocks.find((b) => b.id === targetId) : undefined) ??
        validated.document?.blocks[0] ??
        null;
      this._block = found;
      if (validated.document && found) {
        this._siblingBlocks = validated.document.blocks.filter((b) => b.id !== found.id);
      }
      this.initSession(validated.document?.spec_key);
    }
  }

  getState(): BlockEditorState | null {
    return this._session?.getState() ?? null;
  }

  connectedCallback(): void {
    this.ensureSubscribed();
    this.render();
  }

  disconnectedCallback(): void {
    this._unsub?.();
    this._unsub = null;
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === "mode" && (newVal === "visual" || newVal === "code")) {
      this._mode = newVal;
    }
    if (name === "locale" || name === "spec-key") {
      if (this._block) this.initSession();
      return;
    }
    this.render();
  }

  private getLocale(): EditorViewLocale {
    return this.getAttribute("locale") === "ja" ? "ja" : "en";
  }

  private getTheme(): "light" | "dark" {
    return this.getAttribute("theme") === "dark" ? "dark" : "light";
  }

  private ensureSubscribed(): void {
    if (!this._session || this._unsub) return;
    this._unsub = this._session.subscribe((state) => {
      if (this._inPlaceUpdate && this._shadow) {
        patchLiveChrome(this._shadow, state, state.block, {
          locale: this.getLocale(),
          theme: this.getTheme(),
          readOnly: this.hasAttribute("read-only"),
        });
      } else {
        this.render();
      }
      this.emitChange(state);
    });
  }

  private initSession(derivedSpecKey?: string): void {
    this._unsub?.();
    this._unsub = null;
    if (!this._block) {
      this._session = null;
      this.render();
      return;
    }
    this._session = createBlockEditorSession(this._block, {
      locale: this.getLocale(),
      specKey: this.getAttribute("spec-key") ?? derivedSpecKey ?? "BLOCK-EDIT",
      siblingBlocks: this._siblingBlocks,
      relatedDocs: this._relatedDocs,
    });
    this.ensureSubscribed();
    this.render();
  }

  private emitChange(state: BlockEditorState): void {
    const detail: JikuBlockChangeDetail = {
      block: state.block,
      blockId: state.block.id,
      source: state.source,
      blockSource: state.blockSource,
      valid: state.valid,
      warnings: state.warnings,
      certificate: state.certificate,
      repairs: state.repairs,
      behaviorDiff: state.behaviorDiff,
      dirty: state.dirty,
    };
    this.dispatchEvent(
      new CustomEvent<JikuBlockChangeDetail>("jiku-change", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private onTextInput(ev: Event): void {
    if (!this._session || this.hasAttribute("read-only")) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const op = mapInputChangeToOp(target, this._session.getState().block);
    if (!op) return;
    this._inPlaceUpdate = true;
    try {
      this._session.dispatch(op);
    } finally {
      this._inPlaceUpdate = false;
    }
  }

  private onChange(ev: Event): void {
    if (!this._session || this.hasAttribute("read-only")) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    const op = mapInputChangeToOp(target, this._session.getState().block);
    if (!op) return;
    if (target instanceof HTMLInputElement) {
      this._inPlaceUpdate = true;
      try {
        this._session.dispatch(op);
      } finally {
        this._inPlaceUpdate = false;
      }
      return;
    }
    this._session.dispatch(op);
  }

  private onClick(ev: Event): void {
    if (!this._session || !this._shadow) return;
    const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    if (action === "set-mode") {
      const nextMode = target.dataset.mode;
      if (nextMode === "visual" || nextMode === "code") {
        this._mode = nextMode;
        this.render();
      }
      return;
    }
    if (action === "st-select-axis") {
      this._activeAxisId = target.dataset.axisId;
      this.render();
      return;
    }
    if (this.hasAttribute("read-only")) return;

    if (action === "undo") {
      this._session.undo();
      return;
    }
    if (action === "redo") {
      this._session.redo();
      return;
    }
    if (action === "apply-repair") {
      const id = target.dataset.repairId;
      if (id) this._session.applyRepair(id);
      return;
    }
    if (action === "apply-block-code") {
      const ta = this._shadow.querySelector<HTMLTextAreaElement>('[data-role="block-code"]');
      if (ta) this._session.replaceFromText(ta.value);
      return;
    }
    if (action === "save") {
      const s = this._session.markSaved();
      const detail: JikuBlockSaveDetail = {
        block: s.block,
        blockId: s.block.id,
        source: s.source,
        blockSource: s.blockSource,
        certificate: s.certificate,
      };
      this.dispatchEvent(
        new CustomEvent<JikuBlockSaveDetail>("jiku-save", {
          detail,
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    if (action === "cancel") {
      const blockId = this._session.getState().block.id;
      this._session.reset();
      this.dispatchEvent(
        new CustomEvent<{ blockId: string }>("jiku-cancel", {
          detail: { blockId },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    const op = mapActionClickToOp(target, this._shadow, this._session.getState().block);
    if (op) this._session.dispatch(op);
  }

  private render(): void {
    if (!this._container) return;
    if (!this._session) {
      this._container.innerHTML = "";
      return;
    }
    this._container.innerHTML = renderBlockEditorMarkup(this._session.getState(), {
      locale: this.getLocale(),
      theme: this.getTheme(),
      mode: this._mode,
      readOnly: this.hasAttribute("read-only"),
      hideActions: this.hasAttribute("hide-actions"),
      activeAxisId: this._activeAxisId,
    });
  }
}

/**
 * `<jiku-spec-editor>` — Embeddable full-document (`.jiku` / `.md`) visual editor
 * Custom Element used by `jiku studio`, `jiku-lang.com/playground`, and any host
 * application editing multi-block specs with live behavioral diff & certificates.
 */
export class JikuSpecEditorElement extends BaseHtmlElement {
  static observedAttributes = [
    "locale",
    "theme",
    "mode",
    "read-only",
    "hide-actions",
    "hide-mode-switch",
    "file-path",
  ];

  private _session: SpecEditorSession | null = null;
  private _unsub: (() => void) | null = null;
  private _source = "";
  private _baselineSource: string | undefined;
  private _mode: SpecEditorViewMode = "visual";
  private _activeAxisId: string | undefined;
  private _shadow: ShadowRoot | null = null;
  private _container: HTMLDivElement | null = null;
  private _composing = false;
  private _inPlaceUpdate = false;

  constructor() {
    super();
    if (typeof this.attachShadow === "function") {
      this._shadow = this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = JIKU_EDITOR_CSS;
      this._container = document.createElement("div");
      this._shadow.append(style, this._container);
      this._shadow.addEventListener("compositionstart", () => {
        this._composing = true;
      });
      this._shadow.addEventListener("compositionend", (ev) => {
        this._composing = false;
        this.onTextInput(ev);
      });
      this._shadow.addEventListener("input", (ev) => {
        if (this._composing || (typeof InputEvent !== "undefined" && ev instanceof InputEvent && ev.isComposing)) {
          return;
        }
        this.onTextInput(ev);
      });
      this._shadow.addEventListener("change", (ev) => this.onChange(ev));
      this._shadow.addEventListener("click", (ev) => this.onClick(ev));
      this._shadow.addEventListener("keydown", (ev) => {
        if (ev instanceof KeyboardEvent) {
          handleInlineFormEnter(ev);
        }
      });
    }
  }

  get source(): string {
    return this._session?.getState().source ?? this._source;
  }

  set source(value: string) {
    if (this._session && this._session.getState().source === value) return;
    this._source = value;
    this.initSession();
  }

  get baselineSource(): string | undefined {
    return this._baselineSource;
  }

  set baselineSource(value: string | undefined) {
    if (this._baselineSource === value) return;
    this._baselineSource = value;
    if (this._source) this.initSession();
  }

  getState(): SpecEditorState | null {
    return this._session?.getState() ?? null;
  }

  selectBlock(blockId: string | null): void {
    this._activeAxisId = undefined;
    this._session?.selectBlock(blockId);
  }

  connectedCallback(): void {
    this.ensureSubscribed();
    this.render();
  }

  disconnectedCallback(): void {
    this._unsub?.();
    this._unsub = null;
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === "mode" && (newVal === "visual" || newVal === "split" || newVal === "code")) {
      this._mode = newVal;
    }
    if (name === "locale" || name === "file-path") {
      if (this._source) this.initSession();
      return;
    }
    this.render();
  }

  private getLocale(): EditorViewLocale {
    return this.getAttribute("locale") === "ja" ? "ja" : "en";
  }

  private getTheme(): "light" | "dark" {
    return this.getAttribute("theme") === "dark" ? "dark" : "light";
  }

  private ensureSubscribed(): void {
    if (!this._session || this._unsub) return;
    this._unsub = this._session.subscribe((state) => {
      this._source = state.source;
      if (this._inPlaceUpdate && this._shadow) {
        patchLiveChrome(this._shadow, state, this.currentBlock(state), {
          locale: this.getLocale(),
          theme: this.getTheme(),
          readOnly: this.hasAttribute("read-only"),
        });
      } else {
        this.render();
      }
      this.emitChange(state);
    });
  }

  private initSession(): void {
    this._unsub?.();
    this._unsub = null;
    if (!this._source) {
      this._session = null;
      this.render();
      return;
    }
    this._session = createSpecEditorSession(this._source, {
      locale: this.getLocale(),
      filePath: this.getAttribute("file-path") ?? undefined,
      baselineSource: this._baselineSource,
    });
    this.ensureSubscribed();
    this.render();
  }

  private emitChange(state: SpecEditorState): void {
    const detail: JikuSpecChangeDetail = {
      source: state.source,
      document: state.document,
      selectedBlockId: state.selectedBlockId,
      valid: state.valid,
      warnings: state.warnings,
      certificate: state.certificate,
      repairs: state.repairs,
      behaviorDiff: state.behaviorDiff,
      dirty: state.dirty,
    };
    this.dispatchEvent(
      new CustomEvent<JikuSpecChangeDetail>("jiku-change", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private currentBlock(stateOverride?: SpecEditorState | null): SpecBlock | undefined {
    const state = stateOverride ?? this._session?.getState();
    const doc = state?.document ?? state?.draftDocument;
    if (!doc) return undefined;
    return (
      doc.blocks.find((b) => b.id === state?.selectedBlockId) ??
      doc.blocks[0]
    );
  }

  private onTextInput(ev: Event): void {
    if (!this._session || this.hasAttribute("read-only")) return;
    const block = this.currentBlock();
    if (!block) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement)) return;
    const op = mapInputChangeToOp(target, block);
    if (!op) return;
    this._inPlaceUpdate = true;
    try {
      this._session.dispatchBlockOp(block.id, op);
    } finally {
      this._inPlaceUpdate = false;
    }
  }

  private onChange(ev: Event): void {
    if (!this._session || this.hasAttribute("read-only")) return;
    const block = this.currentBlock();
    if (!block) return;
    const target = ev.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    const op = mapInputChangeToOp(target, block);
    if (!op) return;
    if (target instanceof HTMLInputElement) {
      this._inPlaceUpdate = true;
      try {
        this._session.dispatchBlockOp(block.id, op);
      } finally {
        this._inPlaceUpdate = false;
      }
      return;
    }
    this._session.dispatchBlockOp(block.id, op);
  }

  private onClick(ev: Event): void {
    if (!this._session || !this._shadow) return;
    const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    if (action === "set-mode") {
      const nextMode = target.dataset.mode;
      if (nextMode === "visual" || nextMode === "split" || nextMode === "code") {
        this._mode = nextMode;
        this.render();
      }
      return;
    }
    if (action === "select-block") {
      const id = target.dataset.blockId ?? null;
      this._activeAxisId = undefined;
      this._session.selectBlock(id);
      return;
    }
    if (action === "st-select-axis") {
      this._activeAxisId = target.dataset.axisId;
      this.render();
      return;
    }
    if (this.hasAttribute("read-only")) return;

    if (action === "format") {
      this._session.format();
      return;
    }
    if (action === "undo") {
      this._session.undo();
      return;
    }
    if (action === "redo") {
      this._session.redo();
      return;
    }
    if (action === "apply-repair") {
      const id = target.dataset.repairId;
      if (id) this._session.applyRepair(id);
      return;
    }
    if (action === "apply-spec-code") {
      const ta = this._shadow.querySelector<HTMLTextAreaElement>('[data-role="spec-code"]');
      if (ta) this._session.setSource(ta.value);
      return;
    }
    if (action === "apply-block-code") {
      const ta = this._shadow.querySelector<HTMLTextAreaElement>('[data-role="block-code"]');
      if (ta) this._session.setSource(ta.value);
      return;
    }
    if (action === "save") {
      const s = this._session.markSaved();
      const detail: JikuSpecSaveDetail = {
        source: s.source,
        document: s.document,
        certificate: s.certificate,
      };
      this.dispatchEvent(
        new CustomEvent<JikuSpecSaveDetail>("jiku-save", {
          detail,
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    const block = this.currentBlock();
    if (!block) return;
    const op = mapActionClickToOp(target, this._shadow, block);
    if (op) this._session.dispatchBlockOp(block.id, op);
  }

  private render(): void {
    if (!this._container) return;
    if (!this._session) {
      this._container.innerHTML = "";
      return;
    }
    this._container.innerHTML = renderSpecEditorMarkup(this._session.getState(), {
      locale: this.getLocale(),
      theme: this.getTheme(),
      mode: this._mode,
      readOnly: this.hasAttribute("read-only"),
      hideActions: this.hasAttribute("hide-actions"),
      hideModeSwitch: this.hasAttribute("hide-mode-switch"),
      filePath: this.getAttribute("file-path") ?? undefined,
      activeAxisId: this._activeAxisId,
    });
  }
}

/**
 * Idempotently registers `<jiku-block-editor>` and `<jiku-spec-editor>` in the
 * browser's CustomElementRegistry. Safe to call in SSR / Node / Bun (returns
 * `{ registered: false }` when `customElements` is unavailable).
 */
export function registerJikuEditorElements(): {
  blockTag: "jiku-block-editor";
  specTag: "jiku-spec-editor";
  registered: boolean;
} {
  if (typeof customElements === "undefined") {
    return { blockTag: "jiku-block-editor", specTag: "jiku-spec-editor", registered: false };
  }
  if (!customElements.get("jiku-block-editor")) {
    customElements.define("jiku-block-editor", JikuBlockEditorElement);
  }
  if (!customElements.get("jiku-spec-editor")) {
    customElements.define("jiku-spec-editor", JikuSpecEditorElement);
  }
  return { blockTag: "jiku-block-editor", specTag: "jiku-spec-editor", registered: true };
}
