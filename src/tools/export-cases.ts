import type { SpecDocument } from "@jiku-lang/jiku/document";
import {
  extractSpecTestOracle,
  verifyAcceptanceAgainstDecisionTables,
  type AcceptanceDecisionReport,
  type SpecTestOracle,
  type StateMachineAnalysisOptions,
} from "@jiku-lang/jiku/logic";
import { JikuSpecError, parseJikuInput } from "@jiku-lang/jiku/spec-blocks";
import type { JikuToolDiagnostic } from "./diagnostics";
import { listJikuInputs, readUtf8File } from "./inputs";
import type { LintSource } from "./lint";

export type ExportCasesOptions = {
  stateMachine?: StateMachineAnalysisOptions;
};

export type SpecTestOraclePage = SpecTestOracle & {
  file: string;
};

export type ExportedPageCrossCheck = {
  specKey: string;
  file: string;
  report: AcceptanceDecisionReport;
};

export type SpecTestOracleBundle = {
  version: 1;
  files: number;
  pages: SpecTestOraclePage[];
  crossChecks: ExportedPageCrossCheck[];
  diagnostics: JikuToolDiagnostic[];
};

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Extracts deterministic test-oracle fixtures (decision tables, state-machine
 * covering traces & blocked negative cases, acceptance cases, and permission
 * checks) plus cross-page acceptance-vs-decision-table verification reports
 * from an in-memory set of `.jiku` or Markdown-embedded Jiku sources.
 */
export function exportCasesFromSources(
  sources: readonly LintSource[],
  options: ExportCasesOptions = {},
): SpecTestOracleBundle {
  const docsByKey = new Map<string, { file: string; doc: SpecDocument }>();
  const diagnostics: JikuToolDiagnostic[] = [];

  for (const entry of sources) {
    const { file } = entry;
    if ("readError" in entry) {
      diagnostics.push({
        file,
        code: "JIKU_INPUT_READ",
        severity: "error",
        message: errorMessage(entry.readError),
      });
      continue;
    }
    let doc: SpecDocument;
    try {
      doc = parseJikuInput(entry.source, { filePath: file });
    } catch (error) {
      if (!(error instanceof JikuSpecError)) throw error;
      for (const d of error.diagnostics) {
        diagnostics.push({ file, ...d, severity: "error" });
      }
      continue;
    }
    const existing = docsByKey.get(doc.spec_key);
    if (existing) {
      diagnostics.push({
        file,
        code: "JIKU_DUPLICATE_SPEC_KEY",
        severity: "error",
        message: `仕様キー ${doc.spec_key} が ${existing.file} と重複しています。`,
      });
      continue;
    }
    docsByKey.set(doc.spec_key, { file, doc });
  }

  const allDocs = new Map<string, SpecDocument>(
    [...docsByKey.entries()].map(([key, entry]) => [key, entry.doc]),
  );

  const pages: SpecTestOraclePage[] = [];
  const crossChecks: ExportedPageCrossCheck[] = [];

  for (const { file, doc } of docsByKey.values()) {
    pages.push({
      file,
      ...extractSpecTestOracle(doc, { stateMachine: options.stateMachine }),
    });
    const report = verifyAcceptanceAgainstDecisionTables(doc, allDocs);
    if (report.results.length > 0) {
      crossChecks.push({ specKey: doc.spec_key, file, report });
    }
  }

  return {
    version: 1,
    files: sources.length,
    pages,
    crossChecks,
    diagnostics,
  };
}

/**
 * Loads `.jiku` files/directories and extracts deterministic test-oracle
 * fixtures for implementation test suites.
 */
export async function exportCases(
  paths: string | readonly string[],
  options: ExportCasesOptions = {},
): Promise<SpecTestOracleBundle> {
  const sources: LintSource[] = [];
  for (const file of await listJikuInputs(paths)) {
    try {
      sources.push({ file, source: await readUtf8File(file) });
    } catch (readError) {
      sources.push({ file, readError });
    }
  }
  return exportCasesFromSources(sources, options);
}

/**
 * Serializes a test-oracle bundle to well-formed UTF-8 JSON (replacing any
 * unpaired surrogates with U+FFFD, matching `formatToolReportJson`).
 */
export function formatTestOracleJson(
  bundle: SpecTestOracleBundle,
  pretty = true,
): string {
  const json = JSON.stringify(
    bundle,
    (_key, value: unknown) =>
      typeof value === "string"
        ? value.replace(loneSurrogate, "\uFFFD")
        : value,
    pretty ? 2 : undefined,
  );
  return `${json}\n`;
}
