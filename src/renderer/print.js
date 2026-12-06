// Shared by the SPA and standalone offline HTML export.
// Expands collapsed <details> blocks inside spec sections for printing and restores them afterwards.
(() => {
  if (globalThis.__adetxPrintBound) return;
  globalThis.__adetxPrintBound = true;

  /** @type {Map<HTMLDetailsElement, { wasOpen: boolean; name: string | null }>} */
  const saved = new Map();
  let printing = false;
  const media =
    typeof window.matchMedia === "function" ? window.matchMedia("print") : null;

  function pruneDisconnected() {
    for (const el of saved.keys()) {
      if (!el.isConnected) saved.delete(el);
    }
  }

  function expandForPrint() {
    pruneDisconnected();
    const targets = document.querySelectorAll(
      ".spec-document section details:not([data-print-keep-closed])",
    );
    for (const el of targets) {
      if (!(el instanceof HTMLDetailsElement)) continue;
      if (!saved.has(el)) {
        saved.set(el, {
          wasOpen: el.open,
          name: el.getAttribute("name"),
        });
      }
      if (el.hasAttribute("name")) el.removeAttribute("name");
      if (!el.open) el.open = true;
    }
  }

  function restoreIfDone() {
    if (printing || media?.matches) return;
    // Restore open states first so exclusive accordion groups (`name`) cannot close an originally open sibling.
    for (const [el, state] of saved) {
      if (el.isConnected) el.open = state.wasOpen;
    }
    for (const [el, state] of saved) {
      if (el.isConnected && state.name !== null) {
        el.setAttribute("name", state.name);
      }
    }
    saved.clear();
  }

  window.addEventListener("beforeprint", () => {
    printing = true;
    expandForPrint();
  });
  window.addEventListener("afterprint", () => {
    printing = false;
    restoreIfDone();
  });
  if (media) {
    media.addEventListener("change", (event) => {
      if (event.matches) expandForPrint();
      else restoreIfDone();
    });
    if (media.matches) expandForPrint();
  }
})();
