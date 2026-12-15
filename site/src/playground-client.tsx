import {
  exportSpecToOpenApi,
  exportSpecToSqlDdl,
  type SqlDdlDialect,
} from "@jiku-lang/jiku/exporters";
import {
  importMarkdownToSpec,
  importOpenApiToSpec,
  importSqlDdlToSpec,
} from "@jiku-lang/jiku/importers";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import {
  diffSpecBehavior,
  extractSpecTestOracle,
} from "@jiku-lang/jiku/logic";
import { DocumentSections } from "@jiku-lang/jiku/renderer";
import {
  diffSpecJiku,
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

type RightTab =
  | "preview"
  | "diagnostics"
  | "diff"
  | "import"
  | "oracle"
  | "export"
  | "json";
type ExportKind = "openapi" | "sql";
type ImportKind = "markdown" | "openapi" | "sql";
type OpenApiFormat = "yaml" | "json";

const IMPORT_SAMPLES: Record<ImportKind, Record<Locale, string>> = {
  markdown: {
    ja: `# 注文キャンセル仕様（既存 Markdown + 埋め込み jiku）

自然言語で背景を書きつつ、壊れやすい状態遷移と判定表だけを \`\`\`jiku ブロックで埋め込めます。

## 状態遷移ルール

\`\`\`jiku
[[state_transitions #order_states]] "注文ステータス"
mode = single
initial = "受付済"
terminal = ["出荷完了", "キャンセル済"]
"受付済" -> "出荷準備中" : "ピッキング開始"
"受付済" -> "キャンセル済" : "顧客がキャンセル"
"出荷準備中" -> "出荷完了" : "配送業者へ引渡"
\`\`\`

## キャンセル手数料

\`\`\`jiku
[[decision_table #cancel_fee]] "キャンセル手数料"
hit_policy = unique
condition_domains."状態" = ["受付済", "出荷準備中"]
| "状態" => "手数料" |
| --- => --- |
| "受付済" => "無料" |
| "出荷準備中" => "500円" |
\`\`\`
`,
    en: `# Order Cancellation Spec (Markdown + Embedded jiku)

Keep narrative context in standard Markdown and embed \`\`\`jiku fences only where deterministic verification pays off.

## Lifecycle Rules

\`\`\`jiku
[[state_transitions #order_states]] "Order Status"
mode = single
initial = "Accepted"
terminal = ["Shipped", "Cancelled"]
"Accepted" -> "Packing" : "Start picking"
"Accepted" -> "Cancelled" : "Customer cancels"
"Packing" -> "Shipped" : "Hand off to carrier"
\`\`\`

## Cancellation Fee

\`\`\`jiku
[[decision_table #cancel_fee]] "Cancellation Fee"
hit_policy = unique
condition_domains.Status = ["Accepted", "Packing"]
| "Status" => "Fee" |
| --- => --- |
| "Accepted" => "Free" |
| "Packing" => "$5" |
\`\`\`
`,
  },
  openapi: {
    ja: `openapi: 3.1.0
info:
  title: Orders API
  version: 1.0.0
paths:
  /v1/orders:
    post:
      operationId: createOrder
      summary: 注文を作成する
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer_id, total_yen]
              properties:
                customer_id:
                  type: string
                total_yen:
                  type: integer
                  minimum: 1
            example:
              customer_id: "cust_01"
              total_yen: 4800
      responses:
        "201":
          description: 注文作成完了
        "400":
          description: 入力エラー
`,
    en: `openapi: 3.1.0
info:
  title: Orders API
  version: 1.0.0
paths:
  /v1/orders:
    post:
      operationId: createOrder
      summary: Create an order
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [customer_id, total_cents]
              properties:
                customer_id:
                  type: string
                total_cents:
                  type: integer
                  minimum: 1
            example:
              customer_id: "cust_01"
              total_cents: 4800
      responses:
        "201":
          description: Order created
        "400":
          description: Validation error
`,
  },
  sql: {
    ja: `CREATE TABLE customers (
  id uuid PRIMARY KEY,
  email varchar(255) NOT NULL UNIQUE
);

CREATE TABLE orders (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status varchar(32) NOT NULL,
  total_yen integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX idx_orders_status ON orders (status);
`,
    en: `CREATE TABLE customers (
  id uuid PRIMARY KEY,
  email varchar(255) NOT NULL UNIQUE
);

CREATE TABLE orders (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status varchar(32) NOT NULL,
  total_cents integer NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX idx_orders_status ON orders (status);
`,
  },
};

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

  const initialSource = useMemo(() => {
    const hash = window.location.hash;
    if (hash.startsWith("#code=")) {
      const decoded = decodeBase64Url(hash.slice("#code=".length));
      if (decoded !== null) return decoded;
    }
    return defaultPreset.source[locale];
  }, [defaultPreset, locale]);

  const [selectedPreset, setSelectedPreset] = useState<string>(defaultPreset.id);
  const [source, setSource] = useState<string>(initialSource);
  const [baselineSource, setBaselineSource] = useState<string>(initialSource);
  const [rightTab, setRightTab] = useState<RightTab>("preview");
  const [exportKind, setExportKind] = useState<ExportKind>("openapi");
  const [openApiFormat, setOpenApiFormat] = useState<OpenApiFormat>("yaml");
  const [sqlDialect, setSqlDialect] = useState<SqlDdlDialect>("postgres");
  const [importKind, setImportKind] = useState<ImportKind>("markdown");
  const [importText, setImportText] = useState<string>(
    IMPORT_SAMPLES.markdown[locale],
  );
  const [importSpecKey, setImportSpecKey] = useState<string>("IMPORT-01");
  const [extractJikuBlocks, setExtractJikuBlocks] = useState<boolean>(true);
  const [importError, setImportError] = useState<string>("");
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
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
          setBaselineSource(text);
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
      const next = found.source[locale];
      setSource(next);
      setBaselineSource(next);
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

  const formatStateSnapshot = (
    snapshot: Readonly<Record<string, string | null>>,
    loc: Locale,
  ): string => {
    const uncreated = loc === "ja" ? "未作成" : "(uncreated)";
    const entries = Object.entries(snapshot);
    if (entries.length === 1 && entries[0]?.[0] === "main") {
      return entries[0][1] ?? uncreated;
    }
    return entries.map(([axis, state]) => `${axis}=${state ?? uncreated}`).join(", ");
  };

  const handleImportKindChange = (kind: ImportKind) => {
    setImportKind(kind);
    setImportText(IMPORT_SAMPLES[kind][locale]);
    setImportError("");
    setImportWarnings([]);
  };

  const handleRunImport = useCallback(() => {
    setImportError("");
    setImportWarnings([]);
    const specKey =
      importSpecKey
        .trim()
        .replace(/[^A-Za-z0-9_-]+/g, "-")
        .replace(/^[^A-Za-z]+/, "") || "IMPORT-01";
    try {
      const result =
        importKind === "markdown"
          ? importMarkdownToSpec(importText, {
              specKey,
              extractJikuBlocks,
            })
          : importKind === "openapi"
            ? importOpenApiToSpec(importText, { specKey })
            : importSqlDdlToSpec(importText, { specKey });
      setImportWarnings(result.warnings);
      setSource(result.jiku);
      setBaselineSource(result.jiku);
      setSelectedPreset("__custom__");
      setRightTab("preview");
      const warnSuffix =
        result.warnings.length > 0
          ? locale === "ja"
            ? `（警告 ${result.warnings.length} 件）`
            : ` (${result.warnings.length} warning(s))`
          : "";
      showToast(
        locale === "ja"
          ? `${result.document.blocks.length} ブロックを取り込みました${warnSuffix}`
          : `Imported ${result.document.blocks.length} block(s)${warnSuffix}`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  }, [importKind, importText, importSpecKey, extractJikuBlocks, locale, showToast]);

  const handleTryDiffDemo = useCallback(() => {
    const before =
      locale === "ja"
        ? `[spec DIFF-DEMO] "送料・承認ルール変更デモ"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["有料", "無料"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| "有料" | "*" => "無料" |
| "無料" | "5000円以上" => "無料" |
| "無料" | "5000円未満" => "550円" |

[[state_transitions #states]] "申請ステータス"
mode = single
initial = "下書き"
terminal = ["承認済み"]
"下書き" -> "申請中" : "申請者が提出"
"申請中" -> "承認済み" : "担当者が承認"
"申請中" -> "差し戻し" : "担当者が差し戻す"
`
        : `[spec DIFF-DEMO] "Shipping & Approval Change Demo"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.Tier = ["pro", "free"]
condition_domains.Total = [">= $50", "< $50"]
| "Tier" | "Total" => "Fee" |
| --- | --- => --- |
| "pro" | "*" => "Free" |
| "free" | ">= $50" => "Free" |
| "free" | "< $50" => "$5" |

[[state_transitions #states]] "Approval Status"
mode = single
initial = "Draft"
terminal = ["Approved"]
"Draft" -> "Pending" : "Employee submits"
"Pending" -> "Approved" : "Approver approves"
"Pending" -> "Returned" : "Approver returns"
`;
    const after =
      locale === "ja"
        ? before
            .replace('"550円"', '"700円"')
            .concat('"差し戻し" -> "申請中" : "申請者が修正して再提出"\n')
        : before
            .replace('"$5"', '"$7"')
            .concat('"Returned" -> "Pending" : "Employee edits and resubmits"\n');
    setBaselineSource(before);
    setSource(after);
    setSelectedPreset("__custom__");
    setRightTab("diff");
  }, [locale]);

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

  const liveDiff = useMemo(() => {
    if (baselineSource === source) {
      return { hasChanges: false, semantic: null, behavior: null };
    }
    try {
      const semantic = diffSpecJiku(baselineSource, source);
      const baseRes = validateSpecJiku(baselineSource, { allowTbd: true });
      const behavior =
        baseRes.document && evaluation.document
          ? diffSpecBehavior(baseRes.document, evaluation.document)
          : null;
      const hasSemantic =
        semantic.headerChanged ||
        semantic.blockOrderChanged ||
        semantic.blockChanges.length > 0 ||
        semantic.tbdChanges.length > 0;
      const hasBehavior = Boolean(
        behavior &&
          (behavior.decisionTables.length > 0 ||
            behavior.stateMachines.length > 0 ||
            behavior.permissionMatrices.length > 0),
      );
      return {
        hasChanges: hasSemantic || hasBehavior,
        semantic,
        behavior,
      };
    } catch {
      return { hasChanges: false, semantic: null, behavior: null };
    }
  }, [baselineSource, source, evaluation.document]);

  const diffBadgeCount = useMemo(() => {
    if (!liveDiff.hasChanges) return 0;
    const beh = liveDiff.behavior;
    const behCount = beh
      ? beh.decisionTables.reduce(
          (sum, d) =>
            sum +
            d.changedOutcomes.length +
            d.newlyCovered.length +
            d.newlyUncovered.length +
            d.addedConflicts.length,
          0,
        ) +
        beh.stateMachines.reduce(
          (sum, s) =>
            sum +
            s.addedTransitions.length +
            s.removedTransitions.length +
            s.newlyDeadlocked.length +
            s.resolvedDeadlocks.length +
            s.newlyViolatedInvariants.length +
            s.resolvedInvariantViolations.length,
          0,
        ) +
        beh.permissionMatrices.reduce((sum, p) => sum + p.changes.length, 0)
      : 0;
    return behCount || (liveDiff.semantic?.blockChanges.length ?? 1);
  }, [liveDiff]);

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
                  {locale === "ja" ? "カスタム / 取り込み済み" : "Custom / Imported"}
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
                id="pg-tab-diff"
                aria-selected={rightTab === "diff"}
                className={rightTab === "diff" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => setRightTab("diff")}
              >
                {copy.tabDiff}
                {diffBadgeCount > 0 && (
                  <span className="pg-tab-count">{diffBadgeCount}</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                id="pg-tab-import"
                aria-selected={rightTab === "import"}
                className={rightTab === "import" ? "pg-tab is-active" : "pg-tab"}
                onClick={() => setRightTab("import")}
              >
                {copy.tabImport}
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

            {rightTab === "diff" && (
              <div className="pg-diag-scroll" id="pg-diff-panel">
                <div className="pg-diff-toolbar">
                  <button
                    type="button"
                    id="pg-diff-demo-btn"
                    className="pg-tool-btn"
                    onClick={handleTryDiffDemo}
                  >
                    {locale === "ja"
                      ? "変更デモを読み込む（送料変更＋デッドロック解消）"
                      : "Load diff demo (fee change + deadlock fix)"}
                  </button>
                  <button
                    type="button"
                    id="pg-diff-snapshot-btn"
                    className="pg-tool-btn"
                    onClick={() => {
                      setBaselineSource(source);
                      showToast(
                        locale === "ja"
                          ? "現在をベースラインに固定しました"
                          : "Baseline updated to current source",
                      );
                    }}
                  >
                    {locale === "ja"
                      ? "現在をベースラインに固定"
                      : "Set current as baseline"}
                  </button>
                  {baselineSource !== source && (
                    <button
                      type="button"
                      id="pg-diff-reset-btn"
                      className="pg-tool-btn"
                      onClick={() => setSource(baselineSource)}
                    >
                      {locale === "ja" ? "ベースラインに戻す" : "Reset to baseline"}
                    </button>
                  )}
                </div>

                {!liveDiff.hasChanges ? (
                  <div className="pg-diag-clean">
                    <span className="pg-pill pg-pill-ok">
                      {locale === "ja" ? "意味・振る舞い差分なし" : "No semantic or behavioral diff"}
                    </span>
                    <p>
                      {locale === "ja"
                        ? "左のエディタで判定表の結果や状態遷移を編集すると、どの具体入力の振る舞いが変わったかをリアルタイムに計算します（コメントや空白の変更は無視されます）。"
                        : "Edit any decision table rule, state transition, or permission on the left to see exact affected inputs and deadlock deltas live (comments and whitespace changes are ignored)."}
                    </p>
                  </div>
                ) : (
                  <>
                    {liveDiff.behavior &&
                      liveDiff.behavior.decisionTables.map((dt) => (
                        <div className="pg-diag-group" key={`dt-${dt.blockId}`}>
                          <h3>
                            {locale === "ja"
                              ? `判定表の振る舞い差分 (#${dt.blockId})`
                              : `Decision Table Behavioral Diff (#${dt.blockId})`}
                          </h3>
                          {dt.changedOutcomes.length > 0 && (
                            <div className="pg-diff-table-wrap">
                              <table className="pg-diff-table">
                                <thead>
                                  <tr>
                                    <th>{locale === "ja" ? "影響を受ける具体入力" : "Affected Input"}</th>
                                    <th>{locale === "ja" ? "変更前" : "Before"}</th>
                                    <th>{locale === "ja" ? "変更後" : "After"}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {dt.changedOutcomes.slice(0, 12).map((row, idx) => (
                                    <tr key={`chg-${idx}`}>
                                      <td>
                                        {row.inputs
                                          .map((v, i) =>
                                            dt.conditionLabels[i]
                                              ? `${dt.conditionLabels[i]}=${v}`
                                              : v,
                                          )
                                          .join(", ")}
                                      </td>
                                      <td>
                                        {row.beforeOutcomes.map((o) => o.join(" / ")).join(" ; ")}
                                      </td>
                                      <td>
                                        <strong>
                                          {row.afterOutcomes.map((o) => o.join(" / ")).join(" ; ")}
                                        </strong>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                          {(dt.newlyCovered.length > 0 ||
                            dt.newlyUncovered.length > 0 ||
                            dt.addedConflicts.length > 0) && (
                            <ul className="pg-diag-list">
                              {dt.newlyCovered.slice(0, 5).map((item, idx) => (
                                <li key={`cov-${idx}`} className="pg-diag-item pg-diff-good">
                                  {locale === "ja" ? "新規カバー: " : "Newly covered: "}
                                  <code>{item.inputs.join(", ")}</code> →{" "}
                                  <strong>
                                    {item.afterOutcomes.map((o) => o.join(" / ")).join(" ; ")}
                                  </strong>
                                </li>
                              ))}
                              {dt.newlyUncovered.slice(0, 5).map((item, idx) => (
                                <li key={`uncov-${idx}`} className="pg-diag-item pg-diag-warning">
                                  {locale === "ja" ? "未カバー化: " : "Newly uncovered: "}
                                  <code>{item.inputs.join(", ")}</code>
                                </li>
                              ))}
                              {dt.addedConflicts.slice(0, 5).map((c, idx) => (
                                <li key={`conf-${idx}`} className="pg-diag-item pg-diag-error">
                                  {locale === "ja"
                                    ? `新規ルール衝突 (${c.policy}): 行 #${c.rowA + 1} / #${c.rowB + 1}（入力例: ${c.witness.join(", ")}）`
                                    : `New rule conflict (${c.policy}): rows #${c.rowA + 1} / #${c.rowB + 1} (witness: ${c.witness.join(", ")})`}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}

                    {liveDiff.behavior &&
                      liveDiff.behavior.stateMachines.map((st) => (
                        <div className="pg-diag-group" key={`st-${st.blockId}`}>
                          <h3>
                            {locale === "ja"
                              ? `状態遷移の振る舞い差分 (#${st.blockId})`
                              : `State Machine Behavioral Diff (#${st.blockId})`}
                          </h3>
                          <ul className="pg-diag-list">
                            {st.resolvedInvariantViolations.map((inv, idx) => (
                              <li key={`inv-res-${idx}`} className="pg-diag-item pg-diff-good">
                                {locale === "ja"
                                  ? `不変条件違反を解消 (#${inv.invariantId}): `
                                  : `Invariant violation fixed (#${inv.invariantId}): `}
                                <code>{formatStateSnapshot(inv.snapshot, locale)}</code>
                              </li>
                            ))}
                            {st.newlyViolatedInvariants.map((inv, idx) => (
                              <li key={`inv-new-${idx}`} className="pg-diag-item pg-diag-error">
                                {locale === "ja"
                                  ? `新規不変条件違反 (#${inv.invariantId}): `
                                  : `New invariant violation (#${inv.invariantId}): `}
                                <code>{formatStateSnapshot(inv.snapshot, locale)}</code>
                              </li>
                            ))}
                            {st.resolvedDeadlocks.map((snap, idx) => (
                              <li key={`res-${idx}`} className="pg-diag-item pg-diff-good">
                                {locale === "ja" ? "デッドロック解消: " : "Deadlock resolved: "}
                                <code>{formatStateSnapshot(snap, locale)}</code>
                              </li>
                            ))}
                            {st.newlyDeadlocked.map((snap, idx) => (
                              <li key={`dl-${idx}`} className="pg-diag-item pg-diag-error">
                                {locale === "ja" ? "新規デッドロック発生: " : "New deadlock introduced: "}
                                <code>{formatStateSnapshot(snap, locale)}</code>
                              </li>
                            ))}
                            {st.addedTransitions.map((t, idx) => (
                              <li key={`add-${idx}`} className="pg-diag-item pg-diff-good">
                                + <code>{`${t.from ?? "*"} —(${t.event})→ ${t.to}`}</code>
                              </li>
                            ))}
                            {st.removedTransitions.map((t, idx) => (
                              <li key={`rem-${idx}`} className="pg-diag-item pg-diag-warning">
                                - <code>{`${t.from ?? "*"} —(${t.event})→ ${t.to}`}</code>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}

                    {liveDiff.behavior &&
                      liveDiff.behavior.permissionMatrices.map((pm) => (
                        <div className="pg-diag-group" key={`pm-${pm.blockId}`}>
                          <h3>
                            {locale === "ja"
                              ? `権限表の差分 (#${pm.blockId})`
                              : `Permission Matrix Diff (#${pm.blockId})`}
                          </h3>
                          <ul className="pg-diag-list">
                            {pm.changes.slice(0, 10).map((ch, idx) => (
                              <li key={`perm-${idx}`} className="pg-diag-item">
                                <code>{ch.roleId}</code> / {ch.action}:{" "}
                                {ch.beforeLevel ?? "—"} → <strong>{ch.afterLevel ?? "—"}</strong>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}

                    {liveDiff.semantic && liveDiff.semantic.blockChanges.length > 0 && (
                      <div className="pg-diag-group">
                        <h3>
                          {locale === "ja"
                            ? `構造・意味差分（ブロック ${liveDiff.semantic.blockChanges.length} 件）`
                            : `Semantic AST Diff (${liveDiff.semantic.blockChanges.length} block(s))`}
                        </h3>
                        <ul className="pg-diag-list">
                          {liveDiff.semantic.blockChanges.map((blk) => (
                            <li key={blk.id} className="pg-diag-item">
                              <code>#{blk.id}</code> ({blk.type}): <strong>{blk.action}</strong>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {rightTab === "import" && (
              <div className="pg-json-wrap" id="pg-import-panel">
                <div className="pg-json-bar">
                  <div className="pg-export-controls">
                    <div
                      className="pg-seg-group"
                      role="group"
                      aria-label={locale === "ja" ? "取り込み形式" : "Import source format"}
                    >
                      {(
                        [
                          ["markdown", "Markdown (+ ```jiku)"],
                          ["openapi", "OpenAPI 3.x"],
                          ["sql", "SQL DDL"],
                        ] as const
                      ).map(([kind, label]) => (
                        <button
                          key={kind}
                          type="button"
                          id={`pg-import-kind-${kind}`}
                          className={
                            importKind === kind ? "pg-seg-btn is-active" : "pg-seg-btn"
                          }
                          onClick={() => handleImportKindChange(kind)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <label className="pg-import-key-wrap">
                      <span>spec_key</span>
                      <input
                        type="text"
                        id="pg-import-spec-key"
                        className="pg-import-key-input"
                        value={importSpecKey}
                        onChange={(e) => setImportSpecKey(e.target.value)}
                      />
                    </label>
                    {importKind === "markdown" && (
                      <label className="pg-import-check">
                        <input
                          type="checkbox"
                          checked={extractJikuBlocks}
                          onChange={(e) => setExtractJikuBlocks(e.target.checked)}
                        />
                        <span>
                          {locale === "ja"
                            ? "埋め込み ```jiku を検証ブロックへ昇格"
                            : "Lift embedded ```jiku blocks"}
                        </span>
                      </label>
                    )}
                  </div>
                  <button
                    type="button"
                    id="pg-run-import-btn"
                    className="pg-tool-btn pg-tool-btn-primary"
                    onClick={handleRunImport}
                  >
                    {locale === "ja"
                      ? "Jiku へ変換してエディタに反映"
                      : "Convert to Jiku & Load"}
                  </button>
                </div>

                {importError && (
                  <div className="pg-import-feedback pg-diag-error" role="alert">
                    {importError}
                  </div>
                )}
                {importWarnings.length > 0 && (
                  <div className="pg-import-feedback pg-diag-warning" role="status">
                    {importWarnings.join(" / ")}
                  </div>
                )}

                <textarea
                  id="pg-import-textarea"
                  className="pg-import-textarea"
                  value={importText}
                  spellCheck={false}
                  aria-label={locale === "ja" ? "取り込み元テキスト" : "Source to import"}
                  onChange={(e) => setImportText(e.target.value)}
                />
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
