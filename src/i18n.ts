/**
 * Bilingual i18n helpers for Jiku v2 CLI and diagnostic messages (`en` default, `ja` opt-in).
 * Zero dependencies (leaf layer).
 */

export type JikuLocale = "en" | "ja";

/**
 * Resolve the active locale (`en` default) from an explicit CLI flag or `JIKU_LOCALE`.
 */
export function resolveLocale(
  explicit?: string,
  env: Record<string, string | undefined> = process.env,
): JikuLocale {
  const raw = (explicit ?? env.JIKU_LOCALE ?? "en").trim().toLowerCase();
  if (raw === "ja" || raw.startsWith("ja-") || raw.startsWith("ja_")) return "ja";
  return "en";
}

export function isSupportedLocale(value: string): value is JikuLocale {
  return value === "en" || value === "ja";
}

export function cliHelpText(version: string, locale: JikuLocale): string {
  if (locale === "ja") {
    return `jiku ${version} — AI時代の仕様検証言語
AIが書き、機械が検証し、人が決める。

使い方:
  jiku <command> [options] [args...]

コマンド:
  lint [--partial] [--fail-on-warnings] [--check-code-refs] [--format text|json] [paths...]  仕様（.jiku / .md）の検証・参照検査・論理検証 lint
  verify [--format text|json] [--certificate <out.json>] [--allow-tbd] [paths...]            形式検証を実行し決定論的 SHA-256 検証証明書を出力
  fmt [--check] [--format text|json] [paths...]                         正規形への整形（--check で差分検証）
  diff <before> <after> [--format text|markdown|json|html|test] [--require-all] [--policy] [-o <file>]  ファイル／ディレクトリ間の意味・行動・ビジュアル差分
  diff --git <base>..<head> [paths...] [--format ...] [-o <file>]       Git リビジョン間の意味・行動・ビジュアル差分
  tbd [--strict] [--format text|json] [paths...]                        未確定の ? リテラル一覧（--strict で CI ゲート）
  import [openapi|sql] <file> [--spec-key <KEY>] [-o <file>]            OpenAPI / SQL DDL から取り込み
  export <openapi|sql> [paths...] [-o <file>] [--format json|yaml]      OpenAPI 3.1 / SQL DDL 契約エクスポート
  drift <--openapi <file>|--sql <file>> [paths...] [--format text|json] 外部 OpenAPI / SQL DDL との契約ドリフト検出
  convert <file.jiku|file.json> [-o <out>]                              .jiku ⇔ SpecDocument JSON 変換
  export-cases [--format json] [paths...]                               実装テスト用テストオラクル JSON 抽出
  block <list|get|set|remove> ...                                       ブロック単位の参照・更新・削除
  demo                                                                  送料変更と未払い出荷の反例を試す
  init [dir] [--review]                                                   jiku.json と雛形仕様ページを生成
  studio [dir] [--port 4310] [--no-open]                                ローカル Web ビジュアルエディタ（Jiku Studio）を起動
  lsp                                                                   Language Server Protocol サーバー起動
  mcp                                                                   AI エージェント向け Model Context Protocol サーバー起動

共通オプション:
  --locale <en|ja>  出力言語を切替（既定: en、環境変数 JIKU_LOCALE でも指定可）
  -h, --help        このヘルプを表示して終了（終了ステータス 0）
  -v, --version     バージョンを表示して終了（終了ステータス 0）
`;
  }
  return `jiku ${version} — The Specification Language for the AI Era
AI writes. Machines verify. Humans decide.

Usage:
  jiku <command> [options] [args...]

Commands:
  lint [--partial] [--fail-on-warnings] [--check-code-refs] [--format text|json] [paths...]  Validate .jiku / Markdown specs, refs, and logic lint
  verify [--format text|json] [--certificate <out.json>] [--allow-tbd] [paths...]            Run formal verification and emit a deterministic SHA-256 certificate
  fmt [--check] [--format text|json] [paths...]                         Format to canonical syntax (--check verifies formatting)
  diff <before> <after> [--format text|markdown|json|html|test] [--require-all] [--policy] [-o <file>]  Semantic, behavioral, and visual diff between paths
  diff --git <base>..<head> [paths...] [--format ...] [-o <file>]       Semantic, behavioral, and visual diff across git refs
  tbd [--strict] [--format text|json] [paths...]                        List unresolved ? TBD markers (--strict fails in CI)
  import [openapi|sql] <file> [--spec-key <KEY>] [-o <file>]            Import from OpenAPI 3.1 or SQL DDL
  export <openapi|sql> [paths...] [-o <file>] [--format json|yaml]      Export OpenAPI 3.1 or SQL DDL contracts
  drift <--openapi <file>|--sql <file>> [paths...] [--format text|json] Detect contract drift against OpenAPI / SQL DDL
  convert <file.jiku|file.json> [-o <out>]                              Convert between .jiku and SpecDocument JSON
  export-cases [--format json] [paths...]                               Extract deterministic JSON test oracles
  block <list|get|set|remove> ...                                       Inspect or update individual blocks by #id
  demo                                                                  Try shipping changes and an unpaid shipment counterexample
  init [dir] [--review]                                                   Scaffold jiku.json and starter spec
  studio [dir] [--port 4310] [--no-open]                                Launch the local visual spec editor (Jiku Studio)
  lsp                                                                   Start the Language Server Protocol server
  mcp                                                                   Start the Model Context Protocol server over stdio

Global options:
  --locale <en|ja>  Output language (default: en, or set JIKU_LOCALE)
  -h, --help        Show this help and exit (status 0)
  -v, --version     Show version and exit (status 0)
`;
}

export type CliMessageKey =
  | "lint_summary"
  | "diff_written"
  | "unknown_command"
  | "invalid_locale"
  | "missing_inputs"
  | "runtime_error";

export function formatCliMessage(
  key: CliMessageKey,
  locale: JikuLocale,
  params: Record<string, string | number> = {},
): string {
  switch (key) {
    case "lint_summary":
      return locale === "ja"
        ? `${params.files} ファイル、エラー ${params.errors} 件、警告 ${params.warnings} 件`
        : `Checked ${params.files} file(s): ${params.errors} error(s), ${params.warnings} warning(s)`;
    case "diff_written":
      return locale === "ja"
        ? `差分レポート（${params.format}）を ${params.outPath} に出力しました（変更ページ ${params.pages} 件）。`
        : `Wrote ${params.format} diff report to ${params.outPath} (${params.pages} changed page(s)).`;
    case "unknown_command":
      return locale === "ja"
        ? `未知のコマンドです: ${params.command}`
        : `Unknown command: ${params.command}`;
    case "invalid_locale":
      return locale === "ja"
        ? `不正な --locale 値です: ${params.value}（en または ja を指定してください）`
        : `Invalid --locale value: ${params.value} (expected 'en' or 'ja')`;
    case "missing_inputs":
      return locale === "ja"
        ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。"
        : "Specify at least one input file/directory, or place a jiku.json config file.";
    case "runtime_error":
      return locale === "ja"
        ? `エラー: ${params.message}`
        : `Error: ${params.message}`;
  }
}

const ENGLISH_CODE_SUMMARIES: Record<string, string> = {
  JIKU_MISSING_HEADER: "Missing [spec KEY] \"Title\" document header.",
  JIKU_MAX_LENGTH: "Input exceeds maximum document length (1,000,000 UTF-16 units).",
  JIKU_MAX_DEPTH: "Value nesting exceeds maximum depth (64).",
  JIKU_UNRESOLVED_TBD: "Unresolved TBD (?) marker in strict validation mode.",
  JIKU_DUPLICATE_KEY: "Duplicate property key.",
  JIKU_PATH_CONFLICT: "Dotted path conflicts with an existing non-object value.",
  JIKU_CONFLICTING_ATTR: "Trailing inline attribute duplicates a protected structural field.",
  JIKU_SCHEMA_INVALID: "Schema validation failed for document or block.",
  JIKU_EXTENSION_BLOCK: "Extension block (x-*) preserved without schema validation.",
  JIKU_MODE_MISMATCH: "Section or statement does not match the block mode.",
  JIKU_UNKNOWN_SECTION: "Unknown section kind for this block type.",
  JIKU_UNEXPECTED_SECTION: "Unexpected child section in this block.",
  JIKU_UNEXPECTED_STATEMENT: "Unexpected statement kind in this block.",
  JIKU_STATE_EDGE_EVENT: "State transition edge requires a non-empty event label.",
  JIKU_ORPHAN_CASE: "[case] declared before any [scenario].",
  JIKU_ORPHAN_HEADER: "[header] declared before any [response].",
  JIKU_ORPHAN_STATE: "[state] declared before any [axis] in multi mode.",
  JIKU_ORPHAN_INDEX: "[index] declared before any [table].",
  JIKU_ORPHAN_FK: "[fk] declared before any [table].",
  JIKU_MARKDOWN_NO_JIKU: "Markdown file contains no fenced ```jiku blocks.",
  JIKU_REF_NOT_FOUND: "Referenced spec:// target or anchor was not found.",
  JIKU_REF_TBD: "Referenced spec:// target is marked as TBD (?tbd).",
  JIKU_REF_TBD_RESOLVED: "TBD spec:// target already exists; remove ?tbd.",
  JIKU_DUPLICATE_SPEC_KEY: "Duplicate spec_key across input files.",
  JIKU_LINT_STATE_DEADLOCK: "Reachable non-terminal state has no outgoing transitions.",
  JIKU_LINT_STATE_CYCLE_WITHOUT_TERMINAL: "State cycle cannot reach any terminal state.",
  JIKU_LINT_STATE_UNREACHABLE_TRANSITION: "Transition is unreachable from initial state.",
  JIKU_LINT_STATE_INVARIANT_VIOLATION: "Declared state-machine invariant is violated.",
  JIKU_LINT_STATE_SPACE_TRUNCATED: "State space exploration reached the symbolic exploration limit.",
  JIKU_LINT_DECISION_TABLE_CONFLICT: "Overlapping decision table rules violate hit_policy.",
  JIKU_LINT_DECISION_TABLE_GAP: "Declared condition_domains contain uncovered combinations.",
  JIKU_LINT_DECISION_TABLE_GAP_TRUNCATED: "Decision table symbolic region partition exceeded the node budget.",
  JIKU_LINT_DECISION_TABLE_SUBSUMED_RULE: "Decision table rule is subsumed or unsatisfiable and can never fire.",
  JIKU_LINT_CROSS_BLOCK_UNSATISFIABLE_GUARD: "State transition decision_ref/decision_outcome guard is unsatisfiable.",
  JIKU_LINT_CROSS_BLOCK_PERMISSION_DEAD_TRANSITION: "State transition has no role permitted to execute it in permission_matrix.",
  JIKU_LINT_CROSS_BLOCK_SOD_VIOLATION: "Single role violates segregation of duties or allowed_roles policy.",
  JIKU_LINT_CROSS_BLOCK_STATE_ENUM_MISMATCH: "Physical data_model column enum omits reachable state_transitions state(s).",
  JIKU_LINT_ACCEPTANCE_CASE_MISMATCH: "Acceptance case disagrees with referenced decision_table.",
  JIKU_LINT_API_EXAMPLE_INVALID: "API example payload violates paired JSON Schema.",
  JIKU_LINT_UNUSED_GROUP: "Declared data_model group is not referenced by any table.",
  JIKU_LINT_INVISIBLE_CHARACTER: "String field contains hidden invisible control characters.",
};

/**
 * Localize a diagnostic message for `en` or `ja`.
 * Keeps rich Japanese detail intact when `locale === "ja"` and supplies crisp
 * English phrasing (while preserving any ASCII identifiers/paths) when `locale === "en"`.
 */
export function localizeDiagnosticMessage(
  code: string,
  originalMessage: string,
  locale: JikuLocale,
): string {
  if (locale === "ja") return originalMessage;
  if (
    /^[A-Za-z]/.test(originalMessage) &&
    !/[\u3040-\u30ff\u4e00-\u9faf]/.test(
      originalMessage
        .replace(/spec:\/\/[^\s)\]"'<>\\,]+/g, "")
        .replace(/\([^()]*\)/g, ""),
    )
  ) {
    return originalMessage;
  }
  const hasJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(originalMessage);
  if (!hasJapanese) return originalMessage;
  const summary = ENGLISH_CODE_SUMMARIES[code];
  if (summary) return summary;
  return `${code}: ${originalMessage}`;
}
