// Shared by the hosted SPA, external shared reader, and standalone offline HTML.
// Uses plain event delegation without Web Component registration so plain exports stay minimal.
(() => {
  if (
    typeof document === "undefined" ||
    typeof window === "undefined" ||
    typeof document.addEventListener !== "function" ||
    typeof window.addEventListener !== "function"
  ) {
    return;
  }
  if (window.__jikuDocumentLensesBound) return;
  window.__jikuDocumentLensesBound = true;
  document.documentElement?.setAttribute("data-jiku-js", "1");

  const LENS_NOTES = {
    pm: "PM・企画レンズ: 全体フロー・要件・判断を強調し、低レベルなスキーマ／設定詳細を控えめに表示します。",
    qa: "QA・検証レンズ: 受け入れ条件・判定表・未決事項・エラー定義・未記載項目を強調表示します。",
    dev: "開発・実装レンズ: データモデル・API・イベント・状態遷移・設定定義・コード例を強調表示します。",
  };

  const barMetaCache = new WeakMap();

  function readMeta(bar) {
    const script = bar.querySelector(
      'script[type="application/json"][data-doc-lens-meta]',
    );
    if (!script) return null;
    const text = script.textContent || "";
    const cached = barMetaCache.get(script);
    if (cached && cached.text === text) return cached.meta;
    try {
      const meta = JSON.parse(text);
      barMetaCache.set(script, { text, meta });
      return meta;
    } catch {
      return null;
    }
  }

  function resolveDocRoot(bar) {
    return bar.closest(".spec-document") || bar.parentElement || document.body;
  }

  function upgradeBars(root = document) {
    for (const bar of root.querySelectorAll("[data-doc-lenses]")) {
      if (bar instanceof HTMLElement && bar.hidden) {
        bar.hidden = false;
      }
    }
  }

  function updateStatusStrip(bar) {
    const status = bar.querySelector("[data-doc-lens-status]");
    if (!(status instanceof HTMLElement)) return;
    const parts = [];
    const lens = bar.dataset.activeLens || "all";
    if (lens !== "all" && LENS_NOTES[lens]) parts.push(LENS_NOTES[lens]);
    const roleLabel = bar.dataset.activeRoleLabel || "";
    if (roleLabel) {
      parts.push(
        `ロール視点「${roleLabel}」: 権限表・画面遷移・画面項目・API を横断ハイライト中`,
      );
    }
    const overlay = bar.dataset.activeOverlay || "none";
    if (overlay === "progress") {
      parts.push("進捗オーバーレイ: 画面進捗・TODO 残件を各見出しに表示中");
    } else if (overlay === "missing") {
      parts.push(
        "未記載オーバーレイ: 推奨項目の未記載があるセクションとバッジを強調中",
      );
    } else if (overlay === "comments") {
      parts.push("指摘オーバーレイ: 未解決コメントのあるセクションを強調中");
    } else if (overlay === "questions") {
      parts.push("未決オーバーレイ: 未解決の検討事項があるセクションを強調中");
    }
    if (parts.length === 0) {
      status.hidden = true;
      status.textContent = "";
    } else {
      status.hidden = false;
      status.textContent = parts.join(" ／ ");
    }
  }

  const LENS_FOCUS = {
    pm: new Set([
      "markdown",
      "callout",
      "screen_flow",
      "split_view",
      "requirements",
      "decision_record",
      "use_case",
      "swimlane",
      "impact_analysis",
      "open_questions",
      "checklist",
      "compare",
      "data_flow",
    ]),
    qa: new Set([
      "acceptance_criteria",
      "decision_table",
      "field_definitions",
      "error_definition",
      "open_questions",
      "checklist",
      "state_transitions",
      "requirements",
      "slo_targets",
      "permission_matrix",
    ]),
    dev: new Set([
      "data_model",
      "api_operation",
      "event_contract",
      "state_transitions",
      "config_definitions",
      "code_tabs",
      "data_flow",
      "record_layout",
      "embedded_diagram",
      "architecture",
      "job_flow",
      "crud_matrix",
    ]),
  };

  const LENS_DIM = {
    pm: new Set([
      "config_definitions",
      "record_layout",
      "code_tabs",
      "job_flow",
    ]),
    qa: new Set(["architecture", "code_tabs"]),
    dev: new Set(["glossary_items", "links"]),
  };

  function applyReaderLens(bar, mode) {
    const docRoot = resolveDocRoot(bar);
    bar.dataset.activeLens = mode;
    for (const btn of bar.querySelectorAll("[data-doc-lens-btn]")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.docLensBtn === mode));
    }
    if (mode === "all") {
      docRoot.removeAttribute("data-reader-lens");
    } else {
      docRoot.setAttribute("data-reader-lens", mode);
    }
    const focusSet = LENS_FOCUS[mode];
    const dimSet = LENS_DIM[mode];
    for (const sec of docRoot.querySelectorAll("section[id][data-block-type]")) {
      const bType = sec.dataset.blockType || "";
      if (mode === "all" || !bType) {
        sec.removeAttribute("data-lens-emphasis");
      } else if (focusSet?.has(bType)) {
        sec.setAttribute("data-lens-emphasis", "focus");
      } else if (dimSet?.has(bType)) {
        sec.setAttribute("data-lens-emphasis", "dim");
      } else {
        sec.removeAttribute("data-lens-emphasis");
      }
    }
    updateStatusStrip(bar);
  }

  function matchesAnyAlias(text, aliases) {
    if (!text) return false;
    const lower = text.toLowerCase();
    return aliases.some((alias) => lower.includes(alias.toLowerCase()));
  }

  function applyRoleLens(bar, roleId) {
    const docRoot = resolveDocRoot(bar);
    const meta = readMeta(bar);
    const roleObj = (meta?.roles ?? []).find((r) => r.id === roleId) ?? null;
    bar.dataset.activeRole = roleId;
    bar.dataset.activeRoleLabel = roleObj ? roleObj.label : "";

    for (const btn of bar.querySelectorAll("[data-doc-role-btn]")) {
      btn.setAttribute(
        "aria-pressed",
        String((btn.dataset.docRoleBtn || "") === roleId),
      );
    }

    const aliases = roleObj
      ? (roleObj.aliases ?? [roleObj.id, roleObj.label]).filter(Boolean)
      : [];

    // 1. Sync permission_matrix blocks in the document
    for (const pm of docRoot.querySelectorAll("jiku-permission-matrix")) {
      const buttons = [...pm.querySelectorAll("button[data-role-filter]")];
      let targetBtn = null;
      if (!roleId) {
        targetBtn = buttons.find((b) => (b.dataset.roleFilter || "") === "");
      } else {
        targetBtn = buttons.find((b) => {
          const id = (b.dataset.roleFilter || "").trim();
          const text = (b.textContent || "").trim();
          return (
            id === roleId ||
            aliases.some(
              (a) =>
                a.toLowerCase() === id.toLowerCase() ||
                a.toLowerCase() === text.toLowerCase(),
            )
          );
        });
      }
      if (targetBtn && targetBtn.getAttribute("aria-pressed") !== "true") {
        targetBtn.click();
      }
    }

    // 2. Highlight screen_flow nodes & cards carrying data-roles
    for (const el of docRoot.querySelectorAll("[data-roles]")) {
      if (!roleId) {
        el.removeAttribute("data-role-lens-match");
        continue;
      }
      const raw = el.getAttribute("data-roles") || "";
      const list = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const hit =
        list.length === 0 ||
        list.some((r) =>
          aliases.some((a) => a.toLowerCase() === r.toLowerCase()),
        );
      el.setAttribute("data-role-lens-match", hit ? "hit" : "miss");
    }

    // 3. Highlight field_definitions rows with visible_when / editable_when
    for (const row of docRoot.querySelectorAll(
      "tr[data-visible-when], tr[data-editable-when]",
    )) {
      if (!roleId) {
        row.removeAttribute("data-role-lens-match");
        continue;
      }
      const combined = `${row.getAttribute("data-visible-when") || ""} ${row.getAttribute("data-editable-when") || ""}`;
      const hit = matchesAnyAlias(combined, aliases);
      row.setAttribute("data-role-lens-match", hit ? "hit" : "miss");
    }

    // 4. Highlight api_operation blocks with data-api-auth
    for (const api of docRoot.querySelectorAll(
      "jiku-api-operation[data-api-auth]",
    )) {
      if (!roleId) {
        api.removeAttribute("data-role-lens-match");
        continue;
      }
      const auth = api.getAttribute("data-api-auth") || "";
      const hit = matchesAnyAlias(auth, aliases);
      api.setAttribute("data-role-lens-match", hit ? "hit" : "miss");
    }

    updateStatusStrip(bar);
  }

  function applyOverlay(bar, overlay) {
    const docRoot = resolveDocRoot(bar);
    const meta = readMeta(bar);
    bar.dataset.activeOverlay = overlay;
    for (const btn of bar.querySelectorAll("[data-doc-overlay-btn]")) {
      btn.setAttribute(
        "aria-pressed",
        String(btn.dataset.docOverlayBtn === overlay),
      );
    }

    if (overlay === "none") {
      docRoot.removeAttribute("data-doc-overlay");
    } else {
      docRoot.setAttribute("data-doc-overlay", overlay);
    }

    // Clear previous overlay chips cleanly
    for (const chip of docRoot.querySelectorAll("[data-doc-overlay-chip]")) {
      chip.remove();
    }
    for (const sec of docRoot.querySelectorAll("section[id][data-block-type]")) {
      sec.removeAttribute("data-overlay-hit");
    }

    if (overlay === "none" || !meta?.byBlock) {
      updateStatusStrip(bar);
      return;
    }

    for (const sec of docRoot.querySelectorAll("section[id][data-block-type]")) {
      const m = meta.byBlock[sec.id];
      if (!m) continue;
      let chipText = "";
      let chipTone = "info";
      let hit = false;

      if (overlay === "progress") {
        if (m.screenProgress) {
          const { done, inProgress, todo } = m.screenProgress;
          const total = done + inProgress + todo;
          chipText = `画面進捗: 完了 ${done}/${total}${inProgress ? ` · 進行中 ${inProgress}` : ""}`;
          chipTone = done === total ? "done" : "warn";
          hit = true;
        } else if (m.todoTotalCount > 0) {
          const done = m.todoTotalCount - m.todoOpenCount;
          chipText = `TODO: ${done}/${m.todoTotalCount} 完了`;
          chipTone = m.todoOpenCount === 0 ? "done" : "warn";
          hit = true;
        }
      } else if (overlay === "missing" && m.missingFieldsCount > 0) {
        chipText = `未記載 ${m.missingFieldsCount} 件`;
        chipTone = "warn";
        hit = true;
      } else if (overlay === "comments" && m.openComments > 0) {
        chipText = `未解決指摘 ${m.openComments} 件`;
        chipTone = "danger";
        hit = true;
      } else if (overlay === "questions" && m.openQuestionsCount > 0) {
        chipText = `未決 ${m.openQuestionsCount} 件`;
        chipTone = "warn";
        hit = true;
      }

      if (hit && chipText) {
        sec.setAttribute("data-overlay-hit", chipTone);
        const heading = sec.querySelector(":scope > h2.section-heading");
        if (heading) {
          const chip = document.createElement("span");
          chip.className = `doc-overlay-chip tone-${chipTone}`;
          chip.dataset.docOverlayChip = overlay;
          chip.textContent = chipText;
          heading.append(chip);
        }
      }
    }

    updateStatusStrip(bar);
  }

  let activePresent = null;

  function getPresentSections(docRoot) {
    return [...docRoot.querySelectorAll("section[id][data-block-type]")].filter(
      (sec) => sec instanceof HTMLElement,
    );
  }

  function exitPresentationMode() {
    if (!activePresent) return;
    const { docRoot, bar, navBar, sections, currentIdx } = activePresent;
    activePresent = null;
    docRoot.removeAttribute("data-presentation-mode");
    for (const sec of sections) {
      sec.removeAttribute("data-present-current");
      sec.removeAttribute("data-present-hidden");
    }
    if (navBar?.isConnected) navBar.remove();
    const toggle = bar.querySelector("[data-doc-present-toggle]");
    if (toggle instanceof HTMLElement) {
      toggle.setAttribute("aria-pressed", "false");
    }
    const targetSec = sections[currentIdx];
    if (
      targetSec &&
      targetSec.isConnected &&
      typeof targetSec.scrollIntoView === "function"
    ) {
      targetSec.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }

  function renderPresentationSlide(idx) {
    if (!activePresent) return;
    const { sections, statusEl, prevBtn, nextBtn } = activePresent;
    if (!sections.length) {
      exitPresentationMode();
      return;
    }
    const clamped = Math.max(0, Math.min(sections.length - 1, idx));
    activePresent.currentIdx = clamped;
    for (const [i, sec] of sections.entries()) {
      if (i === clamped) {
        sec.setAttribute("data-present-current", "true");
        sec.removeAttribute("data-present-hidden");
      } else {
        sec.removeAttribute("data-present-current");
        sec.setAttribute("data-present-hidden", "true");
      }
    }
    const activeSec = sections[clamped];
    const heading =
      activeSec
        ?.querySelector(":scope > h2.section-heading")
        ?.textContent?.trim() ||
      activeSec?.id ||
      "";
    if (statusEl) {
      statusEl.textContent = `${clamped + 1} / ${sections.length}${heading ? ` · ${heading}` : ""}`;
    }
    if (prevBtn) prevBtn.disabled = clamped <= 0;
    if (nextBtn) nextBtn.disabled = clamped >= sections.length - 1;
    if (activeSec && typeof activeSec.scrollIntoView === "function") {
      activeSec.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }

  function enterPresentationMode(bar) {
    if (activePresent) {
      const sameBar = activePresent.bar === bar;
      exitPresentationMode();
      if (sameBar) return;
    }
    const docRoot = resolveDocRoot(bar);
    const sections = getPresentSections(docRoot);
    if (sections.length < 2) return;

    // Start from the section currently closest to the viewport top
    let startIdx = 0;
    let bestDist = Infinity;
    for (const [i, sec] of sections.entries()) {
      const rect = sec.getBoundingClientRect();
      const dist = Math.abs(rect.top - 80);
      if (dist < bestDist) {
        bestDist = dist;
        startIdx = i;
      }
    }

    const navBar = document.createElement("div");
    navBar.className = "doc-present-bar";
    navBar.setAttribute("role", "region");
    navBar.setAttribute("aria-label", "プレゼン表示のナビゲーション");
    navBar.setAttribute("data-present-bar", "");

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "doc-present-btn";
    prevBtn.setAttribute("data-present-prev", "");
    prevBtn.textContent = "◀ 前へ";

    const statusEl = document.createElement("span");
    statusEl.className = "doc-present-status";
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    statusEl.setAttribute("data-present-status", "");

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "doc-present-btn";
    nextBtn.setAttribute("data-present-next", "");
    nextBtn.textContent = "次へ ▶";

    const exitBtn = document.createElement("button");
    exitBtn.type = "button";
    exitBtn.className = "doc-present-btn doc-present-exit";
    exitBtn.setAttribute("data-present-exit", "");
    exitBtn.textContent = "終了 (Esc)";

    prevBtn.addEventListener("click", () => {
      if (activePresent) renderPresentationSlide(activePresent.currentIdx - 1);
    });
    nextBtn.addEventListener("click", () => {
      if (activePresent) renderPresentationSlide(activePresent.currentIdx + 1);
    });
    exitBtn.addEventListener("click", () => exitPresentationMode());

    navBar.append(prevBtn, statusEl, nextBtn, exitBtn);
    document.body.append(navBar);

    docRoot.setAttribute("data-presentation-mode", "active");
    const toggle = bar.querySelector("[data-doc-present-toggle]");
    if (toggle instanceof HTMLElement) {
      toggle.setAttribute("aria-pressed", "true");
    }

    activePresent = {
      docRoot,
      bar,
      navBar,
      sections,
      statusEl,
      prevBtn,
      nextBtn,
      currentIdx: startIdx,
    };
    renderPresentationSlide(startIdx);
  }

  document.addEventListener("keydown", (event) => {
    if (!activePresent) return;
    if (!activePresent.docRoot.isConnected || !activePresent.bar.isConnected) {
      exitPresentationMode();
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest("input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      exitPresentationMode();
    } else if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      renderPresentationSlide(activePresent.currentIdx + 1);
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      renderPresentationSlide(activePresent.currentIdx - 1);
    }
  });

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const bar = event.target.closest("[data-doc-lenses]");
    if (!(bar instanceof HTMLElement)) return;

    const lensBtn = event.target.closest("[data-doc-lens-btn]");
    if (lensBtn instanceof HTMLElement && bar.contains(lensBtn)) {
      applyReaderLens(bar, lensBtn.dataset.docLensBtn || "all");
      return;
    }
    const roleBtn = event.target.closest("[data-doc-role-btn]");
    if (roleBtn instanceof HTMLElement && bar.contains(roleBtn)) {
      const next = roleBtn.dataset.docRoleBtn || "";
      applyRoleLens(bar, bar.dataset.activeRole === next ? "" : next);
      return;
    }
    const overlayBtn = event.target.closest("[data-doc-overlay-btn]");
    if (overlayBtn instanceof HTMLElement && bar.contains(overlayBtn)) {
      applyOverlay(bar, overlayBtn.dataset.docOverlayBtn || "none");
      return;
    }
    const lineageBtn = event.target.closest("[data-doc-lineage-toggle]");
    if (lineageBtn instanceof HTMLElement && bar.contains(lineageBtn)) {
      const panel = bar.querySelector("[data-doc-lineage-panel]");
      if (panel instanceof HTMLElement) {
        const opening = panel.hidden;
        panel.hidden = !opening;
        lineageBtn.setAttribute("aria-expanded", String(opening));
        lineageBtn.setAttribute("aria-pressed", String(opening));
      }
      return;
    }
    const presentBtn = event.target.closest("[data-doc-present-toggle]");
    if (presentBtn instanceof HTMLElement && bar.contains(presentBtn)) {
      enterPresentationMode(bar);
      return;
    }
    const jumpLink = event.target.closest("[data-lineage-jump]");
    if (jumpLink instanceof HTMLElement && bar.contains(jumpLink)) {
      const targetId = jumpLink.dataset.lineageJump || "";
      const docRoot = resolveDocRoot(bar);
      const sec = targetId
        ? docRoot.querySelector(`section[id="${CSS.escape(targetId)}"]`)
        : null;
      if (sec instanceof HTMLElement) {
        sec.classList.remove("is-lineage-spotlight");
        void sec.offsetWidth;
        sec.classList.add("is-lineage-spotlight");
        setTimeout(() => sec.classList.remove("is-lineage-spotlight"), 2000);
      }
    }
  });

  document.addEventListener("jiku:sync-role-lens", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const docRoot = target.closest(".spec-document") || document.body;
    const bar = docRoot.querySelector("[data-doc-lenses]");
    if (!(bar instanceof HTMLElement)) return;
    const roleId = bar.dataset.activeRole || "";
    if (!roleId) return;
    const meta = readMeta(bar);
    const roleObj = (meta?.roles ?? []).find((r) => r.id === roleId) ?? null;
    const aliases = roleObj
      ? (roleObj.aliases ?? [roleObj.id, roleObj.label]).filter(Boolean)
      : [];
    for (const el of target.querySelectorAll("[data-roles]")) {
      const raw = el.getAttribute("data-roles") || "";
      const list = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const hit =
        list.length === 0 ||
        list.some((r) =>
          aliases.some((a) => a.toLowerCase() === r.toLowerCase()),
        );
      el.setAttribute("data-role-lens-match", hit ? "hit" : "miss");
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => upgradeBars(document), {
      once: true,
    });
  } else {
    upgradeBars(document);
  }

  if (typeof MutationObserver === "function" && document.documentElement) {
    let upgradeScheduled = false;
    const scheduleUpgrade = () => {
      if (upgradeScheduled) return;
      upgradeScheduled = true;
      queueMicrotask(() => {
        upgradeScheduled = false;
        if (
          activePresent &&
          (!activePresent.docRoot.isConnected || !activePresent.bar.isConnected)
        ) {
          exitPresentationMode();
        }
        upgradeBars(document);
      });
    };
    const observer = new MutationObserver((records) => {
      let needsCheck = false;
      for (const record of records) {
        if (record.addedNodes.length > 0) {
          needsCheck = true;
          break;
        }
        if (
          activePresent &&
          record.removedNodes.length > 0 &&
          (!activePresent.docRoot.isConnected || !activePresent.bar.isConnected)
        ) {
          exitPresentationMode();
        }
      }
      if (needsCheck) scheduleUpgrade();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }
})();
