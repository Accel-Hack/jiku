import {
  exportSpecToOpenApi,
  exportSpecToSqlDdl,
  type SqlDdlDialect,
} from "@jiku-lang/jiku/exporters";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { extractSpecTestOracle } from "@jiku-lang/jiku/logic";
import { DocumentSections } from "@jiku-lang/jiku/renderer";
import {
  formatSpecJikuSource,
  validateSpecJiku,
  type JikuValidationResult,
} from "@jiku-lang/jiku/spec-blocks";
import { JikuLoader } from "@jiku-lang/jiku/ui";
import "@jiku-lang/jiku/renderer/diagrams.js";
import "@jiku-lang/jiku/renderer/interactive-blocks.js";
import "@jiku-lang/jiku/renderer/screen-flow.js";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { SITE_COPY, type Locale } from "./i18n";
import { PLAYGROUND_PRESETS } from "./playground-presets";

declare global {
  interface Window {
    __jikuDrawDiagrams?: (opts?: { elements?: Element[] }) => Promise<void>;
  }
}

type RightTab = "preview" | "diagnostics" | "oracle" | "export" | "json";
type ExportKind = "openapi" | "sql";
type OpenApiFormat = "yaml" | "json";

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replaceAll("-", "+").replaceAll("_", "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const bin = atob(padded + "=".repeat(padLen));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

class PreviewErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="pg-error-box" role="alert">
          <strong>Render error:</strong> {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

const RESOURCES = {
  imageSource: (asset: string) => `/examples-assets/${asset}`,
  linkTarget: (href: string) => {
    if (href.startsWith("#")) return href;
    const hashIdx = href.indexOf("#");
    if (hashIdx >= 0) return href.slice(hashIdx);
    return "#";
  },
};

function PlaygroundApp({ locale }: { locale: Locale }) {
  const copy = SITE_COPY[locale].playground;
  const defaultPreset = PLAYGROUND_PRESETS[0]!;

  const [selectedPreset, setSelectedPreset] = useState<string>(defaultPreset.id);
  const [source, setSource] = useState<string>(() => {
    const hash = window.location.hash;
    if (hash.startsWith("#code=")) {
      const decoded = decodeBase64Url(hash.slice("#code=".length));
      if (decoded !== null) return decoded;
    }
    return defaultPreset.source[locale];
  });
  const [rightTab, setRightTab] = useState<RightTab>("preview");
  const [exportKind, setExportKind] = useState<ExportKind>("openapi");
  const [openApiFormat, setOpenApiFormat] = useState<OpenApiFormat>("yaml");
  const [sqlDialect, setSqlDialect] = useState<SqlDdlDialect>("postgres");
  const [mobilePane, setMobilePane] = useState<"editor" | "output">("editor");
  const [toast, setToast] = useState<string>("");
  const [loadingExample, setLoadingExample] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? "" : prev));
    }, 2200);
  }, []);

  // Load `?example=<id>` or `?doc=<locale>/<slug>` from published `.jiku` source endpoints
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const exampleId = params.get("example");
    const docId = params.get("doc");
    let sourceUrl: string | null = null;
    if (exampleId && /^[A-Za-z0-9._/-]+$/.test(exampleId) && !exampleId.includes("..")) {
      sourceUrl = `/examples-source/${exampleId}.jiku`;
    } else if (docId && /^(ja|en)\/[a-z0-9-]+$/.test(docId)) {
      sourceUrl = `/docs-source/${docId}.jiku`;
    }
    if (!sourceUrl) return;
    let cancelled = false;
    setLoadingExample(true);
    fetch(sourceUrl)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((text) => {
        if (!cancelled) {
          setSource(text);
          setSelectedPreset("__custom__");
        }
      })
      .catch(() => {
        // Keep current source on failure
      })
      .finally(() => {
        if (!cancelled) setLoadingExample(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const evaluation = useMemo(() => {
    const started = performance.now();
    let result: JikuValidationResult;
    try {
      result = validateSpecJiku(source, { allowTbd: true });
    } catch (err) {
      return {
        valid: false,
        document: undefined,
        diagnostics: [
          {
            code: "JIKU_INTERNAL",
            severity: "error" as const,
            message: err instanceof Error ? err.message : String(err),
          },
        ],
        tbdItems: [],
        lintWarnings: [],
        elapsedMs: Math.round((performance.now() - started) * 10) / 10,
      };
    }

    const lintWarnings = result.document
      ? collectSpecLintWarnings(result.document)
      : [];
    const elapsedMs = Math.round((performance.now() - started) * 10) / 10;

    return {
      valid: result.valid,
      document: result.document,
      diagnostics: result.diagnostics,
      tbdItems: result.tbdItems,
      lintWarnings,
      elapsedMs,
    };
  }, [source]);

  // Keep last valid document so live preview stays smooth while typing incomplete lines
  const lastValidDocRef = useRef(evaluation.document);
  if (evaluation.document) {
    lastValidDocRef.current = evaluation.document;
  }
  const activeDoc = evaluation.document ?? lastValidDocRef.current;

  // Trigger Jiku's built-in SVG diagram renderer after each preview update
  useEffect(() => {
    if (rightTab !== "preview" || !activeDoc) return;
    const container = previewContainerRef.current;
    if (!container) return;
    const raf = window.requestAnimationFrame(() => {
      for (const svg of container.querySelectorAll<SVGSVGElement>(".embedded-diagram svg")) {
        if (svg.hasAttribute("viewBox")) continue;
        const w = Number.parseFloat(svg.getAttribute("width") ?? "");
        const h = Number.parseFloat(svg.getAttribute("height") ?? "");
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
          svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        }
      }
      const diagrams = [...container.querySelectorAll("figure.diagram")];
      if (diagrams.length > 0 && typeof window.__jikuDrawDiagrams === "function") {
        void window.__jikuDrawDiagrams({ elements: diagrams });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeDoc, rightTab, mobilePane]);

  const handlePresetChange = (presetId: string) => {
    setSelectedPreset(presetId);
    const found = PLAYGROUND_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setSource(found.source[locale]);
      if (presetId === "lint-demo" || presetId === "invariants-domains") {
        setRightTab("diagnostics");
      } else if (presetId === "api-and-db") {
        setRightTab("export");
        setExportKind("openapi");
      }
      if (window.location.hash.startsWith("#code=")) {
        window.history.replaceState(null, "", window.location.pathname);
      }
    }
  };

  const handleFormat = useCallback(() => {
    try {
      const formatted = formatSpecJikuSource(source);
      setSource(formatted);
      showToast(locale === "ja" ? "正規形に整形しました" : "Formatted canonically");
    } catch (err) {
      showToast(
        locale === "ja"
          ? `整形エラー: ${err instanceof Error ? err.message : String(err)}`
          : `Format failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, [source, locale, showToast]);

  const handleShare = useCallback(async () => {
    const encoded = encodeBase64Url(source);
    const url = `${window.location.origin}${window.location.pathname}#code=${encoded}`;
    window.history.replaceState(null, "", `#code=${encoded}`);
    try {
      await navigator.clipboard.writeText(url);
      showToast(copy.copiedUrl);
    } catch {
      showToast(copy.copiedUrl);
    }
  }, [source, copy.copiedUrl, showToast]);

  const handleDownload = useCallback(() => {
    const specKey = activeDoc?.spec_key ?? "spec";
    const filename = `${specKey.toLowerCase().replace(/[^a-z0-9-_]/g, "-")}.jiku`;
    const blob = new Blob([source], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }, [source, activeDoc?.spec_key]);

  const jumpToLine = useCallback((lineNumber: number) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const lines = source.split("\n");
    let offset = 0;
    for (let i = 0; i < Math.min(lineNumber - 1, lines.length); i += 1) {
      offset += (lines[i]?.length ?? 0) + 1;
    }
    setMobilePane("editor");
    ta.focus();
    ta.setSelectionRange(offset, offset + (lines[lineNumber - 1]?.length ?? 0));
    const lineHeight = 22;
    ta.scrollTop = Math.max(0, (lineNumber - 4) * lineHeight);
  }, [source]);

  const lineCount = useMemo(() => source.split("\n").length, [source]);
  const errorCount = evaluation.diagnostics.filter((d) => d.severity === "error").length;
  const warningCount =
    evaluation.diagnostics.filter((d) => d.severity !== "error").length +
    evaluation.lintWarnings.length;
  const tbdCount = evaluation.tbdItems.length;
  const blockCount = activeDoc?.blocks.length ?? 0;

  const jsonOutput = useMemo(
    () => (activeDoc ? JSON.stringify(activeDoc, null, 2) : ""),
    [activeDoc],
  );

  const oracleData = useMemo(
    () => (activeDoc ? extractSpecTestOracle(activeDoc) : null),
    [activeDoc],
  );

  const oracleOutput = useMemo(
    () => (oracleData ? JSON.stringify(oracleData, null, 2) : ""),
    [oracleData],
  );

  const openApiExport = useMemo(
    () =>
      activeDoc
        ? exportSpecToOpenApi(activeDoc, { format: openApiFormat })
        : null,
    [activeDoc, openApiFormat],
  );

  const sqlExport = useMemo(
    () =>
      activeDoc ? exportSpecToSqlDdl(activeDoc, { dialect: sqlDialect }) : null,
    [activeDoc, sqlDialect],
  );

  const oracleStats = useMemo(() => {
    if (!oracleData) {
      return {
        decisionTables: 0,
        stateMachines: 0,
        traces: 0,
        negativeCases: 0,
        permissionChecks: 0,
        acceptanceCases: 0,
      };
    }
    let traces = 0;
    let negativeCases = 0;
    for (const sm of oracleData.stateMachines) {
      traces += sm.coveringTraces.length;
      negativeCases += sm.negativeCases.length;
    }
    return {
      decisionTables: oracleData.decisionTables.length,
      stateMachines: oracleData.stateMachines.length,
      traces,
      negativeCases,
      permissionChecks: oracleData.permissionChecks.length,
      acceptanceCases: oracleData.acceptanceCases.length,
    };
  }, [oracleData]);

  const copyTextToClipboard = useCallback(
    async (text: string, msgJa: string, msgEn: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(locale === "ja" ? msgJa : msgEn);
      } catch {
        // ignore clipboard denial in non-HTTPS contexts
      }
    },
    [locale, showToast],
  );

  return (
    <div className="pg-shell">
      {/* Toolbar */}
      <div className="pg-toolbar">
        <div className="pg-toolbar-left">
          <label className="pg-preset-wrap">
            <span className="sr-only">{copy.presetLabel}</span>
            <select
              id="pg-preset-select"
              className="pg-select"
              value={selectedPreset}
              onChange={(e) => handlePresetChange(e.target.value)}
            >
              {PLAYGROUND_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label[locale]}
                </option>
              ))}
              {selectedPreset === "__custom__" && (
                <option value="__custom__">
                  {locale === "ja" ? "ギャラリーから読込済み" : "Loaded from Gallery"}
                </option>
              )}
            </select>
          </label>

          <button
            type="button"
            id="pg-format-btn"
            className="pg-tool-btn"
            onClick={handleFormat}
            title="Ctrl/Cmd + S"
          >
            {copy.formatBtn}
          </button>
          <button
            type="button"
            id="pg-share-btn"
            className="pg-tool-btn"
            onClick={() => void handleShare()}
          >
            {copy.shareBtn}
          </button>
          <button
            type="button"
            id="pg-download-btn"
            className="pg-tool-btn"
            onClick={handleDownload}
          >
            {copy.downloadBtn}
          </button>
        </div>

        <div className="pg-toolbar-right">
          {toast && (
            <span className="pg-toast" role="status">
              {toast}
            </span>
          )}
          <div className="pg-status-group" aria-live="polite">
            <span
              className={
                errorCount > 0 ? "pg-pill pg-pill-error" : "pg-pill pg-pill-ok"
              }
            >
              {errorCount > 0
                ? `${copy.statusErrors}: ${errorCount}`
                : copy.statusValid}
            </span>
            {warningCount > 0 && (
              <button
                type="button"
                className="pg-pill pg-pill-warn"
                onClick={() => setRightTab("diagnostics")}
              >
                {copy.statusWarnings}: {warningCount}
              </button>
            )}
            {tbdCount > 0 && (
              <button
                type="button"
                className="pg-pill pg-pill-tbd"
                onClick={() => setRightTab("diagnostics")}
              >
                {copy.statusTbd}: {tbdCount}
              </button>
            )}
            <span className="pg-meta-stat">
              {blockCount} {copy.statusBlocks} · {evaluation.elapsedMs}ms
            </span>
          </div>
        </div>
      </div>

      {/* Mobile Pane Toggle */}
      <div className="pg-mobile-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "editor"}
          className={mobilePane === "editor" ? "pg-tab is-active" : "pg-tab"}
          onClick={() => setMobilePane("editor")}
        >
          .jiku
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "output"}
          className={mobilePane === "output" ? "pg-tab is-active" : "pg-tab"}
          onClick={() => setMobilePane("output")}
        >
          {copy.tabPreview}
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="pg-workspace">
        {/* Left: Code Editor */}
        <section
          className={
            mobilePane === "output" ? "pg-editor-pane is-mobile-hidden" : "pg-editor-pane"
          }
          aria-label={copy.editorLabel}
        >
          <div className="pg-pane-head pg-pane-head-dark">
            <span className="pg-pane-title">
              {activeDoc?.spec_key ? `${activeDoc.spec_key}.jiku` : "spec.jiku"}
            </span>
            <span className="pg-pane-hint">
              {loadingExample ? (
                <JikuLoader
                  variant="inline"
                  size={14}
                  label={copy.loadingExample}
                  className="pg-inline-loader"
                />
              ) : locale === "ja" ? (
                "Cmd/Ctrl+S で整形"
              ) : (
                "Cmd/Ctrl+S to format"
              )}
            </span>
          </div>

          <div className="pg-editor-body">
            <div className="pg-gutter" ref={gutterRef} aria-hidden="true">
              {Array.from({ length: lineCount }, (_, idx) => (
                <span key={idx + 1}>{idx + 1}</span>
              ))}
            </div>
            <textarea
              ref={textareaRef}
              id="pg-source-editor"
              className="pg-textarea"
              value={source}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              aria-label={copy.editorLabel}
              onChange={(e) => setSource(e.target.value)}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  handleFormat();
                } else if (e.key === "Tab") {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const updated =
                    source.slice(0, start) + "  " + source.slice(end);
                  setSource(updated);
                  window.requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 2;
                  });
                }
              }}
            />
          </div>
        </section>

        {/* Right: Preview / Diagnostics / Test Oracle / OpenAPI & SQL / JSON */}
        <section
          className={
            mobilePane === "editor" ? "pg-output-pane is-mobile-hidden" : "pg-output-pane"
          }
          aria-label="Output"
        >
          <div className="pg-pane-head pg-pane-head-light">
            <div className="pg-output-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                id="pg-tab-preview"
                aria-selected={rightTab === "preview"}
                className={rightTab === "preview" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => setRightTab("preview")}
              >
                {copy.tabPreview}
              </button>
              <button
                type="button"
                role="tab"
                id="pg-tab-diagnostics"
                aria-selected={rightTab === "diagnostics"}
                className={
                  rightTab === "diagnostics" ? "pg-tab is-active" : "pg-tab"
                }
                onClick={() => setRightTab("diagnostics")}
              >
                {copy.tabDiagnostics}
                {errorCount + warningCount + tbdCount > 0 && (
                  <span className="pg-tab-count">
                    {errorCount + warningCount + tbdCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="pg-tab-oracle"
                aria-selected={rightTab === "oracle"}
                className={rightTab === "oracle" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => setRightTab("oracle")}
              >
                {copy.tabOracle}
              </button>
              <button
                type="button"
                role="tab"
                id="pg-tab-export"
                aria-selected={rightTab === "export"}
                className={rightTab === "export" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => {
                  if (
                    (openApiExport?.operationCount ?? 0) === 0 &&
                    (sqlExport?.tableCount ?? 0) > 0
                  ) {
                    setExportKind("sql");
                  }
                  setRightTab("export");
                }}
              >
                {copy.tabExport}
              </button>
              <button
                type="button"
                role="tab"
                id="pg-tab-json"
                aria-selected={rightTab === "json"}
                className={rightTab === "json" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => setRightTab("json")}
              >
                {copy.tabJson}
              </button>
            </div>
          </div>

          <div className="pg-output-body">
            {loadingExample && (
              <div className="pg-preview-loading-overlay">
                <JikuLoader
                  variant="full"
                  size={76}
                  label={copy.loadingExample}
                  phases={copy.loadingPhases}
                />
              </div>
            )}
            {rightTab === "preview" && (
              <div className="pg-preview-scroll" ref={previewContainerRef}>
                {errorCount > 0 && (
                  <div className="pg-stale-banner" role="status">
                    <span>
                      {locale === "ja"
                        ? `構文・スキーマエラーが ${errorCount} 件あります（直前の有効な状態を表示中）。`
                        : `${errorCount} syntax/schema error(s) — showing last valid preview.`}
                    </span>
                    <button
                      type="button"
                      className="pg-inline-btn"
                      onClick={() => setRightTab("diagnostics")}
                    >
                      {copy.tabDiagnostics}
                    </button>
                  </div>
                )}

                {activeDoc ? (
                  <PreviewErrorBoundary resetKey={source}>
                    <div className="spec-document jiku-embed-surface pg-doc-surface">
                      <header className="pg-doc-banner">
                        <div className="pg-doc-banner-meta">
                          <span className="spec-key-badge">
                            {activeDoc.spec_key}
                          </span>
                          {activeDoc.doc_status && (
                            <span className="pg-doc-status">
                              {activeDoc.doc_status}
                            </span>
                          )}
                        </div>
                        <h2>{activeDoc.title}</h2>
                        {activeDoc.description && <p>{activeDoc.description}</p>}
                      </header>
                      <DocumentSections
                        spec={activeDoc}
                        resources={RESOURCES}
                      />
                    </div>
                  </PreviewErrorBoundary>
                ) : (
                  <div className="pg-empty-state">
                    <p>
                      {locale === "ja"
                        ? "有効な Jiku ドキュメントを入力するとここにリアルタイム表示されます。"
                        : "Enter a valid Jiku document to see the live rendered specification here."}
                    </p>
                  </div>
                )}
              </div>
            )}

            {rightTab === "diagnostics" && (
              <div className="pg-diag-scroll">
                {evaluation.diagnostics.length === 0 &&
                evaluation.lintWarnings.length === 0 &&
                evaluation.tbdItems.length === 0 ? (
                  <div className="pg-diag-clean">
                    <span className="pg-pill pg-pill-ok">{copy.statusValid}</span>
                    <p>{copy.emptyDiagnostics}</p>
                  </div>
                ) : (
                  <>
                    {evaluation.diagnostics.length > 0 && (
                      <div className="pg-diag-group">
                        <h3>
                          {copy.syntaxHeading} ({evaluation.diagnostics.length})
                        </h3>
                        <ul className="pg-diag-list">
                          {evaluation.diagnostics.map((d, idx) => (
                            <li
                              key={`${d.code}-${idx}`}
                              className={`pg-diag-item pg-diag-${d.severity}`}
                            >
                              <div className="pg-diag-head">
                                <code>{d.code}</code>
                                {d.span && (
                                  <button
                                    type="button"
                                    className="pg-jump-btn"
                                    onClick={() => jumpToLine(d.span!.start.line)}
                                  >
                                    L{d.span.start.line}:{d.span.start.col}
                                  </button>
                                )}
                              </div>
                              <p>{d.message}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {evaluation.lintWarnings.length > 0 && (
                      <div className="pg-diag-group">
                        <h3>
                          {copy.lintHeading} ({evaluation.lintWarnings.length})
                        </h3>
                        <ul className="pg-diag-list">
                          {evaluation.lintWarnings.map((w, idx) => (
                            <li
                              key={`${w.rule}-${w.blockId}-${idx}`}
                              className="pg-diag-item pg-diag-warning"
                            >
                              <div className="pg-diag-head">
                                <code>{w.rule}</code>
                                <span className="pg-diag-block">
                                  #{w.blockId}
                                </span>
                              </div>
                              <p>{w.message}</p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {evaluation.tbdItems.length > 0 && (
                      <div className="pg-diag-group">
                        <h3>
                          {copy.tbdHeading} ({evaluation.tbdItems.length})
                        </h3>
                        <ul className="pg-diag-list">
                          {evaluation.tbdItems.map((tbd, idx) => (
                            <li
                              key={`${tbd.path}-${idx}`}
                              className="pg-diag-item pg-diag-tbd"
                            >
                              <div className="pg-diag-head">
                                <code>{tbd.path}</code>
                                {tbd.span && (
                                  <button
                                    type="button"
                                    className="pg-jump-btn"
                                    onClick={() => jumpToLine(tbd.span!.start.line)}
                                  >
                                    L{tbd.span.start.line}:{tbd.span.start.col}
                                  </button>
                                )}
                              </div>
                              <p>
                                ? {tbd.note ? `"${tbd.note}"` : "(no note)"}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {rightTab === "oracle" && (
              <div className="pg-json-wrap">
                <div className="pg-json-bar">
                  <span>
                    {locale === "ja"
                      ? "テストオラクル (extractSpecTestOracle)"
                      : "Test Oracle (extractSpecTestOracle)"}
                  </span>
                  <button
                    type="button"
                    id="pg-copy-oracle-btn"
                    className="pg-tool-btn"
                    onClick={() =>
                      void copyTextToClipboard(
                        oracleOutput,
                        "テストオラクル JSON をコピーしました",
                        "Test Oracle JSON copied",
                      )
                    }
                  >
                    {copy.copyJson}
                  </button>
                </div>
                <div className="pg-oracle-summary" id="pg-oracle-summary">
                  <span className="pg-oracle-chip">
                    {locale === "ja" ? "判定表" : "Decision Tables"}:{" "}
                    {oracleStats.decisionTables}
                  </span>
                  <span className="pg-oracle-chip">
                    {locale === "ja" ? "状態遷移" : "State Machines"}:{" "}
                    {oracleStats.stateMachines} ({oracleStats.traces}{" "}
                    {locale === "ja" ? "経路" : "traces"} /{" "}
                    {oracleStats.negativeCases}{" "}
                    {locale === "ja" ? "異常系" : "negative"})
                  </span>
                  <span className="pg-oracle-chip">
                    {locale === "ja" ? "権限検証" : "Permissions"}:{" "}
                    {oracleStats.permissionChecks}
                  </span>
                  <span className="pg-oracle-chip">
                    {locale === "ja" ? "受入ケース" : "Acceptance"}:{" "}
                    {oracleStats.acceptanceCases}
                  </span>
                </div>
                <pre className="pg-json-pre" id="pg-oracle-pre" tabIndex={0}>
                  <code>{oracleOutput}</code>
                </pre>
              </div>
            )}

            {rightTab === "export" && (
              <div className="pg-json-wrap">
                <div className="pg-json-bar">
                  <div className="pg-export-controls">
                    <div
                      className="pg-seg-group"
                      role="group"
                      aria-label={locale === "ja" ? "出力ターゲット" : "Export target"}
                    >
                      <button
                        type="button"
                        id="pg-export-openapi-btn"
                        className={
                          exportKind === "openapi"
                            ? "pg-seg-btn is-active"
                            : "pg-seg-btn"
                        }
                        onClick={() => setExportKind("openapi")}
                      >
                        OpenAPI 3.1 ({openApiExport?.operationCount ?? 0})
                      </button>
                      <button
                        type="button"
                        id="pg-export-sql-btn"
                        className={
                          exportKind === "sql"
                            ? "pg-seg-btn is-active"
                            : "pg-seg-btn"
                        }
                        onClick={() => setExportKind("sql")}
                      >
                        SQL DDL ({sqlExport?.tableCount ?? 0})
                      </button>
                    </div>

                    {exportKind === "openapi" ? (
                      <div
                        className="pg-seg-group"
                        role="group"
                        aria-label="OpenAPI format"
                      >
                        {(["yaml", "json"] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            id={`pg-openapi-fmt-${fmt}`}
                            className={
                              openApiFormat === fmt
                                ? "pg-seg-btn is-active"
                                : "pg-seg-btn"
                            }
                            onClick={() => setOpenApiFormat(fmt)}
                          >
                            {fmt.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div
                        className="pg-seg-group"
                        role="group"
                        aria-label="SQL dialect"
                      >
                        {(["postgres", "mysql", "sqlite"] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            id={`pg-sql-dialect-${d}`}
                            className={
                              sqlDialect === d
                                ? "pg-seg-btn is-active"
                                : "pg-seg-btn"
                            }
                            onClick={() => setSqlDialect(d)}
                          >
                            {d === "postgres"
                              ? "PostgreSQL"
                              : d === "mysql"
                                ? "MySQL"
                                : "SQLite"}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    id="pg-copy-export-btn"
                    className="pg-tool-btn"
                    onClick={() => {
                      const out =
                        exportKind === "openapi"
                          ? (openApiExport?.text ?? "")
                          : (sqlExport?.sql ?? "");
                      void copyTextToClipboard(
                        out,
                        "出力をコピーしました",
                        "Export copied",
                      );
                    }}
                  >
                    {copy.copyOutput}
                  </button>
                </div>

                {exportKind === "openapi" ? (
                  (openApiExport?.operationCount ?? 0) > 0 ? (
                    <pre className="pg-json-pre" id="pg-export-pre" tabIndex={0}>
                      <code>{openApiExport?.text ?? ""}</code>
                    </pre>
                  ) : (
                    <div className="pg-export-empty">
                      <p>
                        {locale === "ja"
                          ? "現在のドキュメントには [[api_operation]] ブロックがありません。API 仕様と物理 DB スキーマを含むプリセットを読み込むと、OpenAPI 3.1.0 と SQL DDL の両方を即座に試せます。"
                          : "This document does not contain any [[api_operation]] blocks yet. Load the API & Physical DB preset to preview live OpenAPI 3.1.0 and SQL DDL exports."}
                      </p>
                      <button
                        type="button"
                        id="pg-load-api-db-preset"
                        className="pg-tool-btn"
                        onClick={() => handlePresetChange("api-and-db")}
                      >
                        {locale === "ja"
                          ? "API 仕様＋物理 DB プリセットを読み込む"
                          : "Load API & Physical DB preset"}
                      </button>
                    </div>
                  )
                ) : (sqlExport?.tableCount ?? 0) > 0 ? (
                  <pre className="pg-json-pre" id="pg-export-pre" tabIndex={0}>
                    <code>{sqlExport?.sql ?? ""}</code>
                  </pre>
                ) : (
                  <div className="pg-export-empty">
                    <p>
                      {locale === "ja"
                        ? "現在のドキュメントには物理データモデル（[[data_model]] mode = physical）がありません。API 仕様＋物理 DB プリセットを読み込むと、PostgreSQL / MySQL / SQLite の SQL DDL を即座に生成できます。"
                        : "This document does not contain a physical [[data_model]] block (mode = physical) yet. Load the API & Physical DB preset to generate PostgreSQL, MySQL, and SQLite DDL."}
                    </p>
                    <button
                      type="button"
                      id="pg-load-api-db-preset"
                      className="pg-tool-btn"
                      onClick={() => handlePresetChange("api-and-db")}
                    >
                      {locale === "ja"
                        ? "API 仕様＋物理 DB プリセットを読み込む"
                        : "Load API & Physical DB preset"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {rightTab === "json" && (
              <div className="pg-json-wrap">
                <div className="pg-json-bar">
                  <span>SpecDocument (Layer 2 JSON)</span>
                  <button
                    type="button"
                    className="pg-tool-btn"
                    onClick={() =>
                      void copyTextToClipboard(
                        jsonOutput,
                        "JSON をコピーしました",
                        "JSON copied",
                      )
                    }
                  >
                    {copy.copyJson}
                  </button>
                </div>
                <pre className="pg-json-pre" tabIndex={0}>
                  <code>{jsonOutput}</code>
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

const mountEl = document.getElementById("jiku-playground-root");
if (mountEl) {
  const locale: Locale = mountEl.dataset.locale === "en" ? "en" : "ja";
  createRoot(mountEl).render(<PlaygroundApp locale={locale} />);
}
