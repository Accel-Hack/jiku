import type { JikuSpan } from "../core/types";

/** A finding reported by a tool, in the machine-readable form of tooling.md 3. */
export type JikuToolDiagnostic = {
  file: string;
  code: string;
  severity: "error" | "warning";
  message: string;
  span?: JikuSpan;
  path?: string;
};

export type JikuToolReport = {
  version: 1;
  files: number;
  diagnostics: JikuToolDiagnostic[];
};

/** Report as one JSON line, as written by `--format json`. */
export function formatToolReportJson(report: JikuToolReport): string {
  return `${JSON.stringify(report)}\n`;
}

/** Text form: `エラー: <file>: <message>` or `警告: <file>: <message>`. */
export function formatToolDiagnosticText(d: JikuToolDiagnostic): string {
  const label = d.severity === "error" ? "エラー" : "警告";
  return `${label}: ${d.file}: ${d.message}`;
}

/** Exit status of tooling.md 2: 0 success, 1 findings or failure, 2 usage. */
export const JIKU_EXIT_SUCCESS = 0;
export const JIKU_EXIT_FAILURE = 1;
export const JIKU_EXIT_USAGE = 2;
