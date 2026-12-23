/**
 * Browser client for `jiku studio` (zero React, zero framework dependencies).
 * Mounts `<jiku-spec-editor>` over the local loopback Studio API with
 * per-session CSRF token authentication, workspace file tree, and atomic saves.
 */
import {
  registerJikuEditorElements,
  type JikuSpecChangeDetail,
  type JikuSpecEditorElement,
  type JikuSpecSaveDetail,
} from "@jiku-lang/jiku/editor-elements";
import { initJikuWasm } from "@jiku-lang/jiku/wasm";

type StudioFileEntry = {
  path: string;
  kind: "jiku" | "markdown";
  blocks?: number;
};

type StudioFilesResponse = {
  rootName: string;
  files: StudioFileEntry[];
};

type StudioFileResponse = {
  path: string;
  source: string;
  baselineSource: string | null;
};

function esc(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getMeta(name: string): string {
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "";
}

async function bootStudio(): Promise<void> {
  const app = document.getElementById("jiku-studio-app");
  if (!app) return;

  const token = getMeta("jiku-studio-token");
  let locale: "ja" | "en" = getMeta("jiku-studio-locale") === "ja" ? "ja" : "en";
  let theme: "light" | "dark" =
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";

  const statusBanner = document.getElementById("studio-status");
  const showToast = (message: string, tone: "ok" | "error" | "info" = "info") => {
    const toast = document.getElementById("studio-toast");
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.tone = tone;
    toast.hidden = false;
    window.clearTimeout(Number(toast.dataset.timer ?? "0"));
    const id = window.setTimeout(() => {
      toast.hidden = true;
    }, 3200);
    toast.dataset.timer = String(id);
  };

  try {
    await initJikuWasm("/assets/jiku_wasm.wasm");
    registerJikuEditorElements();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (statusBanner) statusBanner.textContent = `WASM init failed: ${msg}`;
    return;
  }

  let files: StudioFileEntry[] = [];
  let rootName = "workspace";
  let activePath: string | null = null;
  let dirty = false;
  let filterQuery = "";
  let editorEl: JikuSpecEditorElement | null = null;

  const t = (ja: string, en: string) => (locale === "ja" ? ja : en);

  const applyTheme = () => {
    document.documentElement.dataset.theme = theme;
    if (editorEl) editorEl.setAttribute("theme", theme);
    const themeBtn = document.getElementById("studio-theme-btn");
    if (themeBtn) themeBtn.textContent = theme === "dark" ? "☀ Light" : "☾ Dark";
  };

  const applyLocale = () => {
    if (editorEl) editorEl.setAttribute("locale", locale);
    const langBtn = document.getElementById("studio-lang-btn");
    if (langBtn) langBtn.textContent = locale === "ja" ? "EN" : "日本語";
    const filterInput = document.getElementById("studio-filter") as HTMLInputElement | null;
    if (filterInput) filterInput.placeholder = t("ファイルを絞り込み...", "Filter specs...");
    const newBtn = document.getElementById("studio-new-btn");
    if (newBtn) newBtn.textContent = t("+ 新規作成", "+ New Spec");
  };

  const renderFileList = () => {
    const listEl = document.getElementById("studio-file-list");
    const countEl = document.getElementById("studio-file-count");
    const rootEl = document.getElementById("studio-root-name");
    if (rootEl) rootEl.textContent = rootName;
    if (!listEl) return;

    const q = filterQuery.trim().toLowerCase();
    const visible = q ? files.filter((f) => f.path.toLowerCase().includes(q)) : files;
    if (countEl) countEl.textContent = String(visible.length);

    if (visible.length === 0) {
      listEl.innerHTML = `<div class="st-empty-list">${esc(
        t("該当する .jiku / Markdown 仕様ファイルがありません。", "No matching .jiku or Markdown spec files."),
      )}</div>`;
      return;
    }

    listEl.innerHTML = visible
      .map((f) => {
        const isActive = f.path === activePath;
        const badge = f.kind === "markdown" ? ".md" : ".jiku";
        const dirtyDot = isActive && dirty ? `<span class="st-dirty-dot" title="unsaved">●</span>` : "";
        return `<button type="button" class="st-file-item${isActive ? " is-active" : ""}" data-file-path="${esc(f.path)}">
          <span class="st-file-name">${esc(f.path)}</span>
          <span class="st-file-meta">${dirtyDot}<span class="st-kind">${badge}</span></span>
        </button>`;
      })
      .join("");
  };

  const loadFiles = async () => {
    const res = await fetch("/api/files");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as StudioFilesResponse;
    files = data.files;
    rootName = data.rootName;
    renderFileList();
  };

  const saveSource = async (path: string, source: string) => {
    const res = await fetch("/api/file", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Jiku-Studio-Token": token,
      },
      body: JSON.stringify({ path, source }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(errJson.error ?? `Save failed (${res.status})`, "error");
      return;
    }
    dirty = false;
    renderFileList();
    showToast(t(`保存しました: ${path}`, `Saved: ${path}`), "ok");
  };

  const openFile = async (path: string) => {
    const mainEl = document.getElementById("studio-main");
    if (!mainEl) return;
    const res = await fetch(`/api/file?path=${encodeURIComponent(path)}`);
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(errJson.error ?? `Failed to load ${path}`, "error");
      return;
    }
    const data = (await res.json()) as StudioFileResponse;
    activePath = data.path;
    dirty = false;

    editorEl = document.createElement("jiku-spec-editor") as JikuSpecEditorElement;
    editorEl.setAttribute("locale", locale);
    editorEl.setAttribute("theme", theme);
    editorEl.setAttribute("file-path", data.path);
    editorEl.setAttribute("mode", "visual");
    editorEl.baselineSource = data.baselineSource ?? undefined;
    editorEl.source = data.source;

    editorEl.addEventListener("jiku-change", (event: Event) => {
      const detail = (event as CustomEvent<JikuSpecChangeDetail>).detail;
      if (!detail) return;
      if (dirty !== detail.dirty) {
        dirty = detail.dirty;
        renderFileList();
      }
    });
    editorEl.addEventListener("jiku-save", (event: Event) => {
      const detail = (event as CustomEvent<JikuSpecSaveDetail>).detail;
      if (!detail || !activePath) return;
      void saveSource(activePath, detail.source);
    });

    mainEl.replaceChildren(editorEl);
    renderFileList();
  };

  app.innerHTML = `
    <header class="st-header">
      <div class="st-brand">
        <span class="st-logo">Jiku</span>
        <span class="st-sub">Studio</span>
        <span id="studio-root-name" class="st-root-pill">workspace</span>
      </div>
      <div class="st-header-actions">
        <button type="button" id="studio-new-btn" class="st-btn is-primary"></button>
        <button type="button" id="studio-lang-btn" class="st-btn"></button>
        <button type="button" id="studio-theme-btn" class="st-btn"></button>
      </div>
    </header>
    <div id="studio-new-bar" class="st-new-bar" hidden>
      <input id="studio-new-path" class="st-input" type="text" placeholder="specs/shipping.jiku"/>
      <select id="studio-new-tpl" class="st-input">
        <option value="decision_table">decision_table</option>
        <option value="state_transitions">state_transitions</option>
        <option value="permission_matrix">permission_matrix</option>
      </select>
      <button type="button" id="studio-create-confirm" class="st-btn is-primary">Create</button>
      <button type="button" id="studio-create-cancel" class="st-btn">Cancel</button>
    </div>
    <div class="st-layout">
      <aside class="st-sidebar">
        <div class="st-sidebar-head">
          <input id="studio-filter" class="st-input" type="search"/>
          <span id="studio-file-count" class="st-count">0</span>
        </div>
        <div id="studio-file-list" class="st-file-list"></div>
      </aside>
      <main id="studio-main" class="st-main">
        <div class="st-placeholder">${esc(t("左の一覧から仕様ファイルを選択してください。", "Select a spec file from the sidebar to start editing."))}</div>
      </main>
    </div>
    <div id="studio-toast" class="st-toast" role="status" aria-live="polite" hidden></div>
  `;

  applyTheme();
  applyLocale();

  document.getElementById("studio-theme-btn")?.addEventListener("click", () => {
    theme = theme === "dark" ? "light" : "dark";
    applyTheme();
  });

  document.getElementById("studio-lang-btn")?.addEventListener("click", () => {
    locale = locale === "ja" ? "en" : "ja";
    applyLocale();
    renderFileList();
  });

  document.getElementById("studio-filter")?.addEventListener("input", (ev) => {
    filterQuery = (ev.target as HTMLInputElement).value;
    renderFileList();
  });

  const newBar = document.getElementById("studio-new-bar") as HTMLDivElement;
  const newPathInput = document.getElementById("studio-new-path") as HTMLInputElement;
  const newTplSelect = document.getElementById("studio-new-tpl") as HTMLSelectElement;

  document.getElementById("studio-new-btn")?.addEventListener("click", () => {
    newBar.hidden = !newBar.hidden;
    if (!newBar.hidden) newPathInput.focus();
  });

  document.getElementById("studio-create-cancel")?.addEventListener("click", () => {
    newBar.hidden = true;
  });

  document.getElementById("studio-create-confirm")?.addEventListener("click", async () => {
    const rawPath = newPathInput.value.trim();
    if (!rawPath) return;
    const res = await fetch("/api/new", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Jiku-Studio-Token": token,
      },
      body: JSON.stringify({ path: rawPath, template: newTplSelect.value }),
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(errJson.error ?? `Create failed (${res.status})`, "error");
      return;
    }
    const created = (await res.json()) as { path: string };
    newBar.hidden = true;
    newPathInput.value = "";
    await loadFiles();
    await openFile(created.path);
    showToast(t(`作成しました: ${created.path}`, `Created: ${created.path}`), "ok");
  });

  document.getElementById("studio-file-list")?.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-file-path]");
    const path = btn?.dataset.filePath;
    if (!path || path === activePath) return;
    void openFile(path);
  });

  window.addEventListener("keydown", (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "s") {
      ev.preventDefault();
      if (!activePath || !editorEl) return;
      const state = editorEl.getState();
      if (!state || !state.valid) {
        showToast(t("エラーがあるため保存できません。", "Fix diagnostics before saving."), "error");
        return;
      }
      void saveSource(activePath, state.source);
    }
  });

  try {
    await loadFiles();
    const first = files[0];
    if (first) {
      await openFile(first.path);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showToast(msg, "error");
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void bootStudio());
  } else {
    void bootStudio();
  }
}
