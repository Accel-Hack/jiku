import "@jiku-lang/jiku/renderer/diagrams.js";
import "@jiku-lang/jiku/renderer/interactive-blocks.js";

declare global {
  interface Window {
    __jikuDrawDiagrams?: (opts?: { elements?: Element[] }) => Promise<void>;
  }
}

let showcaseDrawSeq = 0;

function ensureEmbeddedSvgViewBox(root: ParentNode) {
  for (const svg of root.querySelectorAll<SVGSVGElement>(".embedded-diagram svg")) {
    if (svg.hasAttribute("viewBox")) continue;
    const w = Number.parseFloat(svg.getAttribute("width") ?? "");
    const h = Number.parseFloat(svg.getAttribute("height") ?? "");
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    }
  }
}

function visibleDiagramsIn(root: ParentNode): Element[] {
  return [...root.querySelectorAll("figure.diagram")].filter((el) => {
    const variant = el.closest<HTMLElement>("[data-diff-variant]");
    return !variant || !variant.hidden;
  });
}

async function drawDiagramsIn(root: ParentNode) {
  ensureEmbeddedSvgViewBox(root);
  const previewCol =
    root instanceof Element
      ? root.querySelector<HTMLElement>(".showcase-preview-col")
      : null;
  const diagrams = visibleDiagramsIn(root);
  if (diagrams.length === 0 || typeof window.__jikuDrawDiagrams !== "function") {
    if (previewCol) delete previewCol.dataset.showcaseLoading;
    return;
  }

  const hasPending = diagrams.some(
    (d) => d.querySelector("[data-mermaid]") !== null,
  );
  const seq = String(++showcaseDrawSeq);
  if (previewCol) {
    previewCol.dataset.drawSeq = seq;
    if (hasPending) {
      previewCol.dataset.showcaseLoading = "true";
    }
  }

  try {
    await window.__jikuDrawDiagrams({ elements: diagrams });
  } finally {
    if (previewCol && previewCol.dataset.drawSeq === seq) {
      delete previewCol.dataset.showcaseLoading;
    }
  }
}

// 1. Mobile navigation drawer
function initMobileMenu() {
  const btn = document.getElementById("mobile-menu-toggle");
  const drawer = document.getElementById("mobile-nav-drawer");
  if (!btn || !drawer) return;

  const setOpen = (open: boolean) => {
    drawer.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  };

  btn.addEventListener("click", () => {
    setOpen(Boolean(drawer.hidden));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !drawer.hidden) {
      setOpen(false);
      btn.focus();
    }
  });
}

// 2. Hero interactive showcase tabs + 1-line diff toggle
function initHeroShowcase() {
  const root = document.querySelector<HTMLElement>("[data-hero-showcase]");
  if (!root) return;

  const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-showcase-tab]")];
  const panels = [...root.querySelectorAll<HTMLElement>("[data-showcase-panel]")];

  const activateTab = (tabId: string) => {
    for (const tab of tabs) {
      const active = tab.dataset.showcaseTab === tabId;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    }
    for (const panel of panels) {
      const active = panel.dataset.showcasePanel === tabId;
      panel.hidden = !active;
      if (active) {
        window.requestAnimationFrame(() => drawDiagramsIn(panel));
      }
    }
  };

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const id = tab.dataset.showcaseTab;
      if (id) activateTab(id);
    });
  }

  for (const toggle of root.querySelectorAll<HTMLInputElement>("[data-diff-toggle]")) {
    toggle.addEventListener("change", () => {
      const panel = toggle.closest<HTMLElement>("[data-showcase-panel]");
      if (!panel) return;
      const showAfter = toggle.checked;
      for (const el of panel.querySelectorAll<HTMLElement>("[data-diff-variant='after']")) {
        el.hidden = !showAfter;
      }
      for (const el of panel.querySelectorAll<HTMLElement>("[data-diff-variant='before']")) {
        el.hidden = showAfter;
      }
      window.requestAnimationFrame(() => drawDiagramsIn(panel));
    });
  }

  const firstPanel = panels.find((p) => !p.hidden);
  if (firstPanel) {
    window.requestAnimationFrame(() => drawDiagramsIn(firstPanel));
  }
}

// 3. 40-Block Manifest Explorer filter & search
function initBlockExplorer() {
  const root = document.querySelector<HTMLElement>("[data-block-explorer]");
  if (!root) return;

  const filterButtons = [
    ...root.querySelectorAll<HTMLButtonElement>("[data-pack-filter]"),
  ];
  const searchInput = root.querySelector<HTMLInputElement>("[data-block-search]");
  const cards = [...root.querySelectorAll<HTMLElement>(".block-chip-card")];

  let activePack = "all";

  const applyFilter = () => {
    const query = (searchInput?.value ?? "").trim().toLowerCase();
    for (const card of cards) {
      const packOk = activePack === "all" || card.dataset.pack === activePack;
      const text = card.dataset.search ?? "";
      const queryOk = !query || text.includes(query);
      card.hidden = !(packOk && queryOk);
    }
  };

  for (const btn of filterButtons) {
    btn.addEventListener("click", () => {
      activePack = btn.dataset.packFilter ?? "all";
      for (const b of filterButtons) {
        b.classList.toggle("is-active", b === btn);
      }
      applyFilter();
    });
  }

  searchInput?.addEventListener("input", applyFilter);
}

// 4. Copy code buttons
function initCopyButtons() {
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-copy-target]")) {
    btn.addEventListener("click", async () => {
      const container = btn.closest(".code-panel, .doc-code-wrap");
      const code = container?.querySelector("pre code");
      if (!code) return;
      const text = code.textContent ?? "";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return;
      }
      const labelEl = btn.querySelector("span") ?? btn;
      const original = labelEl.textContent ?? "";
      const copiedText =
        btn.dataset.copiedLabel ??
        (document.body.dataset.locale === "en" ? "Copied" : "コピー済み");
      labelEl.textContent = copiedText;
      btn.classList.add("is-copied");
      window.setTimeout(() => {
        labelEl.textContent = original;
        btn.classList.remove("is-copied");
      }, 1600);
    });
  }
}

// 5. Docs TOC scrollspy
function initDocsTocSpy() {
  const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>(".doc-toc a")];
  if (tocLinks.length === 0) return;

  const targets = tocLinks
    .map((link) => {
      const id = link.getAttribute("href")?.slice(1);
      return id ? { link, el: document.getElementById(id) } : null;
    })
    .filter((x): x is { link: HTMLAnchorElement; el: HTMLElement } => Boolean(x?.el));

  if (targets.length === 0 || typeof IntersectionObserver === "undefined") return;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.id;
        for (const item of targets) {
          item.link.classList.toggle("is-active", item.el.id === id);
        }
      }
    },
    { rootMargin: "-80px 0px -70% 0px" },
  );

  for (const item of targets) observer.observe(item.el);
}

// 6. Docs collapsible left/right sidebars & Markdown / Jiku / .jiku view switcher
function initDocsControls() {
  const shell = document.querySelector<HTMLElement>("[data-docs-shell]");
  if (!shell) return;

  const sidebarBtn = shell.querySelector<HTMLButtonElement>("[data-toggle-sidebar]");
  const tocBtn = shell.querySelector<HTMLButtonElement>("[data-toggle-toc]");
  const SIDEBAR_KEY = "jiku-docs-hide-sidebar";
  const TOC_KEY = "jiku-docs-hide-toc";
  const VIEW_KEY = "jiku-docs-view";

  const safeGet = (key: string): string | null => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const safeSet = (key: string, val: string) => {
    try {
      window.localStorage.setItem(key, val);
    } catch {
      // ignore storage errors
    }
  };

  const applySidebar = (hidden: boolean) => {
    shell.dataset.hideSidebar = hidden ? "true" : "false";
    if (sidebarBtn) {
      sidebarBtn.setAttribute("aria-expanded", String(!hidden));
      sidebarBtn.classList.toggle("is-collapsed", hidden);
    }
  };

  const applyToc = (hidden: boolean) => {
    shell.dataset.hideToc = hidden ? "true" : "false";
    if (tocBtn) {
      tocBtn.setAttribute("aria-expanded", String(!hidden));
      tocBtn.classList.toggle("is-collapsed", hidden);
    }
  };

  const savedSidebar = safeGet(SIDEBAR_KEY);
  const initialHideSidebar =
    savedSidebar !== null ? savedSidebar === "true" : window.innerWidth <= 960;
  applySidebar(initialHideSidebar);

  const savedToc = safeGet(TOC_KEY);
  applyToc(savedToc === "true");

  sidebarBtn?.addEventListener("click", () => {
    const nextHidden = shell.dataset.hideSidebar !== "true";
    applySidebar(nextHidden);
    safeSet(SIDEBAR_KEY, String(nextHidden));
  });

  tocBtn?.addEventListener("click", () => {
    const nextHidden = shell.dataset.hideToc !== "true";
    applyToc(nextHidden);
    safeSet(TOC_KEY, String(nextHidden));
  });

  // 3-mode view switcher: markdown | jiku | source
  const viewTabs = [...shell.querySelectorAll<HTMLButtonElement>("[data-doc-view-tab]")];
  const viewPanels = [...shell.querySelectorAll<HTMLElement>("[data-doc-view-panel]")];
  const validViews = new Set(["markdown", "jiku", "source"]);

  const applyView = (view: string, persist: boolean) => {
    const nextView = validViews.has(view) ? view : "markdown";
    shell.dataset.docView = nextView;
    for (const tab of viewTabs) {
      const active = tab.dataset.docViewTab === nextView;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    }
    for (const panel of viewPanels) {
      const active = panel.dataset.docViewPanel === nextView;
      panel.hidden = !active;
      if (active && nextView === "jiku") {
        window.requestAnimationFrame(() => drawDiagramsIn(panel));
      }
    }
    if (persist) {
      safeSet(VIEW_KEY, nextView);
      const url = new URL(window.location.href);
      if (nextView === "markdown") url.searchParams.delete("view");
      else url.searchParams.set("view", nextView);
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const paramView = new URLSearchParams(window.location.search).get("view");
  const initialView =
    paramView && validViews.has(paramView)
      ? paramView
      : (safeGet(VIEW_KEY) ?? "markdown");
  applyView(initialView, false);

  for (const tab of viewTabs) {
    tab.addEventListener("click", () => {
      const target = tab.dataset.docViewTab;
      if (target) applyView(target, true);
    });
  }

  for (const btn of shell.querySelectorAll<HTMLButtonElement>("[data-switch-doc-view]")) {
    btn.addEventListener("click", () => {
      const target = btn.dataset.switchDocView;
      if (target) applyView(target, true);
    });
  }
}

// 7. Delayed site-wide navigation loader for same-origin page transitions
function initNavigationLoader() {
  const pill = document.getElementById("site-nav-loader");
  if (!pill) return;

  let timer: number | undefined;

  const hide = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
    pill.removeAttribute("data-visible");
    pill.hidden = true;
  };

  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>("a[href]");
    if (!link) return;
    if (link.target && link.target !== "_self") return;
    if (link.hasAttribute("download")) return;

    let dest: URL;
    try {
      dest = new URL(link.href, window.location.href);
    } catch {
      return;
    }
    if (dest.origin !== window.location.origin) return;
    if (
      dest.pathname === window.location.pathname &&
      dest.search === window.location.search
    ) {
      return;
    }

    hide();
    timer = window.setTimeout(() => {
      pill.hidden = false;
      window.requestAnimationFrame(() => {
        pill.dataset.visible = "true";
      });
    }, 140);
  });

  window.addEventListener("pageshow", hide);
  window.addEventListener("pagehide", hide);
  window.addEventListener("hashchange", hide);
}

function bootstrap() {
  initMobileMenu();
  initHeroShowcase();
  initBlockExplorer();
  initCopyButtons();
  initDocsTocSpy();
  initDocsControls();
  initNavigationLoader();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
} else {
  bootstrap();
}
