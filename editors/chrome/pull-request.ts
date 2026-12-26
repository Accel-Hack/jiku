import { comparisonSources, previewSource, GitHubError } from "./github";
import { displayedFile } from "./whole-file";
import { renderPreview, showStatus } from "./preview";
import type { Preview, PreviewRequest, ViewOptions } from "./worker";

const controls = new Map<HTMLElement, HTMLElement>();
let dialog: HTMLDialogElement | undefined;

async function openFile(mode: "preview" | "diff", actions: HTMLElement, file: string, previous: string, options: ViewOptions) {
  dialog?.close();
  const ja = options.locale === "ja";
  const modal = document.createElement("dialog");
  dialog = modal;
  modal.id = "jiku-diff";
  modal.setAttribute("aria-label", "Jiku · " + file);
  const toolbar = document.createElement("div");
  const path = document.createElement("strong");
  path.textContent = file;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn btn-sm";
  close.textContent = ja ? "GitHub の差分に戻る" : "Back to GitHub diff";
  close.onclick = () => modal.close();
  toolbar.append(path, close);
  const panel = document.createElement("div");
  const shadow = panel.attachShadow({ mode: "open" });
  modal.append(toolbar, panel);
  document.body.append(modal);
  const controller = new AbortController();
  modal.onclose = () => {
    controller.abort();
    modal.remove();
    if (dialog === modal) dialog = undefined;
  };
  showStatus(shadow, ja ? "仕様を読み込み中…" : "Loading specification…");
  modal.showModal();
  let rendering = false;
  try {
    const whole = displayedFile(actions);
    let request: PreviewRequest;
    if (mode === "diff") {
      const comparison = whole ? {
        file, before: whole.removed ? whole.source : null, after: whole.removed ? null : whole.source,
      } : await comparisonSources(file, previous, controller.signal);
      request = { comparison, ...options };
    } else {
      const { source, commit, removed } = whole ? { ...whole, commit: undefined }
        : await previewSource(file, previous, controller.signal);
      const revision = document.createElement("code");
      const side = removed ? (ja ? "削除前" : "Before deletion") : (ja ? "変更後" : "After");
      revision.textContent = side + " · " + (commit?.slice(0, 7) ?? (ja ? "PR の差分から表示" : "From PR diff"));
      path.append(revision);
      request = { source, ...options };
    }
    if (!modal.open) return;
    rendering = true;
    const preview = await chrome.runtime.sendMessage<PreviewRequest, Preview | null>(request);
    if (!preview) throw new Error("Comparison unavailable");
    if (modal.open) renderPreview(shadow, preview, request);
  } catch (error) {
    if (!modal.open) return;
    if (rendering) {
      showStatus(shadow, ja ? "Jiku のプレビューを作成できませんでした。ページを再読み込みしてください。"
        : "Jiku could not render the preview. Reload this page and try again.");
    } else {
      const reason = error instanceof GitHubError ? error.reason(ja) : (ja ? "GitHub への接続に失敗しました。" : "Could not connect to GitHub.");
      showStatus(shadow, ja ? reason + " ファイル全体を取得できませんでした。差分を展開するか、GitHub の「View file」から Jiku タブを開いてください。"
        : reason + " Could not load the whole file. Expand the diff or open the Jiku tab from GitHub’s View file menu.");
    }
  }
}

export function clearPullRequest() {
  dialog?.close();
  for (const button of controls.values()) button.remove();
  controls.clear();
}

const fileHeader = [
  ".js-file-header[data-path]", '[data-testid="diff-file-header"]', '[data-testid="file-header"]',
  '[data-testid="diff-file-header-container"]', '[data-testid="diff-file"] h3', '[id^="diff-"] h3',
].join(",");
const pathContainer = "[data-file-path], [data-tagsearch-path], [data-path]";
const ignore = 'file-tree, file-filter, nav, [role="tree"], [role="treeitem"], [role="menuitem"], .markdown-body, #jiku-diff, .jiku-file-actions';
const skip = "script, style, pre, table, svg, textarea, [role=grid], .sr-only, " + ignore;
const isJiku = /[^/]\.jiku$/i;

// Signed-in Changes can render the path as plain, sometimes split, spans.
// Skip diff lines, review comments and the sidebar when matching visible paths.
function fileNames() {
  const files = new Map<HTMLElement, string>();
  const add = (node: HTMLElement, label: string) => {
    let header = node.closest<HTMLElement>(fileHeader) ?? node.closest<HTMLElement>("h3, a, button") ?? node;
    for (let outer = header.parentElement?.closest<HTMLElement>(fileHeader); outer;
      outer = header.parentElement?.closest<HTMLElement>(fileHeader)) header = outer;
    if (files.has(header)) return;
    const container = node.closest<HTMLElement>(pathContainer);
    const path = container?.dataset.filePath ?? container?.dataset.tagsearchPath ?? container?.dataset.path;
    const title = node.getAttribute("title");
    const file = path && isJiku.test(path) ? path : title && isJiku.test(title) ? title : label;
    if (isJiku.test(file)) files.set(header, file);
  };

  for (const header of document.querySelectorAll<HTMLElement>(fileHeader)) {
    if (header.closest(ignore) || header.parentElement?.closest(fileHeader)) continue;
    const name = header.querySelector<HTMLElement>('[data-testid="file-name"], a[href*="#diff-"], [title$=".jiku" i]');
    const title = name?.getAttribute("title");
    add(header, title && isJiku.test(title) ? title : "");
  }

  const tree = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, node => {
    if (node instanceof Element) {
      if (node.matches(skip)) return NodeFilter.FILTER_REJECT;
      if (node instanceof HTMLElement && isJiku.test(node.title)) return NodeFilter.FILTER_ACCEPT;
      return NodeFilter.FILTER_SKIP;
    }
    return /\.jiku\s*$/i.test(node.nodeValue ?? "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
  for (let node = tree.nextNode(); node; node = tree.nextNode()) {
    let name = node instanceof HTMLElement ? node : node.parentElement!;
    // Include directory spans while stopping at the first sibling control.
    while (name.parentElement && !name.matches("h3, a, button, [title], [role=heading]") &&
      !name.parentElement.querySelector(":scope > button, :scope > svg") &&
      /\.jiku\s*$/i.test(name.parentElement.textContent) && !name.parentElement.matches("main, body, react-app")) {
      name = name.parentElement;
    }
    const text = name.textContent.trim();
    let label = isJiku.test(text) ? text : node.nodeValue?.trim() ?? "";
    // A copy button can be a sibling of both the directory and the basename.
    for (let prev = name.previousElementSibling; prev?.matches("span, bdi"); prev = prev.previousElementSibling) {
      const directory = prev.textContent.trim();
      if (!directory.endsWith("/")) break;
      label = directory + label;
    }
    add(name, label);
  }
  return files;
}

// The dialog leaves native diff rows and inline comments in place.
export function updatePullRequest(options: () => ViewOptions) {
  const files = fileNames();
  for (const [header, actions] of controls) {
    if (!actions.isConnected || !files.has(header)) {
      actions.remove();
      controls.delete(header);
    }
  }
  for (const [header, file] of files) {
    const container = header.closest<HTMLElement>(pathContainer);
    const existing = controls.get(header);
    if (existing?.dataset.jikuPath === file) continue;
    existing?.remove();
    controls.delete(header);
    const previous = container?.dataset.previousPath ?? container?.dataset.oldPath ?? file;
    const actions = document.createElement("span");
    actions.className = "jiku-file-actions";
    actions.dataset.jikuPath = file;
    const ja = options().locale === "ja";
    for (const mode of ["preview", "diff"] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `btn btn-sm jiku-${mode}-button`;
      button.dataset.jikuFile = file;
      button.textContent = mode === "preview"
        ? (ja ? "Jiku で表示" : "Jiku preview")
        : (ja ? "Jiku 差分" : "Jiku diff");
      button.setAttribute("aria-haspopup", "dialog");
      button.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        void openFile(mode, actions, file, previous, options());
      };
      actions.append(button);
    }
    const title = header.querySelector(".file-info, h3, [role=heading]");
    if (!header.matches(fileHeader) || header.matches("a, h3, button")) header.after(actions);
    else if (title) title.after(actions);
    else header.append(actions);
    controls.set(header, actions);
  }
}
