/**
 * Lightweight zero-dependency client script for jiku-lang.com:
 * - Mobile header menu drawer toggle
 * - Homepage interactive Live Split Showcase (tabs + Before/After toggle)
 * - Quick Start command console tab switcher
 * - Code copy buttons with clean raw source extraction & visual feedback
 */
function setupMobileMenu(): void {
  const toggle = document.getElementById("mobile-menu-toggle");
  const drawer = document.getElementById("mobile-nav-drawer");
  if (!toggle || !drawer) return;

  const setOpen = (open: boolean) => {
    toggle.setAttribute("aria-expanded", String(open));
    drawer.hidden = !open;
  };

  toggle.addEventListener("click", () => {
    const isOpen = toggle.getAttribute("aria-expanded") === "true";
    setOpen(!isOpen);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !drawer.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
}

function setupHeroShowcase(): void {
  const roots = document.querySelectorAll<HTMLElement>("[data-showcase-root]");
  for (const root of roots) {
    const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-showcase-tab]")];
    const panels = [...root.querySelectorAll<HTMLElement>("[data-showcase-panel]")];

    const activateTab = (id: string) => {
      for (const tab of tabs) {
        const active = tab.dataset.showcaseTab === id;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", String(active));
      }
      for (const panel of panels) {
        panel.hidden = panel.dataset.showcasePanel !== id;
      }
    };

    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        if (tab.dataset.showcaseTab) activateTab(tab.dataset.showcaseTab);
      });
    }

    for (const panel of panels) {
      const variantBtns = [...panel.querySelectorAll<HTMLButtonElement>("[data-variant-btn]")];
      const variantPanels = [...panel.querySelectorAll<HTMLElement>("[data-variant-panel]")];
      for (const btn of variantBtns) {
        btn.addEventListener("click", () => {
          const key = btn.dataset.variantBtn;
          if (!key) return;
          for (const b of variantBtns) {
            const active = b.dataset.variantBtn === key;
            b.classList.toggle("is-active", active);
            b.setAttribute("aria-pressed", String(active));
          }
          for (const vp of variantPanels) {
            vp.hidden = vp.dataset.variantPanel !== key;
          }
        });
      }
    }
  }
}

function setupQuickStartTabs(): void {
  const roots = document.querySelectorAll<HTMLElement>("[data-qs-root]");
  for (const root of roots) {
    const tabs = [...root.querySelectorAll<HTMLButtonElement>("[data-qs-tab]")];
    const panels = [...root.querySelectorAll<HTMLElement>("[data-qs-panel]")];
    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        const id = tab.dataset.qsTab;
        if (!id) return;
        for (const t of tabs) {
          const active = t.dataset.qsTab === id;
          t.classList.toggle("is-active", active);
          t.setAttribute("aria-selected", String(active));
        }
        for (const p of panels) {
          p.hidden = p.dataset.qsPanel !== id;
        }
      });
    }
  }
}

function readCopySource(btn: HTMLButtonElement): string {
  if (typeof btn.dataset.copyText === "string" && btn.dataset.copyText.length > 0) {
    return btn.dataset.copyText;
  }
  const container = btn.closest(".code-frame, .showcase-code-pane, .diff-code-pane, .qs-panel");
  const code = container?.querySelector("code");
  if (!code) return "";
  const lines = code.querySelectorAll<HTMLElement>(".jk-code-text");
  if (lines.length > 0) {
    return [...lines].map((el) => el.textContent ?? "").join("\n");
  }
  return code.textContent ?? "";
}

function setupCopyButtons(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>(".copy-btn");
  for (const btn of buttons) {
    btn.addEventListener("click", async () => {
      const code = readCopySource(btn);
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        const label = btn.querySelector("span");
        const prev = label?.textContent ?? "";
        const copiedText = btn.dataset.copiedLabel ?? "Copied";
        btn.classList.add("is-copied");
        if (label) label.textContent = copiedText;
        window.setTimeout(() => {
          btn.classList.remove("is-copied");
          if (label) label.textContent = prev;
        }, 1600);
      } catch {
        // Clipboard API unavailable in insecure context
      }
    });
  }
}

function setupShipping(): void {
  const data = document.querySelector<HTMLElement>("[data-shipping]")?.dataset.shipping;
  if (!data) return;
  const prices: [string, string][][] = JSON.parse(data);
  const tier = document.querySelector<HTMLSelectElement>("#tier")!;
  const total = document.querySelector<HTMLInputElement>("#order-total")!;
  const badge = document.getElementById("fee-change")!;
  const ja = document.documentElement.lang === "ja";
  const update = () => {
    const [oldFee, newFee] = prices[tier.selectedIndex]![total.valueAsNumber - Number(total.min)]!;
    document.getElementById("total-label")!.textContent = "$" + total.value;
    total.setAttribute("aria-valuetext", "$" + total.value);
    document.getElementById("old-fee")!.textContent = oldFee;
    document.getElementById("new-fee")!.textContent = newFee;
    badge.textContent = oldFee === newFee ? (ja ? "変更なし" : "Unchanged") : (ja ? "変更あり" : "Changed");
    badge.classList.toggle("same", oldFee === newFee);
  };
  tier.addEventListener("change", update);
  total.addEventListener("input", update);
  update();
}

function setupChangeExamples(): void {
  const repair = document.querySelector<HTMLButtonElement>("#demo-guard .repair-next");
  if (repair) {
    const labels: string[] = JSON.parse(repair.dataset.steps!);
    const stages = document.querySelectorAll<HTMLElement>("#demo-guard [data-stage]");
    let current = 0;
    repair.addEventListener("click", () => {
      current = (current + 1) % stages.length;
      stages.forEach((stage, index) => { stage.hidden = index !== current; });
      repair.textContent = labels[current]!;
    });
  }
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-demo]");
  const panels = document.querySelectorAll<HTMLElement>("[data-example]");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      for (const item of buttons) item.setAttribute("aria-pressed", String(item === button));
      for (const panel of panels) panel.hidden = panel.id !== button.getAttribute("aria-controls");
    });
  }
  for (const panel of panels) {
    const toggle = panel.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!toggle) continue;
    const update = () => {
      panel.querySelector<HTMLElement>("[data-applied]")!.hidden = !toggle.checked;
      panel.querySelector<HTMLElement>("[data-original]")!.hidden = toggle.checked;
    };
    toggle.addEventListener("change", update);
    update();
  }
}

function setupPrReview(): void {
  const root = document.querySelector<HTMLElement>("#pr-review");
  if (!root) return;
  const fixes = [...root.querySelectorAll<HTMLInputElement>("input")];
  const run = root.querySelector<HTMLButtonElement>("[data-pr-run]")!;
  const results = root.querySelectorAll<HTMLElement>("[data-pr-result]");
  const selected = () => fixes.reduce((mask, item) => item.checked ? mask | Number(item.value) : mask, 0);
  let applied = 0;
  const update = () => {
    applied = selected();
    results.forEach(result => { result.hidden = Number(result.dataset.prResult) !== applied; });
    run.disabled = true;
  };
  fixes.forEach(input => input.addEventListener("change", () => { run.disabled = applied === selected(); }));
  run.addEventListener("click", update);
  root.querySelector("[data-pr-reset]")!.addEventListener("click", () => {
    fixes.forEach(input => { input.checked = false; });
    update();
  });
}

function initSite(): void {
  setupPrReview();
  setupChangeExamples();
  setupShipping();
  setupMobileMenu();
  setupHeroShowcase();
  setupQuickStartTabs();
  setupCopyButtons();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSite);
  } else {
    initSite();
  }
}
