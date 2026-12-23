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
  --jiku-ed-border: #dce4f0;
  --jiku-ed-border-strong: #94a3b8;
  --jiku-ed-text: #0f172a;
  --jiku-ed-text-muted: #475569;
  --jiku-ed-accent: #1d4ed8;
  --jiku-ed-accent-bg: #eff6ff;
  --jiku-ed-accent-text: #ffffff;
  --jiku-ed-ok: #059669;
  --jiku-ed-ok-bg: #ecfdf5;
  --jiku-ed-warn: #b45309;
  --jiku-ed-warn-bg: #fffbeb;
  --jiku-ed-error: #dc2626;
  --jiku-ed-error-bg: #fef2f2;
  --jiku-ed-radius: 10px;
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
}

:host([theme="dark"]) {
  --jiku-ed-bg: #0f172a;
  --jiku-ed-surface: #1e293b;
  --jiku-ed-surface-muted: #172033;
  --jiku-ed-border: #334155;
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
}

.je-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: var(--jiku-ed-surface);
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

.je-title-input {
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-bg);
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 3px 8px;
  min-width: 140px;
  max-width: 280px;
}

.je-title-input:hover,
.je-title-input:focus {
  border-color: var(--jiku-ed-accent);
  outline: none;
}

.je-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 600;
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
  border: 1px solid var(--jiku-ed-border);
}

.je-badge.is-ok {
  background: var(--jiku-ed-ok-bg);
  color: var(--jiku-ed-ok);
  border-color: var(--jiku-ed-ok);
}

.je-badge.is-warn {
  background: var(--jiku-ed-warn-bg);
  color: var(--jiku-ed-warn);
  border-color: var(--jiku-ed-warn);
}

.je-badge.is-error {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
  border-color: var(--jiku-ed-error);
}

.je-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.je-btn:hover:not(:disabled) {
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent);
}

.je-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.je-btn.is-primary {
  background: var(--jiku-ed-accent);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-active {
  background: var(--jiku-ed-accent-bg);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent);
}

.je-btn.is-danger:hover:not(:disabled) {
  border-color: var(--jiku-ed-error);
  color: var(--jiku-ed-error);
}

.je-btn.is-sm {
  padding: 2px 7px;
  font-size: 11px;
}

.je-seg {
  display: inline-flex;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 7px;
  overflow: hidden;
  background: var(--jiku-ed-bg);
}

.je-seg .je-btn {
  border: 0;
  border-radius: 0;
  padding: 4px 10px;
}

.je-verify-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-surface);
  font-size: 12px;
}

.je-verify-bar.is-ok {
  background: var(--jiku-ed-ok-bg);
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
  gap: 8px;
}

.je-diag-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.je-diag-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.je-diag-list code {
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.08);
}

.je-repairs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.je-repair-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--jiku-ed-accent);
  background: var(--jiku-ed-accent-bg);
  color: var(--jiku-ed-accent);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  max-width: 100%;
  white-space: normal;
  text-align: left;
  overflow-wrap: anywhere;
}

.je-repair-btn:hover {
  background: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-block-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 14px;
  background: var(--jiku-ed-surface-muted);
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-body {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  gap: 8px;
}

.je-field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--jiku-ed-text-muted);
}

.je-input,
.je-select {
  font: inherit;
  font-size: 12.5px;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-bg);
  border: 1px solid var(--jiku-ed-border);
  border-radius: 6px;
  padding: 4px 8px;
  min-width: 0;
}

.je-input:focus,
.je-select:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
}

.je-input.is-mono {
  font-family: var(--jiku-ed-mono);
  font-size: 12px;
}

.je-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 8px;
}

.je-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.je-table th,
.je-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--jiku-ed-border);
  border-right: 1px solid var(--jiku-ed-border);
  text-align: left;
  vertical-align: middle;
}

.je-table th:last-child,
.je-table td:last-child {
  border-right: 0;
}

.je-table tr:last-child td {
  border-bottom: 0;
}

.je-table thead th {
  background: var(--jiku-ed-surface);
  font-weight: 700;
  color: var(--jiku-ed-text);
  white-space: nowrap;
}

.je-table thead th.is-outcome {
  background: var(--jiku-ed-ok-bg);
}

.je-table tbody tr.is-conflict {
  background: var(--jiku-ed-error-bg);
}

.je-table tbody tr.is-subsumed {
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
}

.je-table tbody tr.is-subsumed .je-cell-input {
  text-decoration: line-through;
  color: var(--jiku-ed-text-muted);
}

.je-cell-input {
  width: 100%;
  min-width: 72px;
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 12px;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 3px 6px;
}

.je-cell-input:hover {
  border-color: var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
}

.je-cell-input:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
  background: var(--jiku-ed-bg);
}

.je-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}

.je-svg-box {
  padding: 10px;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 8px;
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
  border-radius: 8px;
  padding: 12px;
  background: var(--jiku-ed-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.je-section-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--jiku-ed-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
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
}

.je-chip.is-selected {
  background: var(--jiku-ed-ok-bg);
  border-color: var(--jiku-ed-ok);
  color: var(--jiku-ed-ok);
  font-weight: 700;
}

.je-perm-btn {
  min-width: 96px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--jiku-ed-border);
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}

.je-perm-btn.is-allow {
  background: var(--jiku-ed-ok-bg);
  border-color: var(--jiku-ed-ok);
  color: var(--jiku-ed-ok);
}

.je-perm-btn.is-conditional {
  background: var(--jiku-ed-warn-bg);
  border-color: var(--jiku-ed-warn);
  color: var(--jiku-ed-warn);
}

.je-perm-btn.is-deny {
  background: var(--jiku-ed-error-bg);
  border-color: var(--jiku-ed-error);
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
  padding-top: 4px;
}

.je-muted {
  color: var(--jiku-ed-text-muted);
  font-size: 12px;
}
`;
