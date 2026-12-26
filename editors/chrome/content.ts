import { blobSource } from "./github";
import { clearPullRequest, updatePullRequest } from "./pull-request";
import { renderPreview, showStatus } from "./preview";
import type { Preview, PreviewRequest } from "./worker";

const locale = navigator.language.startsWith("ja") ? "ja" : "en";
const darkMode = matchMedia("(prefers-color-scheme: dark)");

function theme() {
  const { colorMode, darkTheme, lightTheme } = document.documentElement.dataset;
  const dark = colorMode === "auto" || !colorMode ? darkMode.matches : colorMode === "dark";
  const name = dark ? darkTheme ?? "dark" : lightTheme ?? "light";
  return name.startsWith("dark") ? "dark" : "light";
}

function readSource(section: HTMLElement): string | undefined {
  // GitHub's initial payload contains the entire file even when only a
  // viewport of lines has mounted. It can be stale on client-side navigation.
  const app = section.closest('react-app[app-name="code-view"]');
  const initialPath = app?.getAttribute("initial-path")?.split("?")[0];
  if (initialPath === location.pathname) {
    const data = app?.querySelector('script[data-target="react-app.embeddedData"]')?.textContent;
    if (data) {
      try {
        const source = blobSource(JSON.parse(data).payload);
        if (source !== undefined) return source;
      } catch {
        // Fall through to the current visible code.
      }
    }
  }

  const textarea = section.querySelector<HTMLTextAreaElement>("#read-only-cursor-text-area");
  if (textarea?.value) return textarea.value;

  const cells = Array.from(section.querySelectorAll<HTMLElement>('[data-testid="code-cell"], .react-file-line'));
  const count = document.querySelector('[data-testid="blob-size"]')?.textContent?.match(/([\d,]+) lines?\b/);
  if (count && Number(count[1]!.replaceAll(",", "")) !== cells.length) return;
  if (!cells.length || cells.some((cell, i) => cell.dataset.lineNumber && Number(cell.dataset.lineNumber) !== i + 1)) return;
  return cells.map(cell => cell.textContent).join("\n");
}

function mount(code: HTMLButtonElement, section: HTMLElement) {
  const codeItem = code.closest("li")!;
  const group = codeItem.parentElement!;

  // Match the current Primer segmented control without copying IDs, React
  // handlers, or the telemetry attributes attached to GitHub's own buttons.
  const item = document.createElement("li");
  item.id = "jiku-preview-tab";
  item.className = codeItem.className;
  item.dataset.component = "SegmentedControl.Button";
  const button = document.createElement("button");
  button.type = "button";
  button.className = code.className;
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-controls", "jiku-preview");
  const label = document.createElement("span");
  label.className = code.querySelector("span")?.className ?? "";
  const text = document.createElement("span");
  text.className = code.querySelector("[data-text]")?.className ?? "";
  text.dataset.text = text.textContent = "Jiku";
  label.append(text);
  button.append(label);
  item.append(button);
  group.append(item);

  const panel = document.createElement("div");
  panel.id = "jiku-preview";
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", "Jiku");
  panel.hidden = true;
  const shadow = panel.attachShadow({ mode: "open" });
  section.prepend(panel);

  function followFragment() {
    if (panel.hidden || !location.hash) return;
    let id: string;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = shadow.getElementById(id);
    if (target instanceof HTMLDetailsElement) {
      target.open = true;
      target.scrollIntoView({ block: "start" });
    }
  }
  window.addEventListener("hashchange", followFragment);
  let revision = 0;
  async function render() {
    const current = ++revision;
    const source = readSource(section);
    if (source === undefined) {
      showStatus(shadow, locale === "ja" ? "GitHub からファイル全文を読み取れませんでした。" : "GitHub did not display the entire file.");
      return;
    }
    const request: PreviewRequest = { source, theme: theme(), locale };
    showStatus(shadow, locale === "ja" ? "プレビューを作成中…" : "Loading preview…");
    try {
      const preview = await chrome.runtime.sendMessage<PreviewRequest, Preview | null>(request);
      if (current !== revision || !panel.isConnected) return;
      if (!preview) throw new Error("Preview unavailable");
      renderPreview(shadow, preview, request);
      followFragment();
    } catch {
      if (current !== revision) return;
      showStatus(shadow, locale === "ja" ? "プレビューを作成できませんでした。ページを再読み込みしてください。" : "Preview unavailable. Reload the page to try again.");
    }
  }

  // React can reuse the same toolbar when Code and Blame switch in place.
  // Capture the current selection on entry, not when the tab was mounted.
  let restoreSelection: (() => void) | undefined;
  function select(active: boolean) {
    if (active !== panel.hidden) return;
    if (active) {
      const selected = group.querySelector<HTMLButtonElement>('li[data-selected] button, button[aria-pressed="true"]');
      if (selected) {
        const nativeItem = selected.closest("li")!;
        const pressed = selected.getAttribute("aria-pressed");
        const marked = nativeItem.hasAttribute("data-selected");
        nativeItem.removeAttribute("data-selected");
        if (pressed !== null) selected.setAttribute("aria-pressed", "false");
        restoreSelection = () => {
          nativeItem.toggleAttribute("data-selected", marked);
          if (pressed !== null) selected.setAttribute("aria-pressed", pressed);
        };
      }
    } else {
      restoreSelection?.();
      restoreSelection = undefined;
    }
    item.toggleAttribute("data-selected", active);
    button.setAttribute("aria-pressed", String(active));
    panel.hidden = !active;
    section.toggleAttribute("data-jiku-preview-open", active);
    if (active) void render();
    else revision++;
  }

  function onClick(event: MouseEvent) {
    const target = event.target instanceof Element && event.target.closest("button");
    if (target) select(target === button);
  }
  group.addEventListener("click", onClick, true);
  const refreshTheme = () => {
    if (!panel.hidden) void render();
  };
  const colors = new MutationObserver(refreshTheme);
  colors.observe(document.documentElement, { attributeFilter: ["data-color-mode", "data-light-theme", "data-dark-theme"] });
  darkMode.addEventListener("change", refreshTheme);

  return {
    connected: () => code.isConnected && item.isConnected && panel.isConnected,
    close: () => select(false),
    remove() {
      select(false);
      colors.disconnect();
      window.removeEventListener("hashchange", followFragment);
      darkMode.removeEventListener("change", refreshTheme);
      group.removeEventListener("click", onClick, true);
      item.remove();
      panel.remove();
    },
  };
}

let view: ReturnType<typeof mount> | undefined;
function reconcile() {
  if (view?.connected()) return;
  view?.remove();
  view = undefined;
  const code = document.querySelector<HTMLButtonElement>('li button[data-telemetry-action="code_view.blob.select_code"]')
    ?? document.querySelector<HTMLButtonElement>('ul[aria-label="File view"] li button:has([data-text="Code"])')
    ?? document.querySelector<HTMLButtonElement>('ul[aria-label="File view"] li:first-child button');
  const section = document.querySelector<HTMLElement>('[data-telemetry-action="code_view.blob.region"] > section')
    ?? document.querySelector('.react-code-file-contents, [data-testid="code-cell"]')?.closest("section");
  if (code && section) view = mount(code, section);
}

// Content scripts only run once per document. Observe React replacements
// only while visiting a .jiku file, including entry from a directory listing.
const changes = new MutationObserver(reconcile);
let pending = 0;
function scheduleDiffUpdate() {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    updatePullRequest(() => ({ locale, theme: theme() }));
  });
}
// GitHub updates individual diff lines and comment controls while scrolling.
// Only rescan the headers for changes that can add or remove a path or action.
const diffs = new MutationObserver(records => {
  const marker = '.jiku-file-actions, [title$=".jiku" i], [data-path$=".jiku" i], [data-file-path$=".jiku" i], [data-tagsearch-path$=".jiku" i]';
  for (const change of records) {
    if (change.type !== "childList") {
      if (/\.jiku/i.test(change.oldValue ?? "") || /\.jiku/i.test(change.target.nodeValue ?? "") ||
          (change.target instanceof Element && change.target.matches(marker))) return scheduleDiffUpdate();
      continue;
    }
    for (const node of [...change.addedNodes, ...change.removedNodes]) {
      if (/\.jiku/i.test(node.textContent ?? "") ||
          (node instanceof Element && (node.matches(marker) || node.querySelector(marker)))) return scheduleDiffUpdate();
    }
  }
});
function disconnect() {
  changes.disconnect();
  diffs.disconnect();
  cancelAnimationFrame(pending);
  pending = 0;
}
function reset() {
  disconnect();
  clearPullRequest();
  view?.remove();
  view = undefined;
}

let currentPath = "";
function navigate() {
  if (currentPath !== location.pathname) reset();
  currentPath = location.pathname;
  if (/^\/[^/]+\/[^/]+\/pull\/\d+\/(?:changes|files)\/?$/.test(currentPath)) {
    diffs.observe(document.body, {
      childList: true, subtree: true, characterDataOldValue: true, attributeOldValue: true,
      attributeFilter: ["data-path", "data-file-path", "data-tagsearch-path", "title"],
    });
    scheduleDiffUpdate();
    return;
  }
  let path = currentPath;
  try { path = decodeURIComponent(path); } catch { /* Keep the literal path. */ }
  if (!/^\/[^/]+\/[^/]+\/(?:blob|blame)\/.+\/[^/]+\.jiku$/i.test(path)) return;
  changes.observe(document.body, { childList: true, subtree: true });
  reconcile();
  if (/^#L\d/.test(location.hash)) view?.close();
}
window.navigation?.addEventListener("currententrychange", navigate);
window.addEventListener("popstate", navigate);
document.addEventListener("turbo:load", navigate);
document.addEventListener("soft-nav:end", navigate);
// In isolated worlds the Navigation API may miss a React history update.
new MutationObserver(() => {
  if (currentPath !== location.pathname) navigate();
}).observe(document.head, { childList: true, subtree: true });
document.addEventListener("turbo:before-cache", reset);
navigate();
