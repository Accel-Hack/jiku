// Shared by the hosted SPA and the standalone offline HTML export.
// Blocks remain readable and printable without JavaScript.
(() => {
  const COPY_FEEDBACK_MS = 1800;
  const timers = new WeakMap();

  function copyWithTextarea(text) {
    const previous = document.activeElement;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.width = "1px";
    area.style.height = "1px";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    if (
      previous instanceof HTMLElement &&
      previous !== document.body &&
      previous.isConnected
    )
      previous.focus({ preventScroll: true });
    return ok;
  }

  async function copyCode(host, button, text) {
    let ok = false;
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) ok = copyWithTextarea(text);
    const previous = timers.get(button);
    if (previous) clearTimeout(previous);
    const message = ok ? "コピーしました" : "コピーできません";
    const label = button.querySelector("[data-copy-label]");
    if (label) label.textContent = message;
    button.dataset.copied = ok ? "true" : "false";
    const status = host.querySelector("[data-copy-status]");
    if (status) status.textContent = message;
    timers.set(
      button,
      setTimeout(() => {
        if (label) label.textContent = "コピー";
        delete button.dataset.copied;
        if (status && status.textContent === message) status.textContent = "";
        timers.delete(button);
      }, COPY_FEEDBACK_MS),
    );
  }

  function handleCopyClick(host, target, containerSelector, codeSelector) {
    const copy = target.closest("[data-copy-code]");
    if (!copy || !host.contains(copy)) return false;
    const code = copy.closest(containerSelector)?.querySelector(codeSelector);
    if (code) void copyCode(host, copy, code.textContent ?? "");
    return true;
  }

  function handleResetCheckboxes(
    host,
    target,
    resetSelector,
    inputSelector,
    sync,
  ) {
    const reset = target.closest(resetSelector);
    if (!reset || !host.contains(reset)) return false;
    for (const box of host.querySelectorAll(inputSelector)) box.checked = false;
    sync();
    return true;
  }

  function defineOnce(name, ctor) {
    if (!customElements.get(name)) customElements.define(name, ctor);
  }

  defineOnce(
    "jiku-runbook",
    class extends HTMLElement {
      timerSeconds = 0;
      timerId = null;

      connectedCallback() {
        const toolbar = this.querySelector("[data-runbook-toolbar]");
        if (toolbar) toolbar.hidden = false;
        const varsBar = this.querySelector("[data-runbook-vars]");
        if (varsBar) varsBar.hidden = false;
        for (const el of this.querySelectorAll(
          "[data-runbook-check], [data-copy-code]",
        ))
          el.hidden = false;
        for (const code of this.querySelectorAll(".runbook-command code")) {
          if (code.dataset.cmdTemplate === undefined) {
            code.dataset.cmdTemplate = code.textContent ?? "";
          }
        }
        this.addEventListener("change", this.sync);
        this.addEventListener("input", this.syncVars);
        this.addEventListener("click", this.handleClick);
        this.sync();
      }
      disconnectedCallback() {
        this.stopTimer();
        this.removeEventListener("change", this.sync);
        this.removeEventListener("input", this.syncVars);
        this.removeEventListener("click", this.handleClick);
      }
      stopTimer() {
        if (this.timerId) {
          clearInterval(this.timerId);
          this.timerId = null;
        }
      }
      renderTimer() {
        const readout = this.querySelector("[data-runbook-timer]");
        if (readout) {
          const m = String(Math.floor(this.timerSeconds / 60)).padStart(2, "0");
          const s = String(this.timerSeconds % 60).padStart(2, "0");
          readout.textContent = `${m}:${s}`;
        }
      }
      syncVars = () => {
        const values = {};
        for (const input of this.querySelectorAll("[data-runbook-var]")) {
          const name = input.dataset.runbookVar;
          if (name) values[name] = input.value ?? "";
        }
        const re = /\$\{([A-Z][A-Z0-9_]{0,39})\}|<([A-Z][A-Z0-9_-]{1,39})>/g;
        for (const code of this.querySelectorAll(".runbook-command code")) {
          const tpl = code.dataset.cmdTemplate ?? code.textContent ?? "";
          code.textContent = tpl.replace(re, (full, curly, angle) => {
            const key = curly ?? angle;
            const val = values[key]?.trim();
            return val ? val : full;
          });
        }
      };
      sync = () => {
        const steps = [...this.querySelectorAll("[data-runbook-step]")];
        let done = 0;
        for (const step of steps) {
          const box = step.querySelector("[data-runbook-check] input");
          const checked = Boolean(box?.checked);
          if (checked) done++;
          step.dataset.done = checked ? "true" : "false";
        }
        const status = this.querySelector(".progress-status");
        if (status) status.textContent = `完了 ${done} / ${steps.length} 手順`;
      };
      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const timerBtn = target.closest("[data-runbook-timer-toggle]");
        if (timerBtn && this.contains(timerBtn)) {
          if (this.timerId) {
            this.stopTimer();
            timerBtn.textContent = "計測再開";
          } else {
            this.timerId = setInterval(() => {
              this.timerSeconds += 1;
              this.renderTimer();
            }, 1000);
            timerBtn.textContent = "一時停止";
          }
          return;
        }
        if (
          handleResetCheckboxes(
            this,
            target,
            "[data-runbook-reset]",
            "[data-runbook-check] input",
            () => {
              this.stopTimer();
              this.timerSeconds = 0;
              this.renderTimer();
              const tBtn = this.querySelector("[data-runbook-timer-toggle]");
              if (tBtn) tBtn.textContent = "計測開始";
              this.sync();
            },
          )
        ) {
          return;
        }
        if (handleCopyClick(this, target, ".code-box", "code")) return;
        const jump = target.closest("a[data-jump-step]");
        if (jump && this.contains(jump)) {
          const step = document.getElementById(jump.dataset.jumpStep);
          if (step && this.contains(step)) step.focus({ preventScroll: false });
        }
      };
    },
  );

  function formatQaMarkdownClient(title, entries) {
    const badges = {
      pass: "✅ Pass",
      fail: "❌ Fail",
      blocked: "⏸ Blocked",
      untested: "⬜ 未確認",
    };
    const esc = (s) =>
      String(s ?? "")
        .replace(/\|/g, "\\|")
        .replace(/\r?\n/g, " ")
        .trim();
    let pass = 0;
    let fail = 0;
    let blocked = 0;
    let untested = 0;
    for (const e of entries) {
      if (e.status === "pass") pass++;
      else if (e.status === "fail") fail++;
      else if (e.status === "blocked") blocked++;
      else untested++;
    }
    const lines = [
      `### QA 検証結果: ${title}`,
      "",
      `- Pass: ${pass} / Fail: ${fail} / Blocked: ${blocked} / 未確認: ${untested}（全 ${entries.length} 件）`,
      "",
      "| ID | 確認項目 | 状態 |",
      "| --- | --- | --- |",
    ];
    for (const e of entries) {
      lines.push(
        `| \`${esc(e.id)}\` | ${esc(e.label)} | ${badges[e.status] ?? badges.untested} |`,
      );
    }
    return lines.join("\n");
  }

  async function copyButtonText(host, button, text) {
    const original = button.dataset.origLabel || button.textContent || "";
    button.dataset.origLabel = original;
    await copyCode(host, button, text);
    const copied = button.dataset.copied === "true";
    button.textContent = copied ? "コピーしました" : "コピーできません";
    setTimeout(() => {
      if (button.isConnected) button.textContent = original;
    }, COPY_FEEDBACK_MS);
  }

  defineOnce(
    "jiku-checklist",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-checklist-toolbar]");
        if (toolbar) toolbar.hidden = false;
        for (const el of this.querySelectorAll("[data-checklist-check]"))
          el.hidden = false;
        for (const el of this.querySelectorAll("[data-qa-pills]"))
          el.hidden = false;
        this.addEventListener("change", this.handleChange);
        this.addEventListener("click", this.handleClick);
        this.sync();
      }
      disconnectedCallback() {
        this.removeEventListener("change", this.handleChange);
        this.removeEventListener("click", this.handleClick);
      }
      setItemStatus(item, status) {
        item.dataset.qaStatus = status;
        const box = item.querySelector("[data-checklist-check] input");
        if (box) box.checked = status === "pass";
        for (const btn of item.querySelectorAll("[data-qa-set]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.getAttribute("data-qa-set") === status),
          );
        }
      }
      handleChange = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        const item = target.closest("[data-check-id]");
        if (!item || !this.contains(item)) return;
        this.setItemStatus(item, target.checked ? "pass" : "untested");
        this.sync();
      };
      sync = () => {
        const items = [...this.querySelectorAll("[data-check-id]")];
        let done = 0;
        let fail = 0;
        let blocked = 0;
        let requiredTotal = 0;
        let requiredDone = 0;
        for (const item of items) {
          const box = item.querySelector("[data-checklist-check] input");
          const qaStatus =
            item.dataset.qaStatus || (box?.checked ? "pass" : "untested");
          const checked = qaStatus === "pass" || Boolean(box?.checked);
          const effectiveStatus =
            checked && qaStatus === "untested" ? "pass" : qaStatus;
          item.dataset.qaStatus = effectiveStatus;
          if (box && box.checked !== (effectiveStatus === "pass")) {
            box.checked = effectiveStatus === "pass";
          }
          for (const btn of item.querySelectorAll("[data-qa-set]")) {
            btn.setAttribute(
              "aria-pressed",
              String(btn.getAttribute("data-qa-set") === effectiveStatus),
            );
          }
          const required = item.dataset.required === "true";
          if (checked) done++;
          if (effectiveStatus === "fail") fail++;
          if (effectiveStatus === "blocked") blocked++;
          if (required) {
            requiredTotal++;
            if (checked) requiredDone++;
          }
          item.dataset.done = checked ? "true" : "false";
        }
        const status = this.querySelector(".progress-status");
        if (status) {
          const extra =
            fail > 0 || blocked > 0
              ? ` · Fail ${fail} / Blocked ${blocked}`
              : "";
          status.textContent = `確認済み ${done} / ${items.length} 件（必須 ${requiredDone} / ${requiredTotal} 件）${extra}`;
        }
        const badge = this.querySelector("[data-required-done]");
        if (badge)
          badge.hidden = !(requiredTotal > 0 && requiredDone === requiredTotal);
      };
      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const qaBtn = target.closest("[data-qa-set]");
        if (qaBtn && this.contains(qaBtn)) {
          const item = qaBtn.closest("[data-check-id]");
          if (!item) return;
          const next = qaBtn.getAttribute("data-qa-set") || "untested";
          const current = item.dataset.qaStatus || "untested";
          this.setItemStatus(item, current === next ? "untested" : next);
          this.sync();
          return;
        }
        const exportBtn = target.closest("[data-checklist-export-md]");
        if (exportBtn && this.contains(exportBtn)) {
          const title = this.dataset.qaTitle || "確認リスト";
          const entries = [...this.querySelectorAll("[data-check-id]")].map(
            (item) => ({
              id: item.dataset.checkId || "",
              label:
                item.dataset.checkLabel ||
                item.querySelector(".checklist-text")?.textContent ||
                "",
              status: item.dataset.qaStatus || "untested",
            }),
          );
          void copyButtonText(
            this,
            exportBtn,
            formatQaMarkdownClient(title, entries),
          );
          return;
        }
        const reset = target.closest("[data-checklist-reset]");
        if (reset && this.contains(reset)) {
          for (const item of this.querySelectorAll("[data-check-id]")) {
            this.setItemStatus(item, "untested");
          }
          this.sync();
        }
      };
    },
  );

  defineOnce(
    "jiku-permission-matrix",
    class extends HTMLElement {
      selectedRole = "";
      compareRole = "";
      connectedCallback() {
        const toolbar = this.querySelector("[data-matrix-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("change", this.sync);
        this.sync();
      }
      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("change", this.sync);
      }
      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const button = target.closest("[data-role-filter]");
        if (button && this.contains(button)) {
          this.selectedRole = button.dataset.roleFilter ?? "";
          for (const pill of this.querySelectorAll("[data-role-filter]"))
            pill.setAttribute("aria-pressed", String(pill === button));
          this.sync();
          return;
        }
        const cmpBtn = target.closest("[data-role-compare]");
        if (cmpBtn && this.contains(cmpBtn)) {
          this.compareRole = cmpBtn.dataset.roleCompare ?? "";
          for (const pill of this.querySelectorAll("[data-role-compare]"))
            pill.setAttribute("aria-pressed", String(pill === cmpBtn));
          this.sync();
        }
      };
      sync = () => {
        const allowedOnly = Boolean(
          this.querySelector("[data-allowed-only]")?.checked,
        );
        const role = this.selectedRole;
        const compare =
          this.compareRole && this.compareRole !== role ? this.compareRole : "";
        const comparing = Boolean(role && compare);
        const diffWrap = this.querySelector("[data-perm-diff-wrap]");
        if (diffWrap) diffWrap.hidden = !comparing;
        const diffOnly =
          comparing &&
          Boolean(this.querySelector("[data-perm-diff-only]")?.checked);

        for (const col of this.querySelectorAll("[data-role-col]")) {
          col.dataset.highlight =
            role && col.dataset.roleCol === role ? "true" : "false";
          col.dataset.compareHighlight =
            comparing && col.dataset.roleCol === compare ? "true" : "false";
        }
        const rows = [...this.querySelectorAll("[data-action-row]")];
        let visible = 0;
        let diffCount = 0;
        for (const row of rows) {
          const cells = [...row.querySelectorAll("[data-role-cell]")];
          let permA = null;
          let permB = null;
          for (const cell of cells) {
            const cellRole = cell.dataset.roleCell;
            cell.dataset.highlight =
              role && cellRole === role ? "true" : "false";
            cell.dataset.compareHighlight =
              comparing && cellRole === compare ? "true" : "false";
            if (cellRole === role) permA = cell.dataset.permission;
            if (cellRole === compare) permB = cell.dataset.permission;
          }
          const isDiff = comparing && permA !== permB;
          if (isDiff) diffCount++;
          row.dataset.permDiff = isDiff ? "true" : "false";
          let show = true;
          if (allowedOnly) {
            const scoped = role
              ? cells.filter(
                  (c) =>
                    c.dataset.roleCell === role ||
                    (comparing && c.dataset.roleCell === compare),
                )
              : cells;
            show = scoped.some(
              (c) =>
                c.dataset.permission === "allow" ||
                c.dataset.permission === "conditional",
            );
          }
          if (show && diffOnly && !isDiff) {
            show = false;
          }
          row.hidden = !show;
          if (show) visible++;
        }
        const status = this.querySelector(".progress-status");
        if (status) {
          status.textContent = comparing
            ? `表示中 ${visible} / ${rows.length} 操作（差分 ${diffCount} 件）`
            : `表示中 ${visible} / ${rows.length} 操作`;
        }
      };
    },
  );

  defineOnce(
    "jiku-code-tabs",
    class extends HTMLElement {
      connectedCallback() {
        const tabs = [...this.querySelectorAll("[data-tab-trigger]")];
        const panels = [...this.querySelectorAll("[data-tab-index]")];
        const tablist = this.querySelector("[data-tablist]");
        for (const copy of this.querySelectorAll("[data-copy-code]"))
          copy.hidden = false;
        if (tabs.length > 1 && tablist) {
          tablist.hidden = false;
          panels.forEach((panel, i) => {
            panel.setAttribute("role", "tabpanel");
            if (tabs[i]?.id) panel.setAttribute("aria-labelledby", tabs[i].id);
          });
          this.dataset.tabsActive = "true";
          this.select(0, false);
        }
        this.addEventListener("click", this.handleClick);
        this.addEventListener("keydown", this.handleKeydown);
      }
      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("keydown", this.handleKeydown);
      }
      select(index, focusTab) {
        const tabs = [...this.querySelectorAll("[data-tab-trigger]")];
        const panels = [...this.querySelectorAll("[data-tab-index]")];
        if (!tabs.length) return;
        const next = ((index % tabs.length) + tabs.length) % tabs.length;
        tabs.forEach((tab, i) => {
          const selected = i === next;
          tab.setAttribute("aria-selected", String(selected));
          tab.tabIndex = selected ? 0 : -1;
          if (selected && focusTab) tab.focus();
        });
        panels.forEach((panel, i) => {
          panel.hidden = i !== next;
        });
      }
      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const trigger = target.closest("[data-tab-trigger]");
        if (trigger && this.contains(trigger)) {
          this.select(Number(trigger.dataset.tabTrigger), false);
          return;
        }
        handleCopyClick(this, target, "[data-tab-index]", "pre code");
      };
      handleKeydown = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const trigger = target.closest("[data-tab-trigger]");
        if (!trigger || !this.contains(trigger)) return;
        const tabs = [...this.querySelectorAll("[data-tab-trigger]")];
        const current = Number(trigger.dataset.tabTrigger);
        if (event.key === "ArrowRight") {
          event.preventDefault();
          this.select(current + 1, true);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          this.select(current - 1, true);
        } else if (event.key === "Home") {
          event.preventDefault();
          this.select(0, true);
        } else if (event.key === "End") {
          event.preventDefault();
          this.select(tabs.length - 1, true);
        }
      };
    },
  );

  // Bidirectional hover linking across split_view, image annotations, field_definitions, and report_layout,
  // plus safe declarative HTML mock actions (data-goto / data-spec-ref).
  if (
    typeof document !== "undefined" &&
    typeof document.addEventListener === "function" &&
    !window.__jikuBidirectionalHoverBound
  ) {
    window.__jikuBidirectionalHoverBound = true;
    let activeScope = null;
    let activeSelector = "";

    function clearLinkedHover(scope) {
      const root = scope ?? activeScope;
      if (!root) return;
      for (const el of root.querySelectorAll(".is-linked-hover")) {
        el.classList.remove("is-linked-hover");
      }
      if (root === activeScope) {
        activeScope = null;
        activeSelector = "";
      }
    }

    function applyLinkedHover(target) {
      const item = target.closest("[data-annot-num], [data-field-id]");
      if (!item) return;
      const splitScope = item.closest("[data-split-view]");
      if (splitScope?.dataset.linkBy === "none") return;
      const section = item.closest("section[id][data-block-type]");
      const blockType = section?.dataset?.blockType;
      const scope =
        splitScope ??
        (blockType === "field_definitions" ||
        blockType === "report_layout" ||
        blockType === "screen_layout"
          ? section
          : null);
      if (!scope) return;

      const preferFieldId = splitScope?.dataset.linkBy === "field_id";
      const annotNum = item.getAttribute("data-annot-num");
      const fieldId = item.getAttribute("data-field-id");
      let selector = "";
      if (preferFieldId && fieldId) {
        selector = `[data-field-id="${CSS.escape(fieldId)}"]`;
      } else if (annotNum) {
        selector = `[data-annot-num="${CSS.escape(annotNum)}"]`;
      } else if (fieldId) {
        selector = `[data-field-id="${CSS.escape(fieldId)}"]`;
      }
      if (!selector) return;
      if (activeScope === scope && activeSelector === selector) return;

      clearLinkedHover(activeScope);
      activeScope = scope;
      activeSelector = selector;
      for (const match of scope.querySelectorAll(selector)) {
        match.classList.add("is-linked-hover");
      }
    }

    document.addEventListener("pointerover", (event) => {
      if (event.pointerType === "touch" || !(event.target instanceof Element))
        return;
      if (!activeScope && !event.target.closest(".spec-document")) return;
      applyLinkedHover(event.target);
    });

    document.addEventListener("pointerout", (event) => {
      if (!(event.target instanceof Element) || !activeScope) return;
      const item = event.target.closest("[data-annot-num], [data-field-id]");
      if (!item) return;
      const next = event.relatedTarget;
      if (next instanceof Element && item.contains(next)) return;
      clearLinkedHover(activeScope);
    });

    document.addEventListener("focusin", (event) => {
      if (!(event.target instanceof Element)) return;
      if (!activeScope && !event.target.closest(".spec-document")) return;
      applyLinkedHover(event.target);
    });

    document.addEventListener("focusout", (event) => {
      if (!(event.target instanceof Element) || !activeScope) return;
      if (!activeScope.contains(event.relatedTarget)) {
        clearLinkedHover(activeScope);
      }
    });

    document.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const gotoBtn = event.target.closest("[data-mock-goto]");
      if (gotoBtn) {
        const screenId = gotoBtn.getAttribute("data-mock-goto");
        if (screenId) {
          event.preventDefault();
          document.dispatchEvent(
            new CustomEvent("jiku:screen-flow-goto", {
              detail: { screenId, scrollIntoView: true },
            }),
          );
        }
        return;
      }
      const refBtn = event.target.closest("a[data-mock-spec-ref]");
      if (refBtn && globalThis.__jikuInspector?.openSpecRef) {
        const specRef = refBtn.getAttribute("data-mock-spec-ref");
        if (specRef) {
          event.preventDefault();
          void globalThis.__jikuInspector
            .openSpecRef(specRef, { contextRoot: refBtn, push: false })
            .then((opened) => {
              if (!opened && refBtn.getAttribute("href")) {
                window.location.href = refBtn.getAttribute("href");
              }
            });
        }
      }
    });
  }

  function isSafeHref(href) {
    if (typeof href !== "string" || !href) return false;
    return /^(?:https?:\/\/|#|\/(?![/\\])|\.\.?\/)/i.test(href.trim());
  }

  function swapDiagramSvgTemplate(host, svgTemplate) {
    if (!svgTemplate) return;
    const canvas = host.querySelector(".diagram-canvas");
    if (!canvas) return;
    const unmounted = canvas.querySelector("[data-mermaid]");
    if (unmounted instanceof HTMLElement) {
      unmounted.dataset.diagramSvg = svgTemplate;
    }
    canvas.dataset.diagramSvgTemplate = svgTemplate;
    delete canvas.dataset.mermaidPaletteKey;
    const diagram = canvas.closest(".diagram") ?? host.querySelector(".diagram");
    globalThis.__jikuDrawDiagrams?.(
      diagram ? { elements: [diagram] } : undefined,
    );
  }

  function applyDiagramZoom(frame, zoom, labelEl) {
    if (labelEl) labelEl.textContent = `${Math.round(zoom * 100)}%`;
    if (!frame) return;
    const svgs = frame.querySelectorAll("svg.diagram-svg");
    for (const svg of svgs) {
      if (zoom === 1) {
        svg.style.width = "";
        svg.style.maxWidth = "";
      } else {
        const vbW =
          svg.viewBox?.baseVal?.width ||
          Number(svg.getAttribute("width")) ||
          svg.getBoundingClientRect().width ||
          640;
        svg.style.width = `${Math.round(vbW * zoom)}px`;
        svg.style.maxWidth = "none";
      }
    }
  }

  function formatClockMinutes(totalMin) {
    const clamped = Math.max(0, Math.round(totalMin));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function fitOverviewStage(host) {
    const scroll = host.querySelector(".cluster-overview-scroll");
    const stage = scroll?.querySelector(".cluster-overview-stage");
    if (!scroll || !stage) return;
    const baseW = Number(
      stage.dataset.baseW || parseFloat(stage.style.width) || 0,
    );
    const baseH = Number(
      stage.dataset.baseH || parseFloat(stage.style.height) || 0,
    );
    if (!baseW || !baseH) return;
    stage.dataset.baseW = String(baseW);
    stage.dataset.baseH = String(baseH);
    const availW = scroll.clientWidth - 28;
    if (availW <= 0) return;
    const minScale = window.innerWidth >= 640 ? 0.42 : 0.56;
    const scale =
      availW < baseW ? Math.max(minScale, Math.min(1, availW / baseW)) : 1;
    stage.style.transform = scale < 0.995 ? `scale(${scale.toFixed(4)})` : "";
    stage.style.marginBottom =
      scale < 0.995 ? `${Math.round((scale - 1) * baseH)}px` : "";
    stage.style.marginRight =
      scale < 0.995 ? `${Math.round((scale - 1) * baseW)}px` : "";
    stage.style.marginLeft = scale < 0.995 ? "0" : "";
  }

  defineOnce(
    "jiku-data-model",
    class extends HTMLElement {
      data = null;
      currentView = "diagram";
      currentDomain = "__all__";
      cascadeMode = false;
      focusedTable = null;
      searchTerm = "";
      hideShared = false;
      zoom = 1;
      activeOverviewEdge = null;
      resizeRaf = 0;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-er-explorer]',
        );
        if (script) {
          try {
            this.data = JSON.parse(script.textContent || "");
          } catch {
            this.data = null;
          }
        }
        this.currentDomain = this.data?.initialDomain || "__all__";
        const toolbar = this.querySelector("[data-er-toolbar]");
        if (toolbar) toolbar.hidden = false;
        for (const btn of this.querySelectorAll("[data-copy-code]")) {
          btn.hidden = false;
        }
        this.applyView(this.dataset.defaultView || "diagram");
        this.syncDomainPills();
        this.syncTableCards();
        this.addEventListener("click", this.handleCaptureClick, true);
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
        this.addEventListener("change", this.handleChange);
        this.addEventListener("jiku:diagram-rendered", this.syncAfterRender);
        window.addEventListener("resize", this.handleResize);
        this.handleResize();
      }

      disconnectedCallback() {
        if (this.resizeRaf) {
          cancelAnimationFrame(this.resizeRaf);
          this.resizeRaf = 0;
        }
        this.removeEventListener("click", this.handleCaptureClick, true);
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("change", this.handleChange);
        this.removeEventListener(
          "jiku:diagram-rendered",
          this.syncAfterRender,
        );
        window.removeEventListener("resize", this.handleResize);
      }

      handleResize = () => {
        if (this.currentView !== "overview" || this.resizeRaf) return;
        this.resizeRaf = requestAnimationFrame(() => {
          this.resizeRaf = 0;
          if (this.isConnected && this.currentView === "overview") {
            fitOverviewStage(this);
          }
        });
      };

      syncAfterRender = () => {
        this.applyZoomState();
        this.syncSvgEffects();
        if (this.cascadeMode && this.focusedTable) {
          this.renderCascade(this.focusedTable);
        }
      };

      applyZoomState() {
        applyDiagramZoom(
          this.querySelector("[data-er-zoom-frame]"),
          this.zoom,
          this.querySelector("[data-er-zoom-label]"),
        );
      }

      applyView(view) {
        this.currentView = view;
        for (const btn of this.querySelectorAll("[data-er-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.erViewBtn === view),
          );
        }
        const diagramTools = this.querySelector("[data-er-diagram-tools]");
        if (diagramTools) {
          diagramTools.hidden =
            view !== "overview" && view !== "diagram" && view !== "tables";
        }
        const zoomControls = this.querySelector("[data-er-zoom-controls]");
        if (zoomControls) zoomControls.hidden = view !== "diagram";
        const domainBar = this.querySelector("[data-er-domain-bar]");
        if (domainBar) {
          domainBar.hidden = view !== "diagram" && view !== "tables";
        }
        const overviewPanel = this.querySelector('[data-er-panel="overview"]');
        const diagPanel = this.querySelector('[data-er-panel="diagram"]');
        const tablesPanel = this.querySelector('[data-er-panel="tables"]');
        const ddlPanel = this.querySelector('[data-er-panel="ddl"]');
        const typesPanel = this.querySelector('[data-er-panel="types"]');
        if (overviewPanel) overviewPanel.hidden = view !== "overview";
        if (diagPanel) diagPanel.hidden = view !== "diagram";
        if (tablesPanel) tablesPanel.hidden = view !== "tables";
        if (ddlPanel) ddlPanel.hidden = view !== "ddl";
        if (typesPanel) typesPanel.hidden = view !== "types";
        if (view === "overview")
          requestAnimationFrame(() => fitOverviewStage(this));
        this.syncSearchResults();
      }

      syncDomainPills() {
        for (const pill of this.querySelectorAll("[data-er-domain-pill]")) {
          pill.setAttribute(
            "aria-pressed",
            String(pill.dataset.erDomainPill === this.currentDomain),
          );
        }
      }

      selectDomain(domainId, options = {}) {
        if (!this.data?.isGrouped) return;
        const target = domainId || "__all__";
        const changed = target !== this.currentDomain;
        this.currentDomain = target;
        this.syncDomainPills();
        if (changed) {
          const tpl = this.data?.svgTemplatesByDomain?.[target];
          if (tpl) swapDiagramSvgTemplate(this, tpl);
        }
        if (options.switchToDiagram) {
          this.applyView("diagram");
        }
        this.syncTableCards();
        this.syncSvgEffects();
      }

      openTableInspector(tableName) {
        const figure = this.querySelector(".diagram");
        const script = figure?.querySelector(
          'script[type="application/json"][data-diagram-inspector]',
        );
        if (!script || !tableName) return;
        try {
          const payload = JSON.parse(script.textContent || "");
          const item = payload?.nodes?.[tableName];
          if (item) globalThis.__jikuInspector?.openItem(item, { figure });
        } catch {
          // ignore malformed payload
        }
      }

      showOverviewEdgeDetail(edgeKey) {
        const detail = this.querySelector("[data-er-edge-detail]");
        if (!detail) return;
        const edge = this.data?.crossDomainEdges?.find(
          (e) => e.key === edgeKey,
        );
        if (!edge || this.activeOverviewEdge === edgeKey) {
          this.activeOverviewEdge = null;
          detail.hidden = true;
          detail.replaceChildren();
          for (const el of this.querySelectorAll(
            "[data-er-ov-edge], [data-er-ov-badge]",
          )) {
            el.removeAttribute("data-active");
          }
          return;
        }
        this.activeOverviewEdge = edgeKey;
        for (const el of this.querySelectorAll("[data-er-ov-edge]")) {
          el.dataset.active = String(el.dataset.erOvEdge === edgeKey);
        }
        for (const el of this.querySelectorAll("[data-er-ov-badge]")) {
          el.dataset.active = String(el.dataset.erOvBadge === edgeKey);
        }
        const domTitle = (id) =>
          this.data?.domains?.find((d) => d.id === id)?.title ?? id;

        detail.replaceChildren();
        const head = document.createElement("div");
        head.className = "cluster-edge-detail-head";
        const title = document.createElement("strong");
        title.textContent = `${domTitle(edge.fromDomain)} → ${domTitle(edge.toDomain)} の外部キー (${edge.count} 件)`;
        const openFromBtn = document.createElement("button");
        openFromBtn.type = "button";
        openFromBtn.className = "filter-pill";
        openFromBtn.dataset.erJumpDomain = edge.fromDomain;
        openFromBtn.textContent = `${domTitle(edge.fromDomain)} のER図を開く`;
        head.append(title, openFromBtn);
        detail.append(head);

        const list = document.createElement("ul");
        list.className = "cluster-edge-detail-list";
        for (const pair of edge.pairs) {
          const li = document.createElement("li");
          const code = document.createElement("code");
          code.textContent = `${pair.fromTable}.${pair.columns.join(", ")} → ${pair.toTable}.${pair.references.join(", ")}`;
          li.append(code);
          if (pair.onDelete) {
            const badge = document.createElement("span");
            badge.className = "spec-badge subtle";
            badge.textContent = `ON DELETE ${pair.onDelete}`;
            li.append(" ", badge);
          }
          list.append(li);
        }
        detail.append(list);
        detail.hidden = false;
      }

      handleCaptureClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const node = event.target.closest(
          "svg.diagram-svg [data-diagram-node]",
        );
        if (!node || !this.contains(node)) return;
        const tableName = node.getAttribute("data-diagram-node");
        if (!tableName) return;
        const portalDomain = node.getAttribute("data-er-portal-domain");
        if (portalDomain && !this.cascadeMode) {
          event.preventDefault();
          event.stopPropagation();
          this.focusedTable = tableName;
          this.selectDomain(portalDomain, { switchToDiagram: true });
          return;
        }
        this.focusedTable = tableName;
        if (this.cascadeMode) {
          event.preventDefault();
          event.stopPropagation();
          this.renderCascade(tableName);
        } else if (this.querySelector("[data-er-hop-filter]")?.checked) {
          this.syncSvgEffects();
        }
      };

      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const viewBtn = target.closest("[data-er-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          this.applyView(viewBtn.dataset.erViewBtn || "diagram");
          return;
        }
        const domainPill = target.closest("[data-er-domain-pill]");
        if (domainPill && this.contains(domainPill)) {
          this.selectDomain(domainPill.dataset.erDomainPill || "__all__");
          return;
        }
        const ovCard = target.closest("[data-er-ov-card]");
        if (ovCard && this.contains(ovCard)) {
          this.selectDomain(ovCard.dataset.erOvCard || "__all__", {
            switchToDiagram: true,
          });
          return;
        }
        const ovBadge = target.closest("[data-er-ov-badge]");
        if (ovBadge && this.contains(ovBadge)) {
          this.showOverviewEdgeDetail(ovBadge.dataset.erOvBadge || "");
          return;
        }
        const jumpDom = target.closest("[data-er-jump-domain]");
        if (jumpDom && this.contains(jumpDom)) {
          const dom = jumpDom.dataset.erJumpDomain || "__all__";
          const tbl = jumpDom.dataset.erJumpTable;
          if (tbl) this.focusedTable = tbl;
          this.selectDomain(dom, { switchToDiagram: true });
          if (tbl && !this.cascadeMode) {
            this.openTableInspector(tbl);
          }
          return;
        }
        const zoomBtn = target.closest("[data-er-zoom]");
        if (zoomBtn && this.contains(zoomBtn)) {
          const dir = zoomBtn.dataset.erZoom;
          if (dir === "in")
            this.zoom = Math.min(2, +(this.zoom + 0.15).toFixed(2));
          else if (dir === "out")
            this.zoom = Math.max(0.5, +(this.zoom - 0.15).toFixed(2));
          else this.zoom = 1;
          this.applyZoomState();
          return;
        }
        const cascadeBtn = target.closest("[data-er-cascade-mode]");
        if (cascadeBtn && this.contains(cascadeBtn)) {
          this.cascadeMode = !this.cascadeMode;
          cascadeBtn.setAttribute("aria-pressed", String(this.cascadeMode));
          if (this.cascadeMode) {
            this.applyView("diagram");
            const first =
              this.focusedTable ?? this.data?.tables?.[0]?.name ?? null;
            if (first) this.renderCascade(first);
          } else {
            this.clearCascade();
          }
          return;
        }
        const openInspect = target.closest("[data-er-open-table-drawer]");
        if (openInspect && this.contains(openInspect)) {
          this.openTableInspector(openInspect.dataset.erOpenTableDrawer);
          return;
        }
        const clearBtn = target.closest("[data-er-clear-cascade]");
        if (clearBtn && this.contains(clearBtn)) {
          this.cascadeMode = false;
          const btn = this.querySelector("[data-er-cascade-mode]");
          if (btn) btn.setAttribute("aria-pressed", "false");
          this.clearCascade();
          return;
        }
        handleCopyClick(this, target, ".code-box", "code");
      };

      handleInput = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        if (!target.hasAttribute("data-er-search")) return;
        this.searchTerm = target.value.trim().toLowerCase();
        this.syncSvgEffects();
        this.syncTableCards();
        this.syncSearchResults();
      };

      handleChange = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        if (target.hasAttribute("data-er-hop-filter")) {
          if (target.checked && !this.focusedTable) {
            this.focusedTable = this.data?.tables?.[0]?.name ?? null;
          }
          this.syncSvgEffects();
        } else if (target.hasAttribute("data-er-hide-shared")) {
          this.hideShared = target.checked;
          this.syncSvgEffects();
          this.syncTableCards();
        }
      };

      syncSearchResults() {
        const box = this.querySelector("[data-er-search-results]");
        if (!box) return;
        const q = this.searchTerm;
        if (!this.data?.isGrouped || !q) {
          box.hidden = true;
          box.replaceChildren();
          return;
        }
        const matches = (this.data.tables ?? []).filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            (t.description ?? "").toLowerCase().includes(q) ||
            (t.columns ?? []).some((c) => c.toLowerCase().includes(q)),
        );
        box.replaceChildren();
        const head = document.createElement("div");
        head.className = "er-search-results-head";
        head.textContent = `全ドメイン検索: ${matches.length} 件一致`;
        box.append(head);
        if (matches.length > 0) {
          const list = document.createElement("div");
          list.className = "er-search-results-list";
          for (const item of matches.slice(0, 12)) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "filter-pill er-search-hit";
            btn.dataset.erJumpDomain = item.domain || "__all__";
            btn.dataset.erJumpTable = item.name;
            btn.textContent = item.domainTitle
              ? `[${item.domainTitle}] ${item.name}`
              : item.name;
            list.append(btn);
          }
          box.append(list);
        }
        box.hidden = false;
      }

      clearCascade() {
        const panel = this.querySelector("[data-er-cascade-panel]");
        if (panel) {
          panel.hidden = true;
          panel.replaceChildren();
        }
        const svg = this.querySelector("svg.diagram-svg");
        if (svg) {
          for (const el of svg.querySelectorAll("[data-cascade-state]")) {
            el.removeAttribute("data-cascade-state");
          }
        }
        this.syncSvgEffects();
      }

      renderCascade(tableName) {
        this.focusedTable = tableName;
        const result = this.data?.cascadesByTable?.[tableName];
        const panel = this.querySelector("[data-er-cascade-panel]");
        if (!result || !panel) return;
        const stateByTable = new Map(
          result.impacts.map((imp) => [imp.table, imp.action]),
        );
        const svg = this.querySelector("svg.diagram-svg");
        if (svg) {
          for (const node of svg.querySelectorAll("[data-diagram-node]")) {
            const id = node.getAttribute("data-diagram-node");
            const st = id ? stateByTable.get(id) : undefined;
            if (st) node.setAttribute("data-cascade-state", st);
            else node.removeAttribute("data-cascade-state");
          }
        }

        panel.replaceChildren();
        const head = document.createElement("div");
        head.className = "er-cascade-head";
        const title = document.createElement("strong");
        title.textContent = `DELETE FROM ${tableName} の波及シミュレーション`;
        const summary = document.createElement("span");
        summary.className = "er-cascade-summary";
        summary.textContent =
          result.blockedBy.length > 0
            ? `削除ブロック (RESTRICT/NO ACTION): ${result.blockedBy.join(", ")} / 連鎖削除: ${result.cascadeCount} 件 / NULL化: ${result.setNullCount} 件`
            : `連鎖削除 (CASCADE): ${result.cascadeCount} 件 / NULL化: ${result.setNullCount} 件 / ブロックなし`;

        const actions = document.createElement("div");
        actions.className = "er-cascade-actions";
        const inspectBtn = document.createElement("button");
        inspectBtn.type = "button";
        inspectBtn.className = "filter-pill";
        inspectBtn.dataset.erOpenTableDrawer = tableName;
        inspectBtn.textContent = `${tableName} の詳細ドロワー`;
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "filter-pill";
        closeBtn.dataset.erClearCascade = "";
        closeBtn.textContent = "終了";
        actions.append(inspectBtn, closeBtn);
        head.append(title, actions);
        panel.append(head, summary);

        if (result.impacts.length > 1) {
          const list = document.createElement("ul");
          list.className = "er-cascade-list";
          const actionLabel = {
            origin: "削除起点",
            cascade: "CASCADE 連鎖削除",
            restrict: "RESTRICT 削除阻止",
            set_null: "SET NULL / DEFAULT",
          };
          for (const imp of result.impacts) {
            if (imp.action === "origin") continue;
            const meta = this.data?.tables?.find((t) => t.name === imp.table);
            const li = document.createElement("li");
            li.dataset.cascadeState = imp.action;
            const badge = document.createElement("span");
            badge.className = "er-cascade-badge";
            badge.textContent = actionLabel[imp.action] ?? imp.action;
            const text = document.createElement("span");
            text.textContent = ` ${imp.table}（${imp.viaTable} 経由 · ${imp.columns?.join(", ") ?? ""} → ${imp.references?.join(", ") ?? ""}）`;
            li.append(badge, text);
            if (
              this.data?.isGrouped &&
              meta?.domain &&
              meta.domain !== this.currentDomain
            ) {
              const jump = document.createElement("button");
              jump.type = "button";
              jump.className = "filter-pill er-cascade-jump";
              jump.dataset.erJumpDomain = meta.domain;
              jump.dataset.erJumpTable = imp.table;
              jump.textContent = `${meta.domainTitle ?? meta.domain} へ移動 →`;
              li.append(" ", jump);
            }
            list.append(li);
          }
          panel.append(list);
        }
        panel.hidden = false;
      }

      syncTableCards() {
        const q = this.searchTerm;
        const domFilter =
          this.data?.isGrouped && this.currentDomain !== "__all__"
            ? this.currentDomain
            : null;
        for (const card of this.querySelectorAll("[data-er-table-card]")) {
          const tableName = (card.dataset.erTableCard ?? "").toLowerCase();
          const cardDom = card.dataset.erDomain ?? "";
          const cardScope = card.dataset.erScope ?? "local";
          if (domFilter && cardDom && cardDom !== domFilter) {
            card.hidden = true;
            continue;
          }
          if (this.hideShared && cardScope === "shared") {
            card.hidden = true;
            continue;
          }
          if (!q) {
            card.hidden = false;
            continue;
          }
          const meta = this.data?.tables?.find(
            (t) => t.name.toLowerCase() === tableName,
          );
          const hit =
            tableName.includes(q) ||
            (meta?.columns ?? []).some((c) => c.toLowerCase().includes(q));
          card.hidden = !hit;
        }
      }

      syncSvgEffects = () => {
        const svg = this.querySelector("svg.diagram-svg");
        if (!svg) return;
        const q = this.searchTerm;
        const hopOnly = Boolean(
          this.querySelector("[data-er-hop-filter]")?.checked,
        );
        const hopSet =
          hopOnly && this.focusedTable
            ? new Set(this.data?.neighborsByTable?.[this.focusedTable] ?? [])
            : null;
        const hiddenSharedTables = new Set();
        for (const node of svg.querySelectorAll("[data-diagram-node]")) {
          const tableName = node.getAttribute("data-diagram-node") ?? "";
          const scope = node.getAttribute("data-er-scope") ?? "local";
          const isHiddenShared = this.hideShared && scope === "shared";
          if (isHiddenShared) hiddenSharedTables.add(tableName);
          let matched = !isHiddenShared;
          if (matched && q) {
            const meta = this.data?.tables?.find((t) => t.name === tableName);
            matched =
              tableName.toLowerCase().includes(q) ||
              (meta?.columns ?? []).some((c) => c.toLowerCase().includes(q));
          }
          if (matched && hopSet && !hopSet.has(tableName)) matched = false;
          node.classList.toggle("er-node-dimmed", !matched);
          node.classList.toggle("er-node-match", Boolean(q && matched));
          for (const field of node.querySelectorAll("[data-diagram-field]")) {
            const fName = (
              field.getAttribute("data-diagram-field") ?? ""
            ).toLowerCase();
            field.classList.toggle(
              "er-field-match",
              Boolean(q && fName.includes(q)),
            );
          }
        }
        for (const edge of svg.querySelectorAll(
          "[data-diagram-edge], [data-diagram-edge-label]",
        )) {
          const from = edge.getAttribute("data-from") ?? "";
          const to = edge.getAttribute("data-to") ?? "";
          const hiddenByHop = hopSet && (!hopSet.has(from) || !hopSet.has(to));
          const hiddenByShared =
            hiddenSharedTables.has(from) || hiddenSharedTables.has(to);
          edge.classList.toggle(
            "er-node-dimmed",
            Boolean(hiddenByHop || hiddenByShared),
          );
        }
      };
    },
  );

  defineOnce(
    "jiku-logical-er",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-ler-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("input", this.handleInput);
        this.addEventListener("jiku:diagram-rendered", this.syncSearch);
      }
      disconnectedCallback() {
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("jiku:diagram-rendered", this.syncSearch);
      }
      handleInput = (event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        if (!event.target.hasAttribute("data-ler-search")) return;
        this.syncSearch();
      };
      syncSearch = () => {
        const q = (this.querySelector("[data-ler-search]")?.value ?? "")
          .trim()
          .toLowerCase();
        const svg = this.querySelector("svg.diagram-svg");
        let matchedCount = 0;
        let totalCount = 0;
        if (svg) {
          for (const node of svg.querySelectorAll("[data-diagram-node]")) {
            totalCount++;
            const label = (
              node.getAttribute("data-diagram-label") ??
              node.getAttribute("data-diagram-node") ??
              ""
            ).toLowerCase();
            const fields = [
              ...node.querySelectorAll("[data-diagram-field]"),
            ].map((f) =>
              (f.getAttribute("data-diagram-field") ?? "").toLowerCase(),
            );
            const hit =
              !q || label.includes(q) || fields.some((f) => f.includes(q));
            if (hit) matchedCount++;
            node.classList.toggle("er-node-dimmed", !hit);
            node.classList.toggle("er-node-match", Boolean(q && hit));
          }
        }
        const status = this.querySelector("[data-ler-status]");
        if (status && totalCount > 0) {
          status.textContent = q
            ? `一致 ${matchedCount} / ${totalCount} エンティティ`
            : `全 ${totalCount} エンティティ`;
        }
      };
    },
  );

  defineOnce(
    "jiku-crud-matrix",
    class extends HTMLElement {
      data = null;
      selectedResource = "";

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-crud-data]',
        );
        if (script) {
          try {
            this.data = JSON.parse(script.textContent || "");
          } catch {
            this.data = null;
          }
        }
        const toolbar = this.querySelector("[data-crud-toolbar]");
        if (toolbar) toolbar.hidden = false;
        for (const btn of this.querySelectorAll("[data-crud-inspect]")) {
          btn.hidden = false;
        }
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const filterBtn = target.closest("[data-crud-res-filter]");
        if (filterBtn && this.contains(filterBtn)) {
          this.selectedResource = filterBtn.dataset.crudResFilter ?? "";
          for (const pill of this.querySelectorAll("[data-crud-res-filter]")) {
            pill.setAttribute("aria-pressed", String(pill === filterBtn));
          }
          this.syncRows();
          return;
        }
        const inspectBtn = target.closest("[data-crud-inspect]");
        if (inspectBtn && this.contains(inspectBtn)) {
          const key = inspectBtn.dataset.crudInspect;
          const item = key ? this.data?.pairs?.[key] : null;
          if (item) {
            event.preventDefault();
            globalThis.__jikuInspector?.openItem(item, { push: false });
          }
        }
      };

      syncRows() {
        const rows = [...this.querySelectorAll("tr[data-crud-fn-row]")];
        let visible = 0;
        for (const row of rows) {
          const list = (row.dataset.crudResources ?? "")
            .split(",")
            .filter(Boolean);
          const show =
            !this.selectedResource || list.includes(this.selectedResource);
          row.hidden = !show;
          if (show) visible++;
        }
        const status = this.querySelector("[data-crud-status]");
        if (status) {
          status.textContent = `表示中 ${visible} / ${rows.length} 機能`;
        }
      }
    },
  );

  defineOnce(
    "jiku-system-structure",
    class extends HTMLElement {
      mode = "diff";
      deliveryFilter = "";
      searchTerm = "";
      zoom = 1;
      steps = [];
      stepIdx = -1;
      timer = null;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-sys-steps]',
        );
        if (script) {
          try {
            this.steps = JSON.parse(script.textContent || "");
          } catch {
            this.steps = [];
          }
        }
        const toolbar = this.querySelector("[data-sys-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
        this.addEventListener("jiku:diagram-rendered", this.syncAll);
      }

      disconnectedCallback() {
        this.stopPlay();
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("jiku:diagram-rendered", this.syncAll);
      }

      stopPlay() {
        if (this.timer) {
          clearInterval(this.timer);
          this.timer = null;
        }
        this.stepIdx = -1;
        const playBtn = this.querySelector("[data-sys-play]");
        if (playBtn) playBtn.textContent = "▶ 処理順序を再生";
        const status = this.querySelector("[data-sys-step-status]");
        if (status) status.textContent = "";
        const svg = this.querySelector("svg.diagram-svg");
        if (svg) {
          for (const el of svg.querySelectorAll(
            ".sys-step-active, .sys-step-dim",
          )) {
            el.classList.remove("sys-step-active", "sys-step-dim");
          }
        }
      }

      advanceStep() {
        if (!this.steps.length) return;
        this.stepIdx = (this.stepIdx + 1) % this.steps.length;
        const step = this.steps[this.stepIdx];
        const svg = this.querySelector("svg.diagram-svg");
        if (svg && step) {
          const activeNodes = new Set([step.from, step.to]);
          for (const n of svg.querySelectorAll("[data-diagram-node]")) {
            const id = n.getAttribute("data-diagram-node") ?? "";
            n.classList.toggle("sys-step-active", activeNodes.has(id));
            n.classList.toggle("sys-step-dim", !activeNodes.has(id));
          }
          for (const e of svg.querySelectorAll(
            "[data-diagram-edge], [data-diagram-edge-label]",
          )) {
            const idx = Number(
              e.getAttribute("data-diagram-edge") ??
                e.getAttribute("data-diagram-edge-label") ??
                "-1",
            );
            const hit = idx === step.idx;
            e.classList.toggle("sys-step-active", hit);
            e.classList.toggle("sys-step-dim", !hit);
          }
        }
        const status = this.querySelector("[data-sys-step-status]");
        if (status && step) {
          status.textContent = `順序 ${step.order}: ${step.fromLabel} → ${step.toLabel}（${step.purpose}）`;
        }
      }

      syncAll = () => {
        applyDiagramZoom(
          this.querySelector("[data-sys-zoom-frame]"),
          this.zoom,
          this.querySelector("[data-sys-zoom-label]"),
        );
        this.syncMode();
      };

      syncMode = () => {
        const svg = this.querySelector("svg.diagram-svg");
        const mode = this.mode;
        const deliv = this.deliveryFilter;
        const q = this.searchTerm;
        const visibleFor = (status) => {
          if (mode === "diff") return true;
          if (mode === "as-is") return status !== "planned";
          if (mode === "to-be") return status !== "deprecated";
          return true;
        };
        if (svg) {
          const deliveryNodes = new Set();
          if (deliv) {
            for (const edge of svg.querySelectorAll("[data-diagram-edge]")) {
              const ed = edge.getAttribute("data-delivery") || "sync";
              if (ed === deliv) {
                const from = edge.getAttribute("data-from");
                const to = edge.getAttribute("data-to");
                if (from) deliveryNodes.add(from);
                if (to) deliveryNodes.add(to);
              }
            }
          }
          for (const node of svg.querySelectorAll("[data-diagram-node]")) {
            const id = node.getAttribute("data-diagram-node") ?? "";
            const st = node.getAttribute("data-component-status") ?? "current";
            const label = (
              node.getAttribute("data-diagram-label") ?? id
            ).toLowerCase();
            const service = (
              node.getAttribute("data-service") ?? ""
            ).toLowerCase();
            const boundary = (
              node.getAttribute("data-boundary") ?? ""
            ).toLowerCase();
            let hit = visibleFor(st);
            if (hit && deliv) hit = deliveryNodes.has(id);
            if (hit && q) {
              hit =
                label.includes(q) ||
                id.toLowerCase().includes(q) ||
                service.includes(q) ||
                boundary.includes(q);
            }
            node.classList.toggle("er-node-dimmed", !hit);
            node.classList.toggle("er-node-match", Boolean(q && hit));
          }
          for (const edge of svg.querySelectorAll(
            "[data-diagram-edge], [data-diagram-edge-label]",
          )) {
            const fs = edge.getAttribute("data-from-status") ?? "current";
            const ts = edge.getAttribute("data-to-status") ?? "current";
            const ed = edge.getAttribute("data-delivery") || "sync";
            const okStatus = visibleFor(fs) && visibleFor(ts);
            const okDeliv = !deliv || ed === deliv;
            edge.classList.toggle("er-node-dimmed", !(okStatus && okDeliv));
          }
        }
        for (const row of this.querySelectorAll("tr[data-component-status]")) {
          const st = row.getAttribute("data-component-status") ?? "current";
          const txt = (row.textContent ?? "").toLowerCase();
          row.hidden = !(visibleFor(st) && (!q || txt.includes(q)));
        }
        for (const row of this.querySelectorAll("tr[data-delivery]")) {
          const ed = row.getAttribute("data-delivery") || "sync";
          row.hidden = Boolean(deliv && ed !== deliv);
        }
      };

      handleInput = (event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        if (!event.target.hasAttribute("data-sys-search")) return;
        this.searchTerm = event.target.value.trim().toLowerCase();
        this.syncMode();
      };

      handleClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const modeBtn = target.closest("[data-sys-mode]");
        if (modeBtn && this.contains(modeBtn)) {
          this.mode = modeBtn.dataset.sysMode || "diff";
          for (const b of this.querySelectorAll("[data-sys-mode]")) {
            b.setAttribute("aria-pressed", String(b === modeBtn));
          }
          this.syncMode();
          return;
        }
        const delivBtn = target.closest("[data-sys-delivery]");
        if (delivBtn && this.contains(delivBtn)) {
          this.deliveryFilter = delivBtn.dataset.sysDelivery ?? "";
          for (const b of this.querySelectorAll("[data-sys-delivery]")) {
            b.setAttribute("aria-pressed", String(b === delivBtn));
          }
          this.syncMode();
          return;
        }
        const zoomBtn = target.closest("[data-sys-zoom]");
        if (zoomBtn && this.contains(zoomBtn)) {
          const dir = zoomBtn.dataset.sysZoom;
          if (dir === "in")
            this.zoom = Math.min(2, +(this.zoom + 0.15).toFixed(2));
          else if (dir === "out")
            this.zoom = Math.max(0.5, +(this.zoom - 0.15).toFixed(2));
          else this.zoom = 1;
          this.syncAll();
          return;
        }
        if (target.closest("[data-sys-play]")) {
          if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
            const b = this.querySelector("[data-sys-play]");
            if (b) b.textContent = "▶ 処理順序を再生";
            return;
          }
          const b = this.querySelector("[data-sys-play]");
          if (b) b.textContent = "⏸ 一時停止";
          this.advanceStep();
          this.timer = setInterval(() => {
            if (this.stepIdx + 1 >= this.steps.length) {
              clearInterval(this.timer);
              this.timer = null;
              if (b) b.textContent = "▶ 処理順序を再生";
              return;
            }
            this.advanceStep();
          }, 1500);
          return;
        }
        if (target.closest("[data-sys-step]")) {
          this.advanceStep();
          return;
        }
        if (target.closest("[data-sys-stop]")) {
          this.stopPlay();
        }
      };
    },
  );

  defineOnce(
    "jiku-swimlane",
    class extends HTMLElement {
      selectedActor = "";
      activeHandoffIdx = -1;

      connectedCallback() {
        const toolbar = this.querySelector("[data-swimlane-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("mouseover", this.handleHover);
        this.addEventListener("mouseleave", this.handleLeave);
        this.addEventListener("jiku:diagram-rendered", this.syncAll);
      }
      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("mouseover", this.handleHover);
        this.removeEventListener("mouseleave", this.handleLeave);
        this.removeEventListener("jiku:diagram-rendered", this.syncAll);
      }
      getHandoffRows() {
        return [...this.querySelectorAll("tr[data-handoff-idx]")];
      }
      handleHover = (event) => {
        if (this.activeHandoffIdx >= 0) return;
        if (!(event.target instanceof Element)) return;
        const row = event.target.closest("tr[data-handoff-idx]");
        if (!row || !this.contains(row)) return;
        this.highlightHandoff(
          row.getAttribute("data-handoff-from") || "",
          row.getAttribute("data-handoff-to") || "",
        );
      };
      handleLeave = () => {
        if (this.activeHandoffIdx >= 0) return;
        this.syncAll();
      };
      highlightHandoff(fromId, toId) {
        const svg = this.querySelector("svg.diagram-svg");
        if (!svg) return;
        for (const node of svg.querySelectorAll("[data-diagram-node]")) {
          const id = node.getAttribute("data-diagram-node") || "";
          const hit = id === fromId || id === toId;
          node.classList.toggle("er-node-dimmed", !hit);
        }
        for (const edge of svg.querySelectorAll(
          "[data-diagram-edge], [data-diagram-edge-label]",
        )) {
          const from = edge.getAttribute("data-from") || "";
          const to = edge.getAttribute("data-to") || "";
          const hit = from === fromId && to === toId;
          edge.classList.toggle("er-node-dimmed", !hit);
        }
      }
      setHandoffStep(idx) {
        const rows = this.getHandoffRows();
        if (idx < 0 || idx >= rows.length) {
          this.activeHandoffIdx = -1;
        } else {
          this.activeHandoffIdx = idx;
        }
        this.syncAll();
      }
      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-swimlane-actor]");
        if (btn && this.contains(btn)) {
          this.selectedActor = btn.dataset.swimlaneActor ?? "";
          this.activeHandoffIdx = -1;
          for (const p of this.querySelectorAll("[data-swimlane-actor]")) {
            p.setAttribute("aria-pressed", String(p === btn));
          }
          this.syncAll();
          return;
        }
        const prevBtn = event.target.closest("[data-swimlane-prev]");
        if (prevBtn && this.contains(prevBtn)) {
          const rows = this.getHandoffRows();
          if (!rows.length) return;
          const next =
            this.activeHandoffIdx <= 0
              ? rows.length - 1
              : this.activeHandoffIdx - 1;
          this.setHandoffStep(next);
          return;
        }
        const nextBtn = event.target.closest("[data-swimlane-next]");
        if (nextBtn && this.contains(nextBtn)) {
          const rows = this.getHandoffRows();
          if (!rows.length) return;
          const next =
            this.activeHandoffIdx < 0 ||
            this.activeHandoffIdx >= rows.length - 1
              ? 0
              : this.activeHandoffIdx + 1;
          this.setHandoffStep(next);
          return;
        }
        const clearBtn = event.target.closest("[data-swimlane-clear]");
        if (clearBtn && this.contains(clearBtn)) {
          this.setHandoffStep(-1);
          return;
        }
        const row = event.target.closest("tr[data-handoff-idx]");
        if (row && this.contains(row)) {
          const idx = Number(row.getAttribute("data-handoff-idx"));
          this.setHandoffStep(this.activeHandoffIdx === idx ? -1 : idx);
        }
      };
      syncAll = () => {
        const rows = this.getHandoffRows();
        const clearBtn = this.querySelector("[data-swimlane-clear]");
        const status = this.querySelector("[data-swimlane-step-status]");
        for (const [idx, row] of rows.entries()) {
          row.classList.toggle(
            "is-story-active",
            this.activeHandoffIdx === idx,
          );
        }
        if (clearBtn) clearBtn.hidden = this.activeHandoffIdx < 0;
        if (status) {
          status.textContent =
            this.activeHandoffIdx >= 0
              ? `引き継ぎ ${this.activeHandoffIdx + 1} / ${rows.length}`
              : "";
        }
        if (this.activeHandoffIdx >= 0) {
          const activeRow = rows[this.activeHandoffIdx];
          if (activeRow) {
            this.highlightHandoff(
              activeRow.getAttribute("data-handoff-from") || "",
              activeRow.getAttribute("data-handoff-to") || "",
            );
            return;
          }
        }
        const svg = this.querySelector("svg.diagram-svg");
        if (!svg) return;
        const actor = this.selectedActor;
        const activeIds = new Set();
        for (const node of svg.querySelectorAll("[data-diagram-node]")) {
          const lane = node.getAttribute("data-diagram-lane") ?? "";
          if (!actor || lane === actor) {
            const id = node.getAttribute("data-diagram-node");
            if (id) activeIds.add(id);
          }
        }
        for (const edge of svg.querySelectorAll(
          "[data-diagram-edge], [data-diagram-edge-label]",
        )) {
          const from = edge.getAttribute("data-from") ?? "";
          const to = edge.getAttribute("data-to") ?? "";
          const hit = !actor || activeIds.has(from) || activeIds.has(to);
          edge.classList.toggle("er-node-dimmed", !hit);
        }
        for (const node of svg.querySelectorAll("[data-diagram-node]")) {
          const lane = node.getAttribute("data-diagram-lane") ?? "";
          const hit = !actor || lane === actor;
          node.classList.toggle("er-node-dimmed", !hit);
        }
      };
    },
  );

  defineOnce(
    "jiku-job-flow",
    class extends HTMLElement {
      data = null;
      active = false;
      overrides = {};
      lastJobStates = null;
      currentView = "diagram";
      currentGroup = "__all__";
      currentFocusId = "";
      focusTrail = [];
      timelineScale = "window";
      searchTerm = "";
      zoom = 1;
      activeOverviewEdge = null;
      resizeRaf = 0;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-job-flow-sim]',
        );
        if (script) {
          try {
            this.data = JSON.parse(script.textContent || "");
          } catch {
            this.data = null;
          }
        }
        this.currentGroup = this.data?.initialGroup || "__all__";
        this.currentFocusId =
          this.data?.initialFocusId || this.data?.jobs?.[0]?.id || "";
        if (this.currentFocusId) this.focusTrail = [this.currentFocusId];
        const toolbar = this.querySelector("[data-job-toolbar]");
        if (toolbar) toolbar.hidden = false;
        if (this.dataset.hasSwitcher === "true") {
          this.applyView(this.dataset.defaultView || "diagram");
        }
        this.syncGroupPills();
        this.syncTableRows();
        this.addEventListener("click", this.handleCaptureClick, true);
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
        this.addEventListener("keydown", this.handleKeyDown);
        this.addEventListener("jiku:diagram-rendered", this.syncAfterRender);
        document.addEventListener("click", this.handleDocumentClick);
        window.addEventListener("resize", this.handleResize);
        this.handleResize();
      }

      disconnectedCallback() {
        if (this.resizeRaf) {
          cancelAnimationFrame(this.resizeRaf);
          this.resizeRaf = 0;
        }
        this.removeEventListener("click", this.handleCaptureClick, true);
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("keydown", this.handleKeyDown);
        this.removeEventListener(
          "jiku:diagram-rendered",
          this.syncAfterRender,
        );
        document.removeEventListener("click", this.handleDocumentClick);
        window.removeEventListener("resize", this.handleResize);
      }

      handleResize = () => {
        if (this.currentView !== "overview" || this.resizeRaf) return;
        this.resizeRaf = requestAnimationFrame(() => {
          this.resizeRaf = 0;
          if (this.isConnected && this.currentView === "overview") {
            fitOverviewStage(this);
          }
        });
      };

      syncAfterRender = () => {
        applyDiagramZoom(
          this.querySelector("[data-job-zoom-frame]"),
          this.zoom,
          this.querySelector("[data-job-zoom-label]"),
        );
        this.syncSearchSvg();
        if (this.active) this.renderSim();
      };

      applyView(view) {
        this.currentView = view;
        for (const btn of this.querySelectorAll("[data-job-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.jobViewBtn === view),
          );
        }
        const groupBar = this.querySelector("[data-job-group-bar]");
        if (groupBar) {
          groupBar.hidden = view !== "diagram" && view !== "table";
        }
        const zoomControls = this.querySelector("[data-job-zoom-controls]");
        if (zoomControls) zoomControls.hidden = view !== "diagram";

        for (const panel of this.querySelectorAll("[data-job-panel]")) {
          panel.hidden = panel.dataset.jobPanel !== view;
        }
        if (view === "overview") {
          requestAnimationFrame(() => fitOverviewStage(this));
        }
        if (view === "focus" && this.currentFocusId) {
          this.renderFocus();
        }
        this.syncSearchResults();
      }

      syncGroupPills() {
        for (const pill of this.querySelectorAll("[data-job-group-pill]")) {
          pill.setAttribute(
            "aria-pressed",
            String(pill.dataset.jobGroupPill === this.currentGroup),
          );
        }
      }

      selectGroup(groupId, options = {}) {
        if (!this.data?.isGrouped) return;
        const target = groupId || "__all__";
        const changed = target !== this.currentGroup;
        this.currentGroup = target;
        this.syncGroupPills();
        if (changed) {
          const tpl = this.data?.svgTemplatesByGroup?.[target];
          if (tpl) swapDiagramSvgTemplate(this, tpl);
        }
        if (options.switchToDiagram) {
          this.applyView("diagram");
        }
        this.syncTableRows();
        this.syncSearchSvg();
      }

      focusJob(jobId, options = {}) {
        if (!jobId || !this.data?.focusRecords?.[jobId]) return;
        this.currentFocusId = jobId;
        const idx = this.focusTrail.indexOf(jobId);
        if (idx >= 0) {
          this.focusTrail = this.focusTrail.slice(0, idx + 1);
        } else {
          this.focusTrail.push(jobId);
          if (this.focusTrail.length > 8) this.focusTrail.shift();
        }
        this.setPickerValue("focus", jobId);
        if (options.switchToFocus) {
          this.applyView("focus");
        } else {
          this.renderFocus();
        }
      }

      closeJobPickers(except) {
        for (const menu of this.querySelectorAll("[data-job-picker]")) {
          if (menu === except) continue;
          const panel = menu.querySelector("[data-job-picker-panel]");
          const trigger = menu.querySelector("[data-job-picker-trigger]");
          if (panel) panel.hidden = true;
          if (trigger) trigger.setAttribute("aria-expanded", "false");
        }
      }

      setPickerValue(kind, val) {
        const menu = this.querySelector(`[data-job-picker="${kind}"]`);
        if (!menu || !val) return;
        menu.dataset.value = val;
        let matchedLabel = "";
        for (const opt of menu.querySelectorAll("[data-job-picker-option]")) {
          const isMatch = opt.dataset.jobPickerOption === val;
          opt.setAttribute("aria-checked", String(isMatch));
          if (isMatch) matchedLabel = opt.textContent?.trim() || "";
        }
        const labelEl = menu.querySelector("[data-job-picker-label]");
        if (labelEl && matchedLabel) labelEl.textContent = matchedLabel;
      }

      handleDocumentClick = (event) => {
        if (!(event.target instanceof Node)) return;
        for (const menu of this.querySelectorAll("[data-job-picker]")) {
          const panel = menu.querySelector("[data-job-picker-panel]");
          if (panel && !panel.hidden && !menu.contains(event.target)) {
            this.closeJobPickers(null);
            break;
          }
        }
      };

      handleKeyDown = (event) => {
        if (!(event.target instanceof Element)) return;
        const menu = event.target.closest("[data-job-picker]");
        if (!menu || !this.contains(menu)) return;
        const panel = menu.querySelector("[data-job-picker-panel]");
        const trigger = menu.querySelector("[data-job-picker-trigger]");
        if (!panel) return;
        if (panel.hidden) {
          if (
            event.target.closest("[data-job-picker-trigger]") &&
            (event.key === "ArrowDown" || event.key === "ArrowUp")
          ) {
            event.preventDefault();
            this.closeJobPickers(menu);
            panel.hidden = false;
            trigger?.setAttribute("aria-expanded", "true");
            const checked =
              panel.querySelector('[aria-checked="true"]') ??
              panel.querySelector("[data-job-picker-option]");
            if (checked instanceof HTMLElement) {
              checked.focus({ preventScroll: true });
              panel.scrollTop = Math.max(
                0,
                checked.offsetTop - panel.clientHeight / 2,
              );
            }
          }
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.closeJobPickers(null);
          if (trigger instanceof HTMLElement) {
            trigger.focus({ preventScroll: true });
          }
          return;
        }
        if (event.key === "Tab") {
          this.closeJobPickers(null);
          return;
        }
        const opts = [...panel.querySelectorAll("[data-job-picker-option]")];
        if (opts.length === 0) return;
        const idx = opts.indexOf(document.activeElement);
        let next = -1;
        if (event.key === "ArrowDown") next = (idx + 1) % opts.length;
        else if (event.key === "ArrowUp")
          next = (idx - 1 + opts.length) % opts.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = opts.length - 1;
        if (next >= 0) {
          event.preventDefault();
          opts[next]?.focus({ preventScroll: true });
        }
      };

      renderFocus() {
        const rec = this.data?.focusRecords?.[this.currentFocusId];
        const stage = this.querySelector("[data-job-focus-stage]");
        if (!rec || !stage) return;

        const trailEl = this.querySelector("[data-job-focus-trail]");
        if (trailEl) {
          trailEl.replaceChildren();
          this.focusTrail.forEach((id, idx) => {
            if (idx > 0) {
              const sep = document.createElement("span");
              sep.className = "job-focus-trail-sep";
              sep.textContent = "→";
              trailEl.append(sep);
            }
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "filter-pill job-focus-trail-btn";
            btn.dataset.jobFocusGoto = id;
            btn.setAttribute(
              "aria-pressed",
              String(id === this.currentFocusId),
            );
            btn.textContent = this.data?.focusRecords?.[id]?.label ?? id;
            trailEl.append(btn);
          });
        }

        stage.replaceChildren();

        const makeCol = (titleText, items, emptyText, isDown) => {
          const col = document.createElement("div");
          col.className = "job-focus-col";
          const h4 = document.createElement("h4");
          h4.className = "job-focus-col-title";
          h4.textContent = titleText;
          col.append(h4);
          if (!items.length) {
            const p = document.createElement("p");
            p.className = "job-focus-empty";
            p.textContent = emptyText;
            col.append(p);
            return col;
          }
          const ul = document.createElement("ul");
          ul.className = "job-focus-list";
          for (const item of items) {
            const li = document.createElement("li");
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "job-focus-nav-card";
            btn.dataset.jobFocusGoto = item.job;
            if (item.kind) btn.dataset.jobKind = item.kind;
            const simSt = this.active ? this.lastJobStates?.[item.job] : null;
            if (simSt) {
              btn.dataset.jobSimState =
                simSt.status === "skipped"
                  ? "skipped"
                  : simSt.exit === "failure"
                    ? "failed"
                    : "ran";
            }
            const main = document.createElement("span");
            main.className = "job-focus-nav-main";
            main.textContent = item.label;
            const meta = document.createElement("span");
            meta.className = "job-focus-nav-meta";
            meta.textContent = isDown
              ? `${item.exitLabel} (${item.matchLabel})${item.groupTitle ? ` · ${item.groupTitle}` : ""}`
              : `${item.exitLabel}${item.groupTitle ? ` · ${item.groupTitle}` : ""}`;
            btn.append(main, meta);
            li.append(btn);
            ul.append(li);
          }
          col.append(ul);
          return col;
        };

        const upTitle = `先行ジョブ (${rec.upstream.length})${rec.upstreamMatch ? ` · ${rec.upstreamMatch}` : ""}`;
        const upCol = makeCol(
          upTitle,
          rec.upstream,
          "起点ジョブ（先行ジョブなし）",
          false,
        );

        const curr = document.createElement("div");
        curr.className = "job-focus-current";
        const curSim = this.active ? this.lastJobStates?.[rec.id] : null;
        if (curSim) {
          curr.dataset.jobSimState =
            curSim.status === "skipped"
              ? "skipped"
              : curSim.exit === "failure"
                ? "failed"
                : "ran";
        }

        const badges = document.createElement("div");
        badges.className = "job-focus-badges";
        if (rec.groupTitle) {
          const b = document.createElement("span");
          b.className = "spec-badge subtle";
          b.textContent = rec.groupTitle;
          badges.append(b);
        }
        if (rec.kindLabel) {
          const b = document.createElement("span");
          b.className = "spec-badge";
          b.textContent = rec.kindLabel;
          badges.append(b);
        }
        if (rec.serviceLabel) {
          const b = document.createElement("span");
          b.className = "spec-badge subtle";
          b.textContent = rec.serviceLabel;
          badges.append(b);
        }
        if (curSim) {
          const b = document.createElement("span");
          b.className = "spec-badge";
          b.textContent =
            curSim.status === "skipped"
              ? "シミュレーション: 未実行"
              : curSim.exit === "failure"
                ? "シミュレーション: 失敗"
                : "シミュレーション: 成功";
          badges.append(b);
        }
        curr.append(badges);

        const titleEl = document.createElement("h4");
        titleEl.textContent = rec.label;
        curr.append(titleEl);

        const dl = document.createElement("dl");
        dl.className = "job-focus-meta-grid";
        const addMeta = (dtText, ddText, isCode = false) => {
          const wrap = document.createElement("div");
          const dt = document.createElement("dt");
          dt.textContent = dtText;
          const dd = document.createElement("dd");
          if (isCode) {
            const c = document.createElement("code");
            c.textContent = ddText;
            dd.append(c);
          } else {
            dd.textContent = ddText;
          }
          wrap.append(dt, dd);
          dl.append(wrap);
        };
        if (rec.startTime || rec.schedule) {
          addMeta(
            "実行スケジュール",
            rec.startTime
              ? `${rec.startTime}${rec.durationMin ? ` (${rec.durationMin}分)` : ""}`
              : rec.schedule,
          );
        }
        if (rec.cron) addMeta("Cron 式", rec.cron, true);
        if (rec.sla) addMeta("SLA 期限", rec.sla);
        if (dl.children.length > 0) curr.append(dl);

        const footer = document.createElement("div");
        footer.className = "job-focus-actions";
        if (rec.group && this.data?.isGrouped) {
          const openDag = document.createElement("button");
          openDag.type = "button";
          openDag.className = "filter-pill";
          openDag.dataset.jobOpenGroup = rec.group;
          openDag.textContent = "依存フローを開く →";
          footer.append(openDag);
        }
        if (this.active) {
          const simToggleBtn = document.createElement("button");
          simToggleBtn.type = "button";
          simToggleBtn.className = "filter-pill";
          simToggleBtn.dataset.jobCycleInline = rec.id;
          simToggleBtn.textContent = "このジョブの終了状態を切替";
          footer.append(simToggleBtn);
        }
        if (rec.refHref && isSafeHref(rec.refHref)) {
          const a = document.createElement("a");
          a.className = "flow-focus-spec-link";
          a.href = rec.refHref;
          if (/^https?:\/\//i.test(rec.refHref.trim())) {
            a.target = "_blank";
            a.rel = "noopener noreferrer";
          }
          a.textContent = "詳細仕様を開く →";
          footer.append(a);
        }
        if (footer.children.length > 0) curr.append(footer);

        const downCol = makeCol(
          `後続ジョブ (${rec.downstream.length})`,
          rec.downstream,
          "終端ジョブ（後続なし）",
          true,
        );

        stage.append(upCol, curr, downCol);
      }

      renderTimelineScale(scale) {
        this.timelineScale = scale;
        const board = this.querySelector("[data-job-tl-board]");
        if (!board) return;
        board.dataset.scale = scale;
        for (const btn of this.querySelectorAll("[data-job-tl-scale]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.jobTlScale === scale),
          );
        }
        const winStart = Number(board.dataset.windowStart || "0");
        const winEnd = Number(board.dataset.windowEnd || "360");
        const startMin = scale === "24h" ? 0 : winStart;
        const endMin = scale === "24h" ? Math.max(1440, winEnd) : winEnd;
        const span = Math.max(60, endMin - startMin);
        const step =
          scale === "24h" ? 180 : span <= 480 ? 60 : span <= 960 ? 120 : 180;
        const ticks = [];
        for (let m = startMin; m <= endMin; m += step) ticks.push(m);
        if (ticks[ticks.length - 1] !== endMin) ticks.push(endMin);

        const ruler = board.querySelector("[data-job-tl-ruler]");
        const slaMarkers = this.data?.timelineWindow?.slaMarkers ?? [];
        if (ruler) {
          ruler.replaceChildren();
          for (const m of ticks) {
            const pct = ((m - startMin) / span) * 100;
            const spanEl = document.createElement("span");
            spanEl.className = "job-tl-tick";
            spanEl.dataset.align =
              pct <= 3 ? "start" : pct >= 97 ? "end" : "center";
            spanEl.style.left = `${pct}%`;
            spanEl.textContent = formatClockMinutes(m);
            ruler.append(spanEl);
          }
          const rawSlas = [];
          for (const sla of slaMarkers) {
            const rawPct = ((sla.min - startMin) / span) * 100;
            if (rawPct < 0 || rawPct > 100) continue;
            rawSlas.push({
              ...sla,
              pct: Math.max(7, Math.min(93, rawPct)),
            });
          }
          const orderedSlas =
            rawSlas.length > 1
              ? [rawSlas[rawSlas.length - 1], ...rawSlas.slice(0, -1)]
              : rawSlas;
          const placedSlas = [];
          for (const item of orderedSlas) {
            let chosenRow = -1;
            for (const r of [0, 1]) {
              const clash = placedSlas.some(
                (p) => p.row === r && Math.abs(p.pct - item.pct) < 15,
              );
              if (!clash) {
                chosenRow = r;
                break;
              }
            }
            if (chosenRow >= 0) {
              placedSlas.push({ ...item, row: chosenRow });
            }
          }
          placedSlas.sort((a, b) => a.min - b.min);
          for (const sla of placedSlas) {
            const pill = document.createElement("span");
            pill.className = "job-tl-sla-pill";
            pill.dataset.jobTlSlaMin = String(sla.min);
            pill.dataset.slaRow = String(sla.row);
            pill.style.left = `${sla.pct}%`;
            pill.title = `SLA ${sla.time}: ${sla.labels.join(" / ")}`;
            pill.textContent = `SLA ${sla.time}`;
            ruler.append(pill);
          }
        }

        for (const row of board.querySelectorAll("[data-job-tl-row]")) {
          const track = row.querySelector(".job-tl-track");
          if (!track) continue;
          for (const old of track.querySelectorAll(
            ".job-tl-gridline, .job-tl-sla-line",
          )) {
            old.remove();
          }
          const barEl = track.querySelector("[data-job-tl-bar]");
          for (const m of ticks) {
            const gl = document.createElement("span");
            gl.className = "job-tl-gridline";
            gl.style.left = `${((m - startMin) / span) * 100}%`;
            gl.setAttribute("aria-hidden", "true");
            track.insertBefore(gl, barEl);
          }
          for (const sla of slaMarkers) {
            const pct = ((sla.min - startMin) / span) * 100;
            if (pct < 0 || pct > 100) continue;
            const sl = document.createElement("span");
            sl.className = "job-tl-sla-line";
            sl.dataset.jobTlSlaMin = String(sla.min);
            sl.style.left = `${pct}%`;
            sl.setAttribute("aria-hidden", "true");
            track.insertBefore(sl, barEl);
          }
          if (
            barEl &&
            barEl.dataset.continuous !== "true" &&
            barEl.dataset.startMin !== undefined &&
            barEl.dataset.startMin !== ""
          ) {
            const s = Number(barEl.dataset.startMin);
            const d = Number(barEl.dataset.durationMin || "20");
            if (Number.isFinite(s)) {
              const rawLeft = ((s - startMin) / span) * 100;
              const rawWidth = Math.max(1.8, (d / span) * 100);
              const leftPct = Math.max(0, Math.min(98, rawLeft));
              const widthPct = Math.min(100 - leftPct, rawWidth);
              barEl.style.left = `${leftPct}%`;
              barEl.style.width = `${widthPct}%`;
              barEl.dataset.labelPos =
                widthPct >= 18
                  ? "inside"
                  : leftPct + widthPct > 64
                    ? "outside-left"
                    : "outside";
            }
          }
        }
      }

      showOverviewEdgeDetail(edgeKey) {
        const detail = this.querySelector("[data-job-edge-detail]");
        if (!detail) return;
        const edge = this.data?.crossGroupEdges?.find((e) => e.key === edgeKey);
        if (!edge || this.activeOverviewEdge === edgeKey) {
          this.activeOverviewEdge = null;
          detail.hidden = true;
          detail.replaceChildren();
          for (const el of this.querySelectorAll(
            "[data-job-ov-edge], [data-job-ov-badge]",
          )) {
            el.removeAttribute("data-active");
          }
          return;
        }
        this.activeOverviewEdge = edgeKey;
        for (const el of this.querySelectorAll("[data-job-ov-edge]")) {
          el.dataset.active = String(el.dataset.jobOvEdge === edgeKey);
        }
        for (const el of this.querySelectorAll("[data-job-ov-badge]")) {
          el.dataset.active = String(el.dataset.jobOvBadge === edgeKey);
        }
        const grpTitle = (id) =>
          this.data?.groups?.find((g) => g.id === id)?.title ?? id;

        detail.replaceChildren();
        const head = document.createElement("div");
        head.className = "cluster-edge-detail-head";
        const title = document.createElement("strong");
        title.textContent = `${grpTitle(edge.fromGroup)} → ${grpTitle(edge.toGroup)} のジョブ連携 (${edge.count} 本)`;
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "filter-pill";
        openBtn.dataset.jobOpenGroup = edge.fromGroup;
        openBtn.textContent = `${grpTitle(edge.fromGroup)} の依存フローを開く`;
        head.append(title, openBtn);
        detail.append(head);

        const list = document.createElement("ul");
        list.className = "cluster-edge-detail-list";
        for (const pair of edge.pairs) {
          const li = document.createElement("li");
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "filter-pill";
          btn.dataset.jobFocusGoto = pair.fromJob;
          btn.textContent = `${pair.fromLabel} (${pair.exitLabel}) → ${pair.toLabel}`;
          li.append(btn);
          list.append(li);
        }
        detail.append(list);
        detail.hidden = false;
      }

      syncSearchResults() {
        const box = this.querySelector("[data-job-search-results]");
        if (!box) return;
        const q = this.searchTerm;
        if (!this.data?.isGrouped || !q) {
          box.hidden = true;
          box.replaceChildren();
          return;
        }
        const grpTitle = (id) =>
          this.data?.groups?.find((g) => g.id === id)?.title ?? "";
        const matches = (this.data.jobs ?? []).filter((j) =>
          [
            j.id,
            j.label,
            j.service,
            j.schedule,
            j.startTime,
            j.cron,
            j.sla,
            grpTitle(j.group),
          ]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q)),
        );
        box.replaceChildren();
        const head = document.createElement("div");
        head.className = "er-search-results-head";
        head.textContent = `全フェーズ検索: ${matches.length} 件一致`;
        box.append(head);
        if (matches.length > 0) {
          const list = document.createElement("div");
          list.className = "er-search-results-list";
          for (const item of matches.slice(0, 12)) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "filter-pill er-search-hit";
            btn.dataset.jobFocusGoto = item.id;
            const gt = grpTitle(item.group);
            btn.textContent = gt ? `[${gt}] ${item.label}` : item.label;
            list.append(btn);
          }
          box.append(list);
        }
        box.hidden = false;
      }

      syncSearchSvg() {
        const svg = this.querySelector("svg.diagram-svg");
        const q = this.searchTerm;
        if (svg) {
          for (const node of svg.querySelectorAll("[data-diagram-node]")) {
            const id = node.getAttribute("data-diagram-node") ?? "";
            if (id.startsWith("gate_")) continue;
            const label = (
              node.getAttribute("data-diagram-label") ?? id
            ).toLowerCase();
            const service = (
              node.getAttribute("data-service") ?? ""
            ).toLowerCase();
            const meta = this.data?.jobs?.find((j) => j.id === id);
            const hit =
              !q ||
              label.includes(q) ||
              id.toLowerCase().includes(q) ||
              service.includes(q) ||
              (meta?.service ?? "").toLowerCase().includes(q) ||
              (meta?.startTime ?? "").toLowerCase().includes(q) ||
              (meta?.cron ?? "").toLowerCase().includes(q);
            node.classList.toggle("er-node-dimmed", !hit);
            node.classList.toggle("er-node-match", Boolean(q && hit));
          }
        }
        for (const row of this.querySelectorAll("[data-job-tl-row]")) {
          const id = row.dataset.jobTlRow ?? "";
          const meta = this.data?.jobs?.find((j) => j.id === id);
          const txt = (row.textContent ?? "").toLowerCase();
          const hit =
            !q ||
            txt.includes(q) ||
            id.toLowerCase().includes(q) ||
            (meta?.service ?? "").toLowerCase().includes(q) ||
            (meta?.cron ?? "").toLowerCase().includes(q);
          row.hidden = !hit;
        }
        for (const lane of this.querySelectorAll("[data-job-tl-lane]")) {
          const anyVisible = [
            ...lane.querySelectorAll("[data-job-tl-row]"),
          ].some((r) => !r.hidden);
          lane.hidden = Boolean(q && !anyVisible);
        }
      }

      syncTableRows() {
        const q = this.searchTerm;
        const grpFilter =
          this.data?.isGrouped && this.currentGroup !== "__all__"
            ? this.currentGroup
            : null;
        for (const row of this.querySelectorAll(
          "tr[data-job-row], tr[data-job-trigger-row]",
        )) {
          const rGrp = row.getAttribute("data-job-group") ?? "";
          if (grpFilter && rGrp && rGrp !== grpFilter) {
            row.hidden = true;
            continue;
          }
          if (!q) {
            row.hidden = false;
            continue;
          }
          row.hidden = !(row.textContent ?? "").toLowerCase().includes(q);
        }
      }

      cycleJob(jobId) {
        const codes = this.data?.exitCodesByJob?.[jobId] ?? [
          "success",
          "failure",
        ];
        const curr = this.overrides[jobId] ?? "success";
        const next = codes[(codes.indexOf(curr) + 1) % codes.length];
        this.overrides[jobId] = next;
        this.renderSim();
      }

      handleCaptureClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const node = event.target.closest("svg.diagram-svg [data-job-id]");
        if (!node || !this.contains(node)) return;
        const jobId = node.getAttribute("data-job-id");
        if (!jobId) return;
        if (this.active) {
          event.preventDefault();
          event.stopPropagation();
          this.cycleJob(jobId);
          return;
        }
        const portalGroup = node.getAttribute("data-job-portal-group");
        if (portalGroup) {
          event.preventDefault();
          event.stopPropagation();
          this.selectGroup(portalGroup, { switchToDiagram: true });
        }
      };

      handleInput = (event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        if (!event.target.hasAttribute("data-job-search")) return;
        this.searchTerm = event.target.value.trim().toLowerCase();
        this.syncSearchSvg();
        this.syncTableRows();
        this.syncSearchResults();
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const pickerTrigger = event.target.closest("[data-job-picker-trigger]");
        if (pickerTrigger && this.contains(pickerTrigger)) {
          const menu = pickerTrigger.closest("[data-job-picker]");
          const panel = menu?.querySelector("[data-job-picker-panel]");
          if (menu && panel) {
            const willOpen = panel.hidden;
            this.closeJobPickers(menu);
            panel.hidden = !willOpen;
            pickerTrigger.setAttribute("aria-expanded", String(willOpen));
            if (willOpen) {
              const checked =
                panel.querySelector('[aria-checked="true"]') ??
                panel.querySelector("[data-job-picker-option]");
              if (checked instanceof HTMLElement) {
                checked.focus({ preventScroll: true });
                panel.scrollTop = Math.max(
                  0,
                  checked.offsetTop - panel.clientHeight / 2,
                );
              }
            }
          }
          return;
        }
        const pickerOpt = event.target.closest("[data-job-picker-option]");
        if (pickerOpt && this.contains(pickerOpt)) {
          const menu = pickerOpt.closest("[data-job-picker]");
          const kind = menu?.dataset.jobPicker;
          const val = pickerOpt.dataset.jobPickerOption || "";
          if (kind && val) {
            this.setPickerValue(kind, val);
            this.closeJobPickers(null);
            const trigger = menu.querySelector("[data-job-picker-trigger]");
            if (trigger instanceof HTMLElement) {
              trigger.focus({ preventScroll: true });
            }
            if (kind === "focus") this.focusJob(val);
          }
          return;
        }
        const viewBtn = event.target.closest("[data-job-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          this.applyView(viewBtn.dataset.jobViewBtn || "diagram");
          return;
        }
        const groupPill = event.target.closest("[data-job-group-pill]");
        if (groupPill && this.contains(groupPill)) {
          this.selectGroup(groupPill.dataset.jobGroupPill || "__all__");
          return;
        }
        const ovCard = event.target.closest("[data-job-ov-card]");
        if (ovCard && this.contains(ovCard)) {
          this.selectGroup(ovCard.dataset.jobOvCard || "__all__", {
            switchToDiagram: true,
          });
          return;
        }
        const openGrp = event.target.closest("[data-job-open-group]");
        if (openGrp && this.contains(openGrp)) {
          this.selectGroup(openGrp.dataset.jobOpenGroup || "__all__", {
            switchToDiagram: true,
          });
          return;
        }
        const ovBadge = event.target.closest("[data-job-ov-badge]");
        if (ovBadge && this.contains(ovBadge)) {
          this.showOverviewEdgeDetail(ovBadge.dataset.jobOvBadge || "");
          return;
        }
        const tlScaleBtn = event.target.closest("[data-job-tl-scale]");
        if (tlScaleBtn && this.contains(tlScaleBtn)) {
          this.renderTimelineScale(tlScaleBtn.dataset.jobTlScale || "window");
          return;
        }
        const tlBar = event.target.closest(
          "[data-job-tl-bar], [data-job-tl-open]",
        );
        if (tlBar && this.contains(tlBar)) {
          const jid = tlBar.dataset.jobTlBar || tlBar.dataset.jobTlOpen;
          if (!jid) return;
          if (this.active) {
            this.cycleJob(jid);
          } else if (this.data?.focusRecords?.[jid]) {
            this.focusJob(jid, { switchToFocus: true });
          }
          return;
        }
        const focusGoto = event.target.closest("[data-job-focus-goto]");
        if (focusGoto && this.contains(focusGoto)) {
          this.focusJob(focusGoto.dataset.jobFocusGoto, {
            switchToFocus: true,
          });
          return;
        }
        const cycleInline = event.target.closest("[data-job-cycle-inline]");
        if (cycleInline && this.contains(cycleInline)) {
          this.cycleJob(cycleInline.dataset.jobCycleInline);
          return;
        }
        const zoomBtn = event.target.closest("[data-job-zoom]");
        if (zoomBtn && this.contains(zoomBtn)) {
          const dir = zoomBtn.dataset.jobZoom;
          if (dir === "in")
            this.zoom = Math.min(2, +(this.zoom + 0.15).toFixed(2));
          else if (dir === "out")
            this.zoom = Math.max(0.5, +(this.zoom - 0.15).toFixed(2));
          else this.zoom = 1;
          applyDiagramZoom(
            this.querySelector("[data-job-zoom-frame]"),
            this.zoom,
            this.querySelector("[data-job-zoom-label]"),
          );
          return;
        }
        const toggle = event.target.closest("[data-job-sim-toggle]");
        if (toggle && this.contains(toggle)) {
          this.active = !this.active;
          toggle.setAttribute("aria-pressed", String(this.active));
          const pills = this.querySelector("[data-job-sim-pills]");
          if (pills) pills.hidden = !this.active;
          if (!this.active) this.clearSim();
          else this.renderSim();
          return;
        }
        const clearChip = event.target.closest("[data-job-sim-clear]");
        if (clearChip && this.contains(clearChip)) {
          const id = clearChip.dataset.jobSimClear;
          if (id) {
            delete this.overrides[id];
            this.renderSim();
          }
          return;
        }
        const jobBtn = event.target.closest("[data-job-exit-btn]");
        if (jobBtn && this.contains(jobBtn)) {
          this.cycleJob(jobBtn.dataset.jobExitBtn);
          return;
        }
        if (event.target.closest("[data-job-sim-cycle-selected]")) {
          const picker = this.querySelector('[data-job-picker="sim"]');
          const val = picker?.dataset.value;
          if (val) this.cycleJob(val);
          return;
        }
        if (event.target.closest("[data-job-sim-reset]")) {
          this.overrides = {};
          this.renderSim();
        }
      };

      clearSim() {
        this.lastJobStates = null;
        for (const el of this.querySelectorAll("[data-job-sim-state]")) {
          el.removeAttribute("data-job-sim-state");
        }
        for (const card of this.querySelectorAll("[data-job-ov-card]")) {
          card.removeAttribute("data-sim-impact");
        }
        for (const badge of this.querySelectorAll("[data-job-ov-sim-badge]")) {
          badge.hidden = true;
          badge.textContent = "";
        }
        const chips = this.querySelector("[data-job-sim-active-chips]");
        if (chips) chips.replaceChildren();
        const status = this.querySelector("[data-job-sim-status]");
        if (status) status.textContent = "";
        if (this.currentView === "focus") this.renderFocus();
      }

      renderSim = () => {
        if (!this.active || !this.data) return;
        const { jobs, triggers } = this.data;
        const targets = new Set(triggers.map((t) => t.target));
        const jobStates = {};
        const gateStates = {};
        for (const j of jobs) {
          jobStates[j.id] = targets.has(j.id)
            ? { status: "skipped" }
            : { status: "ran", exit: this.overrides[j.id] ?? "success" };
        }
        for (let pass = 0; pass <= jobs.length; pass++) {
          let changed = false;
          triggers.forEach((t, idx) => {
            let sat = 0;
            for (const c of t.after) {
              const up = jobStates[c.job];
              if (up?.status === "ran" && up.exit === c.exit) sat++;
            }
            const fired = t.match === "all" ? sat === t.after.length : sat > 0;
            gateStates[`gate_${idx}`] = fired;
            const next = fired
              ? { status: "ran", exit: this.overrides[t.target] ?? "success" }
              : { status: "skipped" };
            const prev = jobStates[t.target];
            if (
              !prev ||
              prev.status !== next.status ||
              prev.exit !== next.exit
            ) {
              jobStates[t.target] = next;
              changed = true;
            }
          });
          if (!changed) break;
        }
        this.lastJobStates = jobStates;

        const labelOf = (code) =>
          code === "success" ? "成功" : code === "failure" ? "失敗" : code;
        for (const btn of this.querySelectorAll("[data-job-exit-btn]")) {
          const id = btn.dataset.jobExitBtn;
          const job = jobs.find((j) => j.id === id);
          const st = jobStates[id];
          const code = this.overrides[id] ?? "success";
          btn.dataset.jobExit = st?.status === "skipped" ? "skipped" : code;
          btn.textContent =
            st?.status === "skipped"
              ? `${job?.label ?? id}: 未実行`
              : `${job?.label ?? id}: ${labelOf(code)}`;
        }

        const chipsBox = this.querySelector("[data-job-sim-active-chips]");
        if (chipsBox) {
          chipsBox.replaceChildren();
          for (const [id, code] of Object.entries(this.overrides)) {
            if (code === "success") continue;
            const job = jobs.find((j) => j.id === id);
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "filter-pill job-sim-chip";
            chip.dataset.jobSimClear = id;
            chip.dataset.jobExit = code;
            chip.title = "クリックで成功に戻す";
            chip.textContent = `${job?.label ?? id}: ${labelOf(code)} ×`;
            chipsBox.append(chip);
          }
        }

        const stateCodeOf = (st) =>
          st.status === "skipped"
            ? "skipped"
            : st.exit === "failure"
              ? "failed"
              : "ran";

        const svg = this.querySelector("svg.diagram-svg");
        if (svg) {
          for (const node of svg.querySelectorAll("[data-diagram-node]")) {
            const id = node.getAttribute("data-diagram-node") ?? "";
            if (id.startsWith("gate_")) {
              node.setAttribute(
                "data-job-sim-state",
                gateStates[id] ? "ran" : "skipped",
              );
            } else if (jobStates[id]) {
              node.setAttribute(
                "data-job-sim-state",
                stateCodeOf(jobStates[id]),
              );
            }
          }
        }

        for (const bar of this.querySelectorAll("[data-job-tl-bar]")) {
          const id = bar.dataset.jobTlBar;
          if (id && jobStates[id]) {
            bar.setAttribute("data-job-sim-state", stateCodeOf(jobStates[id]));
          }
        }

        for (const g of this.data.groups ?? []) {
          let failedInGrp = 0;
          let skippedInGrp = 0;
          for (const jid of g.jobIds ?? []) {
            const st = jobStates[jid];
            if (!st) continue;
            if (st.status === "skipped") skippedInGrp++;
            else if (st.exit === "failure") failedInGrp++;
          }
          const card = this.querySelector(
            `[data-job-ov-card="${CSS.escape(g.id)}"]`,
          );
          const badge = this.querySelector(
            `[data-job-ov-sim-badge="${CSS.escape(g.id)}"]`,
          );
          const impact =
            failedInGrp > 0 ? "failed" : skippedInGrp > 0 ? "skipped" : "ok";
          if (card) card.dataset.simImpact = impact;
          if (badge) {
            if (failedInGrp > 0 || skippedInGrp > 0) {
              const parts = [];
              if (failedInGrp > 0) parts.push(`失敗 ${failedInGrp}`);
              if (skippedInGrp > 0) parts.push(`未実行 ${skippedInGrp}`);
              badge.textContent = parts.join(" / ");
              badge.hidden = false;
            } else {
              badge.hidden = true;
              badge.textContent = "";
            }
          }
        }

        if (this.currentView === "focus") this.renderFocus();

        const ran = Object.values(jobStates).filter(
          (s) => s.status === "ran",
        ).length;
        const skipped = Object.values(jobStates).filter(
          (s) => s.status === "skipped",
        ).length;
        const status = this.querySelector("[data-job-sim-status]");
        if (status) {
          status.textContent = `実行 ${ran} 件 / スキップ ${skipped} 件（ジョブをクリックして終了状態を切替）`;
        }
      };
    },
  );

  defineOnce(
    "jiku-deployment",
    class extends HTMLElement {
      diffs = {};
      selectedEnv = "";
      deliveryFilter = "";
      searchTerm = "";
      zoom = 1;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-deploy-diffs]',
        );
        if (script) {
          try {
            this.diffs = JSON.parse(script.textContent || "");
          } catch {
            this.diffs = {};
          }
        }
        const toolbar = this.querySelector("[data-deploy-toolbar]");
        if (toolbar) toolbar.hidden = false;
        const firstTab = this.querySelector("[data-deploy-tab]");
        if (firstTab) {
          this.selectedEnv = firstTab.dataset.deployTab ?? "";
        }
        this.syncEnv();
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
        this.addEventListener("change", this.syncEnv);
        this.addEventListener("jiku:diagram-rendered", this.syncEnv);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
        this.removeEventListener("change", this.syncEnv);
        this.removeEventListener("jiku:diagram-rendered", this.syncEnv);
      }

      handleInput = (event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        if (!event.target.hasAttribute("data-deploy-search")) return;
        this.searchTerm = event.target.value.trim().toLowerCase();
        this.syncEnv();
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const tab = event.target.closest("[data-deploy-tab]");
        if (tab && this.contains(tab)) {
          this.selectedEnv = tab.dataset.deployTab ?? "";
          for (const t of this.querySelectorAll("[data-deploy-tab]")) {
            t.setAttribute("aria-pressed", String(t === tab));
          }
          this.syncEnv();
          return;
        }
        const delivBtn = event.target.closest("[data-deploy-delivery]");
        if (delivBtn && this.contains(delivBtn)) {
          this.deliveryFilter = delivBtn.dataset.deployDelivery ?? "";
          for (const b of this.querySelectorAll("[data-deploy-delivery]")) {
            b.setAttribute("aria-pressed", String(b === delivBtn));
          }
          this.syncEnv();
          return;
        }
        const zoomBtn = event.target.closest("[data-deploy-zoom]");
        if (zoomBtn && this.contains(zoomBtn)) {
          const dir = zoomBtn.dataset.deployZoom;
          if (dir === "in")
            this.zoom = Math.min(2, +(this.zoom + 0.15).toFixed(2));
          else if (dir === "out")
            this.zoom = Math.max(0.5, +(this.zoom - 0.15).toFixed(2));
          else this.zoom = 1;
          this.syncEnv();
        }
      };

      syncEnv = () => {
        const showDiff = Boolean(
          this.querySelector("[data-deploy-diff-toggle]")?.checked,
        );
        const deliv = this.deliveryFilter;
        const q = this.searchTerm;
        const zoomLabel = this.querySelector("[data-deploy-zoom-label]");
        if (zoomLabel)
          zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;

        for (const panel of this.querySelectorAll("[data-deploy-env]")) {
          const envName = panel.dataset.deployEnv ?? "";
          panel.hidden = Boolean(
            this.selectedEnv && envName !== this.selectedEnv,
          );
          const summary = panel.querySelector("[data-deploy-diff-summary]");
          if (summary) summary.hidden = !showDiff;
          applyDiagramZoom(
            panel.querySelector("[data-deploy-zoom-frame]"),
            this.zoom,
            null,
          );
          const svg = panel.querySelector("svg.diagram-svg");
          const diff = this.diffs?.[envName];
          if (svg) {
            const delivNodes = new Set();
            if (deliv) {
              for (const edge of svg.querySelectorAll("[data-diagram-edge]")) {
                const ed = edge.getAttribute("data-delivery") || "sync";
                if (ed === deliv) {
                  const f = edge.getAttribute("data-from");
                  const t = edge.getAttribute("data-to");
                  if (f) delivNodes.add(f);
                  if (t) delivNodes.add(t);
                }
              }
            }
            for (const node of svg.querySelectorAll("[data-diagram-node]")) {
              const id = node.getAttribute("data-diagram-node") ?? "";
              const kind = showDiff ? diff?.nodeDiffs?.[id]?.kind : undefined;
              if (kind && kind !== "same") {
                node.setAttribute("data-deploy-diff", kind);
              } else {
                node.removeAttribute("data-deploy-diff");
              }
              const label = (
                node.getAttribute("data-diagram-label") ?? id
              ).toLowerCase();
              const service = (
                node.getAttribute("data-service") ?? ""
              ).toLowerCase();
              const zone = (node.getAttribute("data-zone") ?? "").toLowerCase();
              let hit = !deliv || delivNodes.has(id);
              if (hit && q) {
                hit =
                  label.includes(q) ||
                  id.toLowerCase().includes(q) ||
                  service.includes(q) ||
                  zone.includes(q);
              }
              node.classList.toggle("er-node-dimmed", !hit);
              node.classList.toggle("er-node-match", Boolean(q && hit));
            }
            for (const edge of svg.querySelectorAll(
              "[data-diagram-edge], [data-diagram-edge-label]",
            )) {
              const ed = edge.getAttribute("data-delivery") || "sync";
              edge.classList.toggle(
                "er-node-dimmed",
                Boolean(deliv && ed !== deliv),
              );
            }
          }
          for (const row of panel.querySelectorAll("tr[data-delivery]")) {
            const ed = row.getAttribute("data-delivery") || "sync";
            row.hidden = Boolean(deliv && ed !== deliv);
          }
        }
      };
    },
  );

  defineOnce(
    "jiku-record-layout",
    class extends HTMLElement {
      connectedCallback() {
        this.addEventListener("pointerover", this.handleHover);
        this.addEventListener("pointerout", this.handleOut);
      }
      disconnectedCallback() {
        this.removeEventListener("pointerover", this.handleHover);
        this.removeEventListener("pointerout", this.handleOut);
      }
      handleHover = (event) => {
        if (!(event.target instanceof Element)) return;
        const item = event.target.closest("[data-record-field]");
        if (!item || !this.contains(item)) return;
        const name = item.getAttribute("data-record-field");
        if (!name) return;
        for (const el of this.querySelectorAll("[data-record-field]")) {
          el.classList.toggle(
            "is-linked-hover",
            el.getAttribute("data-record-field") === name,
          );
        }
        const meta = item.getAttribute("data-record-meta");
        const readout = this.querySelector("[data-record-readout]");
        if (readout && meta) readout.textContent = meta;
      };
      handleOut = (event) => {
        if (!(event.target instanceof Element)) return;
        const item = event.target.closest("[data-record-field]");
        if (!item || !this.contains(item)) return;
        const next = event.relatedTarget;
        if (next instanceof Element && item.contains(next)) return;
        for (const el of this.querySelectorAll(".is-linked-hover")) {
          el.classList.remove("is-linked-hover");
        }
      };
    },
  );

  defineOnce(
    "jiku-data-mapping",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-mapping-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.applyView(this.dataset.defaultView || "flow");
        this.addEventListener("click", this.handleClick);
        this.addEventListener("pointerover", this.handleHover);
        this.addEventListener("pointerout", this.handleOut);
      }
      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("pointerover", this.handleHover);
        this.removeEventListener("pointerout", this.handleOut);
      }
      applyView(view) {
        for (const btn of this.querySelectorAll("[data-mapping-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.mappingViewBtn === view),
          );
        }
        const flow = this.querySelector('[data-mapping-panel="flow"]');
        const table = this.querySelector('[data-mapping-panel="table"]');
        if (flow) flow.hidden = view !== "flow";
        if (table) table.hidden = view === "flow";
      }
      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-mapping-view-btn]");
        if (btn && this.contains(btn)) {
          this.applyView(btn.dataset.mappingViewBtn || "table");
        }
      };
      handleHover = (event) => {
        if (!(event.target instanceof Element)) return;
        const el = event.target.closest(
          "[data-mapping-row], [data-mapping-rows]",
        );
        if (!el || !this.contains(el)) return;
        const rows = new Set(
          (
            el.getAttribute("data-mapping-row") ??
            el.getAttribute("data-mapping-rows") ??
            ""
          )
            .split(",")
            .filter(Boolean),
        );
        const svg = this.querySelector("svg.mapping-flow-svg");
        if (!svg || rows.size === 0) return;
        svg.classList.add("has-spotlight");
        for (const item of svg.querySelectorAll(
          "[data-mapping-row], [data-mapping-rows]",
        )) {
          const itemRows = (
            item.getAttribute("data-mapping-row") ??
            item.getAttribute("data-mapping-rows") ??
            ""
          )
            .split(",")
            .filter(Boolean);
          const hit = itemRows.some((r) => rows.has(r));
          item.classList.toggle("is-spotlight", hit);
          item.classList.toggle("is-dimmed", !hit);
        }
      };
      handleOut = (event) => {
        if (!(event.target instanceof Element)) return;
        const svg = this.querySelector("svg.mapping-flow-svg");
        if (!svg) return;
        svg.classList.remove("has-spotlight");
        for (const item of svg.querySelectorAll(".is-spotlight, .is-dimmed")) {
          item.classList.remove("is-spotlight", "is-dimmed");
        }
      };
    },
  );

  defineOnce(
    "jiku-requirements",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-req-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.applyView(this.dataset.defaultView || "ribbon");
        this.addEventListener("click", this.handleClick);
        this.addEventListener("change", this.syncFilter);
        this.addEventListener("pointerover", this.handleHover);
        this.addEventListener("pointerout", this.handleOut);
      }
      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("change", this.syncFilter);
        this.removeEventListener("pointerover", this.handleHover);
        this.removeEventListener("pointerout", this.handleOut);
      }
      applyView(view) {
        for (const btn of this.querySelectorAll("[data-req-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.reqViewBtn === view),
          );
        }
        const ribbon = this.querySelector('[data-req-panel="ribbon"]');
        const table = this.querySelector('[data-req-panel="table"]');
        if (ribbon) ribbon.hidden = view !== "ribbon";
        if (table) table.hidden = view === "ribbon";
      }
      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-req-view-btn]");
        if (btn && this.contains(btn)) {
          this.applyView(btn.dataset.reqViewBtn || "table");
        }
      };
      syncFilter = () => {
        const onlyMissing = Boolean(
          this.querySelector("[data-req-unallocated-only]")?.checked,
        );
        for (const row of this.querySelectorAll("tr[data-req-row]")) {
          row.hidden = onlyMissing && row.dataset.unallocated !== "true";
        }
        const svg = this.querySelector("svg.trace-ribbon-svg");
        if (svg) {
          for (const req of svg.querySelectorAll(".trace-req")) {
            req.classList.toggle(
              "is-dimmed",
              onlyMissing && req.getAttribute("data-unallocated") !== "true",
            );
          }
        }
      };
      handleHover = (event) => {
        if (!(event.target instanceof Element)) return;
        const el = event.target.closest("[data-trace-req], [data-trace-reqs]");
        if (!el || !this.contains(el)) return;
        const reqs = new Set(
          (
            el.getAttribute("data-trace-req") ??
            el.getAttribute("data-trace-reqs") ??
            ""
          )
            .split(",")
            .filter(Boolean),
        );
        const svg = this.querySelector("svg.trace-ribbon-svg");
        if (!svg || reqs.size === 0) return;
        svg.classList.add("has-spotlight");
        for (const item of svg.querySelectorAll(
          "[data-trace-req], [data-trace-reqs]",
        )) {
          const itemReqs = (
            item.getAttribute("data-trace-req") ??
            item.getAttribute("data-trace-reqs") ??
            ""
          )
            .split(",")
            .filter(Boolean);
          const hit = itemReqs.some((r) => reqs.has(r));
          item.classList.toggle("is-spotlight", hit);
          item.classList.toggle("is-dimmed", !hit);
        }
      };
      handleOut = () => {
        const svg = this.querySelector("svg.trace-ribbon-svg");
        if (!svg) return;
        svg.classList.remove("has-spotlight");
        for (const item of svg.querySelectorAll(".is-spotlight, .is-dimmed")) {
          item.classList.remove("is-spotlight", "is-dimmed");
        }
        this.syncFilter();
      };
    },
  );

  defineOnce(
    "jiku-state-simulator",
    class extends HTMLElement {
      model = null;
      currentView = "diagram";
      currentByAxis = {};
      flags = {};
      history = [];
      activeReplay = null;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-state-sim-model]',
        );
        if (script) {
          try {
            this.model = JSON.parse(script.textContent || "");
          } catch {
            this.model = null;
          }
        }
        const toolbar = this.querySelector("[data-state-toolbar]");
        if (toolbar) toolbar.hidden = false;
        for (const btn of this.querySelectorAll("[data-state-replay-idx]")) {
          btn.hidden = false;
        }
        this.resetState();
        this.applyView(this.dataset.defaultView || "diagram");
        this.addEventListener("click", this.handleClick);
        this.addEventListener("jiku:diagram-rendered", this.syncSvgHighlight);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener(
          "jiku:diagram-rendered",
          this.syncSvgHighlight,
        );
      }

      resetState() {
        this.currentByAxis = {};
        this.flags = {};
        this.history = [];
        this.activeReplay = null;
        if (!this.model) return;
        for (const axis of this.model.axes ?? []) {
          this.currentByAxis[axis.id] = axis.initial ?? null;
        }
        for (const flag of this.model.flags ?? []) {
          this.flags[flag.id] = Boolean(flag.defaultValue);
        }
        this.renderSim();
      }

      applyReplayStep(index, stepIndex) {
        const item = this.model?.verification?.counterexamples?.[index];
        if (!item || !this.model) return;
        const trace = Array.isArray(item.trace) ? item.trace : [];
        const clamped = Math.max(0, Math.min(trace.length, stepIndex));
        const axisMap = new Map(
          (this.model.axes ?? []).map((a) => [a.id, a]),
        );
        this.currentByAxis = {};
        this.flags = {};
        this.history = [];
        for (const axis of this.model.axes ?? []) {
          this.currentByAxis[axis.id] =
            (axis.creations?.length ?? 0) > 0 ? null : (axis.initial ?? null);
        }
        for (const flag of this.model.flags ?? []) {
          this.flags[flag.id] = Boolean(flag.defaultValue);
        }
        for (let i = 0; i < clamped; i++) {
          const step = trace[i];
          if (!step) continue;
          const axis = axisMap.get(step.axisId);
          const prev = this.currentByAxis[step.axisId] ?? null;
          this.currentByAxis[step.axisId] = step.to;
          this.history.push({
            axisTitle: axis?.title ?? step.axisId,
            from: prev,
            event: step.event,
            to: step.to,
          });
        }
        this.activeReplay = { index, item, step: clamped };
        if (this.currentView !== "simulator") {
          this.applyView("simulator");
        }
        this.renderSim();
      }

      applyView(view) {
        this.currentView = view;
        for (const btn of this.querySelectorAll("[data-state-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.stateViewBtn === view),
          );
        }
        const simPanel = this.querySelector("[data-state-sim-panel]");
        const resetBtn = this.querySelector("[data-state-reset]");
        if (simPanel) simPanel.hidden = view !== "simulator";
        if (resetBtn) resetBtn.hidden = view !== "simulator";
        for (const part of this.querySelectorAll("[data-state-diagram-part]")) {
          part.hidden = view === "table";
        }
        for (const part of this.querySelectorAll("[data-state-table-part]")) {
          part.hidden = view !== "table";
        }
        this.syncSvgHighlight();
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const replayTrigger = event.target.closest("[data-state-replay-idx]");
        if (replayTrigger && this.contains(replayTrigger)) {
          const idx = Number(replayTrigger.dataset.stateReplayIdx);
          const item = this.model?.verification?.counterexamples?.[idx];
          if (item) {
            const total = Array.isArray(item.trace) ? item.trace.length : 0;
            this.applyReplayStep(idx, total);
          }
          return;
        }
        const replayStepBtn = event.target.closest("[data-state-replay-step]");
        if (replayStepBtn && this.contains(replayStepBtn) && this.activeReplay) {
          this.applyReplayStep(
            this.activeReplay.index,
            Number(replayStepBtn.dataset.stateReplayStep),
          );
          return;
        }
        const replayPrev = event.target.closest("[data-state-replay-prev]");
        if (replayPrev && this.contains(replayPrev) && this.activeReplay) {
          this.applyReplayStep(
            this.activeReplay.index,
            this.activeReplay.step - 1,
          );
          return;
        }
        const replayNext = event.target.closest("[data-state-replay-next]");
        if (replayNext && this.contains(replayNext) && this.activeReplay) {
          this.applyReplayStep(
            this.activeReplay.index,
            this.activeReplay.step + 1,
          );
          return;
        }
        const replayExit = event.target.closest("[data-state-replay-exit]");
        if (replayExit && this.contains(replayExit)) {
          this.activeReplay = null;
          this.renderSim();
          return;
        }
        const viewBtn = event.target.closest("[data-state-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          this.applyView(viewBtn.dataset.stateViewBtn || "diagram");
          return;
        }
        const resetBtn = event.target.closest("[data-state-reset]");
        if (resetBtn && this.contains(resetBtn)) {
          this.resetState();
          return;
        }
        const flagBtn = event.target.closest("[data-state-flag-toggle]");
        if (flagBtn && this.contains(flagBtn)) {
          const id = flagBtn.dataset.stateFlagToggle;
          if (id) {
            this.activeReplay = null;
            this.flags[id] = !this.flags[id];
            this.renderSim();
          }
          return;
        }
        const actBtn = event.target.closest("[data-state-fire]");
        if (actBtn && this.contains(actBtn)) {
          const axisId = actBtn.dataset.axisId ?? "";
          const to = actBtn.dataset.to ?? "";
          const evName = actBtn.dataset.event ?? "";
          const axis = (this.model?.axes ?? []).find((a) => a.id === axisId);
          if (!axis || !to) return;
          this.activeReplay = null;
          const prev = this.currentByAxis[axisId] ?? null;
          this.currentByAxis[axisId] = to;
          this.history.push({
            axisTitle: axis.title,
            from: prev,
            event: evName,
            to,
          });
          this.renderSim();
        }
      };

      checkRequires(requires) {
        if (!requires || !this.model) return [];
        const reasons = [];
        const axisMap = new Map(
          (this.model.axes ?? []).map((a) => [a.id, a.title]),
        );
        const flagMap = new Map(
          (this.model.flags ?? []).map((f) => [f.id, f.label]),
        );
        for (const [axisId, expected] of Object.entries(requires.axes ?? {})) {
          const actual = this.currentByAxis[axisId] ?? null;
          if (!actual || !expected.includes(actual)) {
            reasons.push(
              `軸「${axisMap.get(axisId) ?? axisId}」が「${expected.join(" / ")}」である必要があります（現在: ${actual ?? "未作成"}）`,
            );
          }
        }
        for (const [flagId, expected] of Object.entries(requires.flags ?? {})) {
          const actual = Boolean(this.flags[flagId]);
          if (actual !== expected) {
            reasons.push(
              `フラグ「${flagMap.get(flagId) ?? flagId}」が ${expected ? "ON" : "OFF"} である必要があります（現在: ${actual ? "ON" : "OFF"}）`,
            );
          }
        }
        return reasons;
      }

      renderSim() {
        if (!this.model) return;
        const replayBar = this.querySelector("[data-state-replay-bar]");
        const axesBar = this.querySelector("[data-state-axes-bar]");
        const flagsBar = this.querySelector("[data-state-flags-bar]");
        const actionsBox = this.querySelector("[data-state-actions]");
        const historyBox = this.querySelector("[data-state-history]");

        if (replayBar) {
          replayBar.textContent = "";
          if (!this.activeReplay) {
            replayBar.hidden = true;
          } else {
            replayBar.hidden = false;
            const { item, step } = this.activeReplay;
            const trace = Array.isArray(item.trace) ? item.trace : [];
            const atEnd = step >= trace.length;
            replayBar.dataset.replayKind = item.kind;
            replayBar.dataset.replayFault = atEnd ? "true" : "false";

            const head = document.createElement("div");
            head.className = "state-sim-replay-head";
            const title = document.createElement("strong");
            title.textContent = `反例ステップ再生（${step} / ${trace.length}）: ${item.label}`;
            const controls = document.createElement("div");
            controls.className = "state-sim-replay-controls";

            const prevBtn = document.createElement("button");
            prevBtn.type = "button";
            prevBtn.className = "toolbar-button";
            prevBtn.dataset.stateReplayPrev = "";
            prevBtn.disabled = step <= 0;
            prevBtn.textContent = "← 前へ";

            const nextBtn = document.createElement("button");
            nextBtn.type = "button";
            nextBtn.className = "toolbar-button";
            nextBtn.dataset.stateReplayNext = "";
            nextBtn.disabled = step >= trace.length;
            nextBtn.textContent = "次へ →";

            const exitBtn = document.createElement("button");
            exitBtn.type = "button";
            exitBtn.className = "toolbar-button";
            exitBtn.dataset.stateReplayExit = "";
            exitBtn.textContent = "再生を終了";

            controls.append(prevBtn, nextBtn, exitBtn);
            head.append(title, controls);

            const stepsRow = document.createElement("div");
            stepsRow.className = "state-sim-replay-steps";
            const initPill = document.createElement("button");
            initPill.type = "button";
            initPill.className = "filter-pill";
            initPill.dataset.stateReplayStep = "0";
            initPill.setAttribute("aria-pressed", String(step === 0));
            initPill.textContent = "0. 初期状態";
            stepsRow.append(initPill);

            trace.forEach((tr, idx) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "filter-pill";
              btn.dataset.stateReplayStep = String(idx + 1);
              btn.setAttribute("aria-pressed", String(step === idx + 1));
              const endMark =
                idx + 1 === trace.length
                  ? item.kind === "invariant"
                    ? " [違反]"
                    : " [停止]"
                  : "";
              btn.textContent = `${idx + 1}. ${tr.event} → ${tr.to}${endMark}`;
              stepsRow.append(btn);
            });

            replayBar.append(head, stepsRow);
          }
        }

        if (axesBar) {
          axesBar.textContent = "";
          for (const axis of this.model.axes ?? []) {
            const current = this.currentByAxis[axis.id] ?? null;
            const isTerm =
              current !== null && (axis.terminal ?? []).includes(current);
            const card = document.createElement("div");
            card.className = "state-sim-axis-card";
            const label = document.createElement("span");
            label.className = "state-sim-axis-label";
            label.textContent = this.model.multiAxis ? axis.title : "現在状態";
            const val = document.createElement("strong");
            val.className = "state-sim-axis-value";
            val.textContent = current ?? "未作成";
            card.append(label, val);
            if (isTerm) {
              const badge = document.createElement("span");
              badge.className = "spec-badge subtle";
              badge.textContent = "終端";
              card.append(badge);
            }
            axesBar.append(card);
          }
        }

        if (flagsBar && (this.model.flags ?? []).length > 0) {
          flagsBar.textContent = "";
          const heading = document.createElement("span");
          heading.className = "state-sim-section-label";
          heading.textContent = "フラグ切替";
          flagsBar.append(heading);
          const wrap = document.createElement("div");
          wrap.className = "filter-pills";
          for (const flag of this.model.flags) {
            const active = Boolean(this.flags[flag.id]);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "filter-pill";
            btn.dataset.stateFlagToggle = flag.id;
            btn.setAttribute("aria-pressed", String(active));
            btn.textContent = `${flag.label}: ${active ? "ON" : "OFF"}`;
            wrap.append(btn);
          }
          flagsBar.append(wrap);
        }

        if (actionsBox) {
          actionsBox.textContent = "";
          const allowed = [];
          const blocked = [];
          for (const axis of this.model.axes ?? []) {
            const current = this.currentByAxis[axis.id] ?? null;
            const edges =
              current === null
                ? (axis.creations ?? [])
                : (axis.transitions ?? []).filter((t) => t.from === current);
            for (const edge of edges) {
              const reasons = this.checkRequires(edge.requires);
              const item = { axis, edge, reasons };
              if (reasons.length === 0) allowed.push(item);
              else blocked.push(item);
            }
          }

          const allowedTitle = document.createElement("div");
          allowedTitle.className = "state-sim-section-label";
          allowedTitle.textContent =
            allowed.length > 0
              ? `実行できる遷移（${allowed.length} 件）— クリックして進める`
              : "実行できる遷移はありません（終端状態、または前提条件待ち）";
          actionsBox.append(allowedTitle);

          if (allowed.length > 0) {
            const list = document.createElement("div");
            list.className = "state-sim-btn-row";
            for (const { axis, edge } of allowed) {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "state-sim-action-btn";
              btn.dataset.stateFire = "true";
              btn.dataset.axisId = axis.id;
              btn.dataset.event = edge.event;
              btn.dataset.to = edge.to;
              const prefix = this.model.multiAxis ? `[${axis.title}] ` : "";
              const guardText = edge.guard ? `（条件: ${edge.guard}）` : "";
              btn.textContent = `${prefix}${edge.event} → ${edge.to}${guardText}`;
              list.append(btn);
            }
            actionsBox.append(list);
          }

          if (blocked.length > 0) {
            const blockedTitle = document.createElement("div");
            blockedTitle.className =
              "state-sim-section-label state-sim-blocked-label";
            blockedTitle.textContent = `前提条件を満たしていない遷移（${blocked.length} 件）`;
            actionsBox.append(blockedTitle);
            const ul = document.createElement("ul");
            ul.className = "state-sim-blocked-list";
            for (const { axis, edge, reasons } of blocked) {
              const li = document.createElement("li");
              const head = document.createElement("strong");
              const prefix = this.model.multiAxis ? `[${axis.title}] ` : "";
              head.textContent = `${prefix}${edge.event} → ${edge.to}`;
              const detail = document.createElement("span");
              detail.textContent = reasons.join(" / ");
              li.append(head, detail);
              ul.append(li);
            }
            actionsBox.append(ul);
          }
        }

        if (historyBox) {
          historyBox.textContent = "";
          historyBox.hidden = this.history.length === 0;
          if (this.history.length > 0) {
            const label = document.createElement("span");
            label.className = "state-sim-section-label";
            label.textContent = `遷移履歴（${this.history.length} ステップ）`;
            const ol = document.createElement("ol");
            ol.className = "state-sim-history-list";
            for (const step of this.history) {
              const li = document.createElement("li");
              const prefix = this.model.multiAxis ? `[${step.axisTitle}] ` : "";
              li.textContent = `${prefix}${step.from ?? "未作成"} —(${step.event})→ ${step.to}`;
              ol.append(li);
            }
            historyBox.append(label, ol);
          }
        }

        this.syncSvgHighlight();
      }

      syncSvgHighlight = () => {
        const isSim = this.currentView === "simulator";
        const isFaultEnd = Boolean(
          isSim &&
            this.activeReplay &&
            this.activeReplay.step >= (this.activeReplay.item.trace?.length ?? 0),
        );
        for (const wrap of this.querySelectorAll("[data-state-axis-id]")) {
          const axisId = wrap.dataset.stateAxisId ?? "";
          const activeState = isSim
            ? (this.currentByAxis[axisId] ?? null)
            : null;
          for (const node of wrap.querySelectorAll(
            "svg.diagram-svg [data-state-name]",
          )) {
            const name = node.getAttribute("data-state-name");
            if (activeState && name === activeState) {
              node.setAttribute("data-sim-current", "true");
              if (isFaultEnd) node.setAttribute("data-sim-fault", "true");
              else node.removeAttribute("data-sim-fault");
            } else {
              node.removeAttribute("data-sim-current");
              node.removeAttribute("data-sim-fault");
            }
          }
        }
      };
    },
  );

  defineOnce(
    "jiku-decision-table",
    class extends HTMLElement {
      model = null;
      selected = [];
      conflictCursor = 0;
      gapCursor = 0;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-decision-model]',
        );
        if (script) {
          try {
            this.model = JSON.parse(script.textContent || "");
          } catch {
            this.model = null;
          }
        }
        this.selected = new Array(this.model?.conditions?.length ?? 0).fill("");
        const toolbar = this.querySelector("[data-dt-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      syncPills() {
        for (const btn of this.querySelectorAll("button[data-dt-cond]")) {
          const idx = Number(btn.dataset.dtCond);
          const val = btn.dataset.dtVal ?? "";
          btn.setAttribute(
            "aria-pressed",
            String((this.selected[idx] ?? "") === val),
          );
        }
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const condBtn = event.target.closest("button[data-dt-cond]");
        if (condBtn && this.contains(condBtn)) {
          const idx = Number(condBtn.dataset.dtCond);
          const val = condBtn.dataset.dtVal ?? "";
          this.selected[idx] = this.selected[idx] === val ? "" : val;
          this.syncPills();
          this.evaluate();
          return;
        }
        const reset = event.target.closest("[data-dt-reset]");
        if (reset && this.contains(reset)) {
          this.selected = this.selected.map(() => "");
          this.syncPills();
          this.evaluate();
          return;
        }
        const loadConflict = event.target.closest("[data-dt-load-conflict]");
        if (loadConflict && this.contains(loadConflict)) {
          const conflicts = this.model?.conflicts;
          if (!Array.isArray(conflicts) || conflicts.length === 0) return;
          const item = conflicts[this.conflictCursor % conflicts.length];
          this.conflictCursor = (this.conflictCursor + 1) % conflicts.length;
          if (!Array.isArray(item?.witness)) return;
          this.selected = item.witness.map((v, idx) => {
            const raw = String(v ?? "").trim();
            if (raw && raw !== "*") return raw;
            const firstBtn = this.querySelector(
              `button[data-dt-cond="${idx}"][data-dt-val]:not([data-dt-val=""])`,
            );
            return firstBtn?.dataset.dtVal ?? "";
          });
          this.syncPills();
          this.evaluate();
          return;
        }
        const loadGap = event.target.closest("[data-dt-load-gap]");
        if (loadGap && this.contains(loadGap)) {
          const samples = this.model?.gaps?.sampleUncovered;
          if (!Array.isArray(samples) || samples.length === 0) return;
          const sample = samples[this.gapCursor % samples.length];
          this.gapCursor = (this.gapCursor + 1) % samples.length;
          if (!Array.isArray(sample)) return;
          this.selected = sample.map((v) => String(v ?? ""));
          this.syncPills();
          this.evaluate();
        }
      };

      evaluate = () => {
        if (!this.model) return;
        const selected = this.selected.map((s) => s.trim());
        const hasAny = selected.some(Boolean);
        const verdict = this.querySelector("[data-dt-verdict]");
        const rows = [...this.querySelectorAll("tbody tr")];

        if (!hasAny) {
          if (verdict) verdict.hidden = true;
          for (const row of rows) row.removeAttribute("data-dt-match");
          return;
        }

        const matched = [];
        (this.model.rules ?? []).forEach((rule, idx) => {
          const ok = (rule.values ?? []).every((cell, i) => {
            const want = selected[i];
            if (!want || cell === null) return true;
            return Array.isArray(cell) ? cell.includes(want) : cell === want;
          });
          if (ok) matched.push(idx);
        });

        const policy = this.model.hitPolicy || "first";
        let active = matched;
        const warnings = [];
        const fmtNums = (arr) => arr.map((i) => `#${i + 1}`).join("・");

        if (matched.length === 0) {
          warnings.push(
            "一致するルールがありません（条件の網羅漏れ、または未定義の組合せです）。",
          );
        } else if (policy === "first" && matched.length > 1) {
          active = [matched[0]];
          warnings.push(
            `複数ルール（${fmtNums(matched)}）が一致したため、先頭のルール #${matched[0] + 1} を採用しています。`,
          );
        } else if (policy === "unique" && matched.length > 1) {
          warnings.push(
            `重複ルールを検出（unique 違反）: ルール ${fmtNums(matched)} が同時に一致しています。`,
          );
        } else if (policy === "any" && matched.length > 1) {
          const distinct = new Set(
            matched.map((i) => JSON.stringify(this.model.rules[i].outcomes)),
          );
          if (distinct.size > 1) {
            warnings.push(
              `競合ルールを検出（any 違反）: ルール ${fmtNums(matched)} の結果が食い違っています。`,
            );
          }
        }

        const activeSet = new Set(active);
        const matchedSet = new Set(matched);
        rows.forEach((row, idx) => {
          if (activeSet.has(idx)) row.dataset.dtMatch = "active";
          else if (matchedSet.has(idx)) row.dataset.dtMatch = "matched";
          else row.dataset.dtMatch = "dim";
        });

        if (verdict) {
          verdict.textContent = "";
          verdict.hidden = false;
          verdict.dataset.dtState =
            matched.length === 0
              ? "uncovered"
              : warnings.length > 0 && policy !== "first"
                ? "warn"
                : "matched";

          const head = document.createElement("div");
          head.className = "dt-verdict-head";
          if (active.length > 0) {
            const cols = this.model.outcomeColumns ?? ["結果"];
            const text = active
              .map((idx) => {
                const rule = this.model.rules[idx];
                const pairs = (rule.outcomes ?? []).map((o, j) =>
                  cols.length > 1 ? `${cols[j]}: ${o}` : o,
                );
                return `ルール #${idx + 1} → ${pairs.join(" / ")}${rule.reason ? `（${rule.reason}）` : ""}`;
              })
              .join("　|　");
            head.textContent = `判定結果: ${text}`;
          } else {
            head.textContent = "判定結果: 該当ルールなし";
          }
          verdict.append(head);

          for (const w of warnings) {
            const p = document.createElement("p");
            p.className = "dt-verdict-warn";
            p.textContent = w;
            verdict.append(p);
          }
        }
      };
    },
  );

  defineOnce(
    "jiku-acceptance-cases",
    class extends HTMLElement {
      cases = [];
      selectedId = "";

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-ac-cases]',
        );
        if (script) {
          try {
            this.cases = JSON.parse(script.textContent || "");
          } catch {
            this.cases = [];
          }
        }
        const toolbar = this.querySelector("[data-ac-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-ac-case-btn]");
        if (btn && this.contains(btn)) {
          this.selectCase(btn.dataset.acCaseBtn || "");
          return;
        }
        const row = event.target.closest("tr[data-ac-case-row]");
        if (row && this.contains(row) && !event.target.closest("a")) {
          const id = row.dataset.acCaseRow || "";
          this.selectCase(this.selectedId === id ? "" : id);
        }
      };

      selectCase(id) {
        this.selectedId = id;
        for (const btn of this.querySelectorAll("[data-ac-case-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String((btn.dataset.acCaseBtn || "") === id),
          );
        }
        for (const row of this.querySelectorAll("tr[data-ac-case-row]")) {
          row.classList.toggle(
            "is-linked-hover",
            Boolean(id && row.dataset.acCaseRow === id),
          );
        }
        const preview = this.querySelector("[data-ac-preview]");
        if (!preview) return;
        const item = this.cases.find((c) => c.id === id);
        if (!item) {
          preview.hidden = true;
          preview.textContent = "";
          return;
        }
        preview.textContent = "";
        preview.hidden = false;
        const title = document.createElement("div");
        title.className = "ac-case-preview-head";
        const badge = document.createElement("span");
        badge.className = "spec-badge";
        badge.textContent = `ケース ${item.id}`;
        const expected = document.createElement("strong");
        expected.textContent = `期待結果: ${item.expected}`;
        title.append(badge, expected);

        const chips = document.createElement("div");
        chips.className = "ac-case-chips";
        for (const inp of item.inputs ?? []) {
          const chip = document.createElement("span");
          chip.className = "ac-case-chip";
          chip.textContent = `${inp.name} = ${JSON.stringify(inp.value)}`;
          chips.append(chip);
        }
        preview.append(title, chips);
      }
    },
  );

  defineOnce(
    "jiku-api-operation",
    class extends HTMLElement {
      connectedCallback() {
        for (const el of this.querySelectorAll(
          "[data-copy-code], [data-api-resp-toolbar]",
        )) {
          el.hidden = false;
        }
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        if (handleCopyClick(this, event.target, ".code-box", "code")) return;
        const btn = event.target.closest("[data-api-status-btn]");
        if (!btn || !this.contains(btn)) return;
        const selected = btn.dataset.apiStatusBtn || "";
        for (const b of this.querySelectorAll("[data-api-status-btn]")) {
          b.setAttribute("aria-pressed", String(b === btn));
        }
        for (const resp of this.querySelectorAll("[data-api-status]")) {
          resp.hidden = Boolean(
            selected && resp.dataset.apiStatus !== selected,
          );
        }
      };
    },
  );

  defineOnce(
    "jiku-use-case",
    class extends HTMLElement {
      activeStep = -1;

      connectedCallback() {
        const toolbar = this.querySelector("[data-uc-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.applyView(this.dataset.defaultView || "timeline");
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      applyView(view) {
        for (const btn of this.querySelectorAll("[data-uc-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.dataset.ucViewBtn === view),
          );
        }
        const table = this.querySelector('[data-uc-panel="table"]');
        const timeline = this.querySelector('[data-uc-panel="timeline"]');
        const stepControls = this.querySelector("[data-uc-step-controls]");
        if (table) table.hidden = view === "timeline";
        if (timeline) timeline.hidden = view !== "timeline";
        if (stepControls) stepControls.hidden = view !== "timeline";
      }

      setActiveStep(idx) {
        const steps = [...this.querySelectorAll("[data-uc-step-idx]")];
        if (idx < 0 || idx >= steps.length) {
          this.activeStep = -1;
        } else {
          this.activeStep = idx;
        }
        const clearBtn = this.querySelector("[data-uc-clear]");
        const status = this.querySelector("[data-uc-step-status]");
        if (clearBtn) clearBtn.hidden = this.activeStep < 0;
        if (status) {
          status.textContent =
            this.activeStep >= 0
              ? `手順 ${this.activeStep + 1} / ${steps.length}`
              : "";
        }
        for (const [i, step] of steps.entries()) {
          step.classList.toggle("is-story-active", this.activeStep === i);
          step.classList.toggle(
            "is-story-dim",
            this.activeStep >= 0 && this.activeStep !== i,
          );
        }
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-uc-view-btn]");
        if (btn && this.contains(btn)) {
          this.applyView(btn.dataset.ucViewBtn || "timeline");
          return;
        }
        const prev = event.target.closest("[data-uc-prev]");
        if (prev && this.contains(prev)) {
          const steps = this.querySelectorAll("[data-uc-step-idx]");
          if (!steps.length) return;
          const next =
            this.activeStep <= 0 ? steps.length - 1 : this.activeStep - 1;
          this.setActiveStep(next);
          return;
        }
        const nextBtn = event.target.closest("[data-uc-next]");
        if (nextBtn && this.contains(nextBtn)) {
          const steps = this.querySelectorAll("[data-uc-step-idx]");
          if (!steps.length) return;
          const next =
            this.activeStep < 0 || this.activeStep >= steps.length - 1
              ? 0
              : this.activeStep + 1;
          this.setActiveStep(next);
          return;
        }
        const clear = event.target.closest("[data-uc-clear]");
        if (clear && this.contains(clear)) {
          this.setActiveStep(-1);
          return;
        }
        if (event.target.closest("a, button, summary")) return;
        const stepEl = event.target.closest("[data-uc-step-idx]");
        if (stepEl && this.contains(stepEl)) {
          const idx = Number(stepEl.getAttribute("data-uc-step-idx"));
          this.setActiveStep(this.activeStep === idx ? -1 : idx);
        }
      };
    },
  );

  let fieldPgInstanceSeq = 0;

  function isSafeRegexClient(pattern) {
    if (typeof pattern !== "string" || !pattern || pattern.length > 120) {
      return false;
    }
    const stack = [];
    let inCharClass = false;
    let unboundedQuantifiers = 0;
    let consecutiveUnbounded = 0;
    const readQuantifier = (start) => {
      const ch = pattern[start];
      if (ch === "*" || ch === "+") {
        return {
          end: pattern[start + 1] === "?" ? start + 2 : start + 1,
          repeating: true,
          variable: true,
          unbounded: true,
          invalid: false,
        };
      }
      if (ch === "?") {
        return {
          end: pattern[start + 1] === "?" ? start + 2 : start + 1,
          repeating: false,
          variable: true,
          unbounded: false,
          invalid: false,
        };
      }
      if (ch === "{") {
        const match = /^\{(\d+)(?:,(\d*))?\}\??/.exec(pattern.slice(start));
        if (!match) return null;
        const min = Number(match[1]);
        const hasComma = match[2] !== undefined;
        const max =
          match[2] === undefined
            ? min
            : match[2] === ""
              ? Number.POSITIVE_INFINITY
              : Number(match[2]);
        if (min > 100 || (Number.isFinite(max) && max > 100) || max < min) {
          return {
            end: start + match[0].length,
            repeating: true,
            variable: true,
            unbounded: true,
            invalid: true,
          };
        }
        return {
          end: start + match[0].length,
          repeating: hasComma ? max > 1 : min > 1,
          variable: min !== max,
          unbounded: !Number.isFinite(max),
          invalid: false,
        };
      }
      return null;
    };
    const applyAtomQuantifier = (q) => {
      if (!q) {
        consecutiveUnbounded = 0;
        if (stack.length > 0) {
          stack[stack.length - 1].endedWithUnbounded = false;
        }
        return true;
      }
      if (q.invalid) return false;
      if (q.variable && stack.length > 0) {
        stack[stack.length - 1].hasVariableQuantifier = true;
      }
      if (q.unbounded) {
        unboundedQuantifiers += 1;
        consecutiveUnbounded += 1;
        if (unboundedQuantifiers > 3 || consecutiveUnbounded >= 2) {
          return false;
        }
        if (stack.length > 0) {
          stack[stack.length - 1].endedWithUnbounded = true;
        }
      } else {
        consecutiveUnbounded = 0;
        if (stack.length > 0) {
          stack[stack.length - 1].endedWithUnbounded = false;
        }
      }
      return true;
    };
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === "\\") {
        const next = pattern[i + 1];
        if (!next) return false;
        if (!inCharClass && ((next >= "1" && next <= "9") || next === "k")) {
          return false;
        }
        i += 1;
        if (!inCharClass) {
          const q = readQuantifier(i + 1);
          if (!applyAtomQuantifier(q)) return false;
          if (q) i = q.end - 1;
        }
        continue;
      }
      if (inCharClass) {
        if (ch === "]") {
          inCharClass = false;
          const q = readQuantifier(i + 1);
          if (!applyAtomQuantifier(q)) return false;
          if (q) i = q.end - 1;
        }
        continue;
      }
      if (ch === "[") {
        inCharClass = true;
        continue;
      }
      if (ch === "(") {
        if (pattern[i + 1] === "?") {
          const marker = pattern[i + 2];
          if (marker === "=" || marker === "!") return false;
          if (marker === "<") {
            const next = pattern[i + 3];
            if (next === "=" || next === "!") return false;
            const closeIdx = pattern.indexOf(">", i + 3);
            if (closeIdx < 0) return false;
            i = closeIdx;
          } else if (marker === ":") {
            i += 2;
          } else {
            return false;
          }
        }
        if (stack.length >= 4) return false;
        stack.push({
          hasVariableQuantifier: false,
          hasAlternation: false,
          endedWithUnbounded: false,
        });
        continue;
      }
      if (ch === "|") {
        if (stack.length > 0) {
          const frame = stack[stack.length - 1];
          frame.hasAlternation = true;
          frame.endedWithUnbounded = false;
        }
        consecutiveUnbounded = 0;
        continue;
      }
      if (ch === ")") {
        const frame = stack.pop();
        if (!frame) return false;
        const q = readQuantifier(i + 1);
        if (q) {
          if (q.invalid) return false;
          if (
            q.repeating &&
            (frame.hasVariableQuantifier || frame.hasAlternation)
          ) {
            return false;
          }
          if (q.unbounded) {
            unboundedQuantifiers += 1;
            consecutiveUnbounded += 1;
            if (unboundedQuantifiers > 3 || consecutiveUnbounded >= 2) {
              return false;
            }
          } else {
            consecutiveUnbounded = 0;
          }
          if (stack.length > 0) {
            const parent = stack[stack.length - 1];
            if (frame.hasVariableQuantifier || q.variable) {
              parent.hasVariableQuantifier = true;
            }
            if (frame.hasAlternation) {
              parent.hasAlternation = true;
            }
            parent.endedWithUnbounded = q.unbounded;
          }
          i = q.end - 1;
        } else {
          if (stack.length > 0) {
            const parent = stack[stack.length - 1];
            if (frame.hasVariableQuantifier) {
              parent.hasVariableQuantifier = true;
            }
            if (frame.hasAlternation) {
              parent.hasAlternation = true;
            }
            parent.endedWithUnbounded = frame.endedWithUnbounded;
          }
          if (!frame.endedWithUnbounded) {
            consecutiveUnbounded = 0;
          }
        }
        continue;
      }
      if (ch === "^" || ch === "$") {
        continue;
      }
      const q = readQuantifier(i + 1);
      if (!applyAtomQuantifier(q)) return false;
      if (q) i = q.end - 1;
    }
    if (inCharClass || stack.length > 0) return false;
    try {
      new RegExp(pattern);
      return true;
    } catch {
      return false;
    }
  }

  function evaluateFieldRuleClient(rule, rawValue) {
    const fail = (reason) => ({
      valid: false,
      message: rule.errorMessage ? `${rule.errorMessage}（${reason}）` : reason,
    });
    if (rule.inputKind === "checkbox") {
      return rule.required && !rawValue
        ? fail("必須チェックが未選択です")
        : { valid: true, message: "OK" };
    }
    const val = String(rawValue ?? "").trim();
    if (!val) {
      return rule.required
        ? fail("必須項目が未入力です")
        : { valid: true, message: "任意（未入力可）" };
    }
    if (rule.inputKind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
      return fail("メールアドレス形式ではありません");
    }
    if (rule.inputKind === "url" && !/^https?:\/\/\S+$/i.test(val)) {
      return fail("http:// または https:// の URL を入力してください");
    }
    if (rule.inputKind === "number") {
      const n = Number(val);
      if (!Number.isFinite(n)) return fail("数値で入力してください");
      if (rule.integer && !Number.isInteger(n))
        return fail("整数で入力してください");
      if (rule.min !== undefined && n < rule.min)
        return fail(`${rule.min} 以上で入力してください`);
      if (rule.max !== undefined && n > rule.max)
        return fail(`${rule.max} 以下で入力してください`);
    }
    const len = [...val].length;
    if (rule.minLength !== undefined && len < rule.minLength) {
      return fail(
        `${rule.minLength} 文字以上で入力してください（現在 ${len} 文字）`,
      );
    }
    if (rule.maxLength !== undefined && len > rule.maxLength) {
      return fail(
        `${rule.maxLength} 文字以内で入力してください（現在 ${len} 文字）`,
      );
    }
    if (rule.pattern && isSafeRegexClient(rule.pattern)) {
      if (val.length > 500) {
        return fail("正規表現チェックの上限（500 文字）を超えています");
      }
      try {
        if (!new RegExp(rule.pattern).test(val)) {
          return fail(`形式 ${rule.pattern} に一致しません`);
        }
      } catch {
        // Ignore invalid pattern defensively
      }
    }
    if (rule.options && !rule.options.includes(val)) {
      return fail(`選択肢（${rule.options.join(" / ")}）から選んでください`);
    }
    return { valid: true, message: "OK（制約を満たしています）" };
  }

  defineOnce(
    "jiku-field-playground",
    class extends HTMLElement {
      rules = [];
      built = false;
      uid = 0;

      connectedCallback() {
        if (!this.uid) this.uid = ++fieldPgInstanceSeq;
        const script = this.querySelector(
          'script[type="application/json"][data-field-rules]',
        );
        if (script) {
          try {
            this.rules = JSON.parse(script.textContent || "[]");
          } catch {
            this.rules = [];
          }
        }
        const toolbar = this.querySelector("[data-field-pg-toolbar]");
        if (toolbar && this.rules.length > 0) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("keydown", this.handleKeydown);
        this.addEventListener("input", this.evaluateAll);
        this.addEventListener("change", this.evaluateAll);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("keydown", this.handleKeydown);
        this.removeEventListener("input", this.evaluateAll);
        this.removeEventListener("change", this.evaluateAll);
      }

      syncOptionButtons(index, value) {
        const group = this.querySelector(`[data-pg-options="${index}"]`);
        if (!group) return;
        const normalized = String(value ?? "").trim();
        const buttons = [...group.querySelectorAll("[data-pg-option-value]")];
        const hasMatch = buttons.some(
          (btn) => btn.getAttribute("data-pg-option-value") === normalized,
        );
        for (let i = 0; i < buttons.length; i++) {
          const btn = buttons[i];
          const selected =
            btn.getAttribute("data-pg-option-value") === normalized;
          btn.setAttribute("aria-checked", String(selected));
          btn.classList.toggle("is-selected", selected);
          btn.tabIndex = selected || (!hasMatch && i === 0) ? 0 : -1;
        }
      }

      setOptionValue(index, value) {
        const input = this.querySelector(`[data-pg-input="${index}"]`);
        if (!input) return;
        input.value = value;
        this.syncOptionButtons(index, value);
        this.evaluateAll();
      }

      buildForm() {
        if (this.built) return;
        this.built = true;
        const panel = this.querySelector("[data-field-pg-panel]");
        if (!panel) return;
        const grid = document.createElement("div");
        grid.className = "field-pg-grid";
        for (const rule of this.rules) {
          const card = document.createElement("div");
          card.className = "field-pg-item";
          card.dataset.pgIndex = String(rule.index);
          const controlId = `jiku-field-pg-${this.uid}-${rule.index}`;
          const msgId = `${controlId}-msg`;
          const isOptionGroup =
            rule.inputKind === "select" && Boolean(rule.options?.length);

          const head = document.createElement(isOptionGroup ? "div" : "label");
          head.className = "field-pg-head";
          if (isOptionGroup) {
            head.id = `${controlId}-label`;
          } else {
            head.htmlFor = controlId;
          }
          const title = document.createElement("span");
          title.textContent = `${rule.index + 1}. ${rule.name}${rule.required ? " *" : ""}`;
          const meta = document.createElement("span");
          meta.className = "field-pg-meta";
          meta.textContent = rule.type;
          head.append(title, meta);

          let controlNode;
          if (isOptionGroup) {
            const wrapper = document.createElement("div");
            wrapper.className = "field-pg-options";
            wrapper.setAttribute("role", "radiogroup");
            wrapper.setAttribute("aria-labelledby", head.id);
            wrapper.setAttribute("aria-describedby", msgId);
            if (rule.required) wrapper.setAttribute("aria-required", "true");
            wrapper.dataset.pgOptions = String(rule.index);

            const hidden = document.createElement("input");
            hidden.type = "hidden";
            hidden.dataset.pgInput = String(rule.index);
            wrapper.append(hidden);

            for (let i = 0; i < rule.options.length; i++) {
              const opt = rule.options[i];
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "field-pg-option";
              btn.setAttribute("role", "radio");
              btn.setAttribute("aria-checked", "false");
              btn.tabIndex = i === 0 ? 0 : -1;
              btn.dataset.pgOptionFor = String(rule.index);
              btn.dataset.pgOptionValue = opt;
              btn.textContent = opt;
              wrapper.append(btn);
            }
            controlNode = wrapper;
          } else {
            const input = document.createElement("input");
            input.id = controlId;
            input.setAttribute("aria-describedby", msgId);
            if (rule.required) input.setAttribute("aria-required", "true");
            if (rule.inputKind === "checkbox") {
              input.type = "checkbox";
            } else {
              input.type =
                rule.inputKind === "select" ? "text" : rule.inputKind;
              if (rule.example) input.placeholder = rule.example;
              if (rule.min !== undefined) input.min = String(rule.min);
              if (rule.max !== undefined) input.max = String(rule.max);
            }
            input.dataset.pgInput = String(rule.index);
            controlNode = input;
          }

          const msg = document.createElement("div");
          msg.id = msgId;
          msg.className = "field-pg-msg";
          msg.dataset.pgMsg = String(rule.index);

          card.addEventListener("pointerenter", () => {
            const row = this.querySelector(
              `tr[data-field-idx="${rule.index}"]`,
            );
            row?.classList.add("is-linked-hover");
          });
          card.addEventListener("pointerleave", () => {
            const row = this.querySelector(
              `tr[data-field-idx="${rule.index}"]`,
            );
            row?.classList.remove("is-linked-hover");
          });

          card.append(head, controlNode, msg);
          grid.append(card);
        }
        panel.append(grid);
        this.evaluateAll();
      }

      evaluateAll = () => {
        if (!this.built) return;
        let okCount = 0;
        let errCount = 0;
        for (const rule of this.rules) {
          const input = this.querySelector(`[data-pg-input="${rule.index}"]`);
          const card = this.querySelector(`[data-pg-index="${rule.index}"]`);
          const msgEl = this.querySelector(`[data-pg-msg="${rule.index}"]`);
          if (!input || !card || !msgEl) continue;
          const raw =
            input.type === "checkbox" ? Boolean(input.checked) : input.value;
          const res = evaluateFieldRuleClient(rule, raw);
          card.classList.toggle(
            "is-valid",
            res.valid && String(raw).trim() !== "",
          );
          card.classList.toggle("is-invalid", !res.valid);
          const group = this.querySelector(`[data-pg-options="${rule.index}"]`);
          const ariaTarget = group ?? input;
          ariaTarget.setAttribute("aria-invalid", String(!res.valid));
          msgEl.textContent = res.message;
          if (res.valid) okCount++;
          else errCount++;
        }
        const summary = this.querySelector("[data-field-pg-summary]");
        if (summary) {
          summary.textContent =
            errCount === 0
              ? `全 ${okCount} 項目クリア`
              : `制約違反 ${errCount} 件 / 適合 ${okCount} 件`;
        }
      };

      handleKeydown = (event) => {
        if (!(event.target instanceof Element)) return;
        const optBtn = event.target.closest("[data-pg-option-for]");
        if (!optBtn || !this.contains(optBtn)) return;
        const group = optBtn.closest("[data-pg-options]");
        if (!group) return;
        const buttons = [...group.querySelectorAll("[data-pg-option-value]")];
        const current = buttons.indexOf(optBtn);
        if (current < 0 || buttons.length === 0) return;
        let next = -1;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          next = (current + 1) % buttons.length;
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          next = (current - 1 + buttons.length) % buttons.length;
        } else if (event.key === "Home") {
          next = 0;
        } else if (event.key === "End") {
          next = buttons.length - 1;
        }
        if (next >= 0) {
          event.preventDefault();
          const target = buttons[next];
          const idx = target.getAttribute("data-pg-option-for");
          const val = target.getAttribute("data-pg-option-value") ?? "";
          if (idx !== null) this.setOptionValue(idx, val);
          target.focus();
        }
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const optBtn = event.target.closest("[data-pg-option-for]");
        if (optBtn && this.contains(optBtn)) {
          const idx = optBtn.getAttribute("data-pg-option-for");
          const val = optBtn.getAttribute("data-pg-option-value") ?? "";
          if (idx !== null) {
            const rule = this.rules.find((r) => String(r.index) === idx);
            const input = this.querySelector(`[data-pg-input="${idx}"]`);
            const nextVal =
              input && input.value === val && !rule?.required ? "" : val;
            this.setOptionValue(idx, nextVal);
          }
          return;
        }
        const toggle = event.target.closest("[data-field-pg-toggle]");
        if (toggle && this.contains(toggle)) {
          const panel = this.querySelector("[data-field-pg-panel]");
          const actions = this.querySelector("[data-field-pg-actions]");
          if (!panel) return;
          const opening = panel.hidden;
          if (opening) this.buildForm();
          panel.hidden = !opening;
          if (actions) actions.hidden = !opening;
          toggle.setAttribute("aria-expanded", String(opening));
          toggle.setAttribute("aria-pressed", String(opening));
          return;
        }
        const fillBtn = event.target.closest("[data-field-pg-fill-examples]");
        if (fillBtn && this.contains(fillBtn)) {
          this.buildForm();
          for (const rule of this.rules) {
            const input = this.querySelector(`[data-pg-input="${rule.index}"]`);
            if (!input) continue;
            if (input.type === "checkbox") {
              input.checked = true;
            } else if (rule.inputKind === "select" && rule.options?.length) {
              const trimmedExample = rule.example?.trim();
              input.value =
                trimmedExample && rule.options.includes(trimmedExample)
                  ? trimmedExample
                  : rule.options[0];
              this.syncOptionButtons(rule.index, input.value);
            } else if (rule.example) {
              input.value = rule.example;
            } else if (rule.options?.length) {
              input.value = rule.options[0];
            } else if (rule.inputKind === "email") {
              input.value = "user@example.com";
            } else if (rule.inputKind === "url") {
              input.value = "https://example.com";
            } else if (rule.inputKind === "number") {
              input.value = String(rule.min ?? 1);
            } else if (rule.inputKind === "date") {
              input.value = "2026-04-01";
            } else {
              input.value = "sample";
            }
          }
          this.evaluateAll();
          return;
        }
        const resetBtn = event.target.closest("[data-field-pg-reset]");
        if (resetBtn && this.contains(resetBtn)) {
          for (const rule of this.rules) {
            const input = this.querySelector(`[data-pg-input="${rule.index}"]`);
            if (!input) continue;
            if (input.type === "checkbox") input.checked = false;
            else input.value = "";
            if (rule.inputKind === "select" && rule.options?.length) {
              this.syncOptionButtons(rule.index, "");
            }
          }
          this.evaluateAll();
        }
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 3/5: SLO Error Budget Simulator
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-slo-targets",
    class extends HTMLElement {
      budgets = [];

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-slo-budgets]',
        );
        if (script) {
          try {
            this.budgets = JSON.parse(script.textContent || "[]");
          } catch {
            this.budgets = [];
          }
        }
        for (const btn of this.querySelectorAll("[data-slo-sim-toggle]")) {
          btn.hidden = false;
        }
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
      }

      buildPanel(idx, panel, budget) {
        if (panel.dataset.built === "true") return;
        panel.dataset.built = "true";
        const isAvail = budget.kind === "availability";
        const maxVal = isAvail
          ? Math.max(10, Math.ceil(budget.budgetMinutes * 1.5))
          : Math.max(100, Math.ceil(budget.budgetRequests * 1.5));
        const stepVal = isAvail && maxVal <= 60 ? "0.5" : "1";

        const row = document.createElement("div");
        row.className = "slo-sim-row";

        const label = document.createElement("label");
        label.className = "slo-sim-label";
        const span = document.createElement("span");
        span.textContent = isAvail
          ? "想定障害時間（分）"
          : "想定超過リクエスト数（1万reqあたり）";
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = "0";
        slider.max = String(maxVal);
        slider.step = stepVal;
        slider.value = "0";
        slider.setAttribute("data-slo-slider", String(idx));
        slider.setAttribute("aria-label", span.textContent);
        label.append(span, slider);

        const num = document.createElement("input");
        num.type = "number";
        num.min = "0";
        num.max = String(maxVal * 4);
        num.step = stepVal;
        num.value = "0";
        num.className = "slo-sim-number";
        num.setAttribute("data-slo-number", String(idx));
        num.setAttribute("aria-label", `${span.textContent}の数値入力`);

        row.append(label, num);

        const meter = document.createElement("div");
        meter.className = "slo-sim-meter";
        const bar = document.createElement("div");
        bar.className = "slo-sim-bar";
        bar.setAttribute("data-slo-bar", String(idx));
        meter.append(bar);

        const readout = document.createElement("div");
        readout.className = "slo-sim-readout";
        readout.setAttribute("role", "status");
        readout.setAttribute("aria-live", "polite");
        readout.setAttribute("data-slo-readout", String(idx));

        panel.append(row, meter, readout);
        this.updateSim(idx, 0);
      }

      updateSim(idx, amount) {
        const budget = this.budgets[idx];
        if (!budget) return;
        const val = Math.max(0, Number(amount) || 0);
        const total =
          budget.kind === "availability"
            ? budget.budgetMinutes
            : budget.budgetRequests;
        const consumedPct =
          total > 0 ? Number(((val / total) * 100).toFixed(1)) : 100;
        const remaining =
          budget.kind === "availability"
            ? Number(Math.max(0, total - val).toFixed(1))
            : Math.max(0, Math.round(total - val));
        const status =
          consumedPct >= 100 ? "exhausted" : consumedPct >= 75 ? "warn" : "ok";

        const bar = this.querySelector(`[data-slo-bar="${idx}"]`);
        if (bar instanceof HTMLElement) {
          bar.style.width = `${Math.min(100, consumedPct)}%`;
          bar.dataset.status = status;
        }
        const readout = this.querySelector(`[data-slo-readout="${idx}"]`);
        if (readout) {
          if (budget.kind === "availability") {
            const perHour = budget.budgetMinutes / (budget.windowDays * 24);
            const burn = perHour > 0 ? (val / perHour).toFixed(1) : "0";
            readout.textContent =
              status === "exhausted"
                ? `消費 ${consumedPct}%（バジェット枯渇 · 1時間バーンレート ${burn}x）`
                : `消費 ${consumedPct}% · 残り ${remaining}分 / ${budget.budgetMinutes}分（1時間バーンレート ${burn}x）`;
          } else {
            readout.textContent =
              status === "exhausted"
                ? `消費 ${consumedPct}%（許容超過件数を超過）`
                : `消費 ${consumedPct}% · 残り ${remaining}件 / ${budget.budgetRequests}件`;
          }
          readout.dataset.status = status;
        }
      }

      handleInput = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        const sliderIdx = target.getAttribute("data-slo-slider");
        const numIdx = target.getAttribute("data-slo-number");
        const idxStr = sliderIdx ?? numIdx;
        if (idxStr === null) return;
        const idx = Number(idxStr);
        const val = Number(target.value) || 0;
        const otherSel =
          sliderIdx !== null
            ? `[data-slo-number="${idx}"]`
            : `[data-slo-slider="${idx}"]`;
        const other = this.querySelector(otherSel);
        if (other instanceof HTMLInputElement) other.value = String(val);
        this.updateSim(idx, val);
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-slo-sim-toggle]");
        if (!btn || !this.contains(btn)) return;
        const idx = Number(btn.getAttribute("data-slo-sim-toggle"));
        const panel = this.querySelector(`[data-slo-sim-panel="${idx}"]`);
        const budget = this.budgets[idx];
        if (!panel || !budget) return;
        const opening = panel.hidden;
        if (opening) this.buildPanel(idx, panel, budget);
        panel.hidden = !opening;
        btn.setAttribute("aria-expanded", String(opening));
        btn.setAttribute("aria-pressed", String(opening));
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 3/5: Config Definitions Env Diff Matrix & .env Generator
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-config-definitions",
    class extends HTMLElement {
      data = { environments: [], dotenvByEnv: {} };
      currentView = "list";
      selectedEnv = "";

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-config-dotenv]',
        );
        if (script) {
          try {
            this.data = JSON.parse(script.textContent || "{}");
          } catch {
            this.data = { environments: [], dotenvByEnv: {} };
          }
        }
        const toolbar = this.querySelector("[data-config-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("change", this.syncMatrixFilter);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("change", this.syncMatrixFilter);
      }

      setView(view) {
        this.currentView = view;
        for (const btn of this.querySelectorAll("[data-config-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.getAttribute("data-config-view-btn") === view),
          );
        }
        for (const panel of this.querySelectorAll("[data-config-panel]")) {
          panel.hidden = panel.getAttribute("data-config-panel") !== view;
        }
        const diffWrap = this.querySelector("[data-config-diff-wrap]");
        if (diffWrap) diffWrap.hidden = view !== "matrix";
      }

      syncMatrixFilter = () => {
        const diffOnly = Boolean(
          this.querySelector("[data-config-diff-only]")?.checked,
        );
        for (const row of this.querySelectorAll("[data-config-diff]")) {
          row.hidden =
            diffOnly && row.getAttribute("data-config-diff") !== "true";
        }
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const viewBtn = event.target.closest("[data-config-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          this.setView(viewBtn.getAttribute("data-config-view-btn") || "list");
          return;
        }
        const dotenvToggle = event.target.closest(
          "[data-config-dotenv-toggle]",
        );
        if (dotenvToggle && this.contains(dotenvToggle)) {
          const panel = this.querySelector("[data-config-dotenv-panel]");
          if (!panel) return;
          const opening = panel.hidden;
          panel.hidden = !opening;
          dotenvToggle.setAttribute("aria-expanded", String(opening));
          dotenvToggle.setAttribute("aria-pressed", String(opening));
          return;
        }
        const envBtn = event.target.closest("[data-config-dotenv-env]");
        if (envBtn && this.contains(envBtn)) {
          this.selectedEnv =
            envBtn.getAttribute("data-config-dotenv-env") || "";
          for (const btn of this.querySelectorAll("[data-config-dotenv-env]")) {
            btn.setAttribute("aria-pressed", String(btn === envBtn));
          }
          const code = this.querySelector("[data-config-dotenv-code]");
          if (code) {
            code.textContent =
              this.data.dotenvByEnv?.[this.selectedEnv] ??
              this.data.dotenvByEnv?.[""] ??
              "";
          }
          return;
        }
        const copyBtn = event.target.closest("[data-config-dotenv-copy]");
        if (copyBtn && this.contains(copyBtn)) {
          const code = this.querySelector("[data-config-dotenv-code]");
          if (code) {
            void copyButtonText(this, copyBtn, code.textContent || "");
          }
        }
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 3/5: Compare Weighted Scorecard (side_by_side)
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-compare",
    class extends HTMLElement {
      criteria = [
        { label: "実装コストの低さ", weight: 3, left: 3, right: 3 },
        { label: "保守性・拡張性", weight: 4, left: 3, right: 3 },
        { label: "運用・障害耐性", weight: 3, left: 3, right: 3 },
        { label: "ユーザー体験", weight: 3, left: 3, right: 3 },
      ];

      connectedCallback() {
        const toolbar = this.querySelector("[data-compare-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("input", this.handleInput);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("input", this.handleInput);
      }

      buildScorecard(panel) {
        if (panel.dataset.built === "true") return;
        panel.dataset.built = "true";
        const leftLabel = this.dataset.leftLabel || "案 A";
        const rightLabel = this.dataset.rightLabel || "案 B";

        const table = document.createElement("table");
        table.className = "compare-score-table";
        const thead = document.createElement("thead");
        const headRow = document.createElement("tr");
        for (const h of ["評価軸", "重み (1-5)", leftLabel, rightLabel]) {
          const th = document.createElement("th");
          th.scope = "col";
          th.textContent = h;
          headRow.append(th);
        }
        thead.append(headRow);
        table.append(thead);

        const tbody = document.createElement("tbody");
        for (const [idx, row] of this.criteria.entries()) {
          const tr = document.createElement("tr");
          const th = document.createElement("th");
          th.scope = "row";
          th.textContent = row.label;
          tr.append(th);

          for (const field of ["weight", "left", "right"]) {
            const td = document.createElement("td");
            const input = document.createElement("input");
            input.type = "range";
            input.min = field === "weight" ? "1" : "0";
            input.max = "5";
            input.step = "1";
            input.value = String(row[field]);
            input.setAttribute("data-score-idx", String(idx));
            input.setAttribute("data-score-field", field);
            input.setAttribute(
              "aria-label",
              `${row.label} の ${field === "weight" ? "重み" : field === "left" ? leftLabel : rightLabel}`,
            );
            const valSpan = document.createElement("span");
            valSpan.className = "compare-score-val";
            valSpan.setAttribute("data-score-val", `${idx}:${field}`);
            valSpan.textContent = String(row[field]);
            td.append(input, valSpan);
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(tbody);

        const wrap = document.createElement("div");
        wrap.className = "scroll";
        wrap.append(table);
        panel.append(wrap);
        this.recompute();
      }

      recompute() {
        const leftLabel = this.dataset.leftLabel || "案 A";
        const rightLabel = this.dataset.rightLabel || "案 B";
        let leftTotal = 0;
        let rightTotal = 0;
        let maxTotal = 0;
        for (const row of this.criteria) {
          leftTotal += row.weight * row.left;
          rightTotal += row.weight * row.right;
          maxTotal += row.weight * 5;
        }
        const summary = this.querySelector("[data-compare-score-summary]");
        if (summary) {
          const verdict =
            leftTotal > rightTotal
              ? `${leftLabel} 優勢`
              : rightTotal > leftTotal
                ? `${rightLabel} 優勢`
                : "同点";
          summary.textContent = `${leftLabel}: ${leftTotal}pt / ${rightLabel}: ${rightTotal}pt（満点 ${maxTotal}pt · ${verdict}）`;
        }
      }

      handleInput = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        const idxAttr = target.getAttribute("data-score-idx");
        const field = target.getAttribute("data-score-field");
        if (idxAttr === null || !field) return;
        const idx = Number(idxAttr);
        const row = this.criteria[idx];
        if (!row) return;
        const val = Number(target.value) || 0;
        row[field] = val;
        const valSpan = this.querySelector(
          `[data-score-val="${idx}:${field}"]`,
        );
        if (valSpan) valSpan.textContent = String(val);
        this.recompute();
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const toggle = event.target.closest("[data-compare-score-toggle]");
        if (!toggle || !this.contains(toggle)) return;
        const panel = this.querySelector("[data-compare-scorecard]");
        if (!panel) return;
        const opening = panel.hidden;
        if (opening) this.buildScorecard(panel);
        panel.hidden = !opening;
        toggle.setAttribute("aria-expanded", String(opening));
        toggle.setAttribute("aria-pressed", String(opening));
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 3/5: Acceptance Criteria QA Verification Mode & Markdown Report
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-acceptance-qa",
    class extends HTMLElement {
      qaActive = false;

      connectedCallback() {
        const toolbar = this.querySelector("[data-ac-qa-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      setQaActive(active) {
        this.qaActive = active;
        const toggle = this.querySelector("[data-ac-qa-toggle]");
        if (toggle) toggle.setAttribute("aria-pressed", String(active));
        const actions = this.querySelector("[data-ac-qa-actions]");
        if (actions) actions.hidden = !active;
        for (const pills of this.querySelectorAll("[data-ac-qa-pills]")) {
          pills.hidden = !active;
        }
        this.syncSummary();
      }

      syncSummary() {
        const items = [...this.querySelectorAll("[data-ac-scenario-id]")];
        let pass = 0;
        let fail = 0;
        let blocked = 0;
        let untested = 0;
        for (const item of items) {
          const st = item.dataset.qaStatus || "untested";
          if (st === "pass") pass++;
          else if (st === "fail") fail++;
          else if (st === "blocked") blocked++;
          else untested++;
        }
        const summary = this.querySelector("[data-ac-qa-summary]");
        if (summary) {
          summary.textContent = `Pass ${pass} / Fail ${fail} / Blocked ${blocked} / 未確認 ${untested}`;
        }
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const toggle = event.target.closest("[data-ac-qa-toggle]");
        if (toggle && this.contains(toggle)) {
          this.setQaActive(!this.qaActive);
          return;
        }
        const qaBtn = event.target.closest("[data-qa-set]");
        if (qaBtn && this.contains(qaBtn)) {
          const item = qaBtn.closest("[data-ac-scenario-id]");
          if (!item) return;
          const next = qaBtn.getAttribute("data-qa-set") || "untested";
          const current = item.dataset.qaStatus || "untested";
          const resolved = current === next ? "untested" : next;
          item.dataset.qaStatus = resolved;
          for (const btn of item.querySelectorAll("[data-qa-set]")) {
            btn.setAttribute(
              "aria-pressed",
              String(btn.getAttribute("data-qa-set") === resolved),
            );
          }
          this.syncSummary();
          return;
        }
        const reset = event.target.closest("[data-ac-qa-reset]");
        if (reset && this.contains(reset)) {
          for (const item of this.querySelectorAll("[data-ac-scenario-id]")) {
            item.dataset.qaStatus = "untested";
            for (const btn of item.querySelectorAll("[data-qa-set]")) {
              btn.setAttribute("aria-pressed", "false");
            }
          }
          this.syncSummary();
          return;
        }
        const exportBtn = event.target.closest("[data-ac-qa-export]");
        if (exportBtn && this.contains(exportBtn)) {
          const title = this.dataset.qaTitle || "受け入れ条件";
          const entries = [
            ...this.querySelectorAll("[data-ac-scenario-id]"),
          ].map((item) => ({
            id: item.dataset.acScenarioId || "",
            label: item.dataset.acScenarioLabel || "",
            status: item.dataset.qaStatus || "untested",
          }));
          void copyButtonText(
            this,
            exportBtn,
            formatQaMarkdownClient(title, entries),
          );
        }
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 3/5: Report Layout Preview (Sample/Source toggle & CSV Output)
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-report-layout",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-report-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
        this.addEventListener("change", this.handleChange);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("change", this.handleChange);
      }

      handleChange = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        if (!target.matches("[data-report-show-source]")) return;
        const showSource = target.checked;
        for (const link of this.querySelectorAll("[data-report-source]")) {
          const valSpan = link.querySelector("[data-report-cell-val]");
          if (!valSpan) continue;
          if (showSource) {
            valSpan.textContent = link.getAttribute("data-report-source") || "";
            valSpan.classList.add("is-report-source-code");
          } else {
            valSpan.textContent =
              link.getAttribute("data-report-example") || "未記載";
            valSpan.classList.remove("is-report-source-code");
          }
        }
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const viewBtn = event.target.closest("[data-report-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          const view = viewBtn.getAttribute("data-report-view-btn") || "sheet";
          for (const btn of this.querySelectorAll("[data-report-view-btn]")) {
            btn.setAttribute("aria-pressed", String(btn === viewBtn));
          }
          for (const panel of this.querySelectorAll("[data-report-panel]")) {
            panel.hidden = panel.getAttribute("data-report-panel") !== view;
          }
          const sourceWrap = this.querySelector("[data-report-source-wrap]");
          if (sourceWrap) sourceWrap.hidden = view !== "sheet";
          return;
        }
        const copyBtn = event.target.closest("[data-report-csv-copy]");
        if (copyBtn && this.contains(copyBtn)) {
          const code = this.querySelector("[data-report-csv-code]");
          if (code) {
            void copyButtonText(this, copyBtn, code.textContent || "");
          }
        }
      };
    },
  );

  // -------------------------------------------------------------------------
  // Screen Layout Wireframe (Example / Type & Constraint toggle)
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-screen-layout",
    class extends HTMLElement {
      connectedCallback() {
        const toolbar = this.querySelector("[data-sl-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.addEventListener("click", this.handleClick);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
      }

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const btn = event.target.closest("[data-sl-mode-btn]");
        if (!btn || !this.contains(btn)) return;
        const mode = btn.getAttribute("data-sl-mode-btn") || "example";
        for (const pill of this.querySelectorAll("[data-sl-mode-btn]")) {
          pill.setAttribute("aria-pressed", String(pill === btn));
        }
        this.dataset.slMode = mode;
        for (const el of this.querySelectorAll("[data-sl-value]")) {
          const next =
            mode === "meta"
              ? el.getAttribute("data-sl-meta") || ""
              : el.getAttribute("data-sl-example") || "";
          el.textContent = next;
          el.classList.toggle("is-sl-meta", mode === "meta");
        }
      };
    },
  );

  // -------------------------------------------------------------------------
  // PR 4/5: Data Flow Block (Interactive Stage Diff Player & PII Highlight)
  // -------------------------------------------------------------------------
  defineOnce(
    "jiku-data-flow",
    class extends HTMLElement {
      steps = [];
      activeIdx = 0;

      connectedCallback() {
        const script = this.querySelector(
          'script[type="application/json"][data-df-steps]',
        );
        if (script) {
          try {
            this.steps = JSON.parse(script.textContent || "[]");
          } catch {
            this.steps = [];
          }
        }
        const toolbar = this.querySelector("[data-df-toolbar]");
        if (toolbar) toolbar.hidden = false;
        this.applyView(this.dataset.defaultView || "diagram");
        this.selectStep(0);
        this.addEventListener("click", this.handleClick);
        this.addEventListener("keydown", this.handleKeydown);
        this.addEventListener("change", this.syncPiiFilter);
      }

      disconnectedCallback() {
        this.removeEventListener("click", this.handleClick);
        this.removeEventListener("keydown", this.handleKeydown);
        this.removeEventListener("change", this.syncPiiFilter);
      }

      applyView(view) {
        for (const btn of this.querySelectorAll("[data-df-view-btn]")) {
          btn.setAttribute(
            "aria-pressed",
            String(btn.getAttribute("data-df-view-btn") === view),
          );
        }
        for (const panel of this.querySelectorAll("[data-df-panel]")) {
          panel.hidden = panel.getAttribute("data-df-panel") !== view;
        }
        const stepControls = this.querySelector("[data-df-step-controls]");
        if (stepControls) stepControls.hidden = view !== "diagram";
        const piiWrap = this.querySelector("[data-df-pii-wrap]");
        if (piiWrap) piiWrap.hidden = view !== "diagram";
      }

      syncPiiFilter = () => {
        const piiOnly = Boolean(
          this.querySelector("[data-df-pii-only]")?.checked,
        );
        for (const node of this.querySelectorAll("[data-df-stage]")) {
          const isProtected =
            node.getAttribute("data-df-pii") === "true" ||
            node.getAttribute("data-df-encrypted") === "true";
          node.classList.toggle("is-df-dim", piiOnly && !isProtected);
          node.classList.toggle("is-df-security-hit", piiOnly && isProtected);
        }
      };

      selectStep(idx) {
        if (!this.steps.length) return;
        const clamped =
          ((idx % this.steps.length) + this.steps.length) % this.steps.length;
        this.activeIdx = clamped;
        const step = this.steps[clamped];
        if (!step) return;

        const status = this.querySelector("[data-df-step-status]");
        if (status)
          status.textContent = `${clamped + 1} / ${this.steps.length}`;

        for (const node of this.querySelectorAll("[data-df-stage]")) {
          const isCurrent = node.getAttribute("data-df-stage") === step.stageId;
          const isPrev =
            Boolean(step.prevStageId) &&
            node.getAttribute("data-df-stage") === step.prevStageId;
          node.classList.toggle("is-df-active", isCurrent);
          node.classList.toggle("is-df-prev", isPrev);
        }

        for (const edge of this.querySelectorAll("[data-df-edge]")) {
          const hit =
            Boolean(step.prevStageId) &&
            edge.getAttribute("data-from") === step.prevStageId &&
            edge.getAttribute("data-to") === step.stageId;
          edge.classList.toggle("is-df-edge-active", hit);
        }

        this.renderDetail(step);
      }

      renderDetail(step) {
        const card = this.querySelector("[data-df-detail]");
        if (!card) return;
        card.textContent = "";

        const head = document.createElement("div");
        head.className = "df-detail-head";

        const titleGroup = document.createElement("div");
        titleGroup.className = "df-detail-title-group";
        const kindBadge = document.createElement("span");
        kindBadge.className = "spec-badge";
        kindBadge.textContent = step.stageKindLabel || "";
        const h3 = document.createElement("h3");
        h3.setAttribute("data-df-detail-title", "");
        h3.textContent = step.stageLabel || "";
        titleGroup.append(kindBadge, h3);
        if (step.format) {
          const fmt = document.createElement("code");
          fmt.className = "df-detail-format";
          fmt.textContent = step.format;
          titleGroup.append(fmt);
        }

        const badges = document.createElement("div");
        badges.className = "df-detail-badges";
        if (step.pii) {
          const b = document.createElement("span");
          b.className = "spec-badge warning";
          b.textContent = "PII を含む";
          badges.append(b);
        }
        if (step.encrypted) {
          const b = document.createElement("span");
          b.className = "spec-badge subtle";
          b.textContent = "暗号化・保護";
          badges.append(b);
        }
        if (step.resolvedRefHref) {
          const link = document.createElement("a");
          link.href = step.resolvedRefHref;
          link.className = "df-detail-ref";
          link.textContent = "関連仕様を確認";
          if (step.ref) link.setAttribute("data-spec-ref", step.ref);
          badges.append(link);
        }
        head.append(titleGroup, badges);
        card.append(head);

        if (step.prevStageLabel) {
          const trans = document.createElement("p");
          trans.className = "df-detail-transition";
          const parts = [`${step.prevStageLabel} → ${step.stageLabel}`];
          if (step.flowLabel) parts.push(step.flowLabel);
          if (step.protocol) parts.push(`[${step.protocol}]`);
          if (step.condition) parts.push(`条件: ${step.condition}`);
          trans.textContent = parts.join(" · ");
          card.append(trans);
        }

        if (step.summary) {
          const p = document.createElement("p");
          p.className = "df-detail-summary";
          p.textContent = step.summary;
          card.append(p);
        }

        if (
          step.prevStageId &&
          (step.addedFields?.length || step.removedFields?.length)
        ) {
          const sec = document.createElement("div");
          sec.className = "df-detail-section";
          const label = document.createElement("strong");
          label.textContent = "フィールド変化（前ステージとの差分）";
          const pills = document.createElement("div");
          pills.className = "df-field-delta";
          for (const f of step.addedFields || []) {
            const chip = document.createElement("code");
            chip.className = "df-delta-chip is-added";
            chip.textContent = `+ ${f}`;
            pills.append(chip);
          }
          for (const f of step.removedFields || []) {
            const chip = document.createElement("code");
            chip.className = "df-delta-chip is-removed";
            chip.textContent = `− ${f}`;
            pills.append(chip);
          }
          sec.append(label, pills);
          card.append(sec);
        }

        if (step.transforms?.length) {
          const sec = document.createElement("div");
          sec.className = "df-detail-section";
          const label = document.createElement("strong");
          label.textContent = "このステージでの変換・加工";
          const ul = document.createElement("ul");
          ul.className = "compact-list";
          for (const t of step.transforms) {
            const li = document.createElement("li");
            li.textContent = t;
            ul.append(li);
          }
          sec.append(label, ul);
          card.append(sec);
        }

        if (step.sampleDiffs?.length) {
          const sec = document.createElement("div");
          sec.className = "df-detail-section";
          const label = document.createElement("strong");
          label.textContent = step.prevStageId
            ? "ペイロード遷移差分（Before → After）"
            : "ペイロード構造（サンプル値）";
          const ul = document.createElement("ul");
          ul.className = "df-diff-list";
          for (const entry of step.sampleDiffs) {
            const li = document.createElement("li");
            li.className = `df-diff-row is-${entry.status}`;
            const mark = document.createElement("span");
            mark.className = "df-diff-mark";
            mark.setAttribute("aria-hidden", "true");
            mark.textContent =
              entry.status === "added"
                ? "+"
                : entry.status === "removed"
                  ? "−"
                  : entry.status === "modified"
                    ? "~"
                    : "·";
            const keyCode = document.createElement("code");
            keyCode.className = "df-diff-key";
            keyCode.textContent = entry.key;
            const valCode = document.createElement("code");
            valCode.className = "df-diff-val";
            valCode.textContent =
              entry.status === "modified"
                ? `${entry.before} → ${entry.after}`
                : (entry.after ?? entry.before ?? "");
            li.append(mark, keyCode, valCode);
            ul.append(li);
          }
          sec.append(label, ul);
          card.append(sec);
        }
      }

      handleKeydown = (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (!(event.target instanceof Element)) return;
        const node = event.target.closest("[data-df-idx]");
        if (!node || !this.contains(node)) return;
        event.preventDefault();
        this.selectStep(Number(node.getAttribute("data-df-idx")));
      };

      handleClick = (event) => {
        if (!(event.target instanceof Element)) return;
        const viewBtn = event.target.closest("[data-df-view-btn]");
        if (viewBtn && this.contains(viewBtn)) {
          this.applyView(viewBtn.getAttribute("data-df-view-btn") || "diagram");
          return;
        }
        const prevBtn = event.target.closest("[data-df-prev]");
        if (prevBtn && this.contains(prevBtn)) {
          this.selectStep(this.activeIdx - 1);
          return;
        }
        const nextBtn = event.target.closest("[data-df-next]");
        if (nextBtn && this.contains(nextBtn)) {
          this.selectStep(this.activeIdx + 1);
          return;
        }
        const node = event.target.closest("[data-df-idx]");
        if (node && this.contains(node)) {
          this.selectStep(Number(node.getAttribute("data-df-idx")));
        }
      };
    },
  );
})();
