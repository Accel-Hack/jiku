import type { JikuToolDiagnostic } from "./diagnostics";
import { listJikuInputs, readUtf8File } from "./inputs";
import { inspectLintPageDiagnostics } from "./lint-page";

type LintedPage = Extract<
  ReturnType<typeof inspectLintPageDiagnostics>,
  { ok: true }
> & { file: string };

export type LintSpecsResult = {
  files: number;
  /** Errors as text lines, `<file>: <message>`. */
  errors: string[];
  /** Warnings as text lines, `<file>: <message>`. */
  warnings: string[];
  /** Every finding with its stable code, in reporting order. */
  diagnostics: JikuToolDiagnostic[];
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function lintSpecs(
  paths: string | readonly string[],
  /**
   * partial: the input is only part of a project (one pulled page, say), so a
   * reference to a page that is not in the input is not reported.
   */
  options: { partial?: boolean } = {},
): Promise<LintSpecsResult> {
  const files = await listJikuInputs(paths);
  const documents = new Map<string, LintedPage>();
  const errors: string[] = [];
  const warnings: string[] = [];
  const errorDiagnostics: JikuToolDiagnostic[] = [];
  const warningDiagnostics: JikuToolDiagnostic[] = [];
  for (const file of files) {
    let source: string;
    try {
      source = await readUtf8File(file);
    } catch (error) {
      errors.push(`${file}: ${errorMessage(error)}`);
      errorDiagnostics.push({
        file,
        code: "JIKU_INPUT_READ",
        severity: "error",
        message: errorMessage(error),
      });
      continue;
    }
    const page = inspectLintPageDiagnostics(source);
    if (!page.ok) {
      errors.push(`${file}: ${page.message}`);
      for (const d of page.errors) errorDiagnostics.push({ file, ...d, severity: "error" });
      continue;
    }
    const existing = documents.get(page.key);
    if (existing) {
      const message = `仕様キー ${page.key} が ${existing.file} と重複しています。`;
      errors.push(`${file}: ${message}`);
      errorDiagnostics.push({
        file,
        code: "JIKU_DUPLICATE_SPEC_KEY",
        severity: "error",
        message,
      });
      continue;
    }
    documents.set(page.key, { file, ...page });
  }
  for (const page of documents.values()) {
    const { file } = page;
    for (const warning of page.warnings) {
      warnings.push(`${file}: ${warning.message}`);
      warningDiagnostics.push({ file, ...warning, severity: "warning" });
    }
    for (const ref of page.references) {
      const target = documents.get(ref.key);
      if (!target && options.partial) continue;
      if (!target || (ref.anchor && !target.anchors.includes(ref.anchor))) {
        const message = `入力内に参照先が見つかりません（${ref.href}）。`;
        const severity = ref.key === page.key ? "error" : "warning";
        (severity === "error" ? errors : warnings).push(`${file}: ${message}`);
        (severity === "error" ? errorDiagnostics : warningDiagnostics).push({
          file,
          code: "JIKU_REF_NOT_FOUND",
          severity,
          message,
        });
      }
    }
  }
  return {
    files: files.length,
    errors,
    warnings,
    diagnostics: [...warningDiagnostics, ...errorDiagnostics],
  };
}
