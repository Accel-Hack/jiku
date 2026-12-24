/**
 * Shadow DOM stylesheet and documented CSS custom properties for
 * `@jiku-lang/jiku/editor-elements`. Any host application (ADeT X, React, Vue,
 * Svelte, plain HTML) can customize the visual editor by setting `--jiku-ed-*`
 * variables on `<jiku-block-editor>`, `<jiku-spec-editor>`, or `:root`.
 */

export const JIKU_EDITOR_THEME_TOKENS = [
  "--jiku-ed-bg",
  "--jiku-ed-surface",
  "--jiku-ed-surface-muted",
  "--jiku-ed-border",
  "--jiku-ed-border-strong",
  "--jiku-ed-text",
  "--jiku-ed-text-muted",
  "--jiku-ed-accent",
  "--jiku-ed-accent-bg",
  "--jiku-ed-accent-text",
  "--jiku-ed-ok",
  "--jiku-ed-ok-bg",
  "--jiku-ed-warn",
  "--jiku-ed-warn-bg",
  "--jiku-ed-error",
  "--jiku-ed-error-bg",
  "--jiku-ed-radius",
  "--jiku-ed-font",
  "--jiku-ed-mono",
] as const;

export const JIKU_EDITOR_CSS = `
:host {
  --jiku-ed-bg: #ffffff;
  --jiku-ed-surface: #f8fafc;
  --jiku-ed-surface-muted: #f1f5f9;
  --jiku-ed-border: #e2e8f0;
  --jiku-ed-border-strong: #94a3b8;
  --jiku-ed-text: #0f172a;
  --jiku-ed-text-muted: #64748b;
  --jiku-ed-accent: #1d4ed8;
  --jiku-ed-accent-bg: #eff6ff;
  --jiku-ed-accent-text: #ffffff;
  --jiku-ed-ok: #059669;
  --jiku-ed-ok-bg: #ecfdf5;
  --jiku-ed-warn: #b45309;
  --jiku-ed-warn-bg: #fffbeb;
  --jiku-ed-error: #dc2626;
  --jiku-ed-error-bg: #fef2f2;
  --jiku-ed-radius: 12px;
  --jiku-ed-font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --jiku-ed-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  display: block;
  box-sizing: border-box;
  font-family: var(--jiku-ed-font);
  color: var(--jiku-ed-text);
  font-size: 13px;
  line-height: 1.5;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  -webkit-font-smoothing: antialiased;
}

:host([theme="dark"]) {
  --jiku-ed-bg: #0f172a;
  --jiku-ed-surface: #162033;
  --jiku-ed-surface-muted: #1e293b;
  --jiku-ed-border: #293548;
  --jiku-ed-border-strong: #64748b;
  --jiku-ed-text: #f8fafc;
  --jiku-ed-text-muted: #94a3b8;
  --jiku-ed-accent: #60a5fa;
  --jiku-ed-accent-bg: #1e3a5f;
  --jiku-ed-accent-text: #0f172a;
  --jiku-ed-ok: #34d399;
  --jiku-ed-ok-bg: #064e3b;
  --jiku-ed-warn: #fbbf24;
  --jiku-ed-warn-bg: #451a03;
  --jiku-ed-error: #f87171;
  --jiku-ed-error-bg: #450a0a;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.je-shell {
  background: var(--jiku-ed-bg);
  border: 1px solid var(--jiku-ed-border);
  border-radius: var(--jiku-ed-radius);
  overflow: hidden;
  max-width: 100%;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

/* ── Top Header / Toolbar ── */
.je-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 16px;
  background: var(--jiku-ed-bg);
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-toolbar-left,
.je-toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.je-doc-title {
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--jiku-ed-text);
}

.je-title-input {
  font: inherit;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 3px 7px;
  margin-left: -7px;
  min-width: 140px;
  max-width: 280px;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.je-title-input:hover {
  background: var(--jiku-ed-surface);
}

.je-title-input:focus {
  background: var(--jiku-ed-bg);
  border-color: var(--jiku-ed-accent);
  outline: none;
}

.je-meta-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--jiku-ed-text-muted);
  background: var(--jiku-ed-surface-muted);
}

/* ── Badges & Status Dots ── */
.je-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 6px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 600;
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
  border: 1px solid transparent;
}

.je-badge.is-ok {
  background: var(--jiku-ed-ok-bg);
  color: var(--jiku-ed-ok);
}

.je-badge.is-warn {
  background: var(--jiku-ed-warn-bg);
  color: var(--jiku-ed-warn);
}

.je-badge.is-error {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--jiku-ed-text-muted);
}

.je-status-dot.is-ok {
  background: var(--jiku-ed-ok);
}

.je-status-dot.is-warn {
  background: var(--jiku-ed-warn);
}

.je-status-dot.is-error {
  background: var(--jiku-ed-error);
}

/* ── Buttons ── */
.je-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.je-btn svg {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  display: block;
}

.je-btn:hover:not(:disabled) {
  background: var(--jiku-ed-surface);
  border-color: var(--jiku-ed-border-strong);
}

.je-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.je-btn.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  padding: 0 8px;
}

.je-btn.is-ghost:hover:not(:disabled) {
  background: var(--jiku-ed-surface-muted);
  border-color: transparent;
  color: var(--jiku-ed-text);
}

.je-btn.is-primary {
  background: var(--jiku-ed-accent);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  background: var(--jiku-ed-accent);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-active {
  background: var(--jiku-ed-bg);
  border-color: transparent;
  color: var(--jiku-ed-text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.je-btn.is-danger:hover:not(:disabled) {
  background: var(--jiku-ed-error-bg);
  border-color: transparent;
  color: var(--jiku-ed-error);
}

.je-btn.is-sm {
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
}

/* Borderless Notion-like icon buttons (row/column actions) */
.je-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}

.je-icon-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}

.je-icon-btn:hover:not(:disabled) {
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text);
}

.je-icon-btn.is-danger:hover:not(:disabled) {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-icon-btn:disabled {
  opacity: 0.25;
  cursor: not-allowed;
}

.je-seg {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  gap: 2px;
  border-radius: 8px;
  background: var(--jiku-ed-surface-muted);
}

.je-seg .je-btn {
  height: 24px;
  border: 0;
  border-radius: 6px;
  padding: 0 9px;
  background: transparent;
  color: var(--jiku-ed-text-muted);
}

.je-seg .je-btn:hover:not(:disabled) {
  color: var(--jiku-ed-text);
  background: transparent;
}

.je-seg .je-btn.is-active {
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

/* ── Verification Status Strip (calm at rest, prominent only on findings/errors) ── */
.je-verify-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-surface);
  font-size: 12px;
}

.je-verify-bar.is-ok {
  background: var(--jiku-ed-surface);
}

.je-verify-bar.is-warn {
  background: var(--jiku-ed-warn-bg);
}

.je-verify-bar.is-error {
  background: var(--jiku-ed-error-bg);
}

.je-verify-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-verify-summary {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.je-verify-verdict {
  font-weight: 600;
  color: var(--jiku-ed-text);
  font-size: 12px;
}

.je-verify-bar.is-ok .je-verify-verdict {
  color: var(--jiku-ed-ok);
}

.je-verify-bar.is-warn .je-verify-verdict {
  color: var(--jiku-ed-warn);
}

.je-verify-bar.is-error .je-verify-verdict {
  color: var(--jiku-ed-error);
}

.je-verify-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.je-hash {
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
}

.je-diag-list {
  margin: 0;
  padding: 6px 0 2px;
  border-top: 1px solid color-mix(in srgb, var(--jiku-ed-border) 70%, transparent);
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.je-diag-list li {
  display: block;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 11.5px;
  line-height: 1.45;
}

.je-diag-list code {
  display: inline-block;
  font-family: var(--jiku-ed-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 5px;
  margin-right: 6px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.08);
}

.je-repairs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 2px;
}

.je-repair-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--jiku-ed-accent) 35%, transparent);
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-accent);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  max-width: 100%;
  white-space: normal;
  text-align: left;
  overflow-wrap: anywhere;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.je-repair-btn:hover {
  background: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

/* ── Block Tabs (clean Notion underline tabs) ── */
.je-block-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 0 14px;
  background: var(--jiku-ed-bg);
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-block-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.12s ease, border-color 0.12s ease;
}

.je-block-tab:hover {
  color: var(--jiku-ed-text);
}

.je-block-tab.is-active {
  color: var(--jiku-ed-text);
  border-bottom-color: var(--jiku-ed-accent);
  font-weight: 650;
}

.je-block-tab-id {
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
}

.je-block-tab.is-active .je-block-tab-id {
  color: var(--jiku-ed-accent);
}

/* ── Body & Split Layout ── */
.je-body {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}

.je-body > * {
  min-width: 0;
  max-width: 100%;
}

.je-split {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 14px;
  align-items: start;
}

@media (max-width: 820px) {
  .je-split {
    grid-template-columns: 1fr;
  }
}

.je-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-controls-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.je-field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 550;
  color: var(--jiku-ed-text-muted);
}

.je-input,
.je-select {
  font: inherit;
  font-size: 12px;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-bg);
  border: 1px solid var(--jiku-ed-border);
  border-radius: 7px;
  padding: 4px 8px;
  height: 28px;
  min-width: 0;
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}

.je-input:focus,
.je-select:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--jiku-ed-accent) 16%, transparent);
}

.je-input.is-mono {
  font-family: var(--jiku-ed-mono);
  font-size: 12px;
}

/* ── Notion-Grade Editable Table ── */
.je-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  background: var(--jiku-ed-bg);
}

.je-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.je-table th,
.je-table td {
  border-bottom: 1px solid var(--jiku-ed-border);
  border-right: 1px solid var(--jiku-ed-border);
  text-align: left;
  vertical-align: middle;
}

.je-table th:last-child,
.je-table td:last-child,
.je-table th:has(+ .je-ops-th),
.je-table td:has(+ .je-ops-td) {
  border-right: 0;
}

.je-table tbody tr:last-child td {
  border-bottom: 0;
}

.je-table thead th {
  background: var(--jiku-ed-surface);
  font-weight: 600;
  color: var(--jiku-ed-text);
  padding: 7px 10px;
  vertical-align: top;
}

.je-table thead th.je-num-th {
  width: 38px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-weight: 500;
  font-size: 11px;
  vertical-align: middle;
  padding: 6px;
}

.je-table thead th.je-arrow-th {
  width: 28px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-weight: 500;
  vertical-align: middle;
  padding: 6px 2px;
}

.je-table thead th.je-ops-th {
  width: 78px;
  padding: 6px;
  vertical-align: middle;
}

.je-table thead th.is-outcome,
.je-table thead th.is-outcome + th.je-ops-th {
  background: color-mix(in srgb, var(--jiku-ed-ok-bg) 52%, var(--jiku-ed-surface));
  box-shadow: inset 0 2px 0 color-mix(in srgb, var(--jiku-ed-ok) 65%, transparent);
}

.je-col-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 96px;
}

.je-col-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.je-col-name-input {
  width: 100%;
  min-width: 56px;
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 0;
  border-radius: 5px;
  padding: 2px 4px;
  margin-left: -4px;
  transition: background-color 0.12s ease, box-shadow 0.12s ease;
}

.je-col-name-input:hover {
  background: color-mix(in srgb, var(--jiku-ed-bg) 75%, transparent);
}

.je-col-name-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  box-shadow: inset 0 0 0 1.5px var(--jiku-ed-accent);
}

.je-col-domain-input {
  width: 100%;
  min-width: 72px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 450;
  color: var(--jiku-ed-text-muted);
  background: transparent;
  border: 0;
  border-radius: 5px;
  padding: 2px 4px;
  margin-left: -4px;
  transition: background-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease;
}

.je-col-domain-input::placeholder {
  color: color-mix(in srgb, var(--jiku-ed-text-muted) 65%, transparent);
}

.je-col-domain-input:hover {
  background: color-mix(in srgb, var(--jiku-ed-bg) 80%, transparent);
  color: var(--jiku-ed-text);
}

.je-col-domain-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  box-shadow: inset 0 0 0 1.5px var(--jiku-ed-accent);
}

.je-col-sub {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--jiku-ed-ok);
  padding: 2px 0;
  opacity: 0.85;
}

/* Hover-reveal column delete & row controls */
.je-col-del {
  opacity: 0;
}

.je-table thead th:hover .je-col-del,
.je-table thead th:focus-within .je-col-del {
  opacity: 1;
}

.je-table tbody tr {
  transition: background-color 0.1s ease;
}

.je-table tbody tr:hover {
  background: color-mix(in srgb, var(--jiku-ed-surface) 75%, transparent);
}

.je-table tbody tr.is-conflict {
  background: var(--jiku-ed-error-bg);
}

.je-table tbody tr.is-conflict td:first-child {
  box-shadow: inset 3px 0 0 var(--jiku-ed-error);
}

.je-table tbody tr.is-subsumed {
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
}

.je-table tbody tr.is-subsumed .je-cell-input {
  text-decoration: line-through;
  color: var(--jiku-ed-text-muted);
}

.je-table td.je-num-td {
  width: 38px;
  padding: 6px;
  text-align: center;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
  user-select: none;
}

.je-table td.je-arrow-td {
  width: 28px;
  padding: 6px 2px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-size: 12px;
  user-select: none;
}

.je-table td.je-cell-td {
  padding: 0;
}

.je-table td.je-cell-td.is-outcome,
.je-table td.je-cell-td.is-outcome + td.je-ops-td {
  background: color-mix(in srgb, var(--jiku-ed-ok-bg) 28%, transparent);
}

.je-table td.je-ops-td {
  width: 78px;
  padding: 4px 6px;
  text-align: right;
  white-space: nowrap;
}

.je-cell-input {
  display: block;
  width: 100%;
  min-width: 74px;
  min-height: 36px;
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 12.5px;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 0;
  border-radius: 0;
  padding: 8px 11px;
  transition: background-color 0.1s ease, box-shadow 0.1s ease;
}

.je-table td.je-cell-td.is-outcome .je-cell-input {
  font-weight: 600;
}

.je-cell-input:hover:not(:disabled) {
  background: color-mix(in srgb, var(--jiku-ed-accent-bg) 42%, transparent);
}

.je-cell-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  box-shadow: inset 0 0 0 2px var(--jiku-ed-accent);
}

.je-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  white-space: nowrap;
}

.je-row-ops {
  opacity: 0;
  transition: opacity 0.12s ease;
}

.je-table tbody tr:hover .je-row-ops,
.je-table tbody tr:focus-within .je-row-ops {
  opacity: 1;
}

@media (hover: none) {
  .je-col-del,
  .je-row-ops {
    opacity: 0.65;
  }
}

.je-table-add-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  border-top: 1px solid var(--jiku-ed-border);
  background: transparent;
  color: var(--jiku-ed-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.je-table-add-row:hover {
  background: var(--jiku-ed-surface);
  color: var(--jiku-ed-accent);
}

.je-table-add-row svg {
  width: 14px;
  height: 14px;
}

/* ── Non-table sections (State, Permissions, Acceptance) ── */
.je-svg-box {
  padding: 12px;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  background: var(--jiku-ed-bg);
  overflow-x: auto;
}

.je-svg-box svg {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 0 auto;
}

.je-section-card {
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--jiku-ed-bg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.je-section-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--jiku-ed-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-inv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-inv-row:last-of-type {
  border-bottom: 0;
}

.je-inv-row .je-row-ops {
  opacity: 0;
}

.je-inv-row:hover .je-row-ops,
.je-inv-row:focus-within .je-row-ops {
  opacity: 1;
}

.je-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.je-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
  font-family: var(--jiku-ed-mono);
  font-size: 11.5px;
  cursor: pointer;
  color: var(--jiku-ed-text);
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.je-chip:hover:not(:disabled) {
  border-color: var(--jiku-ed-border-strong);
}

.je-chip.is-selected {
  background: var(--jiku-ed-ok-bg);
  border-color: color-mix(in srgb, var(--jiku-ed-ok) 55%, transparent);
  color: var(--jiku-ed-ok);
  font-weight: 650;
}

.je-perm-btn {
  min-width: 92px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  transition: filter 0.12s ease;
}

.je-perm-btn:hover:not(:disabled) {
  filter: brightness(0.96);
}

.je-perm-btn.is-allow {
  background: var(--jiku-ed-ok-bg);
  color: var(--jiku-ed-ok);
}

.je-perm-btn.is-conditional {
  background: var(--jiku-ed-warn-bg);
  color: var(--jiku-ed-warn);
}

.je-perm-btn.is-deny {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-code-area {
  width: 100%;
  min-height: 220px;
  padding: 12px;
  font-family: var(--jiku-ed-mono);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-surface);
  border: 1px solid var(--jiku-ed-border);
  border-radius: 8px;
  resize: vertical;
}

.je-code-area:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
}

.je-inline-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.je-muted {
  color: var(--jiku-ed-text-muted);
  font-size: 12px;
}

.je-hint-line {
  font-size: 11.5px;
  color: var(--jiku-ed-text-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
`;
